/**
 * Offline message queue for 1:1 messages.
 * When a peer is offline, messages are queued locally and delivered when they reconnect.
 */

import { logger } from "./logger"

const DB_NAME = "cipher-offline-queue"
const DB_VERSION = 1
const STORE_NAME = "queued_messages"
const TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

export interface QueuedMessage {
  id: string
  peerId: string
  payload: string
  timestamp: number
  attempts: number
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" })
        store.createIndex("peerId", "peerId")
        store.createIndex("timestamp", "timestamp")
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function enqueueMessage(msg: QueuedMessage): Promise<void> {
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).put(msg)
  } catch (err) {
    logger.error("offline-queue", "enqueueMessage failed", err)
  }
}

export async function dequeueMessage(id: string): Promise<void> {
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).delete(id)
  } catch (err) {
    logger.error("offline-queue", "dequeueMessage failed", err)
  }
}

export async function getQueuedMessages(peerId: string): Promise<QueuedMessage[]> {
  try {
    const db = await openDB()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const idx = tx.objectStore(STORE_NAME).index("peerId")
      const req = idx.getAll(peerId)
      req.onsuccess = () => {
        const msgs = (req.result as QueuedMessage[]).filter(m => Date.now() - m.timestamp < TTL_MS)
        resolve(msgs)
      }
      req.onerror = () => resolve([])
    })
  } catch {
    return []
  }
}

export async function getAllQueuedMessages(): Promise<QueuedMessage[]> {
  try {
    const db = await openDB()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const req = tx.objectStore(STORE_NAME).getAll()
      req.onsuccess = () => {
        const msgs = (req.result as QueuedMessage[]).filter(m => Date.now() - m.timestamp < TTL_MS)
        resolve(msgs)
      }
      req.onerror = () => resolve([])
    })
  } catch {
    return []
  }
}

export async function cleanupExpiredQueuedMessages(): Promise<void> {
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, "readwrite")
    const store = tx.objectStore(STORE_NAME)
    const req = store.getAll()
    req.onsuccess = () => {
      const cutoff = Date.now() - TTL_MS
      for (const msg of req.result as QueuedMessage[]) {
        if (msg.timestamp < cutoff) {
          store.delete(msg.id)
        }
      }
    }
  } catch (err) {
    logger.error("offline-queue", "cleanupExpiredQueuedMessages failed", err)
  }
}
