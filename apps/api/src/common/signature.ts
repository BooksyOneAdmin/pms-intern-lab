import { createHmac, timingSafeEqual } from "node:crypto"

/** Channel webhooks are signed over `${timestamp}.${rawBody}`. */
export function signPayload(secret: string, timestamp: string, rawBody: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`
}

export function verifySignature(
  secret: string,
  timestamp: string,
  rawBody: string,
  header: string | undefined,
): boolean {
  if (!header) return false
  const expected = signPayload(secret, timestamp, rawBody)
  const a = Buffer.from(expected)
  const b = Buffer.from(header)
  return a.length === b.length && timingSafeEqual(a, b)
}
