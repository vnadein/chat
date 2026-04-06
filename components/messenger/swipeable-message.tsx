"use client";

import { useRef, useState, useCallback, useEffect } from "react";
import { useDrag } from "@use-gesture/react";
import { Reply } from "lucide-react";
import { cn } from "@/lib/utils";

const SWIPE_THRESHOLD = 100;

interface SwipeableMessageProps {
  children: React.ReactNode;
  onReply: () => void;
  alias?: string;
  className?: string;
}

export function SwipeableMessage({ children, onReply, alias, className }: SwipeableMessageProps) {
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;

  const [swipeX, setSwipeX] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);
  const isDraggingRef = useRef(false);

  const bind = useDrag(
    ({ active, movement: [mx], velocity: [vx] }) => {
      const swipeAmount = Math.max(mx, 0);

      if (active) {
        isDraggingRef.current = true;
        setIsAnimating(false);
        setSwipeX(swipeAmount);
      } else {
        isDraggingRef.current = false;
        setIsAnimating(true);

        if (swipeAmount > SWIPE_THRESHOLD || vx > 0.5) {
          onReplyRef.current();
        }
        setSwipeX(0);

        // Reset animating state after transition completes
        setTimeout(() => setIsAnimating(false), 350);
      }
    },
    {
      filterTaps: true,
      axis: "x",
      bounds: { left: 0 },
      rubberband: true,
    }
  );

  const opacity = Math.min(swipeX / SWIPE_THRESHOLD, 1);
  const showReplyPreview = swipeX > 30;

  return (
    <div className="relative select-none" style={{ overflow: "hidden" }}>
      {/* Reply preview overlay */}
      <div
        className={cn(
          "absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-primary/10 transition-opacity duration-100 pointer-events-none z-0"
        )}
        style={{
          opacity: showReplyPreview ? opacity : 0,
          transform: `translateX(${Math.min(swipeX * 0.3, 20)}px) translateY(-50%)`,
        }}
      >
        <Reply className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="text-xs font-medium text-primary truncate max-w-[120px]">
          {alias ? `Reply to ${alias}` : "Reply"}
        </span>
      </div>

      {/* Swipeable message */}
      <div
        {...bind()}
        className={cn("relative z-10", isAnimating && "transition-transform duration-300 ease-out")}
        style={{
          transform: `translateX(${swipeX}px)`,
          touchAction: "pan-y",
        }}
      >
        {children}
      </div>
    </div>
  );
}
