import { logger } from "./logger";

export interface StoredMessage {
  id: string;
  peerId: string;
  fromMe: boolean;
  content: string;
  type: "text" | "file" | "sticker" | "poll" | "location";
  fileName?: string;
  fileSize?: number;
  fileMimeType?: string;
  fileDataUrl?: string;
  timestamp: number;
  status: "sent" | "delivered" | "read";
  isEdited?: boolean;
  editedAt?: number;
  isDeleted?: boolean;
  deletedAt?: number;
  replyTo?: {
    messageId: string;
    content: string;
    fromMe: boolean;
    type?: "text" | "file" | "sticker" | "poll" | "location";
    fileName?: string;
    fileDataUrl?: string;
  };
  reactions?: Array<{ emoji: string; peerId: string; peerAlias: string }>;
  forwardedFrom?: { peerId: string; originalPeerId?: string; originalTimestamp?: number };
  expiresAt?: number;
  isForwarded?: boolean;
  isPending?: boolean;
  pendingContactRequest?: { fromPeerId: string; fromAlias: string; fromPublicKey: string };
}

export interface KnownPeer {
  peerId: string;
  username: string;
  publicKeyRaw: string;
  lastSeen: number;
  isPinned?: boolean;
}

export interface StoredGroup {
  id: string;
  name: string;
  creator: string;
  members: string[];
  createdAt: number;
  avatar?: string;
  encryptedGroupKey?: string;
}

export interface StoredGroupMessage {
  id: string;
  groupId: string;
  fromPeerId: string;
  fromAlias: string;
  content: string;
  type: "text" | "file" | "sticker" | "poll" | "location";
  fileName?: string;
  fileMimeType?: string;
  fileDataUrl?: string;
  timestamp: number;
  isEdited?: boolean;
  editedAt?: number;
  isDeleted?: boolean;
  deletedAt?: number;
}

const DB_NAME = "jimmix-messenger";
const DB_VERSION = 10;
const STORE = "messages";
const PEERS_STORE = "known_peers";
const GROUPS_STORE = "groups";
const GROUP_MESSAGES_STORE = "group_messages";
const BLOCKED_STORE = "blocked_peers";
const ARCHIVED_STORE = "archived_chats";
const MUTED_STORE = "muted_chats";
const SAVED_MESSAGES_STORE = "saved_messages";

let db: IDBDatabase | null = null;

function openDB(): Promise<IDBDatabase> {
  if (db) return Promise.resolve(db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const d = (event.target as IDBOpenDBRequest).result;
      if (!d.objectStoreNames.contains(STORE)) {
        const store = d.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("peerId", "peerId");
        store.createIndex("timestamp", "timestamp");
        store.createIndex("isPending", "isPending");
      }
      if (!d.objectStoreNames.contains(PEERS_STORE)) {
        d.createObjectStore(PEERS_STORE, { keyPath: "peerId" });
      }
      if (!d.objectStoreNames.contains(GROUPS_STORE)) {
        d.createObjectStore(GROUPS_STORE, { keyPath: "id" });
      }
      if (!d.objectStoreNames.contains(GROUP_MESSAGES_STORE)) {
        const store = d.createObjectStore(GROUP_MESSAGES_STORE, { keyPath: "id" });
        store.createIndex("groupId", "groupId");
        store.createIndex("timestamp", "timestamp");
      }
      if (!d.objectStoreNames.contains(BLOCKED_STORE)) {
        d.createObjectStore(BLOCKED_STORE, { keyPath: "peerId" });
      }
      if (!d.objectStoreNames.contains(ARCHIVED_STORE)) {
        d.createObjectStore(ARCHIVED_STORE, { keyPath: "chatId" });
      }
      if (!d.objectStoreNames.contains(MUTED_STORE)) {
        d.createObjectStore(MUTED_STORE, { keyPath: "chatId" });
      }
      if (!d.objectStoreNames.contains(SAVED_MESSAGES_STORE)) {
        const store = d.createObjectStore(SAVED_MESSAGES_STORE, { keyPath: "id" });
        store.createIndex("timestamp", "timestamp");
        store.createIndex("originalPeerId", "originalPeerId");
      }
    };
    req.onsuccess = () => {
      db = req.result;
      db.onclose = () => { db = null; };
      resolve(db!);
    };
    req.onerror = () => {
      if (req.error?.name === "QuotaExceededError") {
        logger.error("history", "IndexedDB quota exceeded - messages may not be saved");
      }
      reject(req.error);
    };
  });
}

export async function saveMessage(msg: StoredMessage): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(msg);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "saveMessage failed", err);
  }
}

export async function getMessages(peerId: string): Promise<StoredMessage[]> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(STORE, "readonly");
      const idx = tx.objectStore(STORE).index("peerId");
      const req = idx.getAll(peerId);
      req.onsuccess = () => res((req.result as StoredMessage[]).sort((a, b) => a.timestamp - b.timestamp));
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getMessages failed", err);
    return [];
  }
}

export async function updateMessage(id: string, updates: Partial<StoredMessage>): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.get(id);
      req.onsuccess = () => {
        const msg = req.result as StoredMessage;
        if (msg) store.put({ ...msg, ...updates });
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "updateMessage failed", err);
  }
}

export async function deleteMessage(id: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "deleteMessage failed", err);
  }
}

export async function deleteAllMessages(peerId: string): Promise<void> {
  try {
    const d = await openDB();
    const msgs = await getMessages(peerId);
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      for (const msg of msgs) store.delete(msg.id);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "deleteAllMessages failed", err);
  }
}

export async function saveKnownPeer(peer: KnownPeer): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(PEERS_STORE, "readwrite");
      tx.objectStore(PEERS_STORE).put(peer);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "saveKnownPeer failed", err);
  }
}

export async function getKnownPeers(): Promise<KnownPeer[]> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(PEERS_STORE, "readonly");
      const req = tx.objectStore(PEERS_STORE).getAll();
      req.onsuccess = () => res(req.result as KnownPeer[]);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getKnownPeers failed", err);
    return [];
  }
}

export async function pinChat(peerId: string): Promise<void> {
  try {
    const peers = await getKnownPeers();
    const peer = peers.find(p => p.peerId === peerId);
    if (!peer) return;
    await saveKnownPeer({ ...peer, isPinned: true });
  } catch (err) {
    logger.error("history", "pinChat failed", err);
  }
}

export async function unpinChat(peerId: string): Promise<void> {
  try {
    const peers = await getKnownPeers();
    const peer = peers.find(p => p.peerId === peerId);
    if (!peer) return;
    await saveKnownPeer({ ...peer, isPinned: false });
  } catch (err) {
    logger.error("history", "unpinChat failed", err);
  }
}

export async function togglePinChat(peerId: string): Promise<boolean> {
  const peers = await getKnownPeers();
  const peer = peers.find(p => p.peerId === peerId);
  const newState = !peer?.isPinned;
  if (newState) {
    await pinChat(peerId);
  } else {
    await unpinChat(peerId);
  }
  return newState;
}

export async function saveGroup(group: StoredGroup): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(GROUPS_STORE, "readwrite");
      tx.objectStore(GROUPS_STORE).put(group);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "saveGroup failed", err);
  }
}

export async function getGroup(id: string): Promise<StoredGroup | null> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(GROUPS_STORE, "readonly");
      const req = tx.objectStore(GROUPS_STORE).get(id);
      req.onsuccess = () => res(req.result as StoredGroup | null);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getGroup failed", err);
    return null;
  }
}

export async function getGroups(): Promise<StoredGroup[]> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(GROUPS_STORE, "readonly");
      const req = tx.objectStore(GROUPS_STORE).getAll();
      req.onsuccess = () => res(req.result as StoredGroup[]);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getGroups failed", err);
    return [];
  }
}

export async function deleteGroup(id: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(GROUPS_STORE, "readwrite");
      tx.objectStore(GROUPS_STORE).delete(id);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "deleteGroup failed", err);
  }
}

export async function saveGroupMessage(msg: StoredGroupMessage): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(GROUP_MESSAGES_STORE, "readwrite");
      tx.objectStore(GROUP_MESSAGES_STORE).put(msg);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "saveGroupMessage failed", err);
  }
}

export async function getGroupMessages(groupId: string): Promise<StoredGroupMessage[]> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(GROUP_MESSAGES_STORE, "readonly");
      const idx = tx.objectStore(GROUP_MESSAGES_STORE).index("groupId");
      const req = idx.getAll(groupId);
      req.onsuccess = () => res((req.result as StoredGroupMessage[]).sort((a, b) => a.timestamp - b.timestamp));
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getGroupMessages failed", err);
    return [];
  }
}

export async function deleteGroupMessage(messageId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(GROUP_MESSAGES_STORE, "readwrite");
      tx.objectStore(GROUP_MESSAGES_STORE).delete(messageId);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "deleteGroupMessage failed", err);
  }
}

export async function searchMessages(peerId: string, query: string): Promise<StoredMessage[]> {
  try {
    const msgs = await getMessages(peerId);
    const lower = query.toLowerCase();
    return msgs.filter(m =>
      !m.isDeleted && (
        m.content.toLowerCase().includes(lower) ||
        m.fileName?.toLowerCase().includes(lower)
      )
    );
  } catch (err) {
    logger.error("history", "searchMessages failed", err);
    return [];
  }
}

export interface BlockedPeer {
  peerId: string;
  alias: string;
  blockedAt: number;
}

export async function blockPeer(peer: BlockedPeer): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(BLOCKED_STORE, "readwrite");
      tx.objectStore(BLOCKED_STORE).put(peer);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "blockPeer failed", err);
  }
}

export async function unblockPeer(peerId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(BLOCKED_STORE, "readwrite");
      tx.objectStore(BLOCKED_STORE).delete(peerId);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "unblockPeer failed", err);
  }
}

export async function getBlockedPeers(): Promise<BlockedPeer[]> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(BLOCKED_STORE, "readonly");
      const req = tx.objectStore(BLOCKED_STORE).getAll();
      req.onsuccess = () => res(req.result as BlockedPeer[]);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getBlockedPeers failed", err);
    return [];
  }
}

export async function isBlocked(peerId: string): Promise<boolean> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(BLOCKED_STORE, "readonly");
      const req = tx.objectStore(BLOCKED_STORE).get(peerId);
      req.onsuccess = () => res(!!req.result);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "isBlocked failed", err);
    return false;
  }
}

export interface ArchivedChat {
  chatId: string;
  isGroup: boolean;
  archivedAt: number;
}

export async function archiveChat(chat: ArchivedChat): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(ARCHIVED_STORE, "readwrite");
      tx.objectStore(ARCHIVED_STORE).put(chat);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "archiveChat failed", err);
  }
}

export async function unarchiveChat(chatId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(ARCHIVED_STORE, "readwrite");
      tx.objectStore(ARCHIVED_STORE).delete(chatId);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "unarchiveChat failed", err);
  }
}

export async function getArchivedChats(): Promise<ArchivedChat[]> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(ARCHIVED_STORE, "readonly");
      const req = tx.objectStore(ARCHIVED_STORE).getAll();
      req.onsuccess = () => res(req.result as ArchivedChat[]);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getArchivedChats failed", err);
    return [];
  }
}

export async function isArchived(chatId: string): Promise<boolean> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(ARCHIVED_STORE, "readonly");
      const req = tx.objectStore(ARCHIVED_STORE).get(chatId);
      req.onsuccess = () => res(!!req.result);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "isArchived failed", err);
    return false;
  }
}

export interface MutedChat {
  chatId: string;
  isGroup: boolean;
  mutedAt: number;
  mutedUntil?: number;
}

export async function muteChat(chat: MutedChat): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(MUTED_STORE, "readwrite");
      tx.objectStore(MUTED_STORE).put(chat);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "muteChat failed", err);
  }
}

export async function unmuteChat(chatId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(MUTED_STORE, "readwrite");
      tx.objectStore(MUTED_STORE).delete(chatId);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "unmuteChat failed", err);
  }
}

export async function getMutedChats(): Promise<MutedChat[]> {
  try {
    const d = await openDB();
    if (!d.objectStoreNames.contains(MUTED_STORE)) return [];
    return new Promise((res, rej) => {
      const tx = d.transaction(MUTED_STORE, "readonly");
      const req = tx.objectStore(MUTED_STORE).getAll();
      req.onsuccess = () => res(req.result as MutedChat[]);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getMutedChats failed", err);
    return [];
  }
}

export async function isMuted(chatId: string): Promise<boolean> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(MUTED_STORE, "readonly");
      const req = tx.objectStore(MUTED_STORE).get(chatId);
      req.onsuccess = () => {
        const muted = req.result as MutedChat | undefined;
        if (!muted) { res(false); return; }
        if (muted.mutedUntil && muted.mutedUntil < Date.now()) {
          const delTx = d.transaction(MUTED_STORE, "readwrite");
          delTx.objectStore(MUTED_STORE).delete(chatId);
          res(false);
        } else {
          res(true);
        }
      };
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "isMuted failed", err);
    return false;
  }
}

export async function addReaction(peerId: string, messageId: string, emoji: string, peerAlias: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.get(messageId);
      req.onsuccess = () => {
        const msg = req.result as StoredMessage;
        if (msg) {
          const reactions = msg.reactions || [];
          const existing = reactions.findIndex(r => r.peerId === peerAlias);
          if (existing >= 0) {
            if (reactions[existing].emoji === emoji) reactions.splice(existing, 1);
            else reactions[existing].emoji = emoji;
          } else {
            reactions.push({ emoji, peerId, peerAlias });
          }
          store.put({ ...msg, reactions });
        }
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "addReaction failed", err);
  }
}

export async function removeReaction(peerId: string, messageId: string, peerAlias: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.get(messageId);
      req.onsuccess = () => {
        const msg = req.result as StoredMessage;
        if (msg?.reactions) {
          msg.reactions = msg.reactions.filter(r => r.peerId !== peerAlias);
          store.put(msg);
        }
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "removeReaction failed", err);
  }
}

export async function cleanupExpiredMessages(): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const now = Date.now();
        let deleted = 0;
        for (const msg of req.result as StoredMessage[]) {
          if (msg.expiresAt && msg.expiresAt < now) {
            store.delete(msg.id);
            deleted++;
          }
        }
        if (deleted > 0) logger.info("history", "Cleaned up " + deleted + " expired messages");
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "cleanupExpiredMessages failed", err);
  }
}

export async function clearAllDataForOwner(ownerPeerId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        for (const msg of req.result as StoredMessage[]) {
          if (msg.peerId === ownerPeerId) {
            store.delete(msg.id);
          }
        }
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(PEERS_STORE, "readwrite");
      const store = tx.objectStore(PEERS_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        for (const peer of req.result as KnownPeer[]) {
          if (peer.peerId === ownerPeerId) {
            store.delete(peer.peerId);
          }
        }
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(GROUPS_STORE, "readwrite");
      const store = tx.objectStore(GROUPS_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        for (const group of req.result as StoredGroup[]) {
          if (group.members.includes(ownerPeerId)) {
            store.delete(group.id);
          }
        }
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(ARCHIVED_STORE, "readwrite");
      const store = tx.objectStore(ARCHIVED_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        for (const chat of req.result as ArchivedChat[]) {
          if (chat.chatId === ownerPeerId) {
            store.delete(chat.chatId);
          }
        }
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    logger.info("history", "Cleared all IndexedDB data for owner: " + ownerPeerId);
  } catch (err) {
    logger.error("history", "clearAllDataForOwner failed", err);
  }
}

export async function getPendingContactMessages(): Promise<StoredMessage[]> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(STORE, "readonly");
      const idx = tx.objectStore(STORE).index("isPending");
      const req = idx.getAll(IDBKeyRange.only(true));
      req.onsuccess = () => res((req.result as StoredMessage[]).sort((a, b) => a.timestamp - b.timestamp));
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getPendingContactMessages failed", err);
    return [];
  }
}

export async function acceptPendingContact(peerId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const idx = tx.objectStore(STORE).index("peerId");
      const req = idx.getAll(peerId);
      req.onsuccess = () => {
        const store = tx.objectStore(STORE);
        for (const msg of req.result as StoredMessage[]) {
          if (msg.isPending) {
            const updated = { ...msg, isPending: false };
            delete updated.pendingContactRequest;
            store.put(updated);
          }
        }
        res();
      };
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "acceptPendingContact failed", err);
  }
}

export async function declinePendingContact(peerId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const idx = tx.objectStore(STORE).index("peerId");
      const req = idx.getAll(peerId);
      req.onsuccess = () => {
        const store = tx.objectStore(STORE);
        for (const msg of req.result as StoredMessage[]) {
          store.delete(msg.id);
        }
        res();
      };
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "declinePendingContact failed", err);
  }
}

export async function deleteAllMessagesForPeer(peerId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, "readwrite");
      const idx = tx.objectStore(STORE).index("peerId");
      const req = idx.getAll(peerId);
      req.onsuccess = () => {
        const store = tx.objectStore(STORE);
        for (const msg of req.result as StoredMessage[]) {
          store.delete(msg.id);
        }
        res();
      };
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "deleteAllMessagesForPeer failed", err);
  }
}

export async function deleteKnownPeer(peerId: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(PEERS_STORE, "readwrite");
      tx.objectStore(PEERS_STORE).delete(peerId);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "deleteKnownPeer failed", err);
  }
}

// ── Saved Messages ────────────────────────────────────────────────────────────

export interface SavedMessage extends Omit<StoredMessage, "peerId"> {
  /** The peerId this message was originally from */
  originalPeerId: string;
  /** The alias of the original sender */
  originalFromAlias?: string;
  /** When this message was saved */
  savedAt: number;
}

export async function saveSavedMessage(msg: SavedMessage): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(SAVED_MESSAGES_STORE, "readwrite");
      tx.objectStore(SAVED_MESSAGES_STORE).put(msg);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "saveSavedMessage failed", err);
  }
}

export async function getSavedMessages(): Promise<SavedMessage[]> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(SAVED_MESSAGES_STORE, "readonly");
      const idx = tx.objectStore(SAVED_MESSAGES_STORE).index("timestamp");
      const req = idx.getAll();
      req.onsuccess = () => res((req.result as SavedMessage[]).sort((a, b) => a.timestamp - b.timestamp));
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getSavedMessages failed", err);
    return [];
  }
}

export async function deleteSavedMessage(id: string): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(SAVED_MESSAGES_STORE, "readwrite");
      tx.objectStore(SAVED_MESSAGES_STORE).delete(id);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "deleteSavedMessage failed", err);
  }
}

export async function clearAllSavedMessages(): Promise<void> {
  try {
    const d = await openDB();
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(SAVED_MESSAGES_STORE, "readwrite");
      tx.objectStore(SAVED_MESSAGES_STORE).clear();
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    logger.error("history", "clearAllSavedMessages failed", err);
  }
}

export async function isMessageSaved(messageId: string): Promise<boolean> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(SAVED_MESSAGES_STORE, "readonly");
      const req = tx.objectStore(SAVED_MESSAGES_STORE).get(messageId);
      req.onsuccess = () => res(!!req.result);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "isMessageSaved failed", err);
    return false;
  }
}

export async function getSavedMessagesCount(): Promise<number> {
  try {
    const d = await openDB();
    return new Promise((res, rej) => {
      const tx = d.transaction(SAVED_MESSAGES_STORE, "readonly");
      const req = tx.objectStore(SAVED_MESSAGES_STORE).count();
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  } catch (err) {
    logger.error("history", "getSavedMessagesCount failed", err);
    return 0;
  }
}
