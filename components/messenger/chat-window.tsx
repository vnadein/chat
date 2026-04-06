"use client";
import { logger } from "@/lib/logger"

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import {
  Send,
  Paperclip,
  Lock,
  Wifi,
  WifiOff,
  ChevronLeft,
  MoreVertical,
  Image as ImageIcon,
  File as FileIcon,
  X,
  Loader2,
  Mic,
  Square,
  Pin,
  Timer,
  Phone,
  BarChart3,
} from "lucide-react";
import { peerManager, type PeerInfo, type ChatMessage } from "@/lib/peer";
import { useMessenger } from "@/lib/messenger-store";
import { MessageBubble, VoiceMessageProvider } from "./message-bubble";
import { SwipeableMessage } from "./swipeable-message";
import { Avatar } from "./sidebar";
import { cn } from "@/lib/utils";
import { MessageContextMenu, type MessageActions } from "./message-context-menu";
import { ForwardModal } from "./forward-modal";
import { TOFUPanel, useTOFU } from "./tofu-panel";
import { CallWindow } from "./call-window";
import { PollCard, CreatePollModal, type Poll } from "./poll-card";
import { PeerProfilePanel } from "./peer-profile";
import { useTranslation } from "@/lib/i18n";
import { parseMarkdown, escapeHtml } from "@/lib/utils-text";
import { TypingIndicator } from "./typing-indicator";
import { MarkdownToolbar } from "./markdown-toolbar";
import { SmartReplyChips } from "./smart-reply-chips";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { markHintSeen } from "@/lib/hints";
import { toast } from "sonner";
import { Check, Copy, Trash2, Forward, Grid } from "lucide-react";
import { getChatBg, getPatternClass, type ChatBgConfig } from "@/lib/chat-bg";
import { ChatBgSettingsModal } from "./chat-bg-settings";

interface ChatWindowProps {
  peerId: string;
  onBack?: () => void;
}

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

export function ChatWindow({ peerId, onBack }: ChatWindowProps) {
  const { t } = useTranslation();
  const {
    peers,
    knownPeers,
    messages,
    pinnedMessages,
    peerProfiles,
    connectionStates,
    fileProgress,
    sendText,
    sendFile,
    connectToPeer,
    pinMessage,
    unpinMessage,
    editMessage,
    deleteMessage,
    loadHistory,
    acceptContact,
    declineContact,
    deleteContact,
    typingPeers,
    addReaction,
    removeReaction,
    myAlias,
    myId,
    forwardMessage,
  } = useMessenger();

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [filePreview, setFilePreview] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [showFileLimitHint, setShowFileLimitHint] = useState(() => {
    if (typeof window === "undefined") return false;
    const seen = localStorage.getItem("jimmix:hint:file-limit");
    return !seen;
  });
  const [showCall, setShowCall] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [polls, setPolls] = useState<Poll[]>([]);
  // Forward modal state
  const [showForwardModal, setShowForwardModal] = useState(false);
  const [forwardingMessageId, setForwardingMessageId] = useState<string | null>(null);
  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    messageId: string | null;
    position: { x: number; y: number } | null;
    message: {
      id: string;
      fromMe: boolean;
      type: "text" | "file" | "sticker" | "poll" | "location";
      content: string;
      isPinned?: boolean;
      isDeleted?: boolean;
    } | null;
  }>({ messageId: null, position: null, message: null });
  // Reply state
  const [replyTo, setReplyTo] = useState<{
    messageId: string;
    content: string;
    fromMe: boolean;
    type: "text" | "file" | "sticker" | "poll" | "location";
  } | null>(null);
  // Inline editing state
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  // Selection mode state
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(new Set());
  // Self-destruct timer
  const [selfDestructSeconds, setSelfDestructSeconds] = useState<number | null>(null);
  const [showDestructMenu, setShowDestructMenu] = useState(false);
  // Voice recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isRecordingUi, setIsRecordingUi] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  // Chat background state
  const [chatBg, setChatBg] = useState<ChatBgConfig | null>(null);
  const [showBgSettings, setShowBgSettings] = useState(false);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Smart reply chips — throttle
  const [lastSentTimestamp, setLastSentTimestamp] = useState<number | undefined>(undefined);

  // Undo delete message
  const deletedMessageRef = useRef<{ peerId: string; message: ChatMessage } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Load chat background
  useEffect(() => {
    if (peerId) {
      getChatBg(peerId).then(setChatBg);
    }
  }, [peerId]);

  // Find peer in online list first, then in known peers
  const onlinePeer = peers.find((p) => p.peerId === peerId);
  const knownPeer = knownPeers.find((kp) => kp.peerId === peerId);

  // Construct peer info from available sources
  const peer: PeerInfo | undefined = onlinePeer ?? (knownPeer ? {
    peerId: knownPeer.peerId,
    alias: knownPeer.username.startsWith("@") ? knownPeer.username : `@${knownPeer.username}`,
    publicKeyRaw: knownPeer.publicKeyRaw,
    online: false,
    lastSeen: knownPeer.lastSeen,
  } : undefined);

  const peerMessages = messages[peerId] ?? [];
  const connState = connectionStates[peerId];
  const isConnected = connState === "connected";
  const hasPendingContact = peerMessages.some(m => m.isPending && !m.fromMe);
  const pendingContactInfo = peerMessages.find(m => m.isPending && !m.fromMe)?.pendingContactRequest;

  // Track last message count for animation
  const lastMessageCountRef = useRef<number>(0);
  const [animateMessageIds, setAnimateMessageIds] = useState<Set<string>>(new Set());

  // Detect new messages and animate them
  useEffect(() => {
    const currentCount = peerMessages.length;
    if (currentCount > lastMessageCountRef.current) {
      // New messages appeared — get the most recent ones that are fromMe
      const newMessages = peerMessages.slice(lastMessageCountRef.current);
      const sentIds = new Set(newMessages.filter(m => m.fromMe).map(m => m.id));
      if (sentIds.size > 0) {
        setAnimateMessageIds(sentIds);
        // Clear animation after animation completes
        setTimeout(() => setAnimateMessageIds(new Set()), 500);
      }
    }
    lastMessageCountRef.current = currentCount;
  }, [peerMessages]);

  // Scroll to bottom when messages change or when peer is selected
  useEffect(() => {
    // Use setTimeout to ensure DOM is fully updated
    const timer = setTimeout(() => {
      if (messagesContainerRef.current) {
        messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [peerMessages.length, peerId]);

  // Handle hash-based message linking (#msg-{messageId})
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#msg-')) {
        const messageId = hash.slice(5); // Remove '#msg-'
        const timer = setTimeout(() => {
          const element = document.getElementById(`msg-${messageId}`);
          if (element) {
            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            // Add highlight animation with pulse effect
            element.classList.add('message-highlighted');
            setTimeout(() => element.classList.remove('message-highlighted'), 3000);
          }
        }, 100);
        return () => clearTimeout(timer);
      }
    };

    // Handle initial hash on mount
    handleHashChange();

    // Listen for hash changes
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      // Clean up any remaining highlight when component unmounts
      const highlighted = document.querySelector('.message-highlighted');
      if (highlighted) highlighted.classList.remove('message-highlighted');
    };
  }, [peerId, peerMessages.length]);

  // Send read receipt when viewing chat
  useEffect(() => {
    if (peerId && isConnected && peerMessages.length > 0) {
      const unreadMessages = peerMessages.filter(m => !m.fromMe && m.status !== "read");
      if (unreadMessages.length > 0) {
        peerManager.sendReadReceipt(peerId, unreadMessages.map(m => m.id));
      }
    }
  }, [peerId, isConnected, peerMessages.length]);

  // Also scroll when connection state changes to connected
  useEffect(() => {
    if (isConnected && peerMessages.length > 0) {
      const timer = setTimeout(() => {
        if (messagesContainerRef.current) {
          messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isConnected, peerMessages.length, peerId]);

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
  }, [text]);

  const handleConnect = useCallback(async () => {
    setIsConnecting(true);
    await connectToPeer(peerId);
    setTimeout(() => setIsConnecting(false), 3000);
  }, [connectToPeer, peerId]);

  const handleSendText = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed || !isConnected || sending) return;
    setSending(true);
    setLastSentTimestamp(Date.now());
    setText("");
    peerManager.sendTyping(peerId, false);
    const replyContent = replyTo ? (() => {
      const msg = peerMessages.find(m => m.id === replyTo.messageId);
      return msg ? { content: msg.content, fromMe: msg.fromMe, type: msg.type, fileName: msg.fileName, fileDataUrl: msg.fileDataUrl } : { content: "Message", fromMe: false };
    })() : undefined;
    await sendText(peerId, trimmed, replyTo?.messageId, replyContent, selfDestructSeconds ? Date.now() + selfDestructSeconds * 1000 : undefined);
    setReplyTo(null);
    setSending(false);
    textareaRef.current?.focus();
  }, [text, isConnected, sending, sendText, peerId, replyTo, peerMessages]);

  const handleSendFile = useCallback(async () => {
    if (!filePreview || !isConnected) return;
    setSending(true);
    // Send file with reply (getReplyContent called inline to avoid hoisting)
    const replyContent = replyTo ? (() => {
      const msg = peerMessages.find(m => m.id === replyTo.messageId);
      return msg ? { content: msg.content, fromMe: msg.fromMe, type: msg.type, fileName: msg.fileName, fileDataUrl: msg.fileDataUrl } : undefined;
    })() : undefined;
    await sendFile(peerId, filePreview, replyTo?.messageId, replyContent);
    setFilePreview(null);
    setReplyTo(null);
    setSending(false);
  }, [filePreview, isConnected, sendFile, peerId, replyTo, peerMessages]);

  const retryFailedMessage = useCallback(async (messageId: string) => {
    const failedMsg = peerMessages.find(m => m.id === messageId);
    if (!failedMsg || failedMsg.status !== "failed") return;

    // Update status to "sent" optimistically
    const optimisticUpdate = { ...failedMsg, status: "sent" as const };
    // We'll update via addMessage after resend

    if (failedMsg.type === "text") {
      const replyContent = failedMsg.replyTo ? {
        content: failedMsg.replyTo.content,
        fromMe: failedMsg.replyTo.fromMe,
        type: failedMsg.replyTo.type,
        fileName: failedMsg.replyTo.fileName,
        fileDataUrl: failedMsg.replyTo.fileDataUrl,
      } : undefined;
      await sendText(peerId, failedMsg.content, failedMsg.replyTo?.messageId, replyContent, failedMsg.expiresAt);
    } else if (failedMsg.type === "file" && failedMsg.fileDataUrl) {
      // Convert data URL back to File for retry
      try {
        const response = await fetch(failedMsg.fileDataUrl);
        const blob = await response.blob();
        const file = new File([blob], failedMsg.fileName || "file", { type: failedMsg.fileMimeType || "application/octet-stream" });
        const replyContent = failedMsg.replyTo ? {
          content: failedMsg.replyTo.content,
          fromMe: failedMsg.replyTo.fromMe,
          type: failedMsg.replyTo.type,
          fileName: failedMsg.replyTo.fileName,
          fileDataUrl: failedMsg.replyTo.fileDataUrl,
        } : undefined;
        await sendFile(peerId, file, failedMsg.replyTo?.messageId, replyContent);
      } catch (err) {
        logger.error("chat-window", "Failed to retry file send:", err);
      }
    }
  }, [peerMessages, sendText, sendFile, peerId]);

  // ── Undo delete message ─────────────────────────────────────────────────────

  const handleUndoDelete = useCallback(() => {
    const deleted = deletedMessageRef.current;
    if (!deleted || deleted.peerId !== peerId) return;

    const { message } = deleted;

    // Restore message in IndexedDB
    import("@/lib/history").then(({ saveMessage }) => {
      saveMessage({
        id: message.id,
        peerId: message.peerId,
        fromMe: message.fromMe,
        content: message.content,
        type: message.type,
        timestamp: message.timestamp,
        status: message.status === "failed" || message.status === "queued" ? "sent" : message.status,
        fileName: message.fileName,
        fileSize: message.fileSize,
        fileMimeType: message.fileMimeType,
        fileDataUrl: message.fileDataUrl,
        isEdited: message.isEdited,
        editedAt: message.editedAt,
        isDeleted: false,
        deletedAt: undefined,
        replyTo: message.replyTo,
      }).then(() => {
        // Reload history to reflect restored message
        loadHistory(peerId);
      });
    });

    // Clear ref and timer
    deletedMessageRef.current = null;
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    toast.success("Message restored");
  }, [peerId, loadHistory]);

  // ── Smart reply chips send ──────────────────────────────────────────────────

  const handleSmartReplySend = useCallback(async (text: string) => {
    if (!isConnected || sending) return;
    setSending(true);
    setLastSentTimestamp(Date.now());

    const replyContent = replyTo ? (() => {
      const msg = peerMessages.find(m => m.id === replyTo.messageId);
      return msg ? { content: msg.content, fromMe: msg.fromMe, type: msg.type, fileName: msg.fileName, fileDataUrl: msg.fileDataUrl } : undefined;
    })() : undefined;

    await sendText(peerId, text, replyTo?.messageId, replyContent, selfDestructSeconds ? Date.now() + selfDestructSeconds * 1000 : undefined);
    setReplyTo(null);
    setSending(false);
    textareaRef.current?.focus();
  }, [isConnected, sending, sendText, peerId, replyTo, peerMessages, selfDestructSeconds]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > MAX_FILE_SIZE) {
      setFileError(`File too large (max 50 MB)`);
      return;
    }
    setFileError("");
    setFilePreview(f);
    setShowAttach(false);
    e.target.value = "";
  };

  // Find reply-to message content for display
  const getReplyContent = useCallback((messageId: string): { content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string } => {
    // Search in current peer messages
    const msg = peerMessages.find(m => m.id === messageId);
    if (msg) {
      return { 
        content: msg.content, 
        fromMe: msg.fromMe,
        type: msg.type,
        fileName: msg.fileName,
        fileDataUrl: msg.fileDataUrl,
      };
    }
    return { content: "Message", fromMe: false };
  }, [peerMessages]);

  // ── Context Menu Actions ───────────────────────────────────────────────────

  const handleContextMenu = useCallback((
    e: React.MouseEvent,
    messageId: string,
    message: { id: string; fromMe: boolean; type: "text" | "file" | "sticker" | "poll" | "location"; content: string; isPinned?: boolean; isDeleted?: boolean }
  ) => {
    e.preventDefault();
    e.stopPropagation();

    setContextMenu({
      messageId,
      position: { x: e.clientX, y: e.clientY },
      message,
    });
  }, []);

  const messageActions: MessageActions = {
    onReply: () => {
      if (contextMenu.message) {
        setReplyTo({
          messageId: contextMenu.message.id,
          content: contextMenu.message.content,
          fromMe: contextMenu.message.fromMe,
          type: contextMenu.message.type,
        });
        // Focus input after reply
        setTimeout(() => {
          textareaRef.current?.focus();
        }, 50);
      }
    },
    onEdit: () => {
      if (contextMenu.messageId && contextMenu.message?.fromMe && contextMenu.message?.type === "text") {
        setEditingMessageId(contextMenu.messageId);
        closeContextMenu();
      }
    },
    onDelete: () => {
      if (contextMenu.messageId) {
        // For deleted messages, just remove from local view
        if (contextMenu.message?.isDeleted) {
          // Dispatch custom event to remove from store
          window.dispatchEvent(new CustomEvent('remove-message', {
            detail: { peerId, messageId: contextMenu.messageId }
          }));
        } else {
          // For normal messages, delete for everyone with undo
          const msg = peerMessages.find(m => m.id === contextMenu.messageId);
          if (!msg) return;

          // Store the deleted message for potential undo
          deletedMessageRef.current = { peerId, message: msg };

          // Clear any existing undo timer
          if (undoTimerRef.current) {
            clearTimeout(undoTimerRef.current);
          }

          // Delete the message
          deleteMessage(peerId, contextMenu.messageId);

          // Show undo toast
          toast("Message deleted", {
            description: msg.content.slice(0, 80) + (msg.content.length > 80 ? "…" : ""),
            duration: 3000,
            action: {
              label: "Undo",
              onClick: () => {
                handleUndoDelete();
              },
            },
          });
        }
      }
    },
    onPin: () => {
      if (contextMenu.messageId) {
        const isPinned = pinnedMessages[peerId]?.some(m => m.id === contextMenu.messageId);
        if (isPinned) {
          unpinMessage(peerId, contextMenu.messageId);
        } else {
          pinMessage(peerId, contextMenu.messageId);
        }
      }
    },
    onCopy: () => {
      // Copy handled in component
    },
    onCopyLink: () => {
      if (contextMenu.messageId) {
        const url = `${window.location.origin}${window.location.pathname}#msg-${contextMenu.messageId}`;
        navigator.clipboard.writeText(url).then(() => {
          toast("Link copied to clipboard");
        }).catch(() => {
          toast.error("Failed to copy link");
        });
      }
    },
    onForward: () => {
      if (contextMenu.messageId) {
        setForwardingMessageId(contextMenu.messageId);
        setShowForwardModal(true);
      }
    },
    onDeleteContact: async () => {
      const peer = peers.find(p => p.peerId === peerId) || knownPeers.find(kp => kp.peerId === peerId);
      const alias = peer ? ('alias' in peer ? peer.alias : peer.username) : peerId;
      if (confirm(`Delete ${alias} from contacts? This will also delete all messages.`)) {
        await deleteContact(peerId);
        if (onBack) onBack();
      }
    },
    onSave: async () => {
      if (!contextMenu.messageId) return;
      const msg = peerMessages.find(m => m.id === contextMenu.messageId);
      if (!msg) return;

      const { saveSavedMessage } = await import("@/lib/history");
      const onlinePeer = peers.find(p => p.peerId === peerId);
      const knownPeer = knownPeers.find(kp => kp.peerId === peerId);
      const originalAlias = ('alias' in (onlinePeer || {}) ? (onlinePeer as any)?.alias : undefined)
        || ('username' in (knownPeer || {}) ? (knownPeer as any)?.username : undefined)
        || peerId;

      const savedMsg = {
        id: msg.id,
        fromMe: msg.fromMe,
        content: msg.content,
        type: msg.type,
        fileName: msg.fileName,
        fileSize: msg.fileSize,
        fileMimeType: msg.fileMimeType,
        fileDataUrl: msg.fileDataUrl,
        timestamp: msg.timestamp,
        status: (msg.status === "failed" ? "sent" : msg.status) as "sent" | "delivered" | "read",
        isEdited: msg.isEdited,
        editedAt: msg.editedAt,
        replyTo: msg.replyTo,
        reactions: msg.reactions,
        forwardedFrom: msg.forwardedFrom,
        originalPeerId: peerId,
        originalFromAlias: originalAlias,
        savedAt: Date.now(),
      };

      await saveSavedMessage(savedMsg);
      toast("Message saved", { description: "Added to Saved Messages" });

      // Refresh saved messages count in sidebar
      window.dispatchEvent(new CustomEvent("jimmix:refresh-saved-count"));
    },
  };

  const closeContextMenu = useCallback(() => {
    setContextMenu({ messageId: null, position: null, message: null });
  }, []);

  // ── Inline Edit Save ────────────────────────────────────────────────────────

  const handleEditSave = useCallback((newContent: string) => {
    if (editingMessageId) {
      editMessage(peerId, editingMessageId, newContent);
      setEditingMessageId(null);
    }
  }, [editingMessageId, editMessage, peerId]);

  const handleEditCancel = useCallback(() => {
    setEditingMessageId(null);
  }, []);

  // ── Selection Mode ──────────────────────────────────────────────────────────

  const enterSelectionMode = useCallback(() => {
    setIsSelectionMode(true);
    setSelectedMessageIds(new Set());
  }, []);

  const exitSelectionMode = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedMessageIds(new Set());
  }, []);

  const toggleMessageSelection = useCallback((messageId: string) => {
    setSelectedMessageIds(prev => {
      const next = new Set(prev);
      if (next.has(messageId)) {
        next.delete(messageId);
      } else {
        next.add(messageId);
      }
      return next;
    });
  }, []);

  const handleBulkDelete = useCallback(() => {
    if (selectedMessageIds.size === 0) return;
    for (const id of selectedMessageIds) {
      deleteMessage(peerId, id);
    }
    toast(`Deleted ${selectedMessageIds.size} message${selectedMessageIds.size > 1 ? 's' : ''}`);
    exitSelectionMode();
  }, [selectedMessageIds, deleteMessage, peerId, exitSelectionMode]);

  const handleBulkCopy = useCallback(async () => {
    const selectedMessages = peerMessages.filter(m => selectedMessageIds.has(m.id) && m.type === "text");
    const text = selectedMessages.map(m => m.content).join("\n\n");
    if (text) {
      await navigator.clipboard.writeText(text);
      toast("Copied to clipboard");
    }
    exitSelectionMode();
  }, [selectedMessageIds, peerMessages, exitSelectionMode]);

  const handleBulkForward = useCallback(() => {
    if (selectedMessageIds.size === 0) return;
    // For bulk forward, we'll forward the first selected message
    // TODO: implement bulk forward in ForwardModal
    const firstId = Array.from(selectedMessageIds)[0];
    setForwardingMessageId(firstId);
    setShowForwardModal(true);
    exitSelectionMode();
  }, [selectedMessageIds, exitSelectionMode]);

  // Handle click outside to exit selection mode
  const handleMessagesContainerClick = useCallback((e: React.MouseEvent) => {
    if (isSelectionMode) {
      const target = e.target as HTMLElement;
      // Only exit if clicking on the container itself (not on messages)
      if (target === e.currentTarget) {
        exitSelectionMode();
      }
    }
  }, [isSelectionMode, exitSelectionMode]);

  // ── Voice recording ─────────────────────────────────────────────────────────

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const audioFile = new File([audioBlob], `voice-message-${Date.now()}.webm`, {
          type: "audio/webm",
        });
        // Stop all tracks to release microphone
        stream.getTracks().forEach((track) => track.stop());
        // Send the audio file with reply if exists
        if (isConnected && audioFile.size > 0) {
          setSending(true);
          const replyContent = replyTo ? (() => {
            const msg = peerMessages.find(m => m.id === replyTo.messageId);
            return msg ? { content: msg.content, fromMe: msg.fromMe, type: msg.type, fileName: msg.fileName, fileDataUrl: msg.fileDataUrl } : undefined;
          })() : undefined;
          await sendFile(peerId, audioFile, replyTo?.messageId, replyContent);
          setReplyTo(null);
          setSending(false);
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
      setIsRecordingUi(true);
      setRecordingTime(0);

      // Timer for recording duration
      recordingTimerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      logger.error("chat-window", "Failed to start recording:", err);
      setIsRecordingUi(false);
    }
  }, [isConnected, peerId, sendFile, replyTo, peerMessages]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setIsRecordingUi(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setRecordingTime(0);
    }
  }, [isRecording]);

  const formatRecordingTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  // Group messages by date — memoized to avoid unnecessary re-renders
  const groupedMessages = useMemo(() => groupByDate(peerMessages), [peerMessages]);

  if (!peer) {
    return (
      <div className="flex-1 flex items-center justify-center bg-chat-bg">
        <p className="text-muted-foreground text-sm">Peer not found</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full animate-page-fade relative overflow-hidden">
      {/* Chat background layer */}
      <div
        className={cn(
          "absolute inset-0 bg-chat-bg transition-all duration-300",
          chatBg?.customImage && "bg-cover bg-center",
          chatBg?.pattern && chatBg.pattern !== "none" && getPatternClass(chatBg.pattern)
        )}
        style={chatBg?.customImage ? { backgroundImage: `url(${chatBg.customImage})` } : undefined}
        aria-hidden="true"
      />
      {/* Content layer */}
      <div className="relative z-10 flex flex-col h-full">
      {/* Top bar */}
      <header className="flex items-center gap-3 px-4 py-2.5 bg-topbar-bg text-topbar-fg border-b border-border shadow-sm z-10">
        {onBack && (
          <button
            onClick={onBack}
            className="min-h-[44px] min-w-[44px] p-1 rounded-lg hover:bg-topbar-fg/10 transition mr-1 md:hidden flex items-center justify-center"
            aria-label="Back to contacts"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
        <button
          onClick={() => setShowProfile(true)}
          className="rounded-full hover:opacity-90 transition shrink-0"
          aria-label={`Открыть профиль ${peer.alias}`}
        >
          <Avatar alias={peer.alias} size="sm" />
        </button>
        <button
          onClick={() => setShowProfile(true)}
          className="flex-1 min-w-0 text-left"
          aria-label={`Открыть профиль ${peer.alias}`}
        >
          <div className="text-sm font-semibold leading-tight truncate">{peer.alias}</div>
          <div className="flex items-center gap-1.5 text-xs opacity-80">
            {isConnected ? (
              <>
                <Wifi className="w-3 h-3" />
                <span>Connected · Encrypted</span>
              </>
            ) : (
              <>
                <WifiOff className={cn("w-3 h-3", connState === "connecting" && "animate-connection-pulse")} />
                <span>{connState === "connecting" ? "Connecting…" : "Offline"}</span>
              </>
            )}
          </div>
        </button>
        <div className="flex items-center gap-1">
          {/* Recording indicator */}
          {isRecordingUi && (
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-destructive/10 mr-2">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-destructive opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-destructive"></span>
              </span>
              <span className="text-xs font-medium text-destructive">Recording</span>
            </div>
          )}
          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-topbar-fg/10" data-tour-target="e2ee-badge">
            <Lock className="w-3 h-3" />
            <span className="text-xs font-medium">E2EE</span>
          </div>
          {/* Background settings button */}
          <button
            onClick={() => setShowBgSettings(true)}
            className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-topbar-fg/10 transition flex items-center justify-center"
            title="Chat background"
            aria-label="Change chat background"
          >
            <Grid className="w-4 h-4 text-topbar-fg/80" />
          </button>
          {/* Self-destruct timer */}
          <div className="relative">
            <TooltipProvider delayDuration={400}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setShowDestructMenu(!showDestructMenu)}
                    className={cn(
                      "min-h-[44px] min-w-[44px] p-1.5 rounded-lg transition flex items-center justify-center",
                      selfDestructSeconds ? "bg-amber-500/20" : "hover:bg-topbar-fg/10"
                    )}
                    title={selfDestructSeconds ? `Self-destruct: ${selfDestructSeconds}s` : "Self-destruct timer"}
                  >
                    <Timer className={cn("w-4 h-4", selfDestructSeconds ? "text-amber-400" : "text-topbar-fg/80")} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-[220px] text-center">
                  Messages auto-delete after being read
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {showDestructMenu && (
              <div className="absolute right-0 top-full mt-2 bg-popover border border-border rounded-xl shadow-lg overflow-y-auto p-1.5 z-20 min-w-[224px]">
                <button
                  className="min-h-[44px] flex items-center gap-2 rounded-lg px-2.5 text-xs text-popover-foreground hover:bg-accent hover:text-accent-foreground transition w-full"
                  onClick={() => { setSelfDestructSeconds(null); setShowDestructMenu(false); }}
                >
                  <Timer className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="flex-1 text-left">Off</span>
                </button>
                {[5, 30, 60, 300, 3600].map((sec) => (
                  <button
                    key={sec}
                    className="min-h-[44px] flex items-center gap-2 rounded-lg px-2.5 text-xs text-popover-foreground hover:bg-accent hover:text-accent-foreground transition w-full"
                    onClick={() => { setSelfDestructSeconds(sec); setShowDestructMenu(false); }}
                  >
                    <Timer className="size-3.5 text-muted-foreground shrink-0" />
                    <span className="flex-1 text-left">{sec < 60 ? `${sec}s` : `${sec / 60}m`}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button onClick={() => setShowCall(true)} className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-topbar-fg/10 transition flex items-center justify-center" aria-label="Start a call">
            <Phone className="w-4 h-4" aria-hidden="true" />
          </button>
          <button className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-topbar-fg/10 transition flex items-center justify-center" aria-label="More options">
            <MoreVertical className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Connection banner */}
      {!isConnected && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 px-4 py-2 flex items-center justify-between text-amber-700 dark:text-amber-400" role="alert">
          <span className="text-xs">
            {connState === "connecting" ? "Establishing encrypted connection…" : "Not connected to this peer."}
          </span>
          {connState !== "connecting" && (
            <button
              onClick={handleConnect}
              disabled={isConnecting}
              className="text-xs font-medium underline hover:no-underline disabled:opacity-50"
              aria-label="Connect to peer"
            >
              {isConnecting ? "Connecting…" : "Connect"}
            </button>
          )}
        </div>
      )}

      {/* Pinned messages */}
      {pinnedMessages[peerId]?.length > 0 && (
        <div className="bg-primary/5 border-b border-primary/20 px-4 py-2">
          <div className="flex items-center gap-2 mb-2">
            <Pin className="w-3.5 h-3.5 text-primary" />
            <span className="text-xs font-semibold text-primary">Pinned Messages</span>
          </div>
          <div className="space-y-1">
            {pinnedMessages[peerId].map((msg) => (
              <div
                key={msg.id}
                className="text-xs text-foreground bg-muted/50 rounded-lg px-2 py-1.5 flex items-start justify-between gap-2 cursor-pointer hover:bg-muted/80 transition"
                onClick={() => {
                  // Scroll to the pinned message
                  const element = document.getElementById(`msg-${msg.id}`);
                  if (element) {
                    element.scrollIntoView({ behavior: "smooth", block: "center" });
                    element.classList.add("animate-pulse");
                    setTimeout(() => element.classList.remove("animate-pulse"), 1000);
                  }
                }}
              >
                <span className="truncate flex-1">{msg.content}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    unpinMessage(peerId, msg.id);
                  }}
                  className="min-h-[44px] min-w-[44px] p-1 rounded-lg text-muted-foreground hover:text-foreground shrink-0 flex items-center justify-center"
                  aria-label={`Unpin message: ${msg.content.slice(0, 30)}`}
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bulk Actions Bar (Selection Mode) */}
      {isSelectionMode && (
        <div className="bg-blue-500 dark:bg-blue-600 text-white px-4 py-2.5 flex items-center gap-3 border-b border-blue-600 dark:border-blue-700 shadow-md">
          <button
            onClick={exitSelectionMode}
            className="min-h-[44px] min-w-[44px] p-2 rounded-lg hover:bg-white/10 transition flex items-center justify-center shrink-0"
            aria-label="Cancel selection"
          >
            <X className="w-5 h-5" />
          </button>
          <span className="text-sm font-medium flex-1">
            {selectedMessageIds.size} selected
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={handleBulkCopy}
              disabled={selectedMessageIds.size === 0}
              className="min-h-[44px] min-w-[44px] p-2 rounded-lg hover:bg-white/10 transition flex flex-col items-center justify-center gap-0.5 disabled:opacity-50"
              aria-label="Copy selected"
            >
              <Copy className="w-4 h-4" />
              <span className="text-xxs">Copy</span>
            </button>
            <button
              onClick={handleBulkForward}
              disabled={selectedMessageIds.size === 0}
              className="min-h-[44px] min-w-[44px] p-2 rounded-lg hover:bg-white/10 transition flex flex-col items-center justify-center gap-0.5 disabled:opacity-50"
              aria-label="Forward selected"
            >
              <Forward className="w-4 h-4" />
              <span className="text-xxs">Forward</span>
            </button>
            <button
              onClick={handleBulkDelete}
              disabled={selectedMessageIds.size === 0}
              className="min-h-[44px] min-w-[44px] p-2 rounded-lg hover:bg-white/10 transition flex flex-col items-center justify-center gap-0.5 disabled:opacity-50"
              aria-label="Delete selected"
            >
              <Trash2 className="w-4 h-4" />
              <span className="text-xxs">Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* Messages */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-1"
        role="log"
        aria-label="Messages"
        aria-live="polite"
        onClick={handleMessagesContainerClick}
      >
        {/* Accept/Decline banner for pending contact requests */}
        {hasPendingContact && pendingContactInfo && (
          <div className="mb-4 p-4 bg-primary/5 border border-primary/20 rounded-xl text-center">
            <div className="flex items-center justify-center gap-2 mb-2">
              <Lock className="w-4 h-4 text-primary" />
              <span className="text-sm font-medium text-foreground">
                {pendingContactInfo.fromAlias} wants to start a chat
              </span>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              Accept to connect and start messaging
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => acceptContact(peerId, pendingContactInfo.fromAlias, pendingContactInfo.fromPublicKey)}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition"
                aria-label={`Accept contact request from ${pendingContactInfo.fromAlias}`}
              >
                Accept
              </button>
              <button
                onClick={() => declineContact(peerId)}
                className="px-4 py-2 bg-destructive text-destructive-foreground rounded-lg text-sm font-medium hover:bg-destructive/90 transition"
                aria-label={`Decline contact request from ${pendingContactInfo.fromAlias}`}
              >
                Decline
              </button>
            </div>
          </div>
        )}

        {peerMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
              <Lock className="w-7 h-7 text-primary" strokeWidth={1.5} />
            </div>
            <div>
              <p className="font-medium text-foreground text-sm">Messages are end-to-end encrypted</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                No one outside this chat can read your messages, not even Jimmix.
              </p>
            </div>
          </div>
        ) : (
          <VoiceMessageProvider>
            {groupedMessages.map(({ date, msgs }) => (
              <div key={date}>
                <div className="flex items-center justify-center my-4">
                  <span className="text-xs text-timestamp bg-muted/70 rounded-full px-3 py-0.5">{date}</span>
                </div>
                <div className="space-y-1.5">
                  {msgs.map((msg, index) => {
                    const nextMessages = msgs.slice(index + 1);
                    const nextVoiceMessage = nextMessages.find(m =>
                      m.type === "file" && (m.fileMimeType ?? "").startsWith("audio/")
                    );

                    const handleSwipeReply = () => {
                      setReplyTo({
                        messageId: msg.id,
                        content: msg.content,
                        fromMe: msg.fromMe,
                        type: msg.type,
                      });
                      setTimeout(() => textareaRef.current?.focus(), 50);
                    };

                    return (
                      <SwipeableMessage
                        key={msg.id}
                        onReply={handleSwipeReply}
                        alias={msg.fromMe ? (myAlias || "You") : (peerProfiles[peerId]?.displayName || peer.alias)}
                      >
                        <MessageBubble
                          message={msg}
                          peerAlias={peerProfiles[peerId]?.displayName || peer.alias}
                          nextVoiceMessageId={nextVoiceMessage?.id ?? null}
                          onContextMenu={(e) => handleContextMenu(e, msg.id, msg)}
                          onAddReaction={(emoji) => addReaction(peerId, msg.id, emoji)}
                          onRemoveReaction={() => removeReaction(peerId, msg.id)}
                          onRetry={() => retryFailedMessage(msg.id)}
                          myAlias={myAlias}
                          animateMessage={animateMessageIds.has(msg.id)}
                          onEdit={handleEditSave}
                          isEditing={editingMessageId === msg.id}
                          onCancelEdit={handleEditCancel}
                          isSelected={selectedMessageIds.has(msg.id)}
                          onToggleSelect={() => toggleMessageSelection(msg.id)}
                          isSelectionMode={isSelectionMode}
                          onLongPress={enterSelectionMode}
                        />
                      </SwipeableMessage>
                    );
                  })}
                </div>
              </div>
            ))}
          </VoiceMessageProvider>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Typing indicator */}
      <TypingIndicator
        typingNames={typingPeers[peerId] ? [peer?.alias ?? 'Someone'] : []}
        className="px-4"
      />

      {/* File transfer progress indicators */}
      {Object.entries(fileProgress)
        .filter(([key]) => key.startsWith(peerId))
        .map(([key, progress]) => (
          <div key={key} className="px-4 py-1.5 bg-primary/5 border-t border-border">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Transferring file…</span>
              <div className="flex-1 bg-muted rounded-full h-1">
                <div
                  className="bg-primary h-1 rounded-full transition-all"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
              <span className="text-xs text-muted-foreground">{Math.round(progress * 100)}%</span>
            </div>
          </div>
        ))}

      {/* File preview banner */}
      {filePreview && (
        <div className="px-4 py-2 bg-primary/5 border-t border-border flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            {filePreview.type.startsWith("image/") ? (
              <ImageIcon className="w-4 h-4 text-primary" />
            ) : (
              <FileIcon className="w-4 h-4 text-primary" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-medium text-foreground truncate">{filePreview.name}</div>
            <div className="text-xs text-muted-foreground">
              {(filePreview.size / 1024).toFixed(0)} KB
            </div>
          </div>
          <button
            onClick={() => setFilePreview(null)}
            className="min-h-[44px] min-w-[44px] p-1 rounded-lg hover:bg-muted transition text-muted-foreground flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            onClick={handleSendFile}
            disabled={!isConnected || sending}
            className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 transition"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Send"}
          </button>
        </div>
      )}

      {fileError && (
        <div className="px-4 py-1.5 bg-destructive/10 border-t border-destructive/20 text-xs text-destructive">
          {fileError}
        </div>
      )}

      {/* Input bar */}
      <div className="px-3 py-3 bg-sidebar-bg border-t border-border">
        {/* Smart reply chips */}
        <div className="px-1 mb-1">
          <SmartReplyChips
            onSelect={handleSmartReplySend}
            lastSentTimestamp={lastSentTimestamp}
          />
        </div>

        {/* Reply preview */}
        {replyTo && (
          <div className="flex items-center gap-2 px-3 py-2 mb-2 bg-muted/50 rounded-xl border border-border">
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium text-primary mb-0.5">
                {replyTo.fromMe ? "You" : peer?.alias}
              </div>
              <div className="text-xs text-muted-foreground truncate">
                {replyTo.type === "file" ? `📎 ${replyTo.content}` : replyTo.content}
              </div>
            </div>
            <button
              onClick={() => setReplyTo(null)}
              className="min-h-[44px] min-w-[44px] p-1 rounded-lg hover:bg-muted transition text-muted-foreground flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-2">
          {/* Attach button */}
          <div className="relative">
            <button
              onClick={() => setShowAttach(!showAttach)}
              className="min-h-[44px] min-w-[44px] p-2.5 rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground transition shrink-0 flex items-center justify-center"
            >
              <Paperclip className="w-5 h-5" />
            </button>
            {showAttach && (
              <div className="absolute bottom-full left-0 mb-2 bg-popover border border-border rounded-xl shadow-lg overflow-y-auto p-1.5 z-20 min-w-[224px]">
                <button
                  className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-popover-foreground hover:bg-accent hover:text-accent-foreground transition w-full"
                  onClick={() => { fileInputRef.current?.click(); }}
                >
                  <ImageIcon className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="flex-1 text-left">Image / Video</span>
                </button>
                <button
                  className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-popover-foreground hover:bg-accent hover:text-accent-foreground transition w-full"
                  onClick={() => { fileInputRef.current?.click(); }}
                >
                  <FileIcon className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="flex-1 text-left">Any File</span>
                </button>
                <button
                  className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-popover-foreground hover:bg-accent hover:text-accent-foreground transition w-full"
                  onClick={() => { setShowPollModal(true); setShowAttach(false); }}
                >
                  <BarChart3 className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="flex-1 text-left">Create Poll</span>
                </button>
                {/* File size limit hint — shown once */}
                {showFileLimitHint && (
                  <div className="mx-1.5 mt-1 px-2.5 py-2 rounded-lg bg-muted/80 border border-border text-xs text-muted-foreground animate-tour-tooltip-in">
                    <span className="font-medium text-foreground">📎 Max file size:</span> 50 MB per file
                    <button
                      onClick={() => {
                        setShowFileLimitHint(false);
                        markHintSeen("file-limit");
                      }}
                      className="ml-2 text-muted-foreground hover:text-foreground transition"
                      aria-label="Dismiss hint"
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={handleFileSelect}
          />

          {/* Peer typing indicator */}
          {/* TODO: integrate with peerManager typing events */}

          {/* Text input */}
          <div className="flex-1 bg-muted rounded-2xl flex flex-col">
            <MarkdownToolbar textareaRef={textareaRef} />
            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                peerManager.sendTyping(peerId, e.target.value.length > 0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSendText();
                }
                if (e.key === "Escape") {
                  setReplyTo(null);
                }
              }}
              placeholder={isConnected ? "Message…" : "Connect to start chatting"}
              disabled={!isConnected || isRecordingUi}
              rows={1}
              className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground resize-none focus:outline-none leading-relaxed max-h-28 disabled:opacity-50 whitespace-pre-wrap px-3 py-2 rounded-b-2xl"
              style={{ overflow: "hidden" }}
            />
          </div>

          {/* Voice/Send button */}
          {isRecordingUi ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-mono w-10 text-right">
                {formatRecordingTime(recordingTime)}
              </span>
              <button
                onClick={stopRecording}
                className="min-h-[44px] min-w-[44px] p-2.5 rounded-xl bg-destructive text-destructive-foreground hover:opacity-90 active:scale-95 transition shrink-0 flex items-center justify-center"
              >
                <Square className="w-5 h-5 fill-current" />
              </button>
            </div>
          ) : (
            <button
              onClick={text.trim() ? handleSendText : startRecording}
              disabled={!isConnected || sending}
              className={cn(
                "min-h-[44px] min-w-[44px] p-2.5 rounded-xl transition shrink-0 flex items-center justify-center",
                isConnected && !sending
                  ? "bg-primary text-primary-foreground hover:opacity-90 active:scale-95"
                  : "bg-muted text-muted-foreground"
              )}
              title={text.trim() ? "Send message" : "Voice message"}
            >
              {sending ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : text.trim() ? (
                <Send className="w-5 h-5" />
              ) : (
                <Mic className="w-5 h-5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Context Menu */}
      {contextMenu.position?.x && contextMenu.position?.y && contextMenu.message && (
        <MessageContextMenu
          message={contextMenu.message}
          actions={messageActions}
          position={contextMenu.position}
          onClose={closeContextMenu}
        />
      )}

      {/* Call Window */}
      {showCall && (
        <CallWindow
          peerId={peerId}
          peerAlias={peer.alias}
          onClose={() => setShowCall(false)}
        />
      )}

      {/* Poll Modal */}
      {showPollModal && (
        <CreatePollModal
          onCreate={(poll) => {
            setPolls((prev) => [...prev, poll]);
            setShowPollModal(false);
          }}
          onClose={() => setShowPollModal(false)}
        />
      )}

      {/* Peer Profile Panel */}
      <PeerProfilePanel
        peerId={peerId}
        isOpen={showProfile}
        onClose={() => setShowProfile(false)}
        onSendMessage={() => {
          inputRef.current?.focus();
        }}
      />

      {/* Forward Modal */}
      {showForwardModal && forwardingMessageId && (
        <ForwardModal
          peers={peers}
          knownPeers={knownPeers}
          currentPeerId={myId || ""}
          onSelect={(targetPeerId) => {
            forwardMessage(forwardingMessageId, targetPeerId);
            setShowForwardModal(false);
            setForwardingMessageId(null);
          }}
          onClose={() => {
            setShowForwardModal(false);
            setForwardingMessageId(null);
          }}
        />
      )}

      {/* Chat Background Settings Modal */}
      {showBgSettings && peer && (
        <ChatBgSettingsModal
          chatId={peerId}
          chatName={peer.alias}
          isOpen={showBgSettings}
          onClose={() => setShowBgSettings(false)}
          onBgChange={() => getChatBg(peerId).then(setChatBg)}
        />
      )}
    </div>
    </div>
  );
}

// Group messages by human-readable date
function groupByDate(msgs: ReturnType<typeof useMessenger>["messages"][string]) {
  if (!msgs) return [];
  const groups: { date: string; msgs: typeof msgs }[] = [];
  const map = new Map<string, typeof msgs>();

  for (const msg of msgs) {
    const d = new Date(msg.timestamp);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    let label: string;
    if (d.toDateString() === today.toDateString()) label = "Today";
    else if (d.toDateString() === yesterday.toDateString()) label = "Yesterday";
    else label = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

    if (!map.has(label)) map.set(label, []);
    map.get(label)!.push(msg);
  }

  map.forEach((msgs, date) => groups.push({ date, msgs }));
  return groups;
}
