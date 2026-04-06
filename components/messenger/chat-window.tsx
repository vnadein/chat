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
    acceptContact,
    declineContact,
    deleteContact,
    typingPeers,
    addReaction,
    removeReaction,
    myAlias,
  } = useMessenger();

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [filePreview, setFilePreview] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [showCall, setShowCall] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [polls, setPolls] = useState<Poll[]>([]);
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
  // Self-destruct timer
  const [selfDestructSeconds, setSelfDestructSeconds] = useState<number | null>(null);
  const [showDestructMenu, setShowDestructMenu] = useState(false);
  // Voice recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isRecordingUi, setIsRecordingUi] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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
      if (contextMenu.messageId && contextMenu.message?.content) {
        const newContent = prompt("Edit message:", contextMenu.message.content);
        if (newContent && newContent !== contextMenu.message.content) {
          editMessage(peerId, contextMenu.messageId, newContent);
        }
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
          // For normal messages, delete for everyone
          if (confirm("Delete this message for everyone?")) {
            deleteMessage(peerId, contextMenu.messageId);
          }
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
    onDeleteContact: async () => {
      const peer = peers.find(p => p.peerId === peerId) || knownPeers.find(kp => kp.peerId === peerId);
      const alias = peer ? ('alias' in peer ? peer.alias : peer.username) : peerId;
      if (confirm(`Delete ${alias} from contacts? This will also delete all messages.`)) {
        await deleteContact(peerId);
        if (onBack) onBack();
      }
    },
  };

  const closeContextMenu = useCallback(() => {
    setContextMenu({ messageId: null, position: null, message: null });
  }, []);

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
    <div className="flex flex-col h-full bg-chat-bg animate-page-fade">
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
          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-topbar-fg/10">
            <Lock className="w-3 h-3" />
            <span className="text-xs font-medium">E2EE</span>
          </div>
          {/* Self-destruct timer */}
          <div className="relative">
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

      {/* Messages */}
      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-1" role="log" aria-label="Messages" aria-live="polite">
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

                    return (
                      <MessageBubble
                        key={msg.id}
                        message={msg}
                        peerAlias={peerProfiles[peerId]?.displayName || peer.alias}
                        nextVoiceMessageId={nextVoiceMessage?.id ?? null}
                        onContextMenu={(e) => handleContextMenu(e, msg.id, msg)}
                        onAddReaction={(emoji) => addReaction(peerId, msg.id, emoji)}
                        onRemoveReaction={() => removeReaction(peerId, msg.id)}
                        myAlias={myAlias}
                      />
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
          <div className="flex-1 bg-muted rounded-2xl px-3 py-2 flex items-end gap-2">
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
              className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground resize-none focus:outline-none leading-relaxed max-h-28 disabled:opacity-50 whitespace-pre-wrap"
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
