/**
 * Persistent message deduplication store.
 * Survives page reloads unlike the in-memory Set in PeerManager.
 */

import { logger } from "./logger";

const DB_NAME = "cipher-dedup"
const DB_VERSION = 1
const STORE_NAME = "received_ids"
const TTL_MS = 24 * 60 * 60 * 1000 // 24 hours

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" })
        store.createIndex("timestamp", "timestamp")
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function markReceived(messageId: string): Promise<void> {
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).put({ id: messageId, timestamp: Date.now() })
  } catch (err) {
    logger.warn("dedup", `Failed to mark message ${messageId} as received:`, err)
  }
}

export async function isAlreadyReceived(messageId: string): Promise<boolean> {
  try {
    const db = await openDB()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const req = tx.objectStore(STORE_NAME).get(messageId)
      req.onsuccess = () => {
        const entry = req.result as { id: string; timestamp: number } | undefined
        if (entry && Date.now() - entry.timestamp > TTL_MS) {
          // Expired, delete it
          const delTx = db.transaction(STORE_NAME, "readwrite")
          delTx.objectStore(STORE_NAME).delete(messageId)
          resolve(false)
        } else {
          resolve(!!entry)
        }
      }
      req.onerror = () => resolve(false)
    })
  } catch (err) {
    logger.warn("dedup", `Failed to check if message ${messageId} was already received:`, err)
    return false
  }
}

export async function cleanupExpiredDedupEntries(): Promise<void> {
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, "readwrite")
    const store = tx.objectStore(STORE_NAME)
    const req = store.getAll()
    req.onsuccess = () => {
      const cutoff = Date.now() - TTL_MS
      for (const entry of req.result as Array<{ id: string; timestamp: number }>) {
        if (entry.timestamp < cutoff) {
          store.delete(entry.id)
        }
      }
    }
  } catch (err) {
    logger.warn("dedup", "Failed to cleanup expired dedup entries:", err)
  }
}
