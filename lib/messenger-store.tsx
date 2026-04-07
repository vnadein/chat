"use client";
import { logger } from "@/lib/logger"
import { showMessageNotification, isSoundEnabled, getNotificationPrefs, useAutoRequestPermission, requestNotificationPermission, toastContactOnline, toastMessageSent, toastFileTransferComplete, toastVoiceMessageSent, toastContactRequestAccepted, toastGroupCreated, toastMessageFailed } from "@/lib/notifications"
import { hapticSuccess, hapticMedium } from "@/lib/haptic"

import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import { peerManager, type PeerInfo, type ChatMessage, type GroupInfo, type GroupMessage, type SigningKeyPair } from "./peer";
import { getMessages, getKnownPeers, saveKnownPeer, getGroups as getGroupsFromDB, getGroupMessages, updateMessage, deleteMessage as deleteMessageFromDB, clearAllDataForOwner, type KnownPeer } from "./history";
import {
  loadStoredIdentity,
  loginIdentity,
  registerIdentity,
  importIdentityBundle,
  generateSecretKey,
  formatUsername,
  type IdentityRecord,
  createRecoveryShares,
  reconstructSecretKey,
  storeShareForContact,
  getStoredSharesForOwner,
  saveRecoveryData,
  loadRecoveryData,
  clearRecoveryData,
  saveProfileUpdate,
} from "./identity";
import { secureSet, secureGet, secureDelete, secureClearAll, secureInit, secureClearKey } from "./secure-storage";
import { generateId } from "./crypto";
import type { KeyPair } from "./crypto";

// ── Types ─────────────────────────────────────────────────────────────────────

interface MessengerState {
  myId: string;
  myAlias: string;           // @username
  myIdentity: IdentityRecord | null;
  peers: PeerInfo[];
  knownPeers: KnownPeer[];   // persisted across sessions
  activePeerId: string | null;
  activeGroupId: string | null;
  messages: Record<string, ChatMessage[]>;
  groups: GroupInfo[];
  groupMessages: Record<string, GroupMessage[]>;
  connectionStates: Record<string, string>;
  fileProgress: Record<string, number>;
  initialized: boolean;
  signalingConnected: boolean;
  pendingUsername: string | null;  // registration in progress, awaiting key confirmation
  pendingContactRequests: Array<{
    id: number;
    fromPeerId: string;
    fromAlias: string;
    fromPublicKey: string;
    status: "pending" | "accepted" | "declined";
    createdAt: number;
  }>;
  pinnedMessages: Record<string, Array<{ id: string; content: string; fromMe: boolean; timestamp: number; type: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string }>>;
  peerProfiles: Record<string, { avatar?: string; displayName?: string; bio?: string; updatedAt?: number }>;  // Profile info for other peers
  typingPeers: Record<string, boolean>;  // peerId -> isTyping
  unreadCounts: Record<string, number>;  // peerId -> unread count
}

interface MessengerActions {
  /** Register a new identity (first time). Returns the generated secretKey. */
  register: (username: string) => Promise<string>;
  /** Finalize registration after user confirms they saved the key. */
  finalizeRegistration: () => Promise<void>;
  /** Log in with existing @username + secretKey. */
  login: (username: string, secretKey: string) => Promise<void>;
  /** Import identity from another device using the bundle + secretKey. */
  importBundle: (bundle: string, secretKey: string) => Promise<void>;
  /** Resume a session from localStorage (no password needed if already stored). */
  resume: (secretKey: string) => Promise<void>;
  /** Export identity bundle string for cross-device transfer. */
  getExportBundle: () => Promise<string | null>;
  logout: () => void;
  setActivePeer: (peerId: string | null) => void;
  setActiveGroup: (groupId: string | null) => void;
  connectToPeer: (peerId: string) => Promise<void>;
  sendText: (peerId: string, text: string, replyToId?: string, replyToContent?: { content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string }, expiresAt?: number) => Promise<void>;
  sendFile: (peerId: string, file: File, replyToId?: string, replyToContent?: { content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string }) => Promise<void>;
  addKnownPeer: (peerId: string, username: string, publicKeyRaw: string, lastSeen: number) => Promise<void>;
  loadHistory: (peerId: string) => Promise<void>;
  createGroup: (name: string, memberPeerIds: string[]) => Promise<GroupInfo | null>;
  sendGroupText: (groupId: string, text: string) => Promise<void>;
  sendGroupFile: (groupId: string, file: File) => Promise<void>;
  loadGroupHistory: (groupId: string) => Promise<void>;
  editGroupMessage: (groupId: string, messageId: string, newContent: string) => Promise<void>;
  deleteGroupMessage: (groupId: string, messageId: string) => Promise<void>;
  addGroupMember: (groupId: string, memberPeerId: string, memberAlias: string) => Promise<GroupInfo | null>;
  removeGroupMember: (groupId: string, memberPeerId: string) => Promise<GroupInfo | null>;
  leaveGroup: (groupId: string) => Promise<void>;
  // Contact management
  sendContactRequest: (peerId: string, alias: string) => void;
  respondToContactRequest: (fromPeerId: string, status: "accepted" | "declined") => void;
  acceptContact: (peerId: string, alias: string, publicKey: string) => void;
  declineContact: (peerId: string) => void;
  deleteContact: (peerId: string) => Promise<void>;
  refreshKnownPeers: () => Promise<void>;
  requestContacts: () => void;
  requestPendingContactRequests: () => void;
  removePendingContactRequest: (fromPeerId: string) => void;
  // Pinned messages
  pinMessage: (peerId: string, messageId: string) => void;
  unpinMessage: (peerId: string, messageId: string) => void;
  // Message management
  editMessage: (peerId: string, messageId: string, newContent: string) => void;
  deleteMessage: (peerId: string, messageId: string) => void;
  // Social Recovery
  setupRecovery: (trustedContacts: Array<{ peerId: string; alias: string }>, threshold: number, total: number) => Promise<void>;
  getTrustedContacts: () => Array<{ peerId: string; alias: string; shareIndex: number }>;
  requestRecoveryShares: () => void;
  recoverAccount: (shares: string[]) => Promise<string>;
  // Profile & Group Settings
  updateProfile: (updates: { displayName?: string; avatar?: string | null; bio?: string }) => Promise<void>;
  updateGroup: (groupId: string, updates: { name?: string; avatar?: string | null }) => Promise<void>;
  // Block / Archive / Mute / Pin
  blockPeer: (peerId: string, alias: string) => Promise<void>;
  unblockPeer: (peerId: string) => Promise<void>;
  getBlockedPeers: () => Promise<Array<{ peerId: string; alias: string; blockedAt: number }>>;
  archiveChat: (chatId: string, isGroup: boolean) => Promise<void>;
  unarchiveChat: (chatId: string) => Promise<void>;
  getArchivedChats: () => Promise<Array<{ chatId: string; isGroup: boolean; archivedAt: number }>>;
  muteChat: (chatId: string, isGroup: boolean) => Promise<void>;
  unmuteChat: (chatId: string) => Promise<void>;
  isMuted: (chatId: string) => boolean;
  pinChat: (peerId: string) => Promise<void>;
  unpinChat: (peerId: string) => Promise<void>;
  togglePinChat: (peerId: string) => Promise<boolean>;
  isPinned: (peerId: string) => boolean;
  // Reactions & Forward
  addReaction: (peerId: string, messageId: string, emoji: string) => Promise<void>;
  removeReaction: (peerId: string, messageId: string) => Promise<void>;
  forwardMessage: (messageId: string, targetPeerId: string) => Promise<void>;
  // Notifications
  requestNotificationPermission: () => Promise<boolean>;
  // Search
  searchMessages: (peerId: string, query: string) => Promise<Array<{ id: string; content: string; timestamp: number }>>;
  markChatRead: (peerId: string) => void;
  markChatUnread: (peerId: string) => void;
}

type MessengerCtx = MessengerState & MessengerActions;

const Ctx = createContext<MessengerCtx | null>(null);

// ── Provider ──────────────────────────────────────────────────────────────────

export function MessengerProvider({ children }: { children: React.ReactNode }) {
  const [myId, setMyId] = useState("");
  const [myAlias, setMyAlias] = useState("");
  const [myIdentity, setMyIdentity] = useState<IdentityRecord | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [knownPeers, setKnownPeers] = useState<KnownPeer[]>([]);
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, ChatMessage[]>>({});
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [groupMessages, setGroupMessages] = useState<Record<string, GroupMessage[]>>({});
  const [connectionStates, setConnectionStates] = useState<Record<string, string>>({});
  const [fileProgress, setFileProgress] = useState<Record<string, number>>({});
  const [initialized, setInitialized] = useState(false);
  const [signalingConnected, setSignalingConnected] = useState(false);
  const [pendingUsername, setPendingUsername] = useState<string | null>(null);
  const [pendingContactRequests, setPendingContactRequests] = useState<Array<{
    id: number;
    fromPeerId: string;
    fromAlias: string;
    fromPublicKey: string;
    status: "pending" | "accepted" | "declined";
    createdAt: number;
  }>>([]);
  const [pinnedMessages, setPinnedMessages] = useState<Record<string, Array<{ id: string; content: string; fromMe: boolean; timestamp: number; type: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string }>>>({});
  const [peerProfiles, setPeerProfiles] = useState<Record<string, { avatar?: string; displayName?: string; bio?: string; updatedAt?: number }>>({});
  const [typingPeers, setTypingPeers] = useState<Record<string, boolean>>({});
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [mutedChats, setMutedChats] = useState<Set<string>>(new Set());
  const bound = useRef(false);
  // Ref to always have access to the latest messages (avoid stale closures)
  const messagesRef = useRef<Record<string, ChatMessage[]>>({});
  // Refs for use inside wireEvents (avoid stale closures)
  const activePeerIdRef = useRef<string | null>(null);
  const activeGroupIdRef = useRef<string | null>(null);
  const mutedChatsRef = useRef<Set<string>>(new Set());
  const flushQueuedMessagesRef = useRef<((peerId: string) => Promise<void>) | null>(null);

  // Keep refs в sync
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    activePeerIdRef.current = activePeerId;
  }, [activePeerId]);

  useEffect(() => {
    activeGroupIdRef.current = activeGroupId;
  }, [activeGroupId]);

  useEffect(() => {
    mutedChatsRef.current = mutedChats;
  }, [mutedChats]);

  // Handle local message removal (for deleted messages received from others)
  useEffect(() => {
    const handleRemoveMessage = (e: Event) => {
      const customEvent = e as CustomEvent<{ peerId: string; messageId: string }>;
      const { peerId, messageId } = customEvent.detail;
      
      setMessages(prev => {
        const updated = { ...prev };
        for (const pId of Object.keys(prev)) {
          if (pId === peerId) {
            updated[pId] = prev[pId]?.filter(m => m.id !== messageId) ?? [];
            break;
          }
        }
        return updated;
      });
      
      // Also remove from IndexedDB
      deleteMessageFromDB(messageId).catch((err) => {
        logger.error("messenger-store", "deleteMessageFromDB failed", err)
      })
    };

    window.addEventListener('remove-message', handleRemoveMessage);
    return () => window.removeEventListener('remove-message', handleRemoveMessage);
  }, []);

  const addMessage = useCallback((peerId: string, msg: ChatMessage) => {
    setMessages((prev) => ({
      ...prev,
      [peerId]: [
        ...(prev[peerId] ?? []).filter((m) => m.id !== msg.id),
        msg,
      ].sort((a, b) => a.timestamp - b.timestamp),
    }));
  }, []);

  const addGroupMessage = useCallback((groupId: string, msg: GroupMessage) => {
    setGroupMessages((prev) => ({
      ...prev,
      [groupId]: [
        ...(prev[groupId] ?? []).filter((m) => m.id !== msg.id),
        msg,
      ].sort((a, b) => a.timestamp - b.timestamp),
    }));
  }, []);

  // ── Internal: wire up peerManager events once ─────────────────────────────

  const wireEvents = useCallback(() => {
    if (bound.current) return;
    bound.current = true;

    peerManager.on("peers-updated", (data) => {
      const updatedPeers = data as PeerInfo[];
      logger.info("messenger-store", ['[store] Peers updated:', updatedPeers.map(p => ({ id: p.peerId, alias: p.alias }))].join(" "))
      setPeers(updatedPeers);

      // AUTO-CONNECT: If any known contact comes online, connect immediately
      getKnownPeers().then(known => {
        for (const p of updatedPeers) {
          const isKnown = known.find(k => k.peerId === p.peerId);
          if (isKnown) {
            logger.info("messenger-store", `[store] Auto-connecting to online contact: ${p.alias} (${p.peerId})`);
            peerManager.connectTo(p.peerId);
          }
        }
      });
    });

    peerManager.on("message", (data) => {
      const msg = data as ChatMessage & { type?: string; id?: string; peerId?: string; status?: "delivered" | "read" };

      // Handle delivery/read receipts
      if ((msg as unknown as Record<string, unknown>)["type"] === "ack") {
        const ack = msg as unknown as { id: string; peerId: string; status: "delivered" | "read" };
        setMessages((prev) => {
          const list = prev[ack.peerId] ?? [];
          return {
            ...prev,
            [ack.peerId]: list.map((m) =>
              m.id === ack.id ? { ...m, status: ack.status } : m
            ),
          };
        });
        return;
      }

      addMessage(msg.peerId, msg);

      // Increment unread count for non-active peers (only for incoming messages)
      if (!msg.fromMe) {
        setUnreadCounts((prev) => {
          const current = prev[msg.peerId] ?? 0;
          return { ...prev, [msg.peerId]: current + 1 };
        });

        // Show notifications for incoming messages from non-active peers
        const isChatActive = activePeerIdRef.current === msg.peerId || activeGroupIdRef.current === msg.peerId;
        const prefs = getNotificationPrefs();
        const isMutedChat = mutedChatsRef.current.has(msg.peerId);

        if (!isChatActive && !isMutedChat) {
          const msgWithAlias = msg as ChatMessage & { fromAlias?: string };
          const senderName = msgWithAlias.fromAlias || msg.peerId.slice(0, 8);
          const preview = prefs.messagePreview
            ? msg.type === "file"
              ? `📎 ${msg.fileName || "File"}`
              : msg.content
            : "New message";

          if (prefs.soundEnabled || prefs.badgeEnabled) {
            showMessageNotification(senderName, preview, () => {
              // Click notification → switch to this chat
              setActivePeerId(msg.peerId);
              setUnreadCounts(prev => ({ ...prev, [msg.peerId]: 0 }));
            });
          }
        }
      }
    });

    peerManager.on("connection-state", (data) => {
      const { peerId, state } = data as { peerId: string; state: string };
      setConnectionStates((prev) => {
        const prevState = prev[peerId];
        // Show toast when peer goes from non-connected to connected
        if (state === "connected" && prevState !== "connected" && prevState !== "connecting") {
          // Find peer alias from knownPeers or peers
          getKnownPeers().then(kp => {
            const found = kp.find(k => k.peerId === peerId);
            if (found) {
              const alias = found.username.startsWith("@") ? found.username : `@${found.username}`;
              toastContactOnline(alias, () => {
                setActivePeerId(peerId);
              });
              hapticMedium();
            }
          }).catch(() => {});

          // Flush queued messages for this peer
          if (flushQueuedMessagesRef.current) {
            flushQueuedMessagesRef.current(peerId).catch(err => {
              logger.error("messenger-store", "flushQueuedMessages failed", err)
            });
          }
        }
        return { ...prev, [peerId]: state };
      });
    });

    peerManager.on("file-progress", (data) => {
      const { peerId, id, progress } = data as { peerId: string; id: string; progress: number };
      const key = `${peerId}-${id}`;
      if (progress < 0) {
        // Очистить прогресс после завершения
        setFileProgress((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      } else {
        setFileProgress((prev) => ({ ...prev, [key]: progress }));
      }
    });

    peerManager.on("signal-state", (data) => {
      setSignalingConnected(data === "connected");
    });

    peerManager.on("group-created", (data) => {
      const group = data as GroupInfo;
      logger.info("messenger-store", "[store] Group created: " + String(group.name));
      setGroups((prev) => {
        // Avoid duplicates
        if (prev.find(g => g.id === group.id)) return prev;
        return [...prev, group];
      });
      // Toast notification
      toastGroupCreated(group.name);
    });

    peerManager.on("group-message", (data) => {
      const msg = data as GroupMessage;
      logger.info("messenger-store", "[store] Group message in " + String(msg.groupId) + " from " + String(msg.fromAlias));
      addGroupMessage(msg.groupId, msg);
    });

    peerManager.on("group-updated", (data) => {
      const group = data as GroupInfo;
      setGroups((prev) => prev.map(g => g.id === group.id ? group : g));
    });

    peerManager.on("contact-request", async (data) => {
      const { fromPeerId, fromAlias, fromPublicKey, message } = data as {
        fromPeerId: string;
        fromAlias: string;
        fromPublicKey: string;
        message: string;
      };
      logger.info("messenger-store", ['[store] >>> contact-request received from', fromAlias, fromPeerId, 'publicKey length:', fromPublicKey.length, 'message:', message].join(" "))
      
      // Add sender to known peers synchronously so they appear in sidebar immediately
      peerManager.addKnownPeer(fromPeerId, fromAlias, fromPublicKey, Date.now());
      await saveKnownPeer({ peerId: fromPeerId, username: fromAlias, publicKeyRaw: fromPublicKey, lastSeen: Date.now() });
      logger.info("messenger-store", ['[store] >>> peer added to knownPeers:', fromPeerId].join(" "))
      
      // Refresh known peers state so sidebar updates
      const refreshedPeers = await getKnownPeers();
      setKnownPeers(refreshedPeers);
      
      // Create a pending message in the chat
      const pendingMsg: ChatMessage = {
        id: generateId(),
        peerId: fromPeerId,
        fromMe: false,
        content: message,
        type: "text",
        timestamp: Date.now(),
        status: "delivered",
        isPending: true,
        pendingContactRequest: { fromPeerId, fromAlias, fromPublicKey },
      };
      addMessage(fromPeerId, pendingMsg);
      logger.info("messenger-store", ['[store] >>> pending message created for', fromPeerId].join(" "))
    });

    peerManager.on("contact-response", async (data) => {
      const { from, status, alias, publicKey } = data as {
        from: string;
        status: "accepted" | "declined";
        alias?: string;
        publicKey?: string;
      };
      logger.info("messenger-store", ['[store] Contact response from', from, status].join(" "))

      if (status === "accepted") {
        // Update peer in in-memory map with real publicKey (was empty placeholder)
        if (alias && publicKey) {
          peerManager.addKnownPeer(from, alias, publicKey, Date.now());
          await saveKnownPeer({ peerId: from, username: alias, publicKeyRaw: publicKey, lastSeen: Date.now() });
        }
        // Refresh known peers for sidebar
        const refreshedPeers = await getKnownPeers();
        setKnownPeers(refreshedPeers);
        // Connect P2P — peer now has real publicKey
        peerManager.connectTo(from);
        // Clear pending state in messages
        setMessages(prev => {
          const updated = { ...prev };
          for (const pid of Object.keys(prev)) {
            if (pid === from) {
              updated[pid] = prev[pid].map(m => {
                if (m.isPending) {
                  const { isPending: _, pendingContactRequest: __, ...rest } = m as any;
                  return rest as ChatMessage;
                }
                return m;
              });
            }
          }
          return updated;
        });
        // Toast notification
        if (alias) {
          toastContactRequestAccepted(alias, () => {
            setActivePeerId(from);
          });
        }
      } else {
        // Declined - remove chat
        const { declinePendingContact } = await import("./history");
        await declinePendingContact(from);
        setMessages(prev => {
          const updated = { ...prev };
          delete updated[from];
          return updated;
        });
      }
    });

    // Handle pinned message from peer
    peerManager.on("message-pinned", (data) => {
      const { messageId, content, fromMe, timestamp, type, fileName } = data as {
        messageId: string;
        content: string;
        fromMe: boolean;
        timestamp: number;
        type: "text" | "file" | "sticker" | "poll" | "location";
        fileName?: string;
      };
      
      logger.info("messenger-store", "[store] >>> Received message-pinned event from peerManager: " + String(messageId));
      logger.info("messenger-store", "[store] >>> Current messages keys: " + String(Object.keys(messages)));
      
      setPinnedMessages(prev => {
        // Find which peer this message belongs to
        const peerId = Object.keys(messages).find(pid => 
          messages[pid]?.some(m => m.id === messageId)
        );
        logger.info("messenger-store", "[store] >>> Found peerId for pinned message: " + String(peerId));
        
        if (!peerId) {
          logger.info("messenger-store", "[store] >>> Could not find peer for message: " + String(messageId));
          return prev;
        }
        
        const peerPinned = prev[peerId] ?? [];
        if (peerPinned.some(p => p.id === messageId)) {
          logger.info("messenger-store", "[store] >>> Message already pinned for peer: " + String(peerId));
          return prev;
        }
        
        logger.info("messenger-store", "[store] >>> Adding pinned message for peer: " + String(peerId));
        return {
          ...prev,
          [peerId]: [...peerPinned, { id: messageId, content, fromMe, timestamp, type, fileName }],
        };
      });
    });

    // Handle unpinned message from peer
    peerManager.on("message-unpinned", (data) => {
      const { messageId } = data as { messageId: string };
      
      logger.info("messenger-store", "[store] >>> Received message-unpinned event from peerManager: " + String(messageId));
      
      setPinnedMessages(prev => {
        const updated = { ...prev };
        for (const peerId of Object.keys(prev)) {
          if (prev[peerId]?.some(m => m.id === messageId)) {
            logger.info("messenger-store", "[store] >>> Unpinning message from peer: " + String(peerId));
            updated[peerId] = prev[peerId].filter(m => m.id !== messageId);
            break;
          }
        }
        return updated;
      });
    });

    // Handle edited message from peer
    peerManager.on("message-edited", (data) => {
      const { messageId, newContent, editedAt } = data as {
        messageId: string;
        newContent: string;
        editedAt: number;
      };
      
      logger.info("messenger-store", "[store] >>>> Received message-edited event from peerManager: " + String(messageId));
      
      setMessages(prev => {
        const updated = { ...prev };
        let found = false;
        for (const peerId of Object.keys(prev)) {
          const msgIndex = prev[peerId]?.findIndex(m => m.id === messageId);
          if (msgIndex !== undefined && msgIndex >= 0) {
            logger.info("messenger-store", "[store] >>>> Found message! Updating for peer: " + String(peerId));
            updated[peerId] = prev[peerId].map((m, i) => 
              i === msgIndex 
                ? { ...m, content: newContent, editedAt, isEdited: true }
                : m
            );
            found = true;
            break;
          }
        }
        
        // Persist to IndexedDB for recipient (inside setMessages to avoid stale closure)
        if (found) {
          updateMessage(messageId, {
            content: newContent,
            isEdited: true,
            editedAt,
          });
        }
        
        return updated;
      });
    });

    // Handle deleted message from peer
    peerManager.on("message-deleted", (data) => {
      const { messageId, deletedAt } = data as {
        messageId: string;
        deletedAt: number;
      };
      
      logger.info("messenger-store", "[store] >>>> Received message-deleted event from peerManager: " + String(messageId));
      
      setMessages(prev => {
        const updated = { ...prev };
        let found = false;
        for (const peerId of Object.keys(prev)) {
          const msgIndex = prev[peerId]?.findIndex(m => m.id === messageId);
          if (msgIndex !== undefined && msgIndex >= 0) {
            logger.info("messenger-store", "[store] >>>> Found message! Processing for peer: " + String(peerId));
            const msg = prev[peerId][msgIndex];
            logger.info("messenger-store", "[store] >>>> Message fromMe: " + String(msg.fromMe));
            // Keep message but mark as deleted (only for non-author)
            updated[peerId] = prev[peerId].map((m, i) => 
              i === msgIndex && !m.fromMe
                ? { ...m, content: '', isDeleted: true, deletedAt, type: 'text' as const }
                : m
            );
            found = true;
            break;
          }
        }
        
        // Persist to IndexedDB for recipient (mark as deleted)
        if (found) {
          updateMessage(messageId, {
            content: '',
            isDeleted: true,
            deletedAt,
            type: 'text',
          });
        }
        
        return updated;
      });
    });

    // Handle profile update from peer
    peerManager.on("profile-updated", (data) => {
      const { peerId, avatar, displayName, bio } = data as {
        peerId: string;
        avatar?: string;
        displayName?: string;
        bio?: string;
      };

      logger.info("messenger-store", ['[store] >>>> Received profile-updated event from peerManager:', peerId, { avatar: avatar ? 'set' : 'null', displayName, bio }].join(" "))

      // Update peer profiles state
      setPeerProfiles(prev => ({
        ...prev,
        [peerId]: {
          ...prev[peerId],
          avatar: avatar !== undefined ? avatar : prev[peerId]?.avatar,
          displayName: displayName !== undefined ? displayName : prev[peerId]?.displayName,
          bio: bio !== undefined ? bio : prev[peerId]?.bio,
          updatedAt: Date.now(),
        },
      }));
      
      // Also update known peers displayName if changed
      if (displayName) {
        setKnownPeers(prev => prev.map(kp => {
          if (kp.peerId === peerId) {
            return { ...kp, username: displayName.replace(/^@/, '') };
          }
          return kp;
        }));
      }
    });

    // Handle contacts list from server
    peerManager.on("contacts-list", (data) => {
      const contacts = data as Array<{ peerId: string; alias: string; publicKey: string; online?: boolean }>;
      logger.info("messenger-store", ['[store] Received contacts-list:', contacts.length, 'contacts'].join(" "));
      // Update knownPeers with contact info from server
      setKnownPeers(prev => {
        const updated = [...prev];
        for (const c of contacts) {
          const existing = updated.find(kp => kp.peerId === c.peerId);
          if (existing) {
            Object.assign(existing, { username: c.alias.replace(/^@/, ''), publicKeyRaw: c.publicKey });
          } else {
            updated.push({ peerId: c.peerId, username: c.alias.replace(/^@/, ''), publicKeyRaw: c.publicKey, lastSeen: Date.now() });
          }
        }
        return updated;
      });
    });

    // Handle groups list from server
    peerManager.on("groups-list", (data) => {
      const groups = data as Array<{ id: string; name: string; members: string[]; ownerPeerId: string }>;
      logger.info("messenger-store", ['[store] Received groups-list:', groups.length, 'groups'].join(" "));
      setGroups(groups.map(g => ({
        id: g.id,
        name: g.name,
        creator: g.ownerPeerId,
        members: g.members,
        createdAt: Date.now(),
      })));
    });

    // Handle typing indicators
    peerManager.on("typing", (data) => {
      const { peerId, isTyping } = data as { peerId: string; isTyping: boolean };
      setTypingPeers(prev => ({ ...prev, [peerId]: isTyping }));
    });

    // Handle remote reactions
    peerManager.on("reaction", (data) => {
      const { peerId, messageId, emoji, peerAlias, action } = data as { peerId: string; messageId: string; emoji: string; peerAlias: string; action: "add" | "remove" };
      setMessages(prev => {
        const updated = { ...prev };
        for (const pid of Object.keys(prev)) {
          if (pid === peerId) {
            updated[pid] = prev[pid].map(m => {
              if (m.id !== messageId) return m;
              const reactions = m.reactions || [];
              if (action === "remove") {
                return { ...m, reactions: reactions.filter(r => !(r.peerId === peerId && r.emoji === emoji)) };
              }
              const existing = reactions.findIndex(r => r.peerId === peerId && r.emoji === emoji);
              if (existing >= 0) return m;
              return { ...m, reactions: [...reactions, { emoji, peerId, peerAlias }] };
            });
            break;
          }
        }
        return updated;
      });
    });

    // Handle message ack (delivered/read)
    peerManager.on("message-ack", (data) => {
      const { messageId, status } = data as { messageId?: string; status?: "delivered" | "read" };
      if (!messageId || !status) return;
      logger.info("messenger-store", `[store] message-ack: ${messageId.slice(0,8)}... status=${status}`);
      setMessages(prev => {
        const updated = { ...prev };
        for (const pid of Object.keys(prev)) {
          const msg = prev[pid].find(m => m.id === messageId);
          if (msg && msg.fromMe) {
            updated[pid] = prev[pid].map(m => m.id === messageId ? { ...m, status } : m);
            break;
          }
        }
        return updated;
      });
    });
  }, [addMessage, addGroupMessage]);

  // ── Internal: start session after identity resolved ───────────────────────

  const startSession = useCallback(
    async (record: IdentityRecord, keyPair: KeyPair, signingKeyPair: SigningKeyPair) => {
      wireEvents();
      const displayAlias = formatUsername(record.username);
      await peerManager.init(keyPair, signingKeyPair, record.username, record.peerId);
      setMyId(record.peerId);
      setMyAlias(displayAlias);
      setMyIdentity(record);
      setInitialized(true);
      setSignalingConnected(true);

      // Load known peers from IndexedDB and pre-populate messages
      const known = await getKnownPeers();
      setKnownPeers(known);
      for (const kp of known) {
        const msgs = await getMessages(kp.peerId);
        if (msgs.length > 0) {
          setMessages((prev) => ({ ...prev, [kp.peerId]: msgs as ChatMessage[] }));
        }
      }

      // Load groups from IndexedDB
      const storedGroups = await getGroupsFromDB();
      setGroups(storedGroups);
      for (const group of storedGroups) {
        const msgs = await peerManager.getGroupMessages(group.id);
        if (msgs.length > 0) {
          setGroupMessages((prev) => ({ ...prev, [group.id]: msgs }));
        }
      }

      // Auto-request notification permission on first login
      requestNotificationPermission();
    },
    [wireEvents]
  );

  // ── Register ──────────────────────────────────────────────────────────────

  const register = useCallback(
    async (username: string): Promise<string> => {
      const secretKey = generateSecretKey();
      const { record } = await registerIdentity(username, secretKey);
      // Initialize secure storage with secretKey as the derivation PIN
      await secureInit(secretKey);
      await secureSet("secretKey", secretKey);
      // Don't start full session yet — wait for user to confirm they saved the key.
      // We set pendingUsername so Onboarding knows registration is in progress.
      // finalizeRegistration() will re-derive keys from stored identity + secretKey.
      setPendingUsername(username);
      return secretKey;
    },
    []
  );

  const finalizeRegistration = useCallback(
    async () => {
      if (!pendingUsername) {
        logger.error("messenger-store", "[finalizeRegistration] pendingUsername is null — registration flow incomplete");
        return;
      }
      const stored = loadStoredIdentity();
      if (!stored || stored.username !== pendingUsername) {
        logger.error("messenger-store", `[finalizeRegistration] identity mismatch: stored=${stored?.username ?? 'none'}, pending=${pendingUsername}`);
        return;
      }

      logger.info("messenger-store", `[finalizeRegistration] Starting for user: ${stored.username}`);

      let secretKey = await secureGet("secretKey");
      logger.info("messenger-store", `[finalizeRegistration] secureGet result: ${secretKey ? 'found' : 'null'}`);

      // Fallback: if secureGet returned null (e.g. HMR cleared wrappingKey),
      // try to recover secretKey from sessionStorage where pending registration is stored.
      if (!secretKey) {
        try {
          const pendingRaw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("jimmix:pending-registration") : null;
          if (pendingRaw) {
            const pending = JSON.parse(pendingRaw) as { secretKey?: string };
            if (pending.secretKey) {
              logger.info("messenger-store", "[finalizeRegistration] Recovered secretKey from sessionStorage");
              await secureInit(pending.secretKey);
              await secureSet("secretKey", pending.secretKey);
              secretKey = pending.secretKey;
            }
          }
        } catch (err) {
          logger.error("messenger-store", "[finalizeRegistration] Failed to recover secretKey from sessionStorage", err);
        }
      }
      if (!secretKey) {
        throw new Error("Secret key not found in secure storage. Please reload the page and try again.");
      }

      logger.info("messenger-store", "[finalizeRegistration] Calling secureInit...");
      await secureInit(secretKey);
      logger.info("messenger-store", "[finalizeRegistration] Calling loginIdentity...");

      let keyPair, signingKeyPair;
      try {
        const result = await loginIdentity(stored.username, secretKey);
        keyPair = result.keyPair;
        signingKeyPair = result.signingKeyPair;
      } catch (err) {
        logger.error("messenger-store", `[finalizeRegistration] loginIdentity failed: ${err instanceof Error ? err.message : String(err)}`);
        throw err;
      }

      logger.info("messenger-store", "[finalizeRegistration] Calling startSession...");
      await startSession(stored, keyPair, signingKeyPair);
      setPendingUsername(null);
      // Clean up pending refs (may already be undefined after HMR)
      try {
        delete (peerManager as unknown as Record<string, unknown>)._pendingKeyPair;
        delete (peerManager as unknown as Record<string, unknown>)._pendingSigningKeyPair;
      } catch { /* ignore */ }
      logger.info("messenger-store", "[finalizeRegistration] Complete!");
    },
    [startSession, pendingUsername]
  );

  // ── Login ─────────────────────────────────────────────────────────────────

  const login = useCallback(
    async (username: string, secretKey: string) => {
      const { record, keyPair, signingKeyPair } = await loginIdentity(username, secretKey);
      // Initialize secure storage with secretKey as the derivation PIN
      await secureInit(secretKey);
      await secureSet("secretKey", secretKey);
      await startSession(record, keyPair, signingKeyPair);
    },
    [startSession]
  );

  // ── Resume (same device, secretKey needed to re-derive wrapping key) ──────

  const resume = useCallback(
    async (secretKey: string) => {
      const stored = loadStoredIdentity();
      if (!stored) throw new Error("No stored identity found.");
      // Initialize secure storage with secretKey as the derivation PIN
      await secureInit(secretKey);
      const { record, keyPair, signingKeyPair } = await loginIdentity(stored.username, secretKey);
      await secureSet("secretKey", secretKey);
      await startSession(record, keyPair, signingKeyPair);
    },
    [startSession]
  );

  // ── Import bundle from another device ─────────────────────────────────────

  const importBundle = useCallback(
    async (bundle: string, secretKey: string) => {
      const { record, keyPair, signingKeyPair } = await importIdentityBundle(bundle, secretKey);
      await startSession(record, keyPair, signingKeyPair);
    },
    [startSession]
  );

  // ── Export bundle ─────────────────────────────────────────────────────────

  const getExportBundle = useCallback(async (): Promise<string | null> => {
    if (!myIdentity) return null;
    const { exportIdentityBundle } = await import("./identity");
    return exportIdentityBundle(myIdentity) as string;
  }, [myIdentity]);

  // ── Logout ────────────────────────────────────────────────────────────────

  const logout = useCallback(async () => {
    const currentMyId = myId;
    peerManager.destroy();
    bound.current = false;
    // Clear secure storage key from memory
    secureClearKey();
    setInitialized(false);
    setMyId("");
    setMyAlias("");
    setMyIdentity(null);
    setPendingUsername(null);
    setPeers([]);
    setMessages({});
    setGroups([]);
    setGroupMessages({});
    setActiveGroupId(null);
    setConnectionStates({});
    setSignalingConnected(false);
    if (currentMyId) {
      await clearAllDataForOwner(currentMyId);
    }
    // Notify Onboarding component to reset its initialization ref
    // so ResumeView is shown after logout
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("jimmix:logout"));
    }
  }, [myId]);

  // ── History / connections ─────────────────────────────────────────────────

  const loadHistory = useCallback(async (peerId: string) => {
    const stored = await getMessages(peerId);
    setMessages((prev) => ({ ...prev, [peerId]: stored as ChatMessage[] }));
  }, []);

  // ── Offline queue flush ──────────────────────────────────────────────────

  const flushQueuedMessages = useCallback(async (peerId: string) => {
    const { getQueuedChatMessages, dequeueChatMessage } = await import("./offline-queue");
    const queued = await getQueuedChatMessages(peerId);
    if (queued.length === 0) return;

    logger.info("messenger-store", `[store] Flushing ${queued.length} queued messages for peer ${peerId}`);

    for (const q of queued) {
      try {
        // Update status from "queued" to "sent" optimistically
        setMessages(prev => {
          const list = prev[peerId] ?? [];
          return {
            ...prev,
            [peerId]: list.map(m => m.id === q.id ? { ...m, status: "sent" as const } : m),
          };
        });

        if (q.type === "text") {
          await peerManager.sendMessage(peerId, q.content, q.replyToId, q.expiresAt);
        }
        // file type flush can be added later

        await dequeueChatMessage(q.id);
      } catch (err) {
        logger.error("messenger-store", `Failed to flush queued message ${q.id}`, err);
        // Mark as failed
        setMessages(prev => {
          const list = prev[peerId] ?? [];
          return {
            ...prev,
            [peerId]: list.map(m => m.id === q.id ? { ...m, status: "failed" as const } : m),
          };
        });
      }
    }
  }, []);

  // Keep ref in sync so wireEvents can call the latest version
  useEffect(() => {
    flushQueuedMessagesRef.current = flushQueuedMessages;
  }, [flushQueuedMessages]);

  const connectToPeer = useCallback(
    async (peerId: string) => {
      setConnectionStates((prev) => ({ ...prev, [peerId]: "connecting" }));
      await peerManager.connectTo(peerId);
      await loadHistory(peerId);
    },
    [loadHistory]
  );

  const sendText = useCallback(
    async (peerId: string, text: string, replyToId?: string, replyToContent?: { content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string }, expiresAt?: number) => {
      // Check if this peer is fully known (has publicKey) - if not, send as contact request
      const kp = knownPeers.find(k => k.peerId === peerId);
      const hasRealKey = kp && kp.publicKeyRaw;
      if (!hasRealKey) {
        // Add as pending contact so it appears in sidebar
        peerManager.addKnownPeer(peerId, peerId, "", Date.now());
        saveKnownPeer({ peerId, username: peerId, publicKeyRaw: "", lastSeen: Date.now() });
        peerManager.sendContactRequest(peerId, text);
        const pendingMsg: ChatMessage = {
          id: generateId(),
          peerId,
          fromMe: true,
          content: text,
          type: "text",
          timestamp: Date.now(),
          status: "sent",
          isPending: true,
        };
        addMessage(peerId, pendingMsg);
        // Refresh known peers for sidebar
        getKnownPeers().then(setKnownPeers);
        return;
      }

      // Check if connected — if not, queue the message offline
      const connState = connectionStates[peerId];
      if (connState !== "connected") {
        const msgId = generateId();
        const queuedMsg: ChatMessage = {
          id: msgId,
          peerId,
          fromMe: true,
          content: text,
          type: "text",
          timestamp: Date.now(),
          status: "queued",
          replyTo: replyToId ? { messageId: replyToId, content: replyToContent?.content || "", fromMe: replyToContent?.fromMe ?? false, type: replyToContent?.type } : undefined,
          expiresAt,
        };
        addMessage(peerId, queuedMsg);

        // Persist to IndexedDB
        const { enqueueChatMessage } = await import("./offline-queue");
        await enqueueChatMessage({
          id: msgId,
          peerId,
          content: text,
          type: "text",
          replyToId,
          replyToContent,
          expiresAt,
          timestamp: Date.now(),
          attempts: 0,
        });
        return;
      }

      const msg = await peerManager.sendMessage(peerId, text, replyToId, expiresAt);
      if (msg) {
        addMessage(peerId, msg);
        // Toast notification for message sent
        toastMessageSent();
        hapticSuccess();
      }
    },
    [addMessage, knownPeers, connectionStates]
  );

  const addKnownPeer = useCallback(async (peerId: string, username: string, publicKeyRaw: string, lastSeen: number) => {
    await saveKnownPeer({ peerId, username: username.replace(/^@/, ""), publicKeyRaw, lastSeen });
    await peerManager.addKnownPeer(peerId, username.replace(/^@/, ""), publicKeyRaw, lastSeen);
    const peers = await getKnownPeers();
    setKnownPeers(peers);
  }, []);

  // ── Group operations ──────────────────────────────────────────────────────

  const createGroup = useCallback(async (name: string, memberPeerIds: string[]): Promise<GroupInfo | null> => {
    const group = await peerManager.createGroup(name, memberPeerIds);
    return group;
  }, []);

  const sendGroupText = useCallback(async (groupId: string, text: string) => {
    const msg = await peerManager.sendGroupText(groupId, text);
    if (msg) {
      addGroupMessage(groupId, msg);
    }
  }, [addGroupMessage]);

  const sendGroupFile = useCallback(async (groupId: string, file: File) => {
    const msg = await peerManager.sendGroupFile(groupId, file);
    if (msg) {
      addGroupMessage(groupId, msg);
    }
  }, [addGroupMessage]);

  const loadGroupHistory = useCallback(async (groupId: string) => {
    const msgs = await peerManager.getGroupMessages(groupId);
    setGroupMessages((prev) => ({ ...prev, [groupId]: msgs }));
  }, []);

  const editGroupMessage = useCallback(async (groupId: string, messageId: string, newContent: string) => {
    await peerManager.editGroupMessage(groupId, messageId, newContent);
    setGroupMessages((prev) => {
      const msgs = prev[groupId] ?? [];
      return {
        ...prev,
        [groupId]: msgs.map(m =>
          m.id === messageId ? { ...m, content: newContent, isEdited: true, editedAt: Date.now() } : m
        ),
      };
    });
  }, []);

  const deleteGroupMessage = useCallback(async (groupId: string, messageId: string) => {
    await peerManager.deleteGroupMessage(groupId, messageId);
    setGroupMessages((prev) => {
      const msgs = prev[groupId] ?? [];
      return {
        ...prev,
        [groupId]: msgs.map(m =>
          m.id === messageId ? { ...m, content: '', isDeleted: true, deletedAt: Date.now() } : m
        ),
      };
    });
  }, []);

  const addGroupMember = useCallback(async (groupId: string, memberPeerId: string, memberAlias: string) => {
    return peerManager.addGroupMember(groupId, memberPeerId, memberAlias);
  }, []);

  const removeGroupMember = useCallback(async (groupId: string, memberPeerId: string) => {
    return peerManager.removeGroupMember(groupId, memberPeerId);
  }, []);

  const leaveGroup = useCallback(async (groupId: string) => {
    await peerManager.leaveGroup(groupId);
    setGroupMessages((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
    setGroups((prev) => prev.filter(g => g.id !== groupId));
    setActiveGroupId((prev) => prev === groupId ? null : prev);
  }, []);

  // ── Contact Management ──────────────────────────────────────────────────────

  const sendContactRequest = useCallback(async (peerId: string, message: string) => {
    // Send contact request via signaling
    peerManager.sendContactRequest(peerId, message);
    
    // Also save to server database for persistence and sync
    try {
      await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerPeerId: myId,
          contactPeerId: peerId,
        }),
      });
    } catch (err) {
      logger.warn("messenger-store", "Failed to sync contact to server:", err);
    }
  }, [myId]);

  const respondToContactRequest = useCallback((fromPeerId: string, status: "accepted" | "declined") => {
    peerManager.respondToContactRequest(fromPeerId, status);
  }, []);

  const acceptContact = useCallback(async (peerId: string, alias: string, publicKey: string) => {
    // Add to in-memory map synchronously BEFORE connectTo
    peerManager.addKnownPeer(peerId, alias, publicKey, Date.now());
    await saveKnownPeer({ peerId, username: alias, publicKeyRaw: publicKey, lastSeen: Date.now() });
    
    // Sync to server database for persistence
    try {
      await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerPeerId: myId,
          contactPeerId: peerId,
          contactAlias: alias,
          contactPublicKey: publicKey,
        }),
      });
    } catch (err) {
      logger.warn("messenger-store", "Failed to sync accepted contact to server:", err);
    }
    
    // Send accept response (connectTo will happen automatically in peer.ts)
    peerManager.respondToContactRequest(peerId, "accepted");
    // Clear pending state in messages
    setMessages(prev => {
      const updated = { ...prev };
      for (const pid of Object.keys(prev)) {
        if (pid === peerId) {
          updated[pid] = prev[pid].map(m => {
            if (m.isPending) {
              const { isPending: _, pendingContactRequest: __, ...rest } = m as any;
              return rest as ChatMessage;
            }
            return m;
          });
        }
      }
      return updated;
    });
    // Refresh known peers list for sidebar
    const peers = await getKnownPeers();
    setKnownPeers(peers);
  }, [myId]);

  const declineContact = useCallback(async (peerId: string) => {
    peerManager.respondToContactRequest(peerId, "declined");
    const { declinePendingContact } = await import("./history");
    await declinePendingContact(peerId);
    setMessages(prev => {
      const updated = { ...prev };
      delete updated[peerId];
      return updated;
    });
  }, []);

  const deleteContact = useCallback(async (peerId: string) => {
    // Remove all messages from IndexedDB
    const { deleteAllMessagesForPeer } = await import("./history");
    await deleteAllMessagesForPeer(peerId);
    // Remove from IndexedDB known peers
    const { deleteKnownPeer } = await import("./history");
    await deleteKnownPeer(peerId);
    // Remove from peerManager in-memory
    peerManager.removeKnownPeer(peerId);
    // Remove from server DB
    try {
      await fetch("/api/contacts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerPeerId: myId, contactPeerId: peerId }),
      });
    } catch (err) {
      logger.warn("messenger-store", "Failed to remove contact from server:", err);
    }
    // Clear UI state
    setMessages(prev => {
      const updated = { ...prev };
      delete updated[peerId];
      return updated;
    });
    setConnectionStates(prev => {
      const updated = { ...prev };
      delete updated[peerId];
      return updated;
    });
    // Refresh known peers from IndexedDB
    const peers = await getKnownPeers();
    setKnownPeers(peers);
  }, [myId]);

  const refreshKnownPeers = useCallback(async () => {
    const peers = await getKnownPeers();
    setKnownPeers(peers);
  }, []);

  const requestContacts = useCallback(() => {
    peerManager.getContacts();
  }, []);

  const requestPendingContactRequests = useCallback(() => {
    peerManager.getContacts();
  }, []);

  const removePendingContactRequest = useCallback((fromPeerId: string) => {
        setPendingContactRequests(prev => prev.filter(r => r.fromPeerId !== fromPeerId));
  }, []);

  // ── Pinned Messages ──────────────────────────────────────────────────────────

  const pinMessage = useCallback((peerId: string, messageId: string) => {
    logger.info("messenger-store", "[store] pinMessage called for peer: " + String(peerId) + " message: " + String(messageId));

    setPinnedMessages(prev => {
      const peerPinned = prev[peerId] ?? [];
      // Use ref to avoid stale closure — always has latest messages
      const message = messagesRef.current[peerId]?.find(m => m.id === messageId);
      logger.info("messenger-store", "[store] Found message to pin: " + String(message));

      if (!message || peerPinned.some(p => p.id === messageId)) {
        logger.info("messenger-store", '[store] Message not found or already pinned');
        return prev;
      }

      const pinnedData = {
        id: message.id,
        content: message.content,
        fromMe: message.fromMe,
        timestamp: message.timestamp,
        type: message.type,
        fileName: message.fileName,
      };

      // Send pin event to peer
      logger.info("messenger-store", '[store] Sending pin event via peerManager');
      peerManager.sendPinMessage(messageId, message.content, message.fromMe, message.timestamp, message.type, message.fileName);

      return {
        ...prev,
        [peerId]: [...peerPinned, pinnedData],
      };
    });
  }, []);

  const unpinMessage = useCallback((peerId: string, messageId: string) => {
    logger.info("messenger-store", "[store] unpinMessage called for peer: " + String(peerId) + " message: " + String(messageId));

    // Send unpin event to peer
    logger.info("messenger-store", '[store] Sending unpin event via peerManager');
    peerManager.sendUnpinMessage(messageId);

    setPinnedMessages(prev => ({
      ...prev,
      [peerId]: (prev[peerId] ?? []).filter(m => m.id !== messageId),
    }));
  }, []);

  const editMessage = useCallback((peerId: string, messageId: string, newContent: string) => {
    logger.info("messenger-store", "[store] editMessage called for peer: " + String(peerId) + " message: " + String(messageId));

    // Send edit event to peer
    peerManager.sendEditMessage(messageId, newContent, peerId);

    // Update local state and persist to IndexedDB
    setMessages(prev => {
      // Persist to IndexedDB immediately
      updateMessage(messageId, {
        content: newContent,
        isEdited: true,
        editedAt: Date.now(),
      });
      
      // Update UI state
      return {
        ...prev,
        [peerId]: prev[peerId]?.map(m =>
          m.id === messageId
            ? { ...m, content: newContent, isEdited: true, editedAt: Date.now() }
            : m
        ) ?? [],
      };
    });
  }, []);

  const deleteMessage = useCallback((peerId: string, messageId: string) => {
    logger.info("messenger-store", "[store] deleteMessage called for peer: " + String(peerId) + " message: " + String(messageId));

    // Send delete event to peer
    peerManager.sendDeleteMessage(messageId, peerId);

    // Update local state and persist to IndexedDB
    setMessages(prev => {
      const msg = prev[peerId]?.find(m => m.id === messageId);
      
      // Persist to IndexedDB immediately
      if (msg) {
        if (msg.fromMe) {
          // Author deletes - remove from DB
          deleteMessageFromDB(messageId);
        } else {
          // Recipient marks as deleted
          updateMessage(messageId, {
            content: '',
            isDeleted: true,
            deletedAt: Date.now(),
            type: 'text',
          });
        }
      }
      
      // Update UI state - remove for author, mark as deleted for recipient
      return {
        ...prev,
        [peerId]: prev[peerId]?.map(m =>
          m.id === messageId && !m.fromMe
            ? { ...m, content: '', isDeleted: true, deletedAt: Date.now(), type: 'text' as const }
            : m
        ).filter(m => m.id !== messageId || !m.fromMe) ?? [],  // Remove author's message, keep recipient's
      };
    });
  }, []);

  // ── Unread Counts ───────────────────────────────────────────────────────────

  const markChatRead = useCallback((peerId: string) => {
    setUnreadCounts((prev) => {
      if (prev[peerId] === 0 || prev[peerId] === undefined) return prev;
      return { ...prev, [peerId]: 0 };
    });
  }, []);

  const markChatUnread = useCallback((peerId: string) => {
    setUnreadCounts((prev) => {
      const current = prev[peerId] ?? 0;
      if (current > 0) return prev; // already unread
      return { ...prev, [peerId]: 1 };
    });
  }, []);

  // ── Social Recovery ──────────────────────────────────────────────────────────

  const setupRecovery = useCallback(async (
    trustedContacts: Array<{ peerId: string; alias: string }>,
    threshold: number,
    total: number
  ) => {
    if (!myIdentity) throw new Error("Not logged in");
    
    // Get the secret key from secure storage
    const secretKey = await secureGet("secretKey");
    if (!secretKey) throw new Error("Secret key not found. Please re-login.");
    
    // Create recovery shares
    const bundle = createRecoveryShares(secretKey, threshold, total);
    bundle.peerId = myIdentity.peerId;
    bundle.username = myIdentity.username;
    
    // Save recovery data locally
    await saveRecoveryData(bundle);
    
    // Distribute shares to trusted contacts via signaling server
    for (let i = 0; i < trustedContacts.length && i < total; i++) {
      const contact = trustedContacts[i];
      const shareBase64 = bundle.shares[i];
      const shareIndex = i + 1;
      
      // Store share locally on contact's device (via server)
      (peerManager as any).send({ type: "set-trusted-contact", ownerId: peerManager.myPeerId, trustedPeerId: contact.peerId, trustedAlias: contact.alias, shareIndex, shareBase64 });
      
      // Also store locally for backup
      await storeShareForContact(myIdentity.peerId, shareIndex, shareBase64);
    }
    
    logger.info("messenger-store", `[store] Recovery setup: ${threshold} of ${total} shares distributed`);
  }, [myIdentity]);

  const [trustedContacts, setTrustedContacts] = useState<Array<{ peerId: string; alias: string; shareIndex: number }>>([]);

  const getTrustedContacts = useCallback(() => {
    return trustedContacts;
  }, [trustedContacts]);

  useEffect(() => {
    const stored = loadStoredIdentity();
    if (!stored) return;
    const req = indexedDB.open("jimmix-recovery", 1);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("shares")) return;
      const tx = db.transaction("shares", "readonly");
      const getAll = tx.objectStore("shares").getAll();
      getAll.onsuccess = () => {
        const shares = getAll.result as Array<{ ownerPeerId: string; shareIndex: number; shareBase64: string }>;
        const contacts: Array<{ peerId: string; alias: string; shareIndex: number }> = [];
        for (const share of shares) {
          if (share.ownerPeerId === stored.peerId) {
            const peer = knownPeers.find(kp => kp.peerId === share.ownerPeerId);
            contacts.push({ peerId: share.ownerPeerId, alias: peer?.username || stored.username, shareIndex: share.shareIndex });
          }
        }
        setTrustedContacts(contacts);
      };
    };
  }, [knownPeers]);

  const requestRecoveryShares = useCallback(() => {
    (peerManager as any).send({ type: "get-my-shares", peerId: peerManager.myPeerId });
  }, []);

  const recoverAccount = useCallback(async (shares: string[]): Promise<string> => {
    const secretKey = reconstructSecretKey(shares);
    return secretKey;
  }, []);

  const updateProfile = useCallback(async (updates: { displayName?: string; avatar?: string | null; bio?: string }): Promise<void> => {
    saveProfileUpdate({ ...updates, bio: updates.bio ?? null });

    // Update local state
    if (updates.displayName !== undefined || updates.avatar !== undefined || updates.bio !== undefined) {
      const currentIdentity = loadStoredIdentity();
      if (currentIdentity) {
        setMyIdentity(currentIdentity);
        // Update myAlias if displayName changed
        if (updates.displayName) {
          setMyAlias(updates.displayName);
        }
      }
    }
  }, []);

  const updateGroup = useCallback(async (groupId: string, updates: { name?: string; avatar?: string | null }): Promise<void> => {
    // Update group in peerManager
    const updatedGroup = await peerManager.updateGroup(groupId, updates);
    
    // Update local state - handle avatar null case
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        const { avatar, ...restUpdates } = updates;
        const newGroup: GroupInfo = { ...g, ...restUpdates };
        if (avatar !== null && avatar !== undefined) {
          newGroup.avatar = avatar;
        } else if (avatar === null) {
          delete newGroup.avatar;
        }
        return newGroup;
      }
      return g;
    }));
  }, []);

  // ── Block / Archive / Mute ──────────────────────────────────────────────────

  const blockPeer = useCallback(async (peerId: string, alias: string) => {
    const { blockPeer: bp } = await import("./history");
    await bp({ peerId, alias, blockedAt: Date.now() });
  }, []);

  const unblockPeer = useCallback(async (peerId: string) => {
    const { unblockPeer: ubp } = await import("./history");
    await ubp(peerId);
  }, []);

  const getBlockedPeers = useCallback(async () => {
    const { getBlockedPeers: gbp } = await import("./history");
    return gbp();
  }, []);

  const archiveChat = useCallback(async (chatId: string, isGroup: boolean) => {
    const { archiveChat: ac } = await import("./history");
    await ac({ chatId, isGroup, archivedAt: Date.now() });
  }, []);

  const unarchiveChat = useCallback(async (chatId: string) => {
    const { unarchiveChat: uac } = await import("./history");
    await uac(chatId);
  }, []);

  const getArchivedChats = useCallback(async () => {
    const { getArchivedChats: gac } = await import("./history");
    return gac();
  }, []);

  useEffect(() => {
    import("./history").then(({ getMutedChats }) => {
      getMutedChats().then(chats => {
        setMutedChats(new Set(chats.filter(c => !c.mutedUntil || c.mutedUntil > Date.now()).map(c => c.chatId)));
      });
    });
  }, []);

  const muteChat = useCallback(async (chatId: string, isGroup?: boolean) => {
    const { muteChat: mc } = await import("./history");
    await mc({ chatId, isGroup: !!isGroup, mutedAt: Date.now() });
    setMutedChats(prev => new Set(prev).add(chatId));
  }, []);
  const unmuteChat = useCallback(async (chatId: string, _isGroup?: boolean) => {
    const { unmuteChat: uc } = await import("./history");
    await uc(chatId);
    setMutedChats(prev => { const next = new Set(prev); next.delete(chatId); return next; });
  }, []);
  const isMuted = useCallback((chatId: string) => mutedChats.has(chatId), [mutedChats]);

  // ── Pin / Unpin ─────────────────────────────────────────────────────────────

  const pinChat = useCallback(async (peerId: string) => {
    const { pinChat: pc } = await import("./history");
    await pc(peerId);
    await refreshKnownPeers();
  }, [refreshKnownPeers]);

  const unpinChat = useCallback(async (peerId: string) => {
    const { unpinChat: uc } = await import("./history");
    await uc(peerId);
    await refreshKnownPeers();
  }, [refreshKnownPeers]);

  const togglePinChat = useCallback(async (peerId: string) => {
    const { togglePinChat: tpc } = await import("./history");
    const isNowPinned = await tpc(peerId);
    await refreshKnownPeers();
    return isNowPinned;
  }, [refreshKnownPeers]);

  const isPinned = useCallback((peerId: string) => {
    return knownPeers.some(kp => kp.peerId === peerId && kp.isPinned);
  }, [knownPeers]);

  // ── Reactions & Forward ─────────────────────────────────────────────────────

  const addReaction = useCallback(async (peerId: string, messageId: string, emoji: string) => {
    const { addReaction: ar } = await import("./history");
    const msg = messages[peerId]?.find(m => m.id === messageId);
    if (msg) await ar(peerId, messageId, emoji, myAlias);
    setMessages(prev => ({
      ...prev,
      [peerId]: (prev[peerId] || []).map(m => {
        if (m.id !== messageId) return m;
        const reactions = m.reactions || [];
        const existing = reactions.findIndex(r => r.peerId === myAlias);
        if (existing >= 0) {
          if (reactions[existing].emoji === emoji) reactions.splice(existing, 1);
          else reactions[existing].emoji = emoji;
        } else {
          reactions.push({ emoji, peerId, peerAlias: myAlias });
        }
        return { ...m, reactions: [...reactions] };
      }),
    }));
    hapticMedium();
  }, [messages, myAlias]);

  const removeReaction = useCallback(async (peerId: string, messageId: string) => {
    const { removeReaction: rr } = await import("./history");
    await rr(peerId, messageId, myAlias);
    setMessages(prev => ({
      ...prev,
      [peerId]: (prev[peerId] || []).map(m => {
        if (m.id !== messageId) return m;
        return { ...m, reactions: (m.reactions || []).filter(r => r.peerId !== myAlias) };
      }),
    }));
    hapticMedium();
  }, [myAlias]);

  const forwardMessage = useCallback(async (messageId: string, targetPeerId: string) => {
    const sourceMsg = Object.values(messages).flat().find(m => m.id === messageId);
    if (!sourceMsg) return;

    // Find original sender alias
    const originalAlias = sourceMsg.fromMe
      ? (myAlias || "You")
      : sourceMsg.peerId;

    // Send the message
    await sendText(targetPeerId, sourceMsg.content);

    // Find the newly sent message and add forwardedFrom metadata
    setTimeout(() => {
      setMessages((prev) => {
        const targetMsgs = prev[targetPeerId] ?? [];
        if (targetMsgs.length === 0) return prev;

        // Find the last message (most recently sent)
        const lastMsg = targetMsgs[targetMsgs.length - 1];
        if (!lastMsg || !lastMsg.fromMe) return prev;

        return {
          ...prev,
          [targetPeerId]: targetMsgs.map((m) =>
            m.id === lastMsg.id
              ? { ...m, forwardedFrom: { peerId: targetPeerId, alias: originalAlias, originalPeerId: sourceMsg.peerId, originalTimestamp: sourceMsg.timestamp } }
              : m
          ),
        };
      });
    }, 100);
  }, [messages, sendText, myAlias]);

  // ── Notifications ───────────────────────────────────────────────────────────

  const requestNotificationPermission = useCallback(async () => {
    const { requestNotificationPermission: rnp } = await import("./notifications");
    return rnp();
  }, []);

  // ── Search ──────────────────────────────────────────────────────────────────

  const searchMessages = useCallback(async (peerId: string, query: string) => {
    const { searchMessages: sm } = await import("./history");
    const results = await sm(peerId, query);
    return results.map(m => ({ id: m.id, content: m.content, timestamp: m.timestamp }));
  }, []);

  useEffect(() => {
    return () => {
      peerManager.destroy();
    };
  }, []);

  const value: MessengerCtx = {
    myId,
    myAlias,
    myIdentity,
    peers,
    knownPeers,
    activePeerId,
    activeGroupId,
    messages,
    groups,
    groupMessages,
    connectionStates,
    fileProgress,
    initialized,
    signalingConnected,
    pendingUsername,
    pendingContactRequests,
    pinnedMessages,
    peerProfiles,
    typingPeers,
    unreadCounts,
    register,
    finalizeRegistration,
    login,
    resume,
    importBundle,
    getExportBundle,
    logout,
    setActivePeer: setActivePeerId,
    setActiveGroup: setActiveGroupId,
    connectToPeer,
    sendText,
    sendFile: async (peerId: string, file: File, replyToId?: string, replyToContent?: { content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string }) => {
      const msg = await peerManager.sendFile(peerId, file, replyToId);
      if (msg) {
        addMessage(peerId, msg);
        // Toast notification for file/voice transfer
        if (msg.type === "file" && msg.fileMimeType?.startsWith("audio/")) {
          toastVoiceMessageSent();
        } else {
          toastFileTransferComplete("sent", msg.fileName);
        }
        hapticSuccess();
      }
    },
    addKnownPeer,
    loadHistory,
    createGroup: async (name: string, memberPeerIds: string[]) => {
      const group = await peerManager.createGroup(name, memberPeerIds);
      if (group) {
        setGroups(prev => {
          if (prev.find(g => g.id === group.id)) return prev;
          return [...prev, group];
        });
      }
      return group;
    },
    sendGroupText,
    sendGroupFile,
    loadGroupHistory,
    editGroupMessage,
    deleteGroupMessage,
    addGroupMember,
    removeGroupMember,
    leaveGroup,
    sendContactRequest,
    respondToContactRequest,
    acceptContact,
    declineContact,
    deleteContact,
    refreshKnownPeers,
    requestContacts,
    requestPendingContactRequests,
    removePendingContactRequest,
    pinMessage,
    unpinMessage,
    editMessage,
    deleteMessage,
    setupRecovery,
    getTrustedContacts,
    requestRecoveryShares,
    recoverAccount,
    updateProfile,
    updateGroup,
    blockPeer,
    unblockPeer,
    getBlockedPeers,
    archiveChat,
    unarchiveChat,
    getArchivedChats,
    muteChat,
    unmuteChat,
    isMuted,
    pinChat,
    unpinChat,
    togglePinChat,
    isPinned,
    addReaction,
    removeReaction,
    forwardMessage,
    requestNotificationPermission,
    searchMessages,
    markChatRead,
    markChatUnread,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMessenger() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useMessenger must be used inside MessengerProvider");
  return ctx;
}
