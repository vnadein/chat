"use client";

import { cn } from "@/lib/utils";

/**
 * Skeleton loader for message bubbles — shown while history is loading.
 * Prevents "blank screen" problem when loading chat history.
 */
export function MessageSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="space-y-3 px-4 py-4" role="status" aria-label="Loading messages">
      {Array.from({ length: count }).map((_, i) => {
        const isOutgoing = i % 3 === 0; // ~33% outgoing messages
        const width = 40 + Math.random() * 30; // random width 40-70%
        return (
          <div
            key={i}
            className={cn("flex", isOutgoing ? "justify-end" : "justify-start")}
          >
            <div
              className={cn(
                "h-12 rounded-2xl bg-muted/50 animate-pulse",
                "max-w-[70%]"
              )}
              style={{ width: `${width}%` }}
            />
          </div>
        );
      })}
      <span className="sr-only">Loading messages...</span>
    </div>
  );
}

/**
 * Skeleton loader for avatar — shown while avatar image is loading.
 */
export function AvatarSkeleton({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const sizeClasses = {
    sm: "w-9 h-9",
    md: "w-11 h-11",
    lg: "w-14 h-14",
  };

  return (
    <div
      className={cn(
        "rounded-full bg-muted animate-pulse",
        sizeClasses[size]
      )}
      role="status"
      aria-label="Loading avatar"
    >
      <span className="sr-only">Loading avatar...</span>
    </div>
  );
}

/**
 * Skeleton loader for sidebar peer items.
 */
export function PeerListSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="space-y-1 p-2" role="status" aria-label="Loading contacts">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2.5">
          <div className="w-10 h-10 rounded-full bg-muted animate-pulse flex-shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-24 bg-muted animate-pulse rounded" />
            <div className="h-3 w-16 bg-muted/60 animate-pulse rounded" />
          </div>
        </div>
      ))}
      <span className="sr-only">Loading contacts...</span>
    </div>
  );
}
