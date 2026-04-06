"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export interface SmartReplyChip {
  emoji: string;
  label: string;
  text: string;
}

const DEFAULT_CHIPS: SmartReplyChip[] = [
  { emoji: "👍", label: "OK", text: "👍 OK" },
  { emoji: "👀", label: "Looking", text: "👀 Looking" },
  { emoji: "✅", label: "Done", text: "✅ Done" },
  { emoji: "🤔", label: "Hmm", text: "🤔 Hmm" },
  { emoji: "😂", label: "Laugh", text: "😂" },
];

const THROTTLE_MS = 3000;

interface SmartReplyChipsProps {
  onSelect: (text: string) => void;
  lastSentTimestamp?: number;
}

export function SmartReplyChips({ onSelect, lastSentTimestamp }: SmartReplyChipsProps) {
  const [visible, setVisible] = useState(true);
  const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Hide chips right after the user sends a message
  useEffect(() => {
    if (lastSentTimestamp) {
      setVisible(false);
      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
      }
      throttleTimerRef.current = setTimeout(() => {
        setVisible(true);
      }, THROTTLE_MS);
    }

    return () => {
      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
      }
    };
  }, [lastSentTimestamp]);

  const handleChipClick = useCallback(
    (chip: SmartReplyChip) => {
      onSelect(chip.text);
    },
    [onSelect]
  );

  if (!visible) return null;

  return (
    <div className="flex items-center gap-1.5 px-1 py-1 overflow-x-auto no-scrollbar" role="toolbar" aria-label="Quick replies">
      {DEFAULT_CHIPS.map((chip) => (
        <button
          key={chip.label}
          type="button"
          onClick={() => handleChipClick(chip)}
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 rounded-full",
            "bg-muted hover:bg-muted/80 text-sm font-medium",
            "text-foreground border border-border/60",
            "transition-all duration-150 active:scale-95 shrink-0",
            "min-h-[32px] whitespace-nowrap"
          )}
          aria-label={`Send "${chip.text}"`}
        >
          <span className="text-base leading-none" role="img" aria-hidden="true">
            {chip.emoji}
          </span>
          <span className="text-xs leading-none">{chip.label}</span>
        </button>
      ))}
    </div>
  );
}
