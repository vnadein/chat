/**
 * Shamir's Secret Sharing implementation over GF(2^8)
 * Based on the original algorithm by Adi Shamir (1979)
 * 
 * This implementation uses finite field arithmetic for perfect security.
 */

// Primitive polynomial for GF(2^8): x^8 + x^4 + x^3 + x + 1 (0x11B)
const PRIMITIVE_POLYNOMIAL = 0x11B

// Pre-computed log/exp tables for GF(2^8)
const EXP_TABLE = new Uint8Array(512)
const LOG_TABLE = new Uint8Array(256)

// Initialize tables
function initTables() {
  let x = 1
  for (let i = 0; i < 255; i++) {
    EXP_TABLE[i] = x
    EXP_TABLE[i + 255] = x
    LOG_TABLE[x] = i
    x = x << 1
    if (x & 0x100) {
      x ^= PRIMITIVE_POLYNOMIAL
    }
  }
}

initTables()

// Multiply in GF(2^8)
function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return EXP_TABLE[(LOG_TABLE[a] + LOG_TABLE[b]) % 255]
}

// Divide in GF(2^8)
function gfDiv(a: number, b: number): number {
  if (b === 0) throw new Error('Division by zero')
  if (a === 0) return 0
  return EXP_TABLE[(LOG_TABLE[a] - LOG_TABLE[b] + 255) % 255]
}

// Add/Subtract in GF(2^8) - both are XOR
const gfAdd = (a: number, b: number): number => a ^ b

// Evaluate polynomial at x
function evalPolynomial(coeffs: Uint8Array, x: number): number {
  let result = 0
  for (let i = coeffs.length - 1; i >= 0; i--) {
    result = gfAdd(gfMul(result, x), coeffs[i])
  }
  return result
}

// Generate random bytes
function getRandomBytes(length: number): Uint8Array {
  const array = new Uint8Array(length)
  crypto.getRandomValues(array)
  return array
}

export interface Share {
  index: number
  data: Uint8Array
}

/**
 * Split a secret into n shares, where k shares are needed to reconstruct
 * 
 * @param secret - The secret to split (up to 255 bytes)
 * @param k - Minimum number of shares needed (threshold)
 * @param n - Total number of shares to generate
 * @returns Array of n shares
 */
export function split(secret: Uint8Array, k: number, n: number): Share[] {
  if (k < 2) throw new Error('Threshold k must be at least 2')
  if (k > n) throw new Error('Threshold k cannot be greater than n')
  if (n > 255) throw new Error('Maximum 255 shares supported')
  if (secret.length === 0) throw new Error('Secret cannot be empty')

  const shares: Share[] = []

  // Process each byte of the secret independently
  for (let byteIndex = 0; byteIndex < secret.length; byteIndex++) {
    const secretByte = secret[byteIndex]

    // Generate k-1 random coefficients for the polynomial
    // a[0] = secret, a[1..k-1] = random
    const coeffs = new Uint8Array(k)
    coeffs[0] = secretByte
    for (let i = 1; i < k; i++) {
      coeffs[i] = getRandomBytes(1)[0]
    }

    // Evaluate polynomial at x = 1, 2, ..., n
    for (let x = 1; x <= n; x++) {
      const y = evalPolynomial(coeffs, x)

      if (byteIndex === 0) {
        // First byte - create new share
        shares.push({
          index: x,
          data: new Uint8Array(secret.length),
        })
      }

      // Store this byte's share value
      shares.find(s => s.index === x)!.data[byteIndex] = y
    }
  }

  return shares
}

/**
 * Reconstruct the secret from k or more shares using Lagrange interpolation
 * 
 * @param shares - Array of shares (at least k needed)
 * @returns The original secret
 */
export function combine(shares: Share[]): Uint8Array {
  if (shares.length < 2) throw new Error('At least 2 shares needed')
  if (shares.length > 255) throw new Error('Maximum 255 shares supported')

  // Check all shares have same length
  const dataLength = shares[0].data.length
  for (const share of shares) {
    if (share.data.length !== dataLength) {
      throw new Error('All shares must have the same length')
    }
  }

  const secret = new Uint8Array(dataLength)

  // Reconstruct each byte independently
  for (let byteIndex = 0; byteIndex < dataLength; byteIndex++) {
    let result = 0

    // Lagrange interpolation at x = 0
    for (let i = 0; i < shares.length; i++) {
      const xi = shares[i].index
      const yi = shares[i].data[byteIndex]

      // Calculate Lagrange basis polynomial L_i(0)
      let li = 1
      for (let j = 0; j < shares.length; j++) {
        if (i !== j) {
          const xj = shares[j].index
          // L_i(0) = product of (-xj) / (xi - xj) for all j != i
          // In GF(2^8): -xj = xj, and (xi - xj) = (xi + xj)
          li = gfMul(li, gfDiv(xj, gfAdd(xi, xj)))
        }
      }

      // Add yi * L_i(0) to result
      result = gfAdd(result, gfMul(yi, li))
    }

    secret[byteIndex] = result
  }

  return secret
}

/**
 * Convert share to hex string for storage/transmission
 */
export function shareToHex(share: Share): string {
  const indexHex = share.index.toString(16).padStart(2, '0')
  const dataHex = Array.from(share.data)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
  return `${indexHex}:${dataHex}`
}

/**
 * Parse share from hex string
 */
export function shareFromHex(hex: string): Share {
  const [indexHex, dataHex] = hex.split(':')
  const index = parseInt(indexHex, 16)
  const data = new Uint8Array(dataHex.length / 2)
  for (let i = 0; i < dataHex.length; i += 2) {
    data[i / 2] = parseInt(dataHex.substr(i, 2), 16)
  }
  return { index, data }
}

/**
 * Encode share to base64 for transmission
 */
export function shareToBase64(share: Share): string {
  const binary = new Uint8Array(1 + share.data.length)
  binary[0] = share.index
  binary.set(share.data, 1)
  return btoa(String.fromCharCode(...binary))
}

/**
 * Decode share from base64
 */
export function shareFromBase64(base64: string): Share {
  const binary = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
  return {
    index: binary[0],
    data: binary.slice(1),
  }
}
