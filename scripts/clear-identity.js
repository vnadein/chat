/**
 * Clear stored identity and PIN data from localStorage.
 * Use this to reset the app and re-register from scratch.
 *
 * Usage:
 *   node scripts/clear-identity.js
 */

const STORAGE_KEY = "jimmix:identity";
const PIN_SALT_KEY = "cipher_pin_salt";
const PIN_WRAPPED_KEY = "cipher_pin_wrapped_key";
const PIN_HINT_KEY = "cipher_pin_hint";
const SECURE_KEY_PREFIX = "jimmix:secure:";

console.log("🧹 Clearing Jimmix identity from localStorage...\n");

const keysToRemove = [
  STORAGE_KEY,
  PIN_SALT_KEY,
  PIN_WRAPPED_KEY,
  PIN_HINT_KEY,
];

// Add all secure storage keys (prefixed)
for (const key of Object.keys(localStorage || {})) {
  if (key.startsWith(SECURE_KEY_PREFIX)) {
    keysToRemove.push(key);
  }
}

let removed = 0;
for (const key of keysToRemove) {
  if (typeof localStorage !== "undefined" && localStorage.getItem(key)) {
    localStorage.removeItem(key);
    console.log(`  ✅ Removed: ${key}`);
    removed++;
  }
}

console.log(`\n✅ Done. Removed ${removed} keys.`);
console.log("💡 You can now re-register with a fresh identity.");
