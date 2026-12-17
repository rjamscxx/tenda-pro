-- Claude connector (MCP). Same tables as supabase/migrations-manual/0018_claude_connector.sql,
-- written with IF NOT EXISTS so either can run first.
CREATE TABLE IF NOT EXISTS "mcp_oauth_clients" (
	"client_id" text PRIMARY KEY NOT NULL,
	"client_name" text,
	"redirect_uris" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mcp_oauth_codes" (
	"code_hash" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL REFERENCES "public"."mcp_oauth_clients"("client_id") ON DELETE cascade,
	"account_id" uuid NOT NULL REFERENCES "public"."accounts"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
	"redirect_uri" text NOT NULL,
	"code_challenge" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mcp_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL REFERENCES "public"."accounts"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"client_id" text REFERENCES "public"."mcp_oauth_clients"("client_id") ON DELETE cascade,
	"token_hash" text NOT NULL,
	"token_hint" text NOT NULL,
	"expires_at" timestamp with time zone,
	"refresh_hash" text,
	"previous_refresh_hash" text,
	"refresh_expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "mcp_tokens_refresh_hash_unique" UNIQUE("refresh_hash"),
	CONSTRAINT "mcp_tokens_kind_check" CHECK ("mcp_tokens"."kind" in ('personal', 'oauth'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mcp_tool_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_id" uuid REFERENCES "public"."mcp_tokens"("id") ON DELETE set null,
	"account_id" uuid NOT NULL REFERENCES "public"."accounts"("id") ON DELETE cascade,
	"venue_id" uuid REFERENCES "public"."venues"("id") ON DELETE set null,
	"tool" text NOT NULL,
	"ok" boolean NOT NULL,
	"error" text,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_tokens_account_idx" ON "mcp_tokens" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_tool_calls_token_created_idx" ON "mcp_tool_calls" USING btree ("token_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_tool_calls_account_created_idx" ON "mcp_tool_calls" USING btree ("account_id","created_at");--> statement-breakpoint
-- Only the server reaches these tables (through DATABASE_URL). RLS on with no
-- policies keeps them closed to the browser's Supabase client.
ALTER TABLE "mcp_oauth_clients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mcp_oauth_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mcp_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mcp_tool_calls" ENABLE ROW LEVEL SECURITY;
