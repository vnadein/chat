/**
 * PIN-based authentication wrapper.
 * Wraps the secretKey with AES-GCM using a PBKDF2-derived key from the PIN.
 * This allows users to log in with a 6-digit PIN instead of the full secret key,
 * but only on devices where they've previously logged in.
 *
 * SECURITY FIX: PIN hint no longer leaks any part of the secretKey.
 * Instead, it stores a short hash-based identifier for key identification.
 */

const PIN_SALT_KEY = "cipher_pin_salt"
const PIN_WRAPPED_KEY = "cipher_pin_wrapped_key"
const PIN_HINT_KEY = "cipher_pin_hint"

/**
 * Generate a random 16-byte salt for PBKDF2.
 */
export function generateSalt(): string {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...salt))
}

/**
 * Derive a CryptoKey from a PIN using PBKDF2.
 */
async function deriveKeyFromPin(pin: string, saltBase64: string): Promise<CryptoKey> {
  const salt = Uint8Array.from(atob(saltBase64), (c) => c.charCodeAt(0))
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveKey"]
  )
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: 200_000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  )
}

/**
 * Create a short identifier from secretKey using SHA-256.
 * Returns first 8 hex chars of the hash — enough for identification,
 * but doesn't leak any part of the actual key.
 */
async function createKeyIdentifier(secretKey: string): Promise<string> {
  const data = new TextEncoder().encode(secretKey)
  const hash = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(hash))
    .slice(0, 4)
    .map(b => b.toString(16).padStart(2, "0"))
    .join("")
}

/**
 * Wrap (encrypt) the secretKey with a PIN-derived key.
 * Returns the wrapped key as base64.
 */
export async function wrapSecretKey(secretKey: string, pin: string): Promise<{ wrappedKey: string; salt: string; hint: string }> {
  const salt = generateSalt()
  const derivedKey = await deriveKeyFromPin(pin, salt)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoded = new TextEncoder().encode(secretKey)
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    derivedKey,
    encoded
  )
  // Prepend IV to ciphertext
  const combined = new Uint8Array(iv.length + encrypted.byteLength)
  combined.set(iv, 0)
  combined.set(new Uint8Array(encrypted), iv.length)
  const wrappedKey = btoa(String.fromCharCode(...combined))
  // Store hash-based identifier instead of raw key prefix
  const hint = await createKeyIdentifier(secretKey)
  return { wrappedKey, salt, hint }
}

/**
 * Unwrap (decrypt) the secretKey using a PIN.
 * Returns the original secretKey or throws on wrong PIN.
 */
export async function unwrapSecretKey(wrappedKeyBase64: string, saltBase64: string, pin: string): Promise<string> {
  const derivedKey = await deriveKeyFromPin(pin, saltBase64)
  const combined = Uint8Array.from(atob(wrappedKeyBase64), (c) => c.charCodeAt(0))
  const iv = combined.slice(0, 12)
  const ciphertext = combined.slice(12)
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    derivedKey,
    ciphertext
  )
  return new TextDecoder().decode(decrypted)
}

/**
 * Store PIN auth data in localStorage.
 */
export function storePinAuth(wrappedKey: string, salt: string, hint: string): void {
  localStorage.setItem(PIN_WRAPPED_KEY, wrappedKey)
  localStorage.setItem(PIN_SALT_KEY, salt)
  localStorage.setItem(PIN_HINT_KEY, hint)
}

/**
 * Check if PIN auth data exists for this device.
 */
export function hasPinAuth(): boolean {
  return !!(
    localStorage.getItem(PIN_WRAPPED_KEY) &&
    localStorage.getItem(PIN_SALT_KEY)
  )
}

/**
 * Get the PIN hint (short hash identifier of the key).
 */
export function getPinHint(): string | null {
  return localStorage.getItem(PIN_HINT_KEY)
}

/**
 * Get stored wrapped key and salt.
 */
export function getPinAuthData(): { wrappedKey: string; salt: string } | null {
  const wrappedKey = localStorage.getItem(PIN_WRAPPED_KEY)
  const salt = localStorage.getItem(PIN_SALT_KEY)
  if (!wrappedKey || !salt) return null
  return { wrappedKey, salt }
}

/**
 * Clear all PIN auth data from localStorage.
 */
export function clearPinAuth(): void {
  localStorage.removeItem(PIN_WRAPPED_KEY)
  localStorage.removeItem(PIN_SALT_KEY)
  localStorage.removeItem(PIN_HINT_KEY)
}
