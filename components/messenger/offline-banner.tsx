"use client";

import { WifiOff, Loader2 } from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import { cn } from "@/lib/utils";

/**
 * Global banner shown when WebSocket connection is lost.
 * Prevents users from thinking the app is broken when offline.
 */
export function OfflineBanner() {
  const { signalingConnected } = useMessenger();

  if (signalingConnected) return null;

  return (
    <div
      className={cn(
        "fixed top-0 left-0 right-0 z-50",
        "bg-destructive/10 border-b border-destructive/20",
        "px-4 py-2.5 flex items-center justify-center gap-2.5",
        "animate-in slide-in-from-top-10 duration-300"
      )}
      role="alert"
      aria-live="assertive"
    >
      <div className="relative">
        <WifiOff className="w-4 h-4 text-destructive" aria-hidden="true" />
        <Loader2 className="w-3 h-3 text-destructive absolute -top-0.5 -right-0.5 animate-ping" aria-hidden="true" />
      </div>
      <span className="text-sm font-medium text-destructive">
        No connection to signaling server
      </span>
      <span className="text-xs text-muted-foreground hidden sm:inline">
        Messages will be sent when you&apos;re back online
      </span>
    </div>
  );
}
