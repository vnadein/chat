"use client";

import { useCallback, useRef, useState } from "react";
import { useDrag } from "@use-gesture/react";

const SWIPE_THRESHOLD = 100;
const MAX_SWIPE = 150;

interface SwipeToReplyState {
  isDragging: boolean;
  swipeProgress: number; // 0..1
  canReply: boolean;
}

/**
 * Spring-анимация через CSS transition.
 * При отпускании — плавное возвращение на место.
 */
export function useSwipeToReply(onSwipeReply: () => void) {
  const [state, setState] = useState<SwipeToReplyState>({
    isDragging: false,
    swipeProgress: 0,
    canReply: false,
  });

  const elementRef = useRef<HTMLDivElement>(null);
  const onSwipeReplyRef = useRef(onSwipeReply);
  onSwipeReplyRef.current = onSwipeReply;

  const bind = useDrag(
    ({ active, movement: [mx], velocity: [vx] }) => {
      if (!elementRef.current) return;

      // Only allow right swipe
      const swipeAmount = Math.max(mx, 0);

      const progress = Math.min(swipeAmount / MAX_SWIPE, 1);

      if (active) {
        setState({
          isDragging: true,
          swipeProgress: progress,
          canReply: swipeAmount > SWIPE_THRESHOLD,
        });

        // Direct transform during drag (no transition for instant response)
        elementRef.current.style.transition = "none";
        elementRef.current.style.transform = `translateX(${swipeAmount}px)`;
      } else {
        // Released
        elementRef.current.style.transition = "transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)";

        if (swipeAmount > SWIPE_THRESHOLD || vx > 0.5) {
          // Trigger reply
          onSwipeReplyRef.current();
        }

        // Snap back
        elementRef.current.style.transform = "translateX(0)";

        setState({
          isDragging: false,
          swipeProgress: 0,
          canReply: false,
        });
      }
    },
    {
      filterTaps: true,
      axis: "x",
      bounds: { left: 0 },
      rubberband: true,
    }
  );

  const resetSwipe = useCallback(() => {
    if (elementRef.current) {
      elementRef.current.style.transition = "transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)";
      elementRef.current.style.transform = "translateX(0)";
    }
    setState({
      isDragging: false,
      swipeProgress: 0,
      canReply: false,
    });
  }, []);

  return { bind, ref: elementRef, state, resetSwipe };
}
