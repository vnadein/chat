/**
 * Persistent identity system for Cipher messenger.
 *
 * Identity components:
 *   - @username   — chosen by user, e.g. "@alice"
 *   - peerId      — deterministic SHA-256(@username), hex string, permanent
 *   - secretKey   — 24-char base58 random string shown once at registration
 *                   acts as the password to encrypt/unlock the ECDH key pair
 *   - keyPair     — ECDH P-256 key pair, private key AES-KW-wrapped with
 *                   a key derived from secretKey via PBKDF2
 *
 * Storage (localStorage):
 *   jimmix:identity  — { username, peerId, wrappedPrivateKey, publicKeyRaw, salt }
 *
 * Cross-device login:
 *   User enters @username + secretKey → derives same wrapping key → unwraps private key.
 *   peerId is always re-derived from @username so it never changes.
 */

import { generateKeyPair, generateSigningKeyPair, type KeyPair, type SigningKeyPair } from "./crypto"
import { split, combine, shareToBase64, shareFromBase64, type Share } from "./shamir"
import { logger } from "./logger"

// Re-export for external use
export { split, combine, shareToBase64, shareFromBase64, type Share }

export interface IdentityRecord {
  username: string          // e.g. "alice" (without @)
  peerId: string            // hex SHA-256 of "@alice", first 16 chars
  publicKeyRaw: string      // base64 SPKI — ECDH public key for key exchange
  signingPublicKeyRaw: string // base64 SPKI — ECDSA public key for signatures
  wrappedPrivateKey: string // base64, ECDH private key wrapped with AES-GCM
  wrappedSigningKey: string // base64, ECDSA private key wrapped with AES-GCM
  salt: string              // base64, 16-byte PBKDF2 salt
  avatar?: string           // base64 data URL of profile picture
  displayName?: string      // optional display name shown to contacts
  bio?: string              // optional bio, max 200 chars
}

const STORAGE_KEY = "jimmix:identity"

// ── Derive peerId from username ──────────────────────────────────────────────

/**
 * Deterministically derive a peerId from @username.
 * Result is hex-encoded first 16 bytes of SHA-256("@username").
 */
export async function derivepeerId(username: string): Promise<string> {
  const normalized = `@${username.toLowerCase().replace(/^@+/, "")}`
  const encoded = new TextEncoder().encode(normalized)
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoded)
  return Array.from(new Uint8Array(hashBuffer))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

// ── Secret key generation ────────────────────────────────────────────────────

const BASE58_CHARS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

/** Generate a cryptographically random 24-char base58 secret key */
export function generateSecretKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  let result = ""
  for (const byte of bytes) {
    result += BASE58_CHARS[byte % BASE58_CHARS.length]
  }
  // Format as XXXX-XXXX-XXXX-XXXX-XXXX-XXXX for readability
  return result.match(/.{1,4}/g)!.join("-")
}

// ── Key wrapping with password ───────────────────────────────────────────────

/**
 * Derives an AES-GCM-256 key from the user's secret key + salt via PBKDF2.
 * We use AES-GCM (not AES-KW) because AES-KW only accepts inputs that are
 * multiples of 8 bytes AND at least 16 bytes — PKCS8-exported ECDH P-256
 * private keys are 138 bytes (not a multiple of 8), causing the KW error.
 */
async function deriveEncryptionKey(secretKey: string, salt: Uint8Array): Promise<CryptoKey> {
  const raw = new TextEncoder().encode(secretKey.replace(/-/g, ""))
  logger.debug("identity", `deriveEncryptionKey: raw key length=${raw.length}, salt length=${salt.length}`)
  const base = await crypto.subtle.importKey("raw", raw, "PBKDF2", false, ["deriveKey"])
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 200_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  )
}

/**
 * Export ECDH private key as PKCS8, then AES-GCM encrypt it with the derived key.
 * Returns base64( iv[12] + ciphertext ).
 */
async function wrapPrivateKey(privateKey: CryptoKey, secretKey: string, salt: Uint8Array): Promise<string> {
  logger.info("identity", "wrapPrivateKey: starting...")
  const encKey = await deriveEncryptionKey(secretKey, salt)
  logger.info("identity", "wrapPrivateKey: derived encryption key")
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", privateKey)
  logger.info("identity", `wrapPrivateKey: exported PKCS8 key, length=${pkcs8.byteLength}`)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, encKey, pkcs8)
  logger.info("identity", `wrapPrivateKey: encrypted, ciphertext length=${ciphertext.byteLength}`)
  const out = new Uint8Array(12 + ciphertext.byteLength)
  out.set(iv, 0)
  out.set(new Uint8Array(ciphertext), 12)
  return btoa(String.fromCharCode(...out))
}

/**
 * Reverse: AES-GCM decrypt the blob, then re-import the raw PKCS8 bytes as an ECDH key.
 */
async function unwrapPrivateKey(
  wrappedBase64: string,
  secretKey: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  logger.info("identity", "unwrapPrivateKey: starting...")
  const encKey = await deriveEncryptionKey(secretKey, salt)
  logger.info("identity", "unwrapPrivateKey: derived encryption key")
  const data = Uint8Array.from(atob(wrappedBase64), (c) => c.charCodeAt(0))
  const iv = data.slice(0, 12)
  const ciphertext = data.slice(12)
  logger.info("identity", `unwrapPrivateKey: data length=${data.length}, iv length=${iv.length}, ciphertext length=${ciphertext.byteLength || ciphertext.length}`)
  const pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, encKey, ciphertext)
  logger.info("identity", `unwrapPrivateKey: decrypted PKCS8, length=${pkcs8.byteLength}`)
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey", "deriveBits"]
  )
  logger.info("identity", "unwrapPrivateKey: successfully imported ECDH key")
  return key
}

/**
 * Check if an imported ECDH private key can be exported as JWK.
 * Keys created with the old (buggy) generateKeyPair that included
 * "sign"/"verify" usages may fail JWK export despite extractable=true
 * because the browser stores internal algorithm metadata that conflicts
 * with the ECDH usage restrictions.
 *
 * Returns true if the key is healthy and can be used for deriveKey.
 */
async function isEcdhKeyHealthy(privateKey: CryptoKey): Promise<boolean> {
  try {
    // Test 1: Can we export as JWK? (validates extractable + internal consistency)
    const jwk = await crypto.subtle.exportKey("jwk", privateKey)
    if (!jwk.d) return false // Should have private key component

    // Test 2: Can we re-import the JWK as a fresh ECDH key?
    const freshKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveKey", "deriveBits"]
    )

    // If we got this far, the key is healthy.
    return freshKey.extractable === true
  } catch (err) {
    logger.info("identity", `isEcdhKeyHealthy: key is unhealthy: ${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}

/**
 * Migrate a buggy ECDH key pair to a new, healthy one.
 * Generates a new ECDH key pair, wraps the private key with the same
 * secretKey + salt, and updates the record with the new public key.
 */
async function migrateEcdhKeyPair(
  record: IdentityRecord,
  secretKey: string,
  salt: Uint8Array
): Promise<{ record: IdentityRecord; keyPair: KeyPair }> {
  logger.info("identity", "migrateEcdhKeyPair: generating new ECDH key pair...")
  const newKeyPair = await generateKeyPair()
  logger.info("identity", `migrateEcdhKeyPair: new key generated, publicKeyRaw length=${newKeyPair.publicKeyRaw.length}, first 20 chars=${newKeyPair.publicKeyRaw.slice(0, 20)}`)

  // Wrap the new private key with the same secretKey + salt
  const newWrappedPrivateKey = await wrapPrivateKey(newKeyPair.privateKey, secretKey, salt)
  logger.info("identity", `migrateEcdhKeyPair: new private key wrapped, wrapped length=${newWrappedPrivateKey.length}`)

  // Update the record
  record.publicKeyRaw = newKeyPair.publicKeyRaw
  record.wrappedPrivateKey = newWrappedPrivateKey
  logger.info("identity", `migrateEcdhKeyPair: record updated, record.publicKeyRaw length=${record.publicKeyRaw.length}`)
  
  // Verify the new key is actually importable
  try {
    const { importPublicKey } = await import("./crypto")
    const testKey = await importPublicKey(record.publicKeyRaw)
    logger.info("identity", `migrateEcdhKeyPair: verification import succeeded, testKey extractable=${testKey.extractable}`)
  } catch (verifyErr) {
    logger.error("identity", `migrateEcdhKeyPair: verification import FAILED: ${verifyErr instanceof Error ? verifyErr.message : String(verifyErr)}`)
  }

  return { record, keyPair: newKeyPair }
}

// ── Register ─────────────────────────────────────────────────────────────────

/**
 * Create a new identity. Generates both ECDH (key exchange) and ECDSA (signing)
 * key pairs, wraps both with secretKey. Persists to localStorage.
 */
export async function registerIdentity(
  username: string,
  secretKey: string
): Promise<{ record: IdentityRecord; keyPair: KeyPair; signingKeyPair: SigningKeyPair }> {
  const clean = username.toLowerCase().replace(/^@+/, "").replace(/[^a-z0-9_]/g, "")
  if (!clean) throw new Error("Invalid username")

  const peerId = await derivepeerId(clean)
  const keyPair = await generateKeyPair()
  const signingKeyPair = await generateSigningKeyPair()

  const salt = crypto.getRandomValues(new Uint8Array(16))
  const saltBase64 = btoa(String.fromCharCode(...salt))
  const wrappedPrivateKey = await wrapPrivateKey(keyPair.privateKey, secretKey, salt)
  const wrappedSigningKey = await wrapPrivateKey(signingKeyPair.privateKey, secretKey, salt)

  const record: IdentityRecord = {
    username: clean,
    peerId,
    publicKeyRaw: keyPair.publicKeyRaw,
    signingPublicKeyRaw: signingKeyPair.publicKeyRaw,
    wrappedPrivateKey,
    wrappedSigningKey,
    salt: saltBase64,
  }

  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
  }

  return { record, keyPair, signingKeyPair }
}

// ── Login ─────────────────────────────────────────────────────────────────────

/**
 * Log in with @username + secretKey.
 * Unwraps both ECDH and ECDSA private keys from stored record.
 * Throws if secretKey is wrong (AES-GCM decrypt will fail).
 */
export async function loginIdentity(
  username: string,
  secretKey: string
): Promise<{ record: IdentityRecord; keyPair: KeyPair; signingKeyPair: SigningKeyPair }> {
  const clean = username.toLowerCase().replace(/^@+/, "").replace(/[^a-z0-9_]/g, "")
  if (!clean) throw new Error("Invalid username")

  const peerId = await derivepeerId(clean)
  const stored = loadStoredIdentity()

  let record: IdentityRecord
  if (stored && stored.username === clean) {
    record = stored
  } else {
    throw new Error("No identity found for this username on this device. Register first or import your identity.")
  }

  if (record.peerId !== peerId) {
    throw new Error("Username does not match stored identity.")
  }

  const salt = Uint8Array.from(atob(record.salt), (c) => c.charCodeAt(0))
  let privateKey: CryptoKey
  let signingPrivateKey: CryptoKey

  // Step 1: Unwrap ECDH private key — this validates the secretKey
  try {
    logger.info("identity", "loginIdentity: Step 1 - unwrapping ECDH private key...")
    privateKey = await unwrapPrivateKey(record.wrappedPrivateKey, secretKey, salt)
    logger.info("identity", "loginIdentity: Step 1 - ECDH key unwrapped successfully")
  } catch (err) {
    logger.error("identity", `loginIdentity: unwrap ECDH key failed: ${err instanceof Error ? err.message : String(err)}`)
    throw new Error("Wrong secret key. Please try again.")
  }

  // Step 2: Unwrap or migrate ECDSA signing key (same logic as before)
  try {
    if (record.wrappedSigningKey) {
      logger.info("identity", "loginIdentity: Step 2 - unwrapping ECDSA signing key...")
      signingPrivateKey = await unwrapPrivateKey(record.wrappedSigningKey, secretKey, salt)
      logger.info("identity", "loginIdentity: Step 2 - ECDSA key unwrapped successfully")
    } else {
      throw new Error("No wrapped signing key — migration needed")
    }
  } catch (err) {
    // Migration: regenerate signing key and re-wrap it
    logger.info("identity", `loginIdentity: Step 2 - ECDSA signing key migration needed: ${err instanceof Error ? err.message : String(err)}`)
    const newSigning = await generateSigningKeyPair()
    signingPrivateKey = newSigning.privateKey
    record.signingPublicKeyRaw = newSigning.publicKeyRaw
    record.wrappedSigningKey = await wrapPrivateKey(signingPrivateKey, secretKey, salt)
    // Save migrated record
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
    }
    logger.info("identity", "loginIdentity: Step 2 - ECDSA key migrated and saved")
  }

  // Derive public keys directly from the unwrapped private keys (guaranteed to match)
  logger.info("identity", "loginIdentity: deriving ECDH public key from unwrapped private key...")
  const privateKeyJwk = await crypto.subtle.exportKey("jwk", privateKey)
  delete (privateKeyJwk as Record<string, unknown>).d
  const { d: _, ...publicJwk } = privateKeyJwk
  const publicKey = await crypto.subtle.importKey(
    "jwk",
    publicJwk as JsonWebKey,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"]
  )
  // Also update stored publicKeyRaw to the correct value
  const exportedSpki = await crypto.subtle.exportKey("spki", publicKey)
  record.publicKeyRaw = btoa(String.fromCharCode(...new Uint8Array(exportedSpki)))
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
  }
  logger.info("identity", "loginIdentity: ECDH public key derived and record updated successfully")

  // Import signing public key — may fail if stale data from pre-fix registration.
  // If import fails, derive the public key from the already-unwrapped private key
  // by exporting as JWK and re-importing as ECDSA public key.
  let signingPublicKey: CryptoKey
  try {
    const { importSigningPublicKey } = await import("./crypto")
    logger.info("identity", `loginIdentity: importing ECDSA signing public key (signingPublicKeyRaw length=${record.signingPublicKeyRaw?.length || 0})...`)
    signingPublicKey = await importSigningPublicKey(record.signingPublicKeyRaw)
    logger.info("identity", "loginIdentity: ECDSA signing public key imported successfully")
  } catch (importErr) {
    // signingPublicKeyRaw is stale/corrupted — derive public key from the
    // already-unwrapped signingPrivateKey via JWK export.
    logger.info("identity", `loginIdentity: signing public key import failed, deriving from private key: ${importErr instanceof Error ? importErr.message : String(importErr)}`)
    try {
      const jwk = await crypto.subtle.exportKey("jwk", signingPrivateKey)
      // Remove private key fields to make it a public key only JWK
      delete (jwk as Record<string, unknown>).d
      const { d: _, ...publicJwk } = jwk
      signingPublicKey = await crypto.subtle.importKey(
        "jwk",
        publicJwk as JsonWebKey,
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["verify"]
      )
      // Update stored record with the correct public key
      const exported = await crypto.subtle.exportKey("spki", signingPublicKey)
      record.signingPublicKeyRaw = btoa(String.fromCharCode(...new Uint8Array(exported)))
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
      }
      logger.info("identity", "loginIdentity: derived signing public key from private key, updated record")
    } catch (deriveErr) {
      logger.error("identity", "loginIdentity: failed to derive signing public key from private key", deriveErr)
      throw new Error("Failed to derive signing public key. Please re-register your account.")
    }
  }
  const keyPair: KeyPair = { publicKey, privateKey, publicKeyRaw: record.publicKeyRaw }
  const signingKeyPair: SigningKeyPair = { publicKey: signingPublicKey, privateKey: signingPrivateKey, publicKeyRaw: record.signingPublicKeyRaw }

  // Persist (update) on this device
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
  }

  return { record, keyPair, signingKeyPair }
}

// ── Cross-device: export / import identity bundle ─���──────────────────────────

/**
 * Export identity as a JSON bundle for import on another device.
 * The private key is ALREADY wrapped by the user's secretKey,
 * so this bundle is safe to transfer — as long as the secretKey stays secret.
 */
export function exportIdentityBundle(record: IdentityRecord): string {
  return btoa(JSON.stringify(record))
}

/**
 * Import an identity bundle from another device.
 * Verifies with secretKey and saves locally.
 */
export async function importIdentityBundle(
  bundle: string,
  secretKey: string
): Promise<{ record: IdentityRecord; keyPair: KeyPair; signingKeyPair: SigningKeyPair }> {
  let record: IdentityRecord
  try {
    record = JSON.parse(atob(bundle)) as IdentityRecord
  } catch {
    throw new Error("Invalid identity bundle.")
  }

  const salt = Uint8Array.from(atob(record.salt), (c) => c.charCodeAt(0))
  let privateKey: CryptoKey
  let signingPrivateKey: CryptoKey
  try {
    privateKey = await unwrapPrivateKey(record.wrappedPrivateKey, secretKey, salt)
  } catch {
    throw new Error("Wrong secret key for this identity bundle.")
  }

  // Check if the ECDH key needs migration (from buggy old generateKeyPair)
  const keyHealthy = await isEcdhKeyHealthy(privateKey)
  if (!keyHealthy) {
    const migrated = await migrateEcdhKeyPair(record, secretKey, salt)
    record = migrated.record
    privateKey = migrated.keyPair.privateKey
  }

  try {
    if (record.wrappedSigningKey) {
      signingPrivateKey = await unwrapPrivateKey(record.wrappedSigningKey, secretKey, salt)
    } else {
      // Migration: bundle without signing key — generate new one
      const newSigning = await generateSigningKeyPair()
      signingPrivateKey = newSigning.privateKey
      record.signingPublicKeyRaw = newSigning.publicKeyRaw
      record.wrappedSigningKey = await wrapPrivateKey(signingPrivateKey, secretKey, salt)
    }
  } catch {
    throw new Error("Wrong secret key for signing bundle.")
  }

  // Derive public keys directly from the unwrapped private keys (guaranteed to match)
  const privateKeyJwk = await crypto.subtle.exportKey("jwk", privateKey)
  delete (privateKeyJwk as Record<string, unknown>).d
  const { d: _, ...publicJwk } = privateKeyJwk
  const publicKey = await crypto.subtle.importKey(
    "jwk",
    publicJwk as JsonWebKey,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"]
  )

  let signingPublicKey: CryptoKey
  try {
    const { importSigningPublicKey } = await import("./crypto")
    signingPublicKey = await importSigningPublicKey(record.signingPublicKeyRaw)
  } catch {
    // Derive signing public key from the already-unwrapped private key
    const jwk = await crypto.subtle.exportKey("jwk", signingPrivateKey)
    delete (jwk as Record<string, unknown>).d
    const { d: _, ...publicJwk2 } = jwk
    signingPublicKey = await crypto.subtle.importKey(
      "jwk",
      publicJwk2 as JsonWebKey,
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["verify"]
    )
    // Update stored record
    const exported = await crypto.subtle.exportKey("spki", signingPublicKey)
    record.signingPublicKeyRaw = btoa(String.fromCharCode(...new Uint8Array(exported)))
  }

  const keyPair: KeyPair = { publicKey, privateKey, publicKeyRaw: record.publicKeyRaw }
  const signingKeyPair: SigningKeyPair = { publicKey: signingPublicKey, privateKey: signingPrivateKey, publicKeyRaw: record.signingPublicKeyRaw }

  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
  }

  return { record, keyPair, signingKeyPair }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function loadStoredIdentity(): IdentityRecord | null {
  if (typeof localStorage === "undefined") return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as IdentityRecord
  } catch {
    return null
  }
}

export function saveProfileUpdate(updates: { avatar?: string | null; displayName?: string | null; bio?: string | null }): void {
  if (typeof localStorage !== "undefined") {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    try {
      const record = JSON.parse(raw) as IdentityRecord
      if (updates.avatar !== undefined) {
        if (updates.avatar === null) {
          delete record.avatar
        } else {
          record.avatar = updates.avatar
        }
      }
      if (updates.displayName !== undefined) {
        if (updates.displayName === null) {
          delete record.displayName
        } else {
          record.displayName = updates.displayName
        }
      }
      if (updates.bio !== undefined) {
        if (updates.bio === null || updates.bio === "") {
          delete record.bio
        } else {
          record.bio = updates.bio.slice(0, 200)
        }
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
    } catch (err) {
      import("./logger").then(({ logger }) => {
        logger.error("identity", "saveProfileUpdate failed to parse stored identity", err)
      })
    }
  }
}

export function clearStoredIdentity(): void {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(STORAGE_KEY)
  }
}

export function formatUsername(username: string): string {
  return `@${username.toLowerCase().replace(/^@+/, "")}`
}

// ── Social Recovery via Shamir's Secret Sharing ──────────────────────────────

export interface TrustedContact {
  peerId: string
  alias: string
  shareIndex: number  // 1-255, identifies which share this contact holds
}

export interface RecoveryBundle {
  peerId: string
  username: string
  shares: string[]  // base64-encoded shares to distribute
  threshold: number  // k: minimum shares needed
  total: number      // n: total shares created
}

/**
 * Split the secretKey into n shares, k of which are needed to reconstruct
 * 
 * @param secretKey - The user's secret key (with dashes)
 * @param k - Threshold: minimum shares needed for recovery (e.g., 2)
 * @param n - Total shares to generate (e.g., 3-5 for friends)
 * @returns Recovery bundle with shares to distribute
 */
export function createRecoveryShares(
  secretKey: string,
  k: number,
  n: number
): RecoveryBundle {
  // Convert secret key to bytes
  const secretBytes = new TextEncoder().encode(secretKey.replace(/-/g, ""))
  
  // Split into shares
  const shares = split(secretBytes, k, n)
  
  // Convert shares to base64 for transmission
  const shareStrings = shares.map(s => shareToBase64(s))
  
  return {
    peerId: "",  // Will be filled by caller
    username: "",  // Will be filled by caller
    shares: shareStrings,
    threshold: k,
    total: n,
  }
}

/**
 * Reconstruct the secret key from k or more shares
 * 
 * @param shareStrings - Array of base64-encoded shares
 * @returns The reconstructed secret key (formatted with dashes)
 */
export function reconstructSecretKey(shareStrings: string[]): string {
  if (shareStrings.length < 2) {
    throw new Error("At least 2 shares are required for recovery")
  }
  
  // Parse shares from base64
  const shares: Share[] = shareStrings.map(s => shareFromBase64(s))
  
  // Combine shares to get secret bytes
  const secretBytes = combine(shares)
  
  // Convert bytes back to string
  const secretKey = new TextDecoder().decode(secretBytes)
  
  // Format as XXXX-XXXX-XXXX-XXXX-XXXX-XXXX
  return secretKey.match(/.{1,4}/g)!.join("-")
}

/**
 * Store recovery data in IndexedDB for later use
 */
export async function saveRecoveryData(bundle: RecoveryBundle): Promise<void> {
  return saveRecoveryDataToIndexedDB(bundle)
}

/**
 * Load recovery data from IndexedDB
 */
export async function loadRecoveryData(peerId: string): Promise<RecoveryBundle | null> {
  return loadRecoveryDataFromIndexedDB(peerId)
}

/**
 * Clear recovery data (after successful recovery or user request)
 */
export async function clearRecoveryData(peerId: string): Promise<void> {
  return clearRecoveryDataFromIndexedDB(peerId)
}

// IndexedDB helpers for recovery data
function getRecoveryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("jimmix-recovery", 2)
    
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
    
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result
      if (!db.objectStoreNames.contains("recovery")) {
        db.createObjectStore("recovery", { keyPath: "peerId" })
      }
      if (!db.objectStoreNames.contains("shares")) {
        const shareStore = db.createObjectStore("shares", { keyPath: ["ownerPeerId", "shareIndex"] })
        shareStore.createIndex("ownerPeerId", "ownerPeerId", { unique: false })
      }
    }
  })
}

/**
 * Store a single share for a contact (on contact's device)
 */
export async function storeShareForContact(
  ownerPeerId: string,
  shareIndex: number,
  shareBase64: string
): Promise<void> {
  const db = await getRecoveryDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("shares", "readwrite")
    const store = tx.objectStore("shares")
    store.put({
      ownerPeerId,
      shareIndex,
      shareBase64,
      storedAt: Date.now(),
    })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/**
 * Get all stored shares for a specific owner
 */
export async function getStoredSharesForOwner(ownerPeerId: string): Promise<Array<{
  ownerPeerId: string
  shareIndex: number
  shareBase64: string
  storedAt: number
}>> {
  const db = await getRecoveryDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("shares", "readonly")
    const store = tx.objectStore("shares")
    const index = store.index("ownerPeerId")
    const request = index.getAll(ownerPeerId)
    request.onsuccess = () => resolve(request.result as Array<{
      ownerPeerId: string
      shareIndex: number
      shareBase64: string
      storedAt: number
    }>)
    request.onerror = () => reject(request.error)
  })
}

/**
 * Get all stored shares (for any owner)
 */
export async function getAllStoredShares(): Promise<Array<{
  ownerPeerId: string
  shareIndex: number
  shareBase64: string
  storedAt: number
}>> {
  const db = await getRecoveryDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("shares", "readonly")
    const store = tx.objectStore("shares")
    const request = store.getAll()
    request.onsuccess = () => resolve(request.result as Array<{
      ownerPeerId: string
      shareIndex: number
      shareBase64: string
      storedAt: number
    }>)
    request.onerror = () => reject(request.error)
  })
}

/**
 * Delete a stored share
 */
export async function deleteStoredShare(ownerPeerId: string, shareIndex: number): Promise<void> {
  const db = await getRecoveryDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("shares", "readwrite")
    const store = tx.objectStore("shares")
    store.delete([ownerPeerId, shareIndex])
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/**
 * Clear all stored shares for an owner
 */
export async function clearAllSharesForOwner(ownerPeerId: string): Promise<void> {
  const shares = await getStoredSharesForOwner(ownerPeerId)
  const db = await getRecoveryDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("shares", "readwrite")
    const store = tx.objectStore("shares")
    for (const share of shares) {
      store.delete([ownerPeerId, share.shareIndex])
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/**
 * Save recovery data to IndexedDB
 */
export async function saveRecoveryDataToIndexedDB(bundle: RecoveryBundle): Promise<void> {
  const db = await getRecoveryDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("recovery", "readwrite")
    const store = tx.objectStore("recovery")
    store.put(bundle)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/**
 * Load recovery data from IndexedDB
 */
export async function loadRecoveryDataFromIndexedDB(peerId: string): Promise<RecoveryBundle | null> {
  const db = await getRecoveryDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("recovery", "readonly")
    const store = tx.objectStore("recovery")
    const request = store.get(peerId)
    request.onsuccess = () => resolve(request.result as RecoveryBundle | null)
    request.onerror = () => reject(request.error)
  })
}

/**
 * Clear recovery data from IndexedDB
 */
export async function clearRecoveryDataFromIndexedDB(peerId: string): Promise<void> {
  const db = await getRecoveryDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("recovery", "readwrite")
    const store = tx.objectStore("recovery")
    store.delete(peerId)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}
