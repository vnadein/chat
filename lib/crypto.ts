/**
 * End-to-end encryption utilities using Web Crypto API
 * Each user generates an ECDH key pair for key exchange,
 * then derives a shared AES-GCM key for symmetric encryption.
 */

export interface KeyPair {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
  publicKeyRaw: string; // base64 exported SPKI
}

export interface SigningKeyPair {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
  publicKeyRaw: string; // base64 exported SPKI
}

/** Generate a new ECDH key pair for key exchange (P-256).
 *  Used ONLY for deriveKey/deriveBits — NOT for signing. */
export async function generateKeyPair(): Promise<KeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey", "deriveBits"]
  );
  const exported = await crypto.subtle.exportKey("spki", pair.publicKey);
  const publicKeyRaw = btoa(String.fromCharCode(...new Uint8Array(exported)));
  return { publicKey: pair.publicKey, privateKey: pair.privateKey, publicKeyRaw };
}

/** Generate a new ECDSA key pair for digital signatures (P-256).
 *  Used ONLY for sign/verify — NOT for key exchange. */
export async function generateSigningKeyPair(): Promise<SigningKeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const exported = await crypto.subtle.exportKey("spki", pair.publicKey);
  const publicKeyRaw = btoa(String.fromCharCode(...new Uint8Array(exported)));
  return { publicKey: pair.publicKey, privateKey: pair.privateKey, publicKeyRaw };
}

/** Import a peer's ECDH public key from base64 SPKI.
 *  Used ONLY for key exchange (deriveKey). */
export async function importPublicKey(base64: string): Promise<CryptoKey> {
  const binary = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey(
    "spki",
    binary,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveKey"]
  );
}

/** Import a peer's ECDSA public key from base64 SPKI.
 *  Used ONLY for signature verification. */
export async function importSigningPublicKey(base64: string): Promise<CryptoKey> {
  const binary = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey(
    "spki",
    binary,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"]
  );
}

/** Derive a shared AES-GCM key from own private key + peer public key */
export async function deriveSharedKey(
  privateKey: CryptoKey,
  peerPublicKey: CryptoKey
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: peerPublicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** Encrypt a string with AES-GCM, returns base64(iv + ciphertext) */
export async function encryptMessage(key: CryptoKey, plaintext: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );
  const combined = new Uint8Array(iv.byteLength + ciphertext.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ciphertext), iv.byteLength);
  return btoa(String.fromCharCode(...combined));
}

/** Decrypt a base64(iv + ciphertext) with AES-GCM */
export async function decryptMessage(key: CryptoKey, encoded: string): Promise<string> {
  const combined = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ciphertext
  );
  return new TextDecoder().decode(plainBuffer);
}

/** Encrypt binary data (for file sharing) */
export async function encryptBinary(key: CryptoKey, data: ArrayBuffer): Promise<ArrayBuffer> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  const combined = new Uint8Array(iv.byteLength + ciphertext.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ciphertext), iv.byteLength);
  return combined.buffer;
}

/** Decrypt binary data */
export async function decryptBinary(key: CryptoKey, data: ArrayBuffer): Promise<ArrayBuffer> {
  const combined = new Uint8Array(data);
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
}

// ── Group encryption ──────────────────────────────────────────────────────────

/** Generate a random AES-GCM-256 key for group encryption */
export async function generateGroupKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
}

/** Export group key to base64 for storage/transfer */
export async function exportGroupKey(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  return btoa(String.fromCharCode(...new Uint8Array(raw)));
}

/** Import group key from base64 */
export async function importGroupKey(base64: string): Promise<CryptoKey> {
  const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey(
    "raw",
    raw,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
}

/** Encrypt group key with pairwise shared key for a specific member */
export async function encryptGroupKeyForMember(
  groupKey: CryptoKey,
  pairwiseKey: CryptoKey
): Promise<string> {
  const exported = await crypto.subtle.exportKey("raw", groupKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    pairwiseKey,
    exported
  );
  const combined = new Uint8Array(12 + ciphertext.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ciphertext), 12);
  return btoa(String.fromCharCode(...combined));
}

/** Decrypt group key that was encrypted with pairwise shared key */
export async function decryptGroupKeyForMember(
  encryptedBase64: string,
  pairwiseKey: CryptoKey
): Promise<CryptoKey> {
  const combined = Uint8Array.from(atob(encryptedBase64), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);
  const rawKey = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    pairwiseKey,
    ciphertext
  );
  return crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
}

/** Generate a unique message ID */
export function generateId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

/** Export public key as raw base64 string */
export async function exportPublicKeyRaw(publicKey: CryptoKey): Promise<string> {
  const exported = await crypto.subtle.exportKey("spki", publicKey);
  return btoa(String.fromCharCode(...new Uint8Array(exported)));
}

// ── ECDSA Digital Signatures (P-256 / SHA-256) ───────────────────────────────

/**
 * Sign a message (string) with the ECDH/ECDSA private key.
 * The data is hashed with SHA-256 before signing to prevent length-extension attacks.
 * Returns base64-encoded DER signature.
 */
export async function signMessage(privateKey: CryptoKey, message: string): Promise<string> {
  const data = new TextEncoder().encode(message);
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    data
  );
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

/**
 * Verify an ECDSA signature using the signer's public key.
 * @param publicKey - The signer's public key (imported via importPublicKey)
 * @param message - The original message that was signed
 * @param signatureBase64 - The base64-encoded signature to verify
 * @returns true if the signature is valid
 */
export async function verifyMessage(
  publicKey: CryptoKey,
  message: string,
  signatureBase64: string
): Promise<boolean> {
  try {
    const data = new TextEncoder().encode(message);
    const signature = Uint8Array.from(atob(signatureBase64), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      signature,
      data
    );
  } catch {
    return false;
  }
}
