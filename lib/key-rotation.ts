import { logger } from "./logger"

/**
 * Forward secrecy via periodic key rotation.
 * Each peer pair derives a fresh shared key every N messages or T seconds.
 * Uses a ratchet counter so both sides stay in sync.
 */

const KEY_ROTATION_INTERVAL_MS = 15 * 60 * 1000 // 15 minutes
const KEY_ROTATION_MESSAGE_COUNT = 100 // or every 100 messages

const DB_NAME = "cipher-key-rotation"
const DB_VERSION = 1
const STORE_NAME = "ratchet_state"

export interface RatchetState {
  peerId: string
  generation: number       // how many rotations have happened
  messageCount: number     // messages sent/received since last rotation
  lastRotation: number     // timestamp of last rotation
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "peerId" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function getRatchetState(peerId: string): Promise<RatchetState | null> {
  try {
    const db = await openDB()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const req = tx.objectStore(STORE_NAME).get(peerId)
      req.onsuccess = () => resolve(req.result as RatchetState | null)
      req.onerror = () => resolve(null)
    })
  } catch (err) {
    logger.error("key-rotation", "getRatchetState failed", err)
    return null
  }
}

export async function saveRatchetState(state: RatchetState): Promise<void> {
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).put(state)
  } catch (err) {
    logger.error("key-rotation", "saveRatchetState failed", err)
  }
}

export function shouldRotate(state: RatchetState | null): boolean {
  if (!state) return true
  if (state.messageCount >= KEY_ROTATION_MESSAGE_COUNT) return true
  if (Date.now() - state.lastRotation > KEY_ROTATION_INTERVAL_MS) return true
  return false
}

export function incrementMessageCount(state: RatchetState): RatchetState {
  return { ...state, messageCount: state.messageCount + 1 }
}

export function createInitialRatchetState(peerId: string): RatchetState {
  return {
    peerId,
    generation: 0,
    messageCount: 0,
    lastRotation: Date.now(),
  }
}

export async function deriveRotationPayload(myPrivateKey: CryptoKey, peerPublicKeyRaw: string, generation: number): Promise<CryptoKey> {
  const peerKey = await (await import("./crypto")).importPublicKey(peerPublicKeyRaw)

  // Derive raw ECDH shared secret bits
  const sharedBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: peerKey },
    myPrivateKey,
    256
  )

  // Import raw bits as an HKDF key
  const rawKey = await crypto.subtle.importKey(
    "raw",
    sharedBits,
    "HKDF",
    false,
    ["deriveKey"]
  )

  // 4-byte generation counter (big-endian)
  const genBytes = new Uint8Array([generation & 0xFF, (generation >> 8) & 0xFF, (generation >> 16) & 0xFF, (generation >> 24) & 0xFF])

  // HKDF derive: ECDH shared secret → per-generation AES-GCM key
  const derivedKey = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: genBytes, info: genBytes },
    rawKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  )
  return derivedKey
}
