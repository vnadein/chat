"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { SmilePlus } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

interface QuickReactionsProps {
  onSelect: (emoji: string) => void;
  /** Current message reactions to highlight already-reacted ones */
  currentReactions?: Array<{ emoji: string; peerId: string }>;
  /** Current user's peerId to check if they already reacted */
  myPeerId?: string;
  className?: string;
}

/**
 * Quick reactions bar that appears on message hover.
 * Shows 6 most common emoji with ability to pick more via popover.
 * Features bounce animation on click and fly-up visual feedback.
 */
export function QuickReactions({ onSelect, currentReactions, myPeerId, className }: QuickReactionsProps) {
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false);
  const [bouncingEmoji, setBouncingEmoji] = useState<string | null>(null);
  const [flyingEmoji, setFlyingEmoji] = useState<{ emoji: string; id: number } | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flyCounterRef = useRef(0);

  const handleMouseEnter = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    setVisible(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    hideTimerRef.current = setTimeout(() => setVisible(false), 500);
  }, []);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  const hasReacted = (emoji: string) =>
    myPeerId ? currentReactions?.some(r => r.emoji === emoji && r.peerId === myPeerId) : false;

  const handleEmojiClick = useCallback((emoji: string) => {
    // Trigger bounce animation
    setBouncingEmoji(emoji);
    setTimeout(() => setBouncingEmoji(null), 500);

    // Trigger fly-up animation
    flyCounterRef.current += 1;
    setFlyingEmoji({ emoji, id: flyCounterRef.current });
    setTimeout(() => setFlyingEmoji(null), 600);

    // Call the onSelect handler
    onSelect(emoji);
  }, [onSelect]);

  return (
    <div
      className={cn(
        "absolute top-0 z-10 transition-all duration-150",
        "opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0",
        visible && "!opacity-100 !translate-y-0",
        // Position: right-aligned for outgoing, left-aligned for incoming
        "right-0 -translate-y-full",
        className
      )}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      role="toolbar"
      aria-label="Quick reactions"
    >
      <div className={cn(
        "flex items-center gap-0.5 px-1.5 py-1 rounded-full",
        "bg-popover border border-border shadow-lg",
        "ring-1 ring-black/5 dark:ring-white/10"
      )}>
        {QUICK_REACTIONS.map((emoji) => {
          const reacted = hasReacted(emoji);
          const isBouncing = bouncingEmoji === emoji;
          return (
            <button
              key={emoji}
              onClick={() => handleEmojiClick(emoji)}
              className={cn(
                "inline-flex items-center justify-center w-7 h-7 rounded-full",
                "text-sm leading-none transition-all duration-100",
                "hover:scale-125 active:scale-110",
                isBouncing && "animate-emoji-bounce",
                reacted
                  ? "bg-primary/20 ring-1 ring-primary/40"
                  : "hover:bg-accent/50"
              )}
              aria-label={`React with ${emoji}${reacted ? ' (already reacted)' : ''}`}
              tabIndex={0}
            >
              {emoji}
            </button>
          );
        })}

        {/* More emoji popover trigger */}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              className={cn(
                "inline-flex items-center justify-center w-7 h-7 rounded-full",
                "text-muted-foreground hover:text-foreground",
                "hover:bg-accent/50 transition-all duration-100",
                "hover:scale-125 active:scale-110"
              )}
              aria-label="More reactions"
              tabIndex={0}
            >
              <SmilePlus className="w-4 h-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="center"
            className="w-auto p-2 rounded-xl shadow-xl"
            sideOffset={8}
          >
            <div className="grid grid-cols-6 gap-1" role="listbox" aria-label="Choose a reaction">
              {EXTENDED_REACTIONS.map((emoji) => {
                const reacted = hasReacted(emoji);
                const isBouncing = bouncingEmoji === emoji;
                return (
                  <button
                    key={emoji}
                    onClick={() => { handleEmojiClick(emoji); setOpen(false); }}
                    className={cn(
                      "inline-flex items-center justify-center w-8 h-8 rounded-lg",
                      "text-lg leading-none transition-all duration-100",
                      "hover:scale-125 active:scale-110",
                      isBouncing && "animate-emoji-bounce",
                      reacted
                        ? "bg-primary/20 ring-1 ring-primary/40"
                        : "hover:bg-accent/50"
                    )}
                    role="option"
                    aria-selected={reacted}
                    aria-label={`React with ${emoji}${reacted ? ' (already reacted)' : ''}`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Fly-up emoji animation overlay */}
      {flyingEmoji && (
        <div
          key={flyingEmoji.id}
          className="absolute inset-x-0 bottom-full flex justify-center pointer-events-none"
          aria-hidden="true"
        >
          <span className="animate-emoji-fly-up text-lg">
            {flyingEmoji.emoji}
          </span>
        </div>
      )}
    </div>
  );
}

// Extended emoji set for the popover
const EXTENDED_REACTIONS = [
  "👍", "❤️", "😂", "😮", "😢", "🙏",
  "🔥", "🎉", "💯", "👀", "🤔", "😍",
  "🚀", "💪", "👏", "🤝", "💡", "✅",
  "⭐", "🌟", "💖", "🎊", "😎", "🥳",
];
