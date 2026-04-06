"use client";

import { createContext, useContext, useCallback, useState, useRef } from "react";

// Global controls map accessible anywhere
declare global {
  interface Window {
    __voiceControls?: Map<string, { play: () => Promise<void>; pause: () => void; isPlaying: boolean; setIsPlaying: (v: boolean) => void }>;
  }
}

if (typeof window !== "undefined") {
  window.__voiceControls = window.__voiceControls || new Map();
}

interface VoiceMessageContextType {
  playingId: string | null;
  setPlayingId: (id: string | null) => void;
  registerMessage: (id: string, controls: { play: () => Promise<void>; pause: () => void; seekTo: (progress: number) => void; isPlaying: boolean; setIsPlaying: (v: boolean) => void }) => void;
  unregisterMessage: (id: string) => void;
  getPlayingId: () => string | null;
}

const VoiceMessageContext = createContext<VoiceMessageContextType | null>(null);

export function VoiceMessageProvider({ children }: { children: React.ReactNode }) {
  const [playingId, setPlayingIdState] = useState<string | null>(null);
  const playingIdRef = useRef<string | null>(null);

  const setPlayingId = useCallback((id: string | null) => {
    setPlayingIdState(id);
    playingIdRef.current = id;
  }, []);

  const getPlayingId = useCallback(() => playingIdRef.current, []);

  const registerMessage = useCallback((id: string, controls: { play: () => Promise<void>; pause: () => void; seekTo: (progress: number) => void; isPlaying: boolean; setIsPlaying: (v: boolean) => void }) => {
    window.__voiceControls?.set(id, controls);
  }, []);

  const unregisterMessage = useCallback((id: string) => {
    window.__voiceControls?.delete(id);
  }, []);

  const value = {
    playingId,
    setPlayingId,
    registerMessage,
    unregisterMessage,
    getPlayingId,
  };

  return (
    <VoiceMessageContext.Provider value={value}>
      {children}
    </VoiceMessageContext.Provider>
  );
}

export function useVoiceMessage() {
  const context = useContext(VoiceMessageContext);
  if (!context) {
    throw new Error("useVoiceMessage must be used within VoiceMessageProvider");
  }
  return context;
}

// Helper to pause all other messages
export function pauseOtherMessages(excludeId: string | null) {
  if (!window.__voiceControls) return;
  for (const [id, controls] of window.__voiceControls.entries()) {
    if (id !== excludeId && controls.isPlaying) {
      controls.setIsPlaying(false);
      controls.pause();
    }
  }
}
