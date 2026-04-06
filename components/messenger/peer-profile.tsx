"use client";
import { logger } from "@/lib/logger";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  X,
  MessageCircle,
  Phone,
  Bell,
  BellOff,
  Ban,
  Lock,
  LockOpen,
  Image as ImageIcon,
  File as FileIcon,
  Users,
  Clock,
  CheckCircle2,
  QrCode,
} from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import { cn } from "@/lib/utils";
import { getMessages } from "@/lib/history";
import { Avatar } from "./sidebar";
import { formatFileSize, formatLastSeen, truncateText } from "@/lib/utils-text";
import { FileIconInline } from "./file-icon";
import { QRCodeModal } from "./qr-code";

// ── Types ─────────────────────────────────────────────────────────────────────

interface PeerProfilePanelProps {
  peerId: string;
  isOpen: boolean;
  onClose: () => void;
  onSendMessage?: () => void;
}

interface SharedMediaItem {
  id: string;
  fileDataUrl: string;
  fileMimeType: string;
  fileName: string;
  timestamp: number;
}

interface SharedFileItem {
  id: string;
  fileName: string;
  fileMimeType: string;
  fileSize: number;
  timestamp: number;
}

interface CommonGroup {
  id: string;
  name: string;
  memberCount: number;
  avatar?: string;
}

// ── Hook: usePeerProfileData ──────────────────────────────────────────────────

function usePeerProfileData(peerId: string) {
  const { knownPeers, peers, connectionStates, groups, peerProfiles, myId } =
    useMessenger();

  // Resolve peer info
  const peerInfo = useMemo(() => {
    const known = knownPeers.find((kp) => kp.peerId === peerId);
    const live = peers.find((p) => p.peerId === peerId);
    if (known) {
      return {
        peerId: known.peerId,
        alias: known.username.startsWith("@")
          ? known.username
          : `@${known.username}`,
        publicKeyRaw: known.publicKeyRaw,
        lastSeen: known.lastSeen,
        online: connectionStates[peerId] === "connected",
      };
    }
    if (live) {
      return {
        peerId: live.peerId,
        alias: live.alias,
        publicKeyRaw: live.publicKeyRaw,
        lastSeen: live.lastSeen,
        online: connectionStates[peerId] === "connected",
      };
    }
    return null;
  }, [knownPeers, peers, connectionStates, peerId]);

  // Connection state
  const connState = connectionStates[peerId];
  const isConnected = connState === "connected";

  // Profile display info
  const profile = peerProfiles[peerId];
  const displayName = profile?.displayName || peerInfo?.alias || peerId;
  const username = peerInfo?.alias || "";
  const avatar = profile?.avatar;
  const bio = profile?.bio || "";

  // Shared media & files from IndexedDB
  const [sharedMedia, setSharedMedia] = useState<SharedMediaItem[]>([]);
  const [sharedFiles, setSharedFiles] = useState<SharedFileItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!peerId) return;
    setLoading(true);
    getMessages(peerId)
      .then((msgs) => {
        const imageMsgs: SharedMediaItem[] = [];
        const fileMsgs: SharedFileItem[] = [];

        for (const msg of msgs) {
          if (msg.isDeleted || !msg.fileDataUrl) continue;

          if (msg.fileMimeType?.startsWith("image/") || msg.fileMimeType?.startsWith("video/")) {
            imageMsgs.push({
              id: msg.id,
              fileDataUrl: msg.fileDataUrl,
              fileMimeType: msg.fileMimeType,
              fileName: msg.fileName || "Media",
              timestamp: msg.timestamp,
            });
          } else if (msg.type === "file") {
            fileMsgs.push({
              id: msg.id,
              fileName: msg.fileName || "File",
              fileMimeType: msg.fileMimeType || "application/octet-stream",
              fileSize: msg.fileSize || 0,
              timestamp: msg.timestamp,
            });
          }
        }

        // Sort by timestamp desc, take latest
        imageMsgs.sort((a, b) => b.timestamp - a.timestamp);
        fileMsgs.sort((a, b) => b.timestamp - a.timestamp);

        setSharedMedia(imageMsgs.slice(0, 6));
        setSharedFiles(fileMsgs.slice(0, 5));
        setLoading(false);
      })
      .catch((err) => {
        logger.error("peer-profile", "Failed to load shared media:", err);
        setLoading(false);
      });
  }, [peerId]);

  // Common groups
  const commonGroups = useMemo<CommonGroup[]>(() => {
    if (!peerId) return [];
    return groups
      .filter((g) => g.members.includes(peerId))
      .map((g) => ({
        id: g.id,
        name: g.name,
        memberCount: g.members.length,
        avatar: g.avatar,
      }));
  }, [groups, peerId]);

  return {
    peerInfo,
    displayName,
    username,
    avatar,
    bio,
    isConnected,
    connState,
    sharedMedia,
    sharedFiles,
    commonGroups,
    loading,
  };
}

// ── PeerProfilePanel Component ────────────────────────────────────────────────

export function PeerProfilePanel({
  peerId,
  isOpen,
  onClose,
  onSendMessage,
}: PeerProfilePanelProps) {
  const {
    displayName,
    username,
    avatar,
    bio,
    isConnected,
    connState,
    peerInfo,
    sharedMedia,
    sharedFiles,
    commonGroups,
    loading,
  } = usePeerProfileData(peerId);

  const { muteChat, unmuteChat, isMuted: checkMuted } = useMessenger();

  const panelRef = useRef<HTMLDivElement>(null);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [showQR, setShowQR] = useState(false);

  // Keyboard: Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Focus trap
  useEffect(() => {
    if (!isOpen) return;
    const panel = panelRef.current;
    if (!panel) return;

    const focusableElements = panel.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const first = focusableElements[0];
    const last = focusableElements[focusableElements.length - 1];

    first?.focus();

    const handleTabKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };

    panel.addEventListener("keydown", handleTabKey);
    return () => panel.removeEventListener("keydown", handleTabKey);
  }, [isOpen]);

  // Prevent body scroll when panel is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  // Handlers
  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) {
        onClose();
      }
    },
    [onClose]
  );

  const handleSendMessage = useCallback(() => {
    onClose();
    onSendMessage?.();
  }, [onClose, onSendMessage]);

  const handleToggleMute = useCallback(async () => {
    const currentlyMuted = checkMuted(peerId);
    if (currentlyMuted) {
      await unmuteChat(peerId);
      setLocalMuted(false);
    } else {
      await muteChat(peerId, false);
      setLocalMuted(true);
    }
  }, [peerId, checkMuted, muteChat, unmuteChat]);

  // Load initial mute state on mount
  const [localMuted, setLocalMuted] = useState(false);
  useEffect(() => {
    setLocalMuted(checkMuted(peerId));
  }, [peerId, checkMuted]);

  const handleToggleBlock = useCallback(() => {
    setIsBlocked((prev) => {
      if (!prev) {
        // TODO: integrate with blockPeer from history.ts
      } else {
        // TODO: integrate with unblockPeer from history.ts
      }
      return !prev;
    });
  }, []);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-label={`Профиль ${displayName}`}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40 animate-in fade-in duration-200"
        aria-hidden="true"
      />

      {/* Panel */}
      <div
        ref={panelRef}
        className={cn(
          "relative w-full max-w-[320px] h-full bg-background border-l border-border",
          "flex flex-col overflow-y-auto",
          "animate-in slide-in-from-right duration-200"
        )}
      >
        {/* Close button */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-3 bg-background/95 backdrop-blur-sm border-b border-border">
          <span className="text-sm font-semibold text-foreground">
            Информация
          </span>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground hover:text-foreground"
            aria-label="Закрыть профиль"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Profile Header */}
        <div className="flex flex-col items-center px-6 py-6 border-b border-border">
          {/* Large Avatar */}
          <div className="relative mb-4">
            <LargeAvatar alias={username || peerId} avatar={avatar} />
            {isConnected && (
              <span
                className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-online-dot border-2 border-background animate-online-pulse"
                aria-label="В сети"
              />
            )}
          </div>

          {/* Display Name */}
          <h2 className="text-lg font-bold text-foreground text-center">
            {displayName}
          </h2>
          {username && (
            <p className="text-sm text-muted-foreground mt-0.5">{username}</p>
          )}

          {/* Online Status */}
          <div className="flex items-center gap-1.5 mt-2 text-sm">
            {isConnected ? (
              <>
                <span className="text-success font-medium">В сети</span>
              </>
            ) : (
              <>
                <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-muted-foreground">
                  {peerInfo?.lastSeen
                    ? `Был(а) ${formatLastSeen(peerInfo.lastSeen)}`
                    : "Не в сети"}
                </span>
              </>
            )}
          </div>

          {/* Encryption Status */}
          <div className="flex items-center gap-1.5 mt-2 text-xs">
            {isVerified ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                <span className="text-success">Шифрование проверено</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-muted-foreground">
                  Сквозное шифрование
                </span>
              </>
            )}
          </div>

          {/* Bio */}
          {bio && (
            <div className="mt-4 w-full">
              <p className="text-sm text-muted-foreground text-center leading-relaxed">
                {truncateText(bio, 120)}
              </p>
            </div>
          )}
        </div>

        {/* Quick Actions */}
        <div className="grid grid-cols-5 gap-1 px-4 py-4 border-b border-border">
          <QuickAction
            icon={<MessageCircle className="w-5 h-5" />}
            label="Чат"
            onClick={handleSendMessage}
          />
          <QuickAction
            icon={<Phone className="w-5 h-5" />}
            label="Звонок"
            onClick={() => {
              /* TODO: trigger call */
            }}
          />
          <QuickAction
            icon={
              localMuted ? (
                <BellOff className="w-5 h-5" />
              ) : (
                <Bell className="w-5 h-5" />
              )
            }
            label={localMuted ? "Вкл" : "Тихо"}
            onClick={handleToggleMute}
          />
          <QuickAction
            icon={<QrCode className="w-5 h-5" />}
            label="QR"
            onClick={() => setShowQR(true)}
          />
          <QuickAction
            icon={
              isBlocked ? (
                <LockOpen className="w-5 h-5 text-destructive" />
              ) : (
                <Ban className="w-5 h-5" />
              )
            }
            label={isBlocked ? "Разблок." : "Блок."}
            onClick={handleToggleBlock}
            danger={isBlocked}
          />
        </div>

        {/* Shared Media */}
        <Section title="Медиа" icon={<ImageIcon className="w-4 h-4" />}>
          {loading ? (
            <MediaGridSkeleton />
          ) : sharedMedia.length > 0 ? (
            <div className="grid grid-cols-3 gap-1">
              {sharedMedia.map((item) => (
                <div
                  key={item.id}
                  className="aspect-square rounded-lg overflow-hidden bg-muted cursor-pointer hover:opacity-90 transition"
                >
                  {item.fileMimeType.startsWith("image/") ? (
                    <img
                      src={item.fileDataUrl}
                      alt={item.fileName}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-muted-foreground/10">
                      <ImageIcon className="w-6 h-6 text-muted-foreground" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <EmptyState text="Нет медиа" />
          )}
        </Section>

        {/* Shared Files */}
        <Section title="Файлы" icon={<FileIcon className="w-4 h-4" />}>
          {loading ? (
            <FileListSkeleton />
          ) : sharedFiles.length > 0 ? (
            <div className="space-y-1">
              {sharedFiles.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted transition cursor-pointer"
                >
                  <FileIconInline
                    fileName={file.fileName}
                    mimeType={file.fileMimeType}
                    variant="sm"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">
                      {file.fileName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatFileSize(file.fileSize)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState text="Нет файлов" />
          )}
        </Section>

        {/* Common Groups */}
        {commonGroups.length > 0 && (
          <Section title="Общие группы" icon={<Users className="w-4 h-4" />}>
            <div className="space-y-1">
              {commonGroups.map((group) => (
                <div
                  key={group.id}
                  className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted transition cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-full bg-violet-500/20 flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4 text-violet-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">
                      {group.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {group.memberCount} участников
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* Spacer at bottom */}
        <div className="h-8" />
      </div>

      {/* QR Code Modal */}
      <QRCodeModal
        peerId={peerId}
        username={username || peerId}
        isOpen={showQR}
        onClose={() => setShowQR(false)}
      />
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function LargeAvatar({
  alias,
  avatar,
}: {
  alias: string;
  avatar?: string | null;
}) {
  const initial = alias ? alias.replace("@", "")[0].toUpperCase() : "?";
  const gradientIndex =
    (alias.charCodeAt(0) ?? 0) % AVATAR_GRADIENTS.length;
  const gradientColor = AVATAR_GRADIENTS[gradientIndex];

  if (avatar) {
    return (
      <img
        src={avatar}
        alt={alias}
        className="w-24 h-24 rounded-full object-cover shrink-0 ring-4 ring-primary/10"
      />
    );
  }

  return (
    <div
      className="w-24 h-24 rounded-full flex items-center justify-center text-3xl font-bold text-white shrink-0 ring-4 ring-primary/10"
      style={{
        background: `linear-gradient(135deg, ${gradientColor}, color-mix(in oklch, ${gradientColor} 70%, black))`,
      }}
    >
      {initial}
    </div>
  );
}

const AVATAR_GRADIENTS = [
  "var(--avatar-1)",
  "var(--avatar-2)",
  "var(--avatar-3)",
  "var(--avatar-4)",
  "var(--avatar-5)",
  "var(--avatar-6)",
  "var(--avatar-7)",
  "var(--avatar-8)",
  "var(--avatar-9)",
  "var(--avatar-10)",
  "var(--avatar-11)",
  "var(--avatar-12)",
  "var(--avatar-13)",
  "var(--avatar-14)",
  "var(--avatar-15)",
  "var(--avatar-16)",
];

function QuickAction({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex flex-col items-center gap-1.5 py-3 rounded-xl transition",
        "hover:bg-muted active:scale-95",
        danger && "text-destructive hover:bg-destructive/10"
      )}
      aria-label={label}
    >
      <div className={cn("text-muted-foreground", danger && "text-destructive")}>
        {icon}
      </div>
      <span className="text-xs text-muted-foreground">{label}</span>
    </button>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="px-4 py-4 border-b border-border">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-muted-foreground">{icon}</span>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex items-center justify-center py-6 text-sm text-muted-foreground">
      {text}
    </div>
  );
}

function MediaGridSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-1">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="aspect-square rounded-lg bg-muted animate-pulse"
        />
      ))}
    </div>
  );
}

function FileListSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-muted animate-pulse shrink-0" />
          <div className="flex-1 space-y-1">
            <div className="h-3 bg-muted rounded animate-pulse w-3/4" />
            <div className="h-2 bg-muted rounded animate-pulse w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}
