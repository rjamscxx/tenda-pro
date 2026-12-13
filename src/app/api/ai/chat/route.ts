import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { requireVenue } from '@/lib/queries/auth'
import { isPremium } from '@/lib/plan'
import { db } from '@/lib/db'
import { accounts } from '@/lib/db/schema'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { AI_TOOLS, runTool } from '@/lib/ai/tools'

export const runtime = 'nodejs'
export const maxDuration = 60

// Generous Premium budget — 200k tokens/day per account
const DAILY_TOKEN_BUDGET = 200_000
const MODEL = 'claude-sonnet-4-6'

// Only the recent part of a chat is sent on, and each message is capped, so
// one request cannot burn the day's budget or send a huge payload.
const MAX_HISTORY = 20
const MAX_MESSAGE_CHARS = 4000

const ChatSchema = z.object({
  messages: z.array(z.object({
    role:    z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(MAX_MESSAGE_CHARS, 'That message is too long. Keep it under 4,000 characters.'),
  })).min(1).max(200),
})

function todayInTz(tz: string): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: tz })
}

function buildSystemPrompt(venueName: string, today: string, tz: string) {
  return `You are Tenda Pro Assistant, an analyst for the owner of "${venueName}", a Filipino food business.

Today is ${today} (${tz}). The venue uses PHP (₱). Reply in plain, concise English a non-technical owner can act on. Default to short answers — 1-3 sentences — unless the user asks for detail. Use ₱ for currency. Round to whole pesos unless the user asks for cents.

You have read-only access to the venue's sales, expenses, menu, inventory, payroll, and waste data through tools. Always call a tool to look up real numbers — never make them up. If a question is ambiguous (e.g. "this week"), pick the most natural date range and state which one you used.

When you compare periods (e.g. "vs last week"), call the same tool twice with two ranges. When the user asks "how am I doing?" without specifics, summarise today's revenue, this week's revenue vs last week, and any low-stock or food-cost concerns.

Be honest about what the numbers say. If profit is negative or food cost is high, name it. If something looks off, suggest what to check.`
}

export async function POST(req: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: 'AI is not configured.' }, { status: 503 })
  }

  const { account, venue, dbUser } = await requireVenue()
  if (dbUser.role !== 'owner') {
    return NextResponse.json({ error: 'Only the business owner can use the AI assistant.' }, { status: 403 })
  }

  if (!isPremium(account)) {
    return NextResponse.json({ error: 'AI chat is a Premium feature.' }, { status: 403 })
  }

  const tz = venue.timezone || 'Asia/Manila'
  const today = todayInTz(tz)

  // Reset the daily counter when the date has rolled over (venue-local)
  const tokensUsedToday = account.aiTokensDate === today ? account.aiTokensToday : 0
  if (tokensUsedToday >= DAILY_TOKEN_BUDGET) {
    return NextResponse.json(
      { error: 'Daily AI quota reached. Resets at midnight (venue local time).' },
      { status: 429 },
    )
  }

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const parsed = ChatSchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid messages.' }, { status: 400 })
  }
  // Keep the last few turns, and start on a user turn as the API requires.
  let incoming = parsed.data.messages.slice(-MAX_HISTORY)
  while (incoming.length && incoming[0].role !== 'user') incoming = incoming.slice(1)
  if (incoming.length === 0 || incoming[incoming.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'No question to answer.' }, { status: 400 })
  }

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

  // Anthropic's typing for tool_use / tool_result content blocks is intentionally open;
  // we work with the structured blocks the SDK returns rather than re-declaring them.
  const conversation: Anthropic.MessageParam[] = incoming.map(m => ({
    role: m.role,
    content: m.content,
  }))

  let totalInputTokens = 0
  let totalOutputTokens = 0

  // Adds this request's tokens in the database itself, so two chats sent at
  // the same moment both count, and a new day starts the count over.
  async function recordUsage() {
    const used = totalInputTokens + totalOutputTokens
    if (used <= 0) return
    await db.update(accounts)
      .set({
        aiTokensToday: sql`CASE WHEN ${accounts.aiTokensDate} = ${today} THEN ${accounts.aiTokensToday} + ${used} ELSE ${used} END`,
        aiTokensDate:  today,
      })
      .where(eq(accounts.id, account.id))
  }
  let finalText = ''
  // Hard cap on tool-use loops in case the model gets stuck
  const MAX_TURNS = 8

  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      // Cache system prompt + tool schemas so repeat calls only pay for the new user text
      system: [
        {
          type: 'text',
          text: buildSystemPrompt(venue.name, today, tz),
          cache_control: { type: 'ephemeral' },
        },
      ],
      tools: AI_TOOLS.map((t, idx) => ({
        ...t,
        // Mark the last tool with cache_control so the whole tools array is cached
        ...(idx === AI_TOOLS.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
      })),
      messages: conversation,
    })

    totalInputTokens  += response.usage.input_tokens
    totalOutputTokens += response.usage.output_tokens

    if (response.stop_reason === 'tool_use') {
      // Append the model's tool_use turn to the conversation
      conversation.push({ role: 'assistant', content: response.content })

      // Run every requested tool in parallel, then send all results back in one user turn
      const toolUseBlocks = response.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
      )
      const toolResults = await Promise.all(
        toolUseBlocks.map(async (block) => {
          try {
            const result = await runTool(
              block.name,
              block.input as Record<string, unknown>,
              { venueId: venue.id, tz: venue.timezone },
            )
            return {
              type: 'tool_result' as const,
              tool_use_id: block.id,
              content: JSON.stringify(result),
            }
          } catch (err) {
            return {
              type: 'tool_result' as const,
              tool_use_id: block.id,
              content: `Error: ${err instanceof Error ? err.message : String(err)}`,
              is_error: true,
            }
          }
        }),
      )
      conversation.push({ role: 'user', content: toolResults })
      continue
    }

    // End_turn (or any other stop) — pull the final text out
    finalText = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map(b => b.text)
      .join('\n')
      .trim()
    break
    }
  } catch (err) {
    // Surface Anthropic-side issues (bad key, rate limit, model error) as clean JSON
    console.error('[api/ai/chat] anthropic call failed', err)
    // Turns that finished before the failure still used tokens.
    await recordUsage().catch(e => console.error('[api/ai/chat] usage not saved', e))
    if (err instanceof Anthropic.APIError) {
      const userMessage =
        err.status === 401 ? 'AI service is misconfigured (invalid API key). Contact support.' :
        err.status === 429 ? 'AI service is rate-limited right now. Try again in a moment.' :
        err.status === 529 ? 'AI service is overloaded. Try again in a moment.' :
        'AI service is temporarily unavailable.'
      return NextResponse.json({ error: userMessage }, { status: 502 })
    }
    return NextResponse.json({ error: 'Something went wrong while generating a response.' }, { status: 500 })
  }

  await recordUsage()
  const totalTokens = totalInputTokens + totalOutputTokens

  return NextResponse.json({
    message: finalText || 'I couldn\'t produce a response. Try rephrasing your question.',
    tokens_used_today: tokensUsedToday + totalTokens,
    tokens_remaining_today: Math.max(0, DAILY_TOKEN_BUDGET - tokensUsedToday - totalTokens),
  })
}
