import type { WebSocket } from "ws"

interface RateLimitEntry {
  count: number
  resetAt: number
}

const rateLimits = new Map<WebSocket, RateLimitEntry>()

/**
 * Check rate limit for a WebSocket connection.
 * Allows up to 60 messages per 1-second window.
 * Returns true if within limit, false if exceeded.
 */
export function checkRateLimit(_ws: WebSocket, _peerId?: string): boolean {
  const now = Date.now()
  let entry = rateLimits.get(_ws)
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + 1000 }
    rateLimits.set(_ws, entry)
  }
  entry.count++
  return entry.count <= 60
}

/** Clean up rate limit entries for closed connections. */
export function cleanupRateLimits(ws: WebSocket): void {
  rateLimits.delete(ws)
}
