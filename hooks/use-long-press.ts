"use client";

import { useRef, useCallback } from "react";

interface UseLongPressOptions {
  /** Duration in ms to trigger long-press (default: 500) */
  delay?: number;
  /** Callback fired on long-press */
  onLongPress: (e: React.TouchEvent | React.MouseEvent) => void;
  /** Callback fired on normal click/tap */
  onClick?: (e: React.TouchEvent | React.MouseEvent) => void;
  /** Prevent click handler after long-press (default: true) */
  preventClick?: boolean;
}

/**
 * Хук для обработки long-press на мобильных устройствах.
 * Работает с touch events (onTouchStart/onTouchEnd) и mouse events.
 */
export function useLongPress({
  delay = 500,
  onLongPress,
  onClick,
  preventClick = true,
}: UseLongPressOptions) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const targetRef = useRef<EventTarget | null>(null);
  const hasLongPressedRef = useRef(false);

  const clear = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const onStart = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    hasLongPressedRef.current = false;
    targetRef.current = e.currentTarget;
    timerRef.current = setTimeout(() => {
      hasLongPressedRef.current = true;
      onLongPress(e);
      // Vibrate on long-press for haptic feedback (if supported)
      if (navigator.vibrate) {
        navigator.vibrate(10);
      }
    }, delay);
  }, [delay, onLongPress]);

  const onMove = useCallback(() => {
    // Cancel if user moves finger (scrolling)
    if (timerRef.current) {
      clear();
    }
  }, [clear]);

  const onEnd = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    if (timerRef.current && !hasLongPressedRef.current) {
      clear();
      if (onClick && !preventClick) {
        onClick(e);
      }
    }
    hasLongPressedRef.current = false;
  }, [clear, onClick, preventClick]);

  const onClickHandler = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    if (hasLongPressedRef.current && preventClick) {
      e.preventDefault();
      e.stopPropagation();
      hasLongPressedRef.current = false;
      return;
    }
    if (onClick) {
      onClick(e);
    }
  }, [onClick, preventClick]);

  return {
    onTouchStart: onStart,
    onTouchMove: onMove,
    onTouchEnd: onEnd,
    onClick: onClickHandler,
  };
}
