import { describe, it, expect, beforeAll } from 'vitest';
import {
  generateKeyPair,
  importPublicKey,
  deriveSharedKey,
  encryptMessage,
  decryptMessage,
  encryptBinary,
  decryptBinary,
} from '../lib/crypto';

describe('Crypto', () => {
  beforeAll(async () => {
    if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
      const { webcrypto } = await import('node:crypto');
      (globalThis as any).crypto = webcrypto;
    }
  });

  it('generates a valid key pair', async () => {
    const kp = await generateKeyPair();
    expect(kp.publicKey).toBeDefined();
    expect(kp.privateKey).toBeDefined();
    expect(kp.publicKeyRaw).toBeDefined();
    expect(kp.publicKeyRaw.length).toBeGreaterThan(0);
  });

  it('imports public key', async () => {
    const kp = await generateKeyPair();
    const imported = await importPublicKey(kp.publicKeyRaw);
    expect(imported).toBeDefined();
  });

  it('derives same shared key on both sides', async () => {
    const alice = await generateKeyPair();
    const bob = await generateKeyPair();

    const aliceBobKey = await deriveSharedKey(alice.privateKey, await importPublicKey(bob.publicKeyRaw));
    const bobAliceKey = await deriveSharedKey(bob.privateKey, await importPublicKey(alice.publicKeyRaw));

    const testMsg = 'test';
    const encrypted = await encryptMessage(aliceBobKey, testMsg);
    const decrypted = await decryptMessage(bobAliceKey, encrypted);
    expect(decrypted).toBe(testMsg);
  });

  it('encrypts and decrypts text message', async () => {
    const kp1 = await generateKeyPair();
    const kp2 = await generateKeyPair();
    const sharedKey = await deriveSharedKey(kp1.privateKey, await importPublicKey(kp2.publicKeyRaw));

    const plaintext = 'Hello, World!';
    const encrypted = await encryptMessage(sharedKey, plaintext);
    expect(encrypted).not.toBe(plaintext);
    expect(encrypted.length).toBeGreaterThan(0);

    const decrypted = await decryptMessage(sharedKey, encrypted);
    expect(decrypted).toBe(plaintext);
  });

  it('encrypts and decrypts binary data', async () => {
    const kp = await generateKeyPair();
    const sharedKey = await deriveSharedKey(kp.privateKey, await importPublicKey(kp.publicKeyRaw));

    const original = new TextEncoder().encode('Binary data test');
    const encrypted = await encryptBinary(sharedKey, original.buffer as ArrayBuffer);
    expect(encrypted.byteLength).toBeGreaterThan(original.byteLength);

    const decrypted = await decryptBinary(sharedKey, encrypted);
    expect(new TextDecoder().decode(decrypted)).toBe('Binary data test');
  });

  it('fails to decrypt with wrong key', async () => {
    const kp1 = await generateKeyPair();
    const kp2 = await generateKeyPair();
    const kp3 = await generateKeyPair();

    const sharedKey12 = await deriveSharedKey(kp1.privateKey, await importPublicKey(kp2.publicKeyRaw));
    const sharedKey13 = await deriveSharedKey(kp1.privateKey, await importPublicKey(kp3.publicKeyRaw));

    const plaintext = 'Secret message';
    const encrypted = await encryptMessage(sharedKey12, plaintext);

    await expect(decryptMessage(sharedKey13, encrypted)).rejects.toThrow();
  });
});
