"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { logger } from "@/lib/logger";
import {
  Search, ShieldCheck, MoreVertical,
  Circle, Wifi, WifiOff, Copy, Check, Link2,
  X, UserPlus, LogOut, Download, RefreshCw, Users, Settings, Inbox, UserX,
  Pin, PinOff, Mail, Bookmark,
} from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import { peerManager } from "@/lib/peer";
import { saveKnownPeer, getKnownPeers } from "@/lib/history";
import { cn } from "@/lib/utils";
import { formatDistanceToNowStrict } from "date-fns";
import { formatLastSeen } from "@/lib/utils-text";
import { AddPeerModal } from "./add-peer-modal";
import { CreateGroupModal } from "./create-group-modal";
import { ProfileSettingsModal } from "./profile-settings-modal";
import { SettingsPage } from "./settings-page";
import { PullToRefresh } from "./pull-to-refresh";
import { ChatFolders } from "./chat-folders";
import { hasSeenHint, markHintSeen } from "@/lib/hints";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// ── Shortcut Badge — shown once, then hidden forever ──────────────────────────

function ShortcutBadge({ shortcut, hintId }: { shortcut: string; hintId: string }) {
  const [visible, setVisible] = useState(() => !hasSeenHint(hintId));

  useEffect(() => {
    if (!visible) return;
    // Mark as seen when badge is rendered
    markHintSeen(hintId);
    // Auto-hide after 5s
    const timer = setTimeout(() => setVisible(false), 5000);
    return () => clearTimeout(timer);
  }, [visible, hintId]);

  if (!visible) return null;

  return (
    <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground shadow-sm animate-tour-tooltip-in">
      {shortcut.charAt(0)}
    </span>
  );
}

interface SidebarProps {
  onSelectPeer: (peerId: string) => void;
  onSelectGroup: (groupId: string) => void;
  onOpenSearch?: () => void;
  onOpenSavedMessages?: () => void;
}

export function Sidebar({ onSelectPeer, onSelectGroup, onOpenSearch, onOpenSavedMessages }: SidebarProps) {
  const {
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
    connectToPeer,
    loadHistory,
    loadGroupHistory,
    logout,
    getExportBundle,
    addKnownPeer,
    pendingContactRequests,
    peerProfiles,
    deleteContact,
    refreshKnownPeers,
    unreadCounts,
    markChatRead,
    markChatUnread,
    togglePinChat,
    isPinned,
    isMuted,
  } = useMessenger();

  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState<"id" | "link" | "export" | null>(null);
  const [showAddPeer, setShowAddPeer] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showProfileSettings, setShowProfileSettings] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ peerId: string; alias: string; position: { x: number; y: number } } | null>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [savedMessagesCount, setSavedMessagesCount] = useState(0);
  const [activeFolder, setActiveFolder] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("jimmix:activeFolder") || "all";
    }
    return "all";
  });

  // Persist active folder to localStorage
  useEffect(() => {
    localStorage.setItem("jimmix:activeFolder", activeFolder);
  }, [activeFolder]);

  // Handle folder change
  const handleFolderChange = useCallback((folder: string) => {
    setActiveFolder(folder);
  }, []);

  // Load saved messages count
  useEffect(() => {
    const loadCount = () => {
      import("@/lib/history").then(({ getSavedMessagesCount }) => {
        getSavedMessagesCount().then(setSavedMessagesCount);
      });
    };
    loadCount();

    const handler = () => loadCount();
    window.addEventListener("jimmix:refresh-saved-count", handler);
    return () => window.removeEventListener("jimmix:refresh-saved-count", handler);
  }, []);

  // Merge live peers with known-peer history (offline contacts still appear)
  // Show ONLY contacts (users you've added)
  const mergedPeers = useMemo(() => {
    const map = new Map<string, { peerId: string; alias: string; publicKeyRaw: string; online: boolean; lastSeen?: number; isPinned: boolean }>();

    // Add known peers (contacts you've added) - these are the ONLY peers shown
    for (const kp of knownPeers) {
      // Use connectionStates as primary online indicator
      const connState = connectionStates[kp.peerId];
      const isConnected = connState === "connected";

      map.set(kp.peerId, {
        peerId: kp.peerId,
        alias: kp.username.startsWith("@") ? kp.username : `@${kp.username}`,
        publicKeyRaw: kp.publicKeyRaw,
        online: isConnected,
        lastSeen: kp.lastSeen,
        isPinned: !!kp.isPinned,
      });
    }

    // Also check live peers from signaling server (for contacts not yet in knownPeers)
    for (const p of peers) {
      const existing = map.get(p.peerId);
      if (existing) {
        // Update online status: connected via WebRTC is more reliable than signaling presence
        const connState = connectionStates[p.peerId];
        const isConnected = connState === "connected";
        map.set(p.peerId, {
          ...existing,
          online: isConnected || p.online || false,
          publicKeyRaw: p.publicKeyRaw || existing.publicKeyRaw,
        });
      }
    }

    return [...map.values()];
  }, [peers, knownPeers, connectionStates]);

  // Split into pinned, online, and offline
  // Filter by active folder: "all" shows everything, "personal" shows only peers, "groups" hides peers
  const personalPeers = useMemo(
    () => activeFolder === "groups" ? [] : mergedPeers,
    [mergedPeers, activeFolder]
  );

  const pinnedPeers = useMemo(
    () => personalPeers.filter(p => p.isPinned).sort((a, b) => a.alias.localeCompare(b.alias)),
    [personalPeers]
  );

  const onlinePeers = useMemo(
    () => personalPeers.filter(p => p.online && !p.isPinned).sort((a, b) => a.alias.localeCompare(b.alias)),
    [personalPeers]
  );

  const offlinePeers = useMemo(
    () => personalPeers.filter(p => !p.online && !p.isPinned).sort((a, b) => a.alias.localeCompare(b.alias)),
    [personalPeers]
  );

  const showGroups = activeFolder !== "personal";

  const filteredPinned = useMemo(
    () => pinnedPeers.filter(p =>
      p.alias.toLowerCase().includes(search.toLowerCase()) ||
      p.peerId.toLowerCase().includes(search.toLowerCase())
    ),
    [pinnedPeers, search]
  );

  const filteredOnline = useMemo(
    () => onlinePeers.filter(p =>
      p.alias.toLowerCase().includes(search.toLowerCase()) ||
      p.peerId.toLowerCase().includes(search.toLowerCase())
    ),
    [onlinePeers, search]
  );

  const filteredOffline = useMemo(
    () => offlinePeers.filter(p =>
      p.alias.toLowerCase().includes(search.toLowerCase()) ||
      p.peerId.toLowerCase().includes(search.toLowerCase())
    ),
    [offlinePeers, search]
  );

  const handleExportBundle = async () => {
    const bundle = await getExportBundle();
    if (!bundle) return;
    await navigator.clipboard.writeText(bundle);
    setCopied("export");
    setTimeout(() => setCopied(null), 3000);
  };

  const handleSelectPeer = async (peerId: string) => {
    onSelectPeer(peerId);
    markChatRead(peerId);
    await loadHistory(peerId);
    const state = connectionStates[peerId];
    logger.info("sidebar", `handleSelectPeer(${peerId}): connectionState=${state}`);
    if (!state || state === "disconnected" || state === "connecting") {
      logger.info("sidebar", `handleSelectPeer(${peerId}): initiating connection`);
      await connectToPeer(peerId);
    }
  };

  const handleContextMenu = useCallback((e: React.MouseEvent, peerId: string, alias: string) => {
    e.preventDefault();
    setContextMenu({ peerId, alias, position: { x: e.clientX, y: e.clientY } });
  }, []);

  const handleDeleteContact = useCallback(async () => {
    if (!contextMenu) return;
    if (confirm(`Delete ${contextMenu.alias} from contacts? This will also delete all messages.`)) {
      await deleteContact(contextMenu.peerId);
    }
    setContextMenu(null);
  }, [contextMenu, deleteContact]);

  const handleTogglePin = useCallback(async () => {
    if (!contextMenu) return;
    await togglePinChat(contextMenu.peerId);
    setContextMenu(null);
  }, [contextMenu, togglePinChat]);

  const handleMarkUnread = useCallback(() => {
    if (!contextMenu) return;
    markChatUnread(contextMenu.peerId);
    setContextMenu(null);
  }, [contextMenu, markChatUnread]);

  useEffect(() => {
    const handleClick = () => setContextMenu(null);
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, []);

  const handleSelectGroup = async (groupId: string) => {
    onSelectGroup(groupId);
    await loadGroupHistory(groupId);
  };

  const copy = async (text: string, kind: "id" | "link") => {
    await navigator.clipboard.writeText(text);
    setCopied(kind);
    setTimeout(() => setCopied(null), 2000);
  };

  const getInviteLink = () => {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}`;
  };

  const getLastMessage = (peerId: string) => {
    const msgs = messages[peerId];
    if (!msgs?.length) return null;
    return msgs[msgs.length - 1];
  };

  return (
    <aside className="flex h-full flex-col bg-[var(--sidebar-bg)] border-r border-border w-72 shrink-0 select-none">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <Avatar alias={myAlias} avatar={myIdentity?.avatar} size="sm" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-foreground truncate">{myIdentity?.displayName || myAlias}</div>
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-[var(--sidebar-hover)] transition text-muted-foreground hover:text-foreground flex items-center justify-center" aria-label="Open menu">
              <MoreVertical className="w-4 h-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Menu</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setShowProfileSettings(true)}>
              <Settings className="w-4 h-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-accent-foreground" aria-hidden="true" />
              <span>Profile Settings</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setShowSettings(true)}>
              <Settings className="w-4 h-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-accent-foreground" aria-hidden="true" />
              <span>Settings</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => setShowAddPeer(true)}
              data-tour-target="add-contact"
            >
              <div className="flex items-center gap-2 flex-1">
                <UserPlus className="w-4 h-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-accent-foreground" aria-hidden="true" />
                <span>Add Contact</span>
              </div>
              {pendingContactRequests.some(r => r.status === "pending") && (
                <span className="ml-auto flex h-2 w-2" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75"></span>
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-primary"></span>
                </span>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setShowCreateGroup(true)}>
              <Users className="w-4 h-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-accent-foreground" aria-hidden="true" />
              <span>Create Group</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => copy(myId, "id")}>
              {copied === "id" ? <Check className="w-4 h-4 text-primary" aria-hidden="true" /> : <Copy className="w-4 h-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-accent-foreground" aria-hidden="true" />}
              <span>{copied === "id" ? "Copied!" : "Copy My ID"}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => copy(getInviteLink(), "link")}>
              {copied === "link" ? <Check className="w-4 h-4 text-primary" aria-hidden="true" /> : <Link2 className="w-4 h-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-accent-foreground" aria-hidden="true" />}
              <span>{copied === "link" ? "Copied!" : "Copy Invite Link"}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleExportBundle}>
              {copied === "export" ? <Check className="w-4 h-4 text-primary" aria-hidden="true" /> : <Download className="w-4 h-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-accent-foreground" aria-hidden="true" />}
              <span>{copied === "export" ? "Copied!" : "Export Identity"}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} className="text-destructive focus:text-destructive">
              <LogOut className="w-4 h-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-destructive" aria-hidden="true" />
              <span>Sign Out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Search */}
      <div className="px-3 py-2 border-b border-border">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 bg-muted rounded-xl px-3 py-1.5 flex-1">
            <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
            <input
              type="text"
              placeholder="Search peers…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              aria-label="Search contacts"
            />
            {search && (
              <button onClick={() => setSearch("")} className="min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="Clear search">
                <X className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
              </button>
            )}
          </div>
          {onOpenSearch && (
            <button
              onClick={onOpenSearch}
              className="min-h-[44px] min-w-[44px] p-2 rounded-xl bg-muted hover:bg-muted/80 transition text-muted-foreground hover:text-foreground shrink-0 flex items-center justify-center gap-1.5 relative"
              aria-label="Open global search (Ctrl+K)"
              title="Search messages, files… (Ctrl+K)"
              data-tour-target="search"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
              {/* ⌘K shortcut badge — shown once */}
              <ShortcutBadge shortcut="⌘K" hintId="cmdk-badge" />
            </button>
          )}
        </div>
      </div>

      {/* Saved Messages — always on top */}
      {onOpenSavedMessages && (
        <button
          onClick={onOpenSavedMessages}
          className={cn(
            "w-full flex items-center gap-3 px-4 py-3 text-left transition border-b border-border",
            "hover:bg-[var(--sidebar-hover)]"
          )}
        >
          <div className="relative shrink-0">
            <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center">
              <Bookmark className="w-4 h-4 text-primary" aria-hidden="true" />
            </div>
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-foreground">Saved Messages</div>
            <div className="text-xs text-muted-foreground truncate">
              Your personal bookmarked messages
            </div>
          </div>
          {savedMessagesCount > 0 && (
            <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 text-xs font-medium bg-primary/15 text-primary rounded-full">
              {savedMessagesCount}
            </span>
          )}
        </button>
      )}

      {/* Chat Folders / Tabs */}
      <ChatFolders
        activeFolder={activeFolder}
        onFolderChange={handleFolderChange}
      />

      {/* Peer list */}
      <PullToRefresh
        onRefresh={async () => {
          await refreshKnownPeers();
        }}
        className="flex-1"
      >
        <div role="list" aria-label="Contacts" data-tour-target="contact-list">
        {/* Groups section */}
        {showGroups && groups.length > 0 && (
          <div className="mb-2">
            <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar-bg/95 backdrop-blur-sm">
              Groups — {groups.length}
            </div>
            {groups.map((group) => {
              const lastGroupMsg = groupMessages[group.id];
              const lastMsg = lastGroupMsg?.[lastGroupMsg.length - 1];
              const isActive = activeGroupId === group.id;

              return (
                <button
                  key={group.id}
                  onClick={() => handleSelectGroup(group.id)}
                  className={cn(
                    "w-full flex items-center gap-3 px-4 py-3 text-left transition relative",
                    isActive
                      ? "bg-[var(--sidebar-active)]"
                      : "hover:bg-[var(--sidebar-hover)]"
                  )}
                >
                  <div className="relative shrink-0">
                    {group.avatar ? (
                      <img
                        src={group.avatar}
                        alt={group.name}
                        className="w-9 h-9 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-violet-500 flex items-center justify-center text-white font-semibold text-sm">
                        <Users className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-medium text-foreground truncate">{group.name}</span>
                      {lastMsg && (
                        <span className="text-xxs text-[var(--timestamp)]">
                          {formatDistanceToNowStrict(lastMsg.timestamp, { addSuffix: false })}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground truncate mt-0.5">
                      {lastMsg ? (
                        `${lastMsg.fromAlias}: ${lastMsg.content}`
                      ) : (
                        `${group.members.length} members`
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {filteredPinned.length === 0 && filteredOnline.length === 0 && filteredOffline.length === 0 && groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 px-6 py-10 text-center">
            <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
              <UserPlus className="w-6 h-6 text-primary" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground mb-1">
                {knownPeers.length === 0 ? "No contacts yet" : "No contacts found"}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {knownPeers.length === 0
                  ? "Click + to add a contact by Peer ID"
                  : "Try a different search query"}
              </p>
            </div>
            {knownPeers.length === 0 && (
              <div className="w-full rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground text-left space-y-1">
                <p className="font-medium text-foreground">How it works:</p>
                <p>1. Exchange Peer IDs with a friend</p>
                <p>2. Send a contact request</p>
                <p>3. Once accepted, you can send messages</p>
              </div>
            )}
          </div>
        ) : (
          <div className="pb-2" role="list" aria-label="Contacts">
            {/* Pinned section */}
            {filteredPinned.length > 0 && (
              <div className="mb-4" role="group" aria-label="Pinned contacts">
                <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar-bg/95 backdrop-blur-sm">
                  Pinned — {filteredPinned.length}
                </div>
                {filteredPinned.map((peer) => {
                  const last = getLastMessage(peer.peerId);
                  const isActive = activePeerId === peer.peerId;
                  const connState = connectionStates[peer.peerId];
                  const isConnected = connState === "connected";
                  const unread = unreadCounts[peer.peerId] ?? 0;

                  return (
                    <PeerItem
                      key={peer.peerId}
                      peer={peer}
                      last={last}
                      isActive={isActive}
                      isConnected={isConnected}
                      connState={connState}
                      peerProfiles={peerProfiles}
                      unreadCount={unread}
                      isPinned={peer.isPinned}
                      isMuted={isMuted(peer.peerId)}
                      onClick={() => handleSelectPeer(peer.peerId)}
                      onContextMenu={(e) => handleContextMenu(e, peer.peerId, peer.alias)}
                    />
                  );
                })}
              </div>
            )}

            {/* Online section */}
            {filteredOnline.length > 0 && (
              <div className="mb-4" role="group" aria-label="Online contacts">
                <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar-bg/95 backdrop-blur-sm">
                  Online — {filteredOnline.length}
                </div>
                {filteredOnline.map((peer) => {
                  const last = getLastMessage(peer.peerId);
                  const isActive = activePeerId === peer.peerId;
                  const connState = connectionStates[peer.peerId];
                  const isConnected = connState === "connected";
                  const unread = unreadCounts[peer.peerId] ?? 0;

                  return (
                    <PeerItem
                      key={peer.peerId}
                      peer={peer}
                      last={last}
                      isActive={isActive}
                      isConnected={isConnected}
                      connState={connState}
                      peerProfiles={peerProfiles}
                      unreadCount={unread}
                      isMuted={isMuted(peer.peerId)}
                      onClick={() => handleSelectPeer(peer.peerId)}
                      onContextMenu={(e) => handleContextMenu(e, peer.peerId, peer.alias)}
                    />
                  );
                })}
              </div>
            )}

            {/* Offline section */}
            {filteredOffline.length > 0 && (
              <div role="group" aria-label="Offline contacts">
                <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar-bg/95 backdrop-blur-sm">
                  Offline — {filteredOffline.length}
                </div>
                {filteredOffline.map((peer) => {
                  const last = getLastMessage(peer.peerId);
                  const isActive = activePeerId === peer.peerId;
                  const connState = connectionStates[peer.peerId];
                  const isConnected = connState === "connected";
                  const unread = unreadCounts[peer.peerId] ?? 0;

                  return (
                    <PeerItem
                      key={peer.peerId}
                      peer={peer}
                      last={last}
                      isActive={isActive}
                      isConnected={isConnected}
                      connState={connState}
                      peerProfiles={peerProfiles}
                      unreadCount={unread}
                      isMuted={isMuted(peer.peerId)}
                      onClick={() => handleSelectPeer(peer.peerId)}
                      onContextMenu={(e) => handleContextMenu(e, peer.peerId, peer.alias)}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
        </div>
      </PullToRefresh>

      {/* Footer */}
      <div className="px-4 py-2.5 border-t border-border flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Circle className="w-2 h-2 fill-[var(--online-dot)] text-[var(--online-dot)]" />
          <span>
            {filteredOnline.length} peer{filteredOnline.length !== 1 ? "s" : ""} online
          </span>
        </div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <ShieldCheck className="w-3 h-3 text-primary" />
          <span>E2EE</span>
        </div>
      </div>

      {/* Add Peer Modal */}
      {showAddPeer && (
        <AddPeerModal
          isOpen={showAddPeer}
          onClose={() => setShowAddPeer(false)}
          onStartChat={async (peerId, alias, publicKey) => {
            setShowAddPeer(false);
            // Add to known peers immediately with real public key
            peerManager.addKnownPeer(peerId, alias || peerId, publicKey, Date.now());
            await saveKnownPeer({ peerId, username: alias || peerId, publicKeyRaw: publicKey, lastSeen: Date.now() });
            await refreshKnownPeers();
            // Send contact-request with my public key
            peerManager.sendContactRequest(peerId, `Let's start chatting!`);
            onSelectPeer(peerId);
          }}
        />
      )}

      {/* Create Group Modal */}
      {showCreateGroup && (
        <CreateGroupModal
          isOpen={showCreateGroup}
          onClose={() => setShowCreateGroup(false)}
        />
      )}

      {/* Profile Settings Modal */}
      {showProfileSettings && (
        <ProfileSettingsModal
          isOpen={showProfileSettings}
          onClose={() => setShowProfileSettings(false)}
        />
      )}

      {/* Settings Page */}
      <SettingsPage
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
      />

      {/* Peer Context Menu */}
      {contextMenu && (
        <div
          className="fixed z-50 bg-popover border border-border rounded-xl shadow-lg overflow-hidden animate-in fade-in zoom-in-95 duration-100"
          style={{ left: contextMenu.position.x, top: contextMenu.position.y, minWidth: 180 }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={handleTogglePin}
            className="min-h-[44px] w-full flex items-center gap-2 rounded-lg px-3 text-xs text-foreground hover:bg-muted transition text-left"
          >
            {isPinned(contextMenu.peerId)
              ? <PinOff className="size-3.5 shrink-0" />
              : <Pin className="size-3.5 shrink-0" />}
            <span>{isPinned(contextMenu.peerId) ? "Unpin" : "Pin to top"}</span>
          </button>
          <button
            onClick={handleMarkUnread}
            className="min-h-[44px] w-full flex items-center gap-2 rounded-lg px-3 text-xs text-foreground hover:bg-muted transition text-left"
          >
            <Mail className="size-3.5 shrink-0" />
            <span>Mark as unread</span>
          </button>
          <div className="h-px bg-border mx-2" />
          <button
            onClick={handleDeleteContact}
            className="min-h-[44px] w-full flex items-center gap-2 rounded-lg px-3 text-xs text-destructive hover:bg-destructive/10 dark:hover:bg-destructive/20 hover:text-destructive transition text-left"
          >
            <UserX className="size-3.5 shrink-0" />
            <span>Delete Contact</span>
          </button>
        </div>
      )}
    </aside>
  );
}

// ── Peer Item Component ───────────────────────────────────────────────────────

interface PeerItemProps {
  peer: { peerId: string; alias: string; online: boolean; isTyping?: boolean; lastSeen?: number; isPinned?: boolean };
  last: ReturnType<typeof useMessenger>["messages"][string][number] | null | undefined;
  isActive: boolean;
  isConnected: boolean;
  connState: string | undefined;
  isTyping?: boolean;
  onClick: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  peerProfiles: Record<string, { avatar?: string; displayName?: string; updatedAt?: number }>;
  unreadCount?: number;
  isPinned?: boolean;
  isMuted?: boolean;
}

function PeerItem({ peer, last, isActive, isConnected, connState, isTyping, onClick, onContextMenu, peerProfiles, unreadCount, isPinned, isMuted }: PeerItemProps) {
  const isConnecting = connState === "connecting";

  return (
    <button
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={cn(
        "w-full flex items-center gap-3 px-4 py-3 text-left transition relative",
        isActive
          ? "bg-[var(--sidebar-active)]"
          : "hover:bg-[var(--sidebar-hover)]"
      )}
      role="listitem"
      aria-label={`Chat with ${peerProfiles[peer.peerId]?.displayName || peer.alias}${unreadCount && unreadCount > 0 ? `, ${unreadCount} unread messages` : ""}`}
      aria-current={isActive ? "true" : undefined}
    >
      <div className="relative shrink-0">
        <Avatar
          alias={peer.alias}
          avatar={peerProfiles[peer.peerId]?.avatar}
          size="sm"
        />
        {peer.online && (
          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--online-dot)] border-2 border-[var(--sidebar-bg)] animate-online-pulse" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1">
          <span className="flex items-center gap-1 min-w-0">
            {isPinned && <Pin className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />}
            <span className={cn(
              "text-sm text-foreground truncate",
              unreadCount && unreadCount > 0 ? "font-bold" : "font-medium"
            )}>{peerProfiles[peer.peerId]?.displayName || peer.alias}</span>
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {isMuted && (
              <span className="text-muted-foreground" aria-label="Muted">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                  <path d="M11 5L6 9H2v6h4l5 4V5z"/>
                  <line x1="23" y1="9" x2="17" y2="15"/>
                  <line x1="17" y1="9" x2="23" y2="15"/>
                </svg>
              </span>
            )}
            {unreadCount && unreadCount > 0 && (
              <span
                className={cn(
                  "flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full text-xs font-semibold text-white",
                  isActive
                    ? "bg-primary/80"
                    : "bg-primary"
                )}
                aria-label={`${unreadCount} unread`}
              >
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
            {isConnected
              ? <Wifi className="w-3 h-3 text-[var(--online-dot)]" />
              : isConnecting
              ? <RefreshCw className="w-3 h-3 text-amber-500 animate-spin" />
              : <WifiOff className="w-3 h-3 text-muted-foreground" />}
            {last && (
              <span className="text-xxs text-[var(--timestamp)]">
                {formatDistanceToNowStrict(last.timestamp, { addSuffix: false })}
              </span>
            )}
          </div>
        </div>
        <div className="text-xs text-muted-foreground truncate mt-0.5">
          {isTyping ? (
            <span className="text-primary animate-pulse">typing...</span>
          ) : last ? (
            last.type === "file"
              ? `${last.fromMe ? "You: " : ""}[File] ${last.fileName}`
              : `${last.fromMe ? "You: " : ""}${last.content}`
          ) : isConnected ? (
            "Connected — say hello!"
          ) : isConnecting ? (
            "Connecting..."
          ) : peer.online ? (
            "Click to connect"
          ) : peer.lastSeen ? (
            `Last seen ${formatLastSeen(peer.lastSeen)}`
          ) : (
            "Не в сети"
          )}
        </div>
      </div>
    </button>
  );
}

// ── Avatar ────────────────────────────────────────────────────────────────────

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

export function Avatar({
  alias,
  avatar,
  size = "md",
}: {
  alias: string;
  avatar?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const initial = alias ? alias[0].toUpperCase() : "?";
  const gradientIndex = (alias.charCodeAt(0) ?? 0) % AVATAR_GRADIENTS.length;
  const gradientColor = AVATAR_GRADIENTS[gradientIndex];
  const sizeClass =
    size === "sm"
      ? "w-9 h-9 text-sm"
      : size === "lg"
      ? "w-14 h-14 text-xl"
      : "w-11 h-11 text-base";

  if (avatar) {
    return (
      <img
        src={avatar}
        alt={alias}
        className={cn("rounded-full object-cover shrink-0", sizeClass)}
      />
    );
  }

  return (
    <div
      className={cn(
        "rounded-full flex items-center justify-center font-semibold text-white shrink-0",
        sizeClass
      )}
      style={{
        background: `linear-gradient(135deg, ${gradientColor}, color-mix(in oklch, ${gradientColor} 70%, black))`,
      }}
    >
      {initial}
    </div>
  );
}
