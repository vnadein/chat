import { describe, it, expect, beforeAll } from 'vitest';
import { split, combine, shareToBase64, shareFromBase64 } from '../lib/shamir';

describe('Shamir Secret Sharing', () => {
  beforeAll(async () => {
    if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.getRandomValues) {
      const { webcrypto } = await import('node:crypto');
      (globalThis as any).crypto = webcrypto;
    }
  });

  it('generates correct number of shares', () => {
    const secret = new TextEncoder().encode('test');
    const shares = split(secret, 3, 5);
    expect(shares.length).toBe(5);
    expect(shares[0].index).toBe(1);
    expect(shares[4].index).toBe(5);
  });

  it('each share has correct data length', () => {
    const secret = new TextEncoder().encode('hello world');
    const shares = split(secret, 2, 3);
    expect(shares[0].data.length).toBe(11);
    expect(shares[1].data.length).toBe(11);
    expect(shares[2].data.length).toBe(11);
  });

  it('serializes shares to base64 and back', () => {
    const secret = new TextEncoder().encode('test');
    const shares = split(secret, 2, 3);

    for (const share of shares) {
      const base64 = shareToBase64(share);
      const restored = shareFromBase64(base64);
      expect(restored.index).toBe(share.index);
      expect(restored.data).toEqual(share.data);
    }
  });

  it('throws with insufficient shares', () => {
    const secret = new TextEncoder().encode('test');
    const shares = split(secret, 3, 5);
    expect(() => combine(shares.slice(0, 1))).toThrow();
  });

  it('throws with invalid parameters', () => {
    const secret = new TextEncoder().encode('test');
    expect(() => split(secret, 1, 3)).toThrow();
    expect(() => split(secret, 5, 3)).toThrow();
    expect(() => combine([])).toThrow();
  });
});
