import { WebSocket } from "ws"
import {
  insertPeer,
  updatePeerSocket,
  removePeerSocket,
  getPeer,
  getAllPeers,
  getOnlinePeers,
  updateLastSeen,
  deletePeer,
  deleteStalePeers,
  type PeerRecord as DbPeerRecord,
} from "../../../lib/database"
import { logger } from "../../../lib/logger"

export interface PeerRecord {
  alias: string
  publicKey: string
  ws: WebSocket
  lastPing: number
}

/** Pending authentication state for unauthenticated WebSocket connections. */
export interface PendingAuth {
  peerId: string
  alias: string
  publicKey: string
  challenge: string
  createdAt: number
}

// In-memory peer registry
const peers = new Map<string, PeerRecord>()

// Unauthenticated connections awaiting challenge-response
const pendingAuths = new Map<WebSocket, PendingAuth>()

// Challenge TTL: 15 seconds
export const CHALLENGE_TTL_MS = 15_000

// ── Peer management ──────────────────────────────────────────────────────

export function getPeers(): Map<string, PeerRecord> {
  return peers
}

export function getPendingAuths(): Map<WebSocket, PendingAuth> {
  return pendingAuths
}

export function registerPeer(peerId: string, alias: string, publicKey: string, ws: WebSocket): void {
  // Handle reconnection: if peerId already online, replace old socket
  if (peers.has(peerId)) {
    const existing = peers.get(peerId)!
    logger.info("server", `[signal] Duplicate join for ${alias} (${peerId.slice(0, 8)}...), closing old connection`)
    if (existing.ws.readyState === WebSocket.OPEN) {
      existing.ws.send(JSON.stringify({ type: "error", message: "Reconnected from another session" }))
      existing.ws.close(1000, "Replaced by new connection")
    }
    peers.delete(peerId)
  }

  peers.set(peerId, { alias, publicKey, ws, lastPing: Date.now() })
}

export function unregisterPeer(peerId: string): void {
  if (peers.has(peerId)) {
    peers.delete(peerId)
    removePeerSocket(peerId)
  }
}

export function findPeer(peerId: string): PeerRecord | undefined {
  return peers.get(peerId)
}

export function isPeerOnline(peerId: string): boolean {
  return peers.has(peerId)
}

export function getPeerList(excludePeerId?: string): Array<{ peerId: string; alias: string; publicKey: string }> {
  return Array.from(peers.entries())
    .filter(([id]) => id !== excludePeerId)
    .map(([, p]) => ({ peerId: p.alias, alias: p.alias, publicKey: p.publicKey }))
}

export function broadcast(msg: Record<string, unknown>, excludePeerId?: string): void {
  const payload = JSON.stringify(msg)
  for (const [peerId, peer] of peers) {
    if (peerId !== excludePeerId && peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(payload)
    }
  }
}

export function getOnlinePeerCount(): number {
  return peers.size
}

// ── Database sync helpers ─────────────────────────────────────────────────

export function syncPeerToDb(peerId: string, alias: string, publicKey: string): void {
  try {
    insertPeer({ peerId, alias, publicKey, socketId: peerId, lastSeen: Date.now(), createdAt: Date.now() })
    logger.info("server", `[signal] DB: inserted peer ${alias} (${peerId.slice(0, 16)}...)`)
  } catch (err: any) {
    logger.warn("server", `[signal] DB: insertPeer failed for ${alias}, falling back to update: ${err.message}`)
    updatePeerSocket(peerId, peerId)
  }
  updateLastSeen(peerId)
}

// ── Cleanup intervals ────────────────────────────────────────────────────

/** Start periodic cleanup tasks (ping, stale eviction, DB cleanup). */
export function startCleanupTasks(): void {
  // Ping alive peers every 15s
  setInterval(() => {
    for (const [id, peer] of peers) {
      if (peer.ws.readyState === WebSocket.OPEN) {
        peer.ws.send(JSON.stringify({ type: "ping", peerId: id }))
        peer.lastPing = Date.now()
      }
    }
  }, 15_000)

  // Evict stale peers and expired challenges every 10s
  setInterval(() => {
    const now = Date.now()
    for (const [id, peer] of peers) {
      if (now - peer.lastPing > 35_000) {
        logger.info("server", `[signal] Evicting stale peer: ${peer.alias} (${id})`)
        broadcast({ type: "leave", peerId: id }, id)
        peer.ws.terminate()
        peers.delete(id)
        removePeerSocket(id)
      }
    }
    // Clean up expired pending auth challenges
    for (const [ws, pending] of pendingAuths) {
      if (now - pending.createdAt > CHALLENGE_TTL_MS) {
        logger.info("server", `[signal] Expiring stale challenge for ${pending.alias} (${pending.peerId.slice(0, 8)}...)`)
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1008, "Challenge expired")
        }
        pendingAuths.delete(ws)
      }
    }
    const deleted = deleteStalePeers(86_400_000)
    if (deleted > 0) {
      logger.info("server", `[signal] Cleaned up ${deleted} stale peers from database`)
    }
  }, 10_000)
}
