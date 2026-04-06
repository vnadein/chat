"use client";

import { useState, useCallback, useEffect } from "react";
import { Sidebar } from "./sidebar";
import { ChatWindow } from "./chat-window";
import { GroupChatWindow } from "./group-chat-window";
import { SavedMessages } from "./saved-messages";
import { EmptyState } from "./empty-state";
import { OfflineBanner } from "./offline-banner";
import { GlobalSearch } from "./global-search";
import { OnboardingTour } from "./onboarding-tour";
import { useMessenger } from "@/lib/messenger-store";
import { cn } from "@/lib/utils";
import { parseDeepLink, type DeepLinkPayload } from "@/lib/deep-links";
import { logger } from "@/lib/logger";
import { saveKnownPeer } from "@/lib/history";

export function MessengerLayout() {
  const { activePeerId, activeGroupId, setActivePeer, setActiveGroup, loadHistory, loadGroupHistory, connectToPeer, connectionStates } = useMessenger();
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [showSavedMessages, setShowSavedMessages] = useState(false);

  // Ctrl+K / Cmd+K keyboard shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen(prev => !prev);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Deep link handler — opens chat when jimmix:// link is received
  useEffect(() => {
    const handleDeepLink = async (event: Event) => {
      const customEvent = event as CustomEvent<DeepLinkPayload>;
      const payload = customEvent.detail;
      logger.info("messenger-layout", "Handling deep link:", payload);

      if (payload.peerId) {
        // If username is provided, add to known peers
        if (payload.username) {
          await saveKnownPeer({
            peerId: payload.peerId,
            username: payload.username,
            publicKeyRaw: "",
            lastSeen: Date.now(),
          });
        }
        // Open the chat
        await handleSelectPeer(payload.peerId);
      } else if (payload.qrData) {
        // QR data could contain a peerId — try to parse
        const parsed = parseDeepLink(payload.qrData);
        if (parsed?.peerId) {
          await handleSelectPeer(parsed.peerId);
        }
      }
    };

    window.addEventListener("jimmix:deep-link", handleDeepLink);
    return () => window.removeEventListener("jimmix:deep-link", handleDeepLink);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectPeer = useCallback(async (peerId: string) => {
    setActivePeer(peerId);
    setActiveGroup(null);
    setMobileChatOpen(true);
    await loadHistory(peerId);
    const state = connectionStates[peerId];
    if (!state || state === "disconnected" || state === "connecting") {
      await connectToPeer(peerId);
    }
  }, [setActivePeer, setActiveGroup, loadHistory, connectionStates, connectToPeer]);

  const handleSelectGroup = useCallback(async (groupId: string) => {
    setActiveGroup(groupId);
    setActivePeer(null);
    setMobileChatOpen(true);
    await loadGroupHistory(groupId);
  }, [setActiveGroup, setActivePeer, loadGroupHistory]);

  const handleBack = () => {
    setMobileChatOpen(false);
    setActivePeer(null);
    setActiveGroup(null);
    setShowSavedMessages(false);
  };

  return (
    <div
      className="flex h-screen overflow-hidden bg-background"
      style={{
        paddingTop: 'var(--safe-area-inset-top)',
        paddingBottom: 'var(--safe-area-inset-bottom)',
        paddingLeft: 'var(--safe-area-inset-left)',
        paddingRight: 'var(--safe-area-inset-right)',
      }}
    >
      {/* Offline banner — shown when WebSocket disconnected */}
      <OfflineBanner />

      {/* Sidebar — hidden on mobile when chat is open */}
      <div
        className={cn(
          "h-full transition-all duration-200",
          mobileChatOpen ? "hidden md:flex" : "flex w-full md:w-72"
        )}
      >
        <Sidebar
          onSelectPeer={handleSelectPeer}
          onSelectGroup={handleSelectGroup}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenSavedMessages={() => {
            setShowSavedMessages(true);
            setMobileChatOpen(true);
          }}
        />
      </div>

      {/* Chat area */}
      <main
        className={cn(
          "flex-1 h-full overflow-hidden",
          !mobileChatOpen && "hidden md:flex"
        )}
      >
        {showSavedMessages ? (
          <SavedMessages
            onBack={() => {
              setShowSavedMessages(false);
              handleBack();
            }}
          />
        ) : activePeerId ? (
          <ChatWindow
            key={activePeerId}
            peerId={activePeerId}
            onBack={handleBack}
          />
        ) : activeGroupId ? (
          <GroupChatWindow
            key={activeGroupId}
            groupId={activeGroupId}
            onBack={handleBack}
          />
        ) : (
          <EmptyState />
        )}
      </main>

      {/* Global Search Dialog */}
      <GlobalSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onSelectChat={handleSelectPeer}
        onSelectGroup={handleSelectGroup}
      />

      {/* Onboarding Tour */}
      <OnboardingTour />
    </div>
  );
}
