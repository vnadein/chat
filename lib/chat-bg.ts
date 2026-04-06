/**
 * Chat background storage using IndexedDB.
 *
 * Each chat (identified by peerId or groupId) can have:
 *  - A pattern type: 'none' | 'dots' | 'lines' | 'geometric' | 'crosses' | 'diagonal'
 *  - A custom image (stored as data URL, max 2MB)
 *
 * The global wallpaper (legacy) falls back when no per-chat bg is set.
 */

const DB_NAME = "jimmix-chat-bg";
const DB_VERSION = 1;
const STORE_NAME = "chatBackgrounds";

export type ChatBgPattern = "none" | "dots" | "lines" | "geometric" | "crosses" | "diagonal";

export interface ChatBgConfig {
  chatId: string;
  pattern: ChatBgPattern;
  customImage: string | null; // data URL
  updatedAt: number;
}

// ── IndexedDB helpers ─────────────────────────────────────────────────────────

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "chatId" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getStore(mode: "readonly" | "readwrite"): Promise<{
  store: IDBObjectStore;
  tx: IDBTransaction;
}> {
  const db = await openDB();
  const tx = db.transaction(STORE_NAME, mode);
  const store = tx.objectStore(STORE_NAME);
  return { store, tx };
}

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Get background config for a specific chat.
 * Returns default config if none exists.
 */
export async function getChatBg(chatId: string): Promise<ChatBgConfig> {
  try {
    const { store, tx } = await getStore("readonly");
    return new Promise((resolve) => {
      const request = store.get(chatId);
      request.onsuccess = () => {
        const result = request.result;
        tx.commit?.();
        resolve(
          result ?? {
            chatId,
            pattern: "none" as ChatBgPattern,
            customImage: null,
            updatedAt: Date.now(),
          }
        );
      };
      request.onerror = () => {
        tx.commit?.();
        resolve({
          chatId,
          pattern: "none" as ChatBgPattern,
          customImage: null,
          updatedAt: Date.now(),
        });
      };
    });
  } catch {
    return {
      chatId,
      pattern: "none" as ChatBgPattern,
      customImage: null,
      updatedAt: Date.now(),
    };
  }
}

/**
 * Save background config for a specific chat.
 */
export async function setChatBg(config: ChatBgConfig): Promise<void> {
  const { store, tx } = await getStore("readwrite");
  return new Promise((resolve, reject) => {
    const request = store.put({ ...config, updatedAt: Date.now() });
    request.onsuccess = () => {
      tx.commit?.();
      resolve();
    };
    request.onerror = () => {
      tx.commit?.();
      reject(request.error);
    };
  });
}

/**
 * Remove background config for a specific chat (reset to default).
 */
export async function removeChatBg(chatId: string): Promise<void> {
  try {
    const { store, tx } = await getStore("readwrite");
    return new Promise((resolve, reject) => {
      const request = store.delete(chatId);
      request.onsuccess = () => {
        tx.commit?.();
        resolve();
      };
      request.onerror = () => {
        tx.commit?.();
        reject(request.error);
      };
    });
  } catch {
    // Silently ignore if store doesn't exist
  }
}

/**
 * Get all stored background configs.
 */
export async function getAllChatBg(): Promise<ChatBgConfig[]> {
  try {
    const { store, tx } = await getStore("readonly");
    return new Promise((resolve) => {
      const request = store.getAll();
      request.onsuccess = () => {
        tx.commit?.();
        resolve(request.result);
      };
      request.onerror = () => {
        tx.commit?.();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

/**
 * Available pattern options for UI selection.
 */
export const BG_PATTERNS: Array<{ value: ChatBgPattern; label: string; cssClass: string }> = [
  { value: "none", label: "None", cssClass: "" },
  { value: "dots", label: "Dots", cssClass: "chat-bg-dots" },
  { value: "lines", label: "Lines", cssClass: "chat-bg-lines" },
  { value: "geometric", label: "Geometric", cssClass: "chat-bg-geometric" },
  { value: "crosses", label: "Crosses", cssClass: "chat-bg-crosses" },
  { value: "diagonal", label: "Diagonal", cssClass: "chat-bg-diagonal" },
];

/**
 * Get the CSS class for a pattern type.
 */
export function getPatternClass(pattern: ChatBgPattern): string {
  return BG_PATTERNS.find((p) => p.value === pattern)?.cssClass ?? "";
}

/**
 * Convert a File to a data URL with size validation.
 * Returns null if file exceeds max size.
 */
export function fileToDataUrl(file: File, maxSizeBytes = 2 * 1024 * 1024): Promise<string | null> {
  if (file.size > maxSizeBytes) return Promise.resolve(null);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}
