"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface TypingIndicatorProps {
  /** Array of display names of peers who are currently typing */
  typingNames: string[];
  className?: string;
}

/**
 * Typing indicator with bouncing dots animation.
 * Shows "Alice is typing...", "Alice and Bob are typing...", etc.
 * Auto-hides after 3 seconds if no update.
 */
export function TypingIndicator({ typingNames, className }: TypingIndicatorProps) {
  const [visible, setVisible] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typingNames.length > 0) {
      setVisible(true);
      // Reset timeout on each update
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setVisible(false), 3000);
    } else {
      setVisible(false);
    }

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [typingNames]);

  if (!visible || typingNames.length === 0) return null;

  const label = formatTypingLabel(typingNames);

  return (
    <div
      className={cn("flex items-center gap-1 px-3 py-1.5 text-xs text-muted-foreground", className)}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <span>{label}</span>
      <span className="flex items-baseline ml-0.5" aria-hidden="true">
        <span
          className="inline-block w-1 h-1 rounded-full bg-muted-foreground animate-typing-bounce"
          style={{ animationDelay: "0ms" }}
        />
        <span
          className="inline-block w-1 h-1 rounded-full bg-muted-foreground animate-typing-bounce"
          style={{ animationDelay: "150ms" }}
        />
        <span
          className="inline-block w-1 h-1 rounded-full bg-muted-foreground animate-typing-bounce"
          style={{ animationDelay: "300ms" }}
        />
      </span>
    </div>
  );
}

/**
 * Format the typing label based on the number of typing peers.
 * - 1 peer: "Alice is typing…"
 * - 2 peers: "Alice and Bob are typing…"
 * - 3+ peers: "Alice, Bob and 3 others are typing…"
 */
function formatTypingLabel(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;

  const othersCount = names.length - 2;
  return `${names[0]}, ${names[1]} and ${othersCount} other${othersCount > 1 ? "s" : ""} are typing…`;
}
