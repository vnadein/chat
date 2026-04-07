/**
 * Secure key storage using IndexedDB with AES-GCM encryption.
 *
 * SECURITY FIX: Wrapping key is now derived from a user-provided PIN via PBKDF2,
 * NOT stored in localStorage. This means:
 * - Without the PIN, encrypted data in IndexedDB cannot be decrypted
 * - XSS attacks cannot recover the PIN from localStorage
 * - User must enter PIN each session (trade-off: security vs convenience)
 */

const DB_NAME = "cipher-secure-storage"
const DB_VERSION = 2
const STORE_NAME = "keys"
const SALT_STORAGE = "cipher_secure_salt"

// Salt for PBKDF2 — random, stored in localStorage (not secret, just prevents rainbow tables)
function getOrCreateSalt(): Uint8Array {
  let salt = localStorage.getItem(SALT_STORAGE)
  if (salt) {
    return Uint8Array.from(atob(salt), c => c.charCodeAt(0))
  }
  const newSalt = crypto.getRandomValues(new Uint8Array(16))
  localStorage.setItem(SALT_STORAGE, btoa(String.fromCharCode(...newSalt)))
  return newSalt
}

// Derive AES-GCM wrapping key from user PIN using PBKDF2
async function deriveWrappingKey(pin: string): Promise<CryptoKey> {
  const salt = getOrCreateSalt()
  const pinData = new TextEncoder().encode(pin)

  const baseKey = await crypto.subtle.importKey("raw", pinData, "PBKDF2", false, ["deriveKey"])

  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600_000, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false, // non-extractable
    ["encrypt", "decrypt"]
  )
}

// Cache wrapping key in memory only for current session
let wrappingKey: CryptoKey | null = null

/**
 * Initialize secure storage with user PIN.
 * Must be called before any secureGet/secureSet.
 * Returns true if initialization succeeded.
 */
export async function secureInit(pin: string): Promise<boolean> {
  try {
    wrappingKey = await deriveWrappingKey(pin)
    return true
  } catch (err) {
    import("./logger").then(({ logger }) => {
      logger.error("secure-storage", `secureInit failed: ${err instanceof Error ? err.message : String(err)}`)
    }).catch(() => {
      console.error("[secure-storage] secureInit failed:", err)
    })
    wrappingKey = null
    return false
  }
}

/** Check if secure storage has been initialized */
export function secureIsInitialized(): boolean {
  return wrappingKey !== null
}

/** Clear the in-memory wrapping key (call on logout) */
export function secureClearKey(): void {
  wrappingKey = null
}

async function getWrappingKey(): Promise<CryptoKey | null> {
  if (!wrappingKey) {
    return null
  }
  return wrappingKey
}

async function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function secureSet(key: string, value: string): Promise<void> {
  const wk = await getWrappingKey()
  if (!wk) throw new Error("Secure storage not initialized. Call secureInit() first.")

  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoded = new TextEncoder().encode(value)
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wk, encoded)

  const payload = btoa(String.fromCharCode(...iv, ...new Uint8Array(encrypted)))

  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).put(payload, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function secureGet(key: string): Promise<string | null> {
  const wk = await getWrappingKey()
  if (!wk) return null

  const db = await openDB()
  const payload = await new Promise<string | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly")
    const req = tx.objectStore(STORE_NAME).get(key)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(tx.error)
  })

  if (!payload) return null

  const data = Uint8Array.from(atob(payload), c => c.charCodeAt(0))
  const iv = data.slice(0, 12)
  const ciphertext = data.slice(12)

  try {
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, wk, ciphertext)
    return new TextDecoder().decode(decrypted)
  } catch {
    return null
  }
}

export async function secureDelete(key: string): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function secureClearAll(): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).clear()
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}
