/** First name from a full name, falling back to the part of an email before @. */
export function firstName(fullName: string | null | undefined, email?: string | null): string {
  const name = fullName?.trim()
  if (name) return name.split(/\s+/)[0]
  const local = email?.split('@')[0]?.trim()
  return local ? local : 'Someone'
}
