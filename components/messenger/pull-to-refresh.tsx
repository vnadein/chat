"use client";

import { useRef, useState, useCallback, useEffect } from "react";
import { useDrag } from "@use-gesture/react";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

const PULL_THRESHOLD = 80;
const MAX_PULL = 120;

interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

export function PullToRefresh({ onRefresh, children, className, disabled }: PullToRefreshProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const isDraggingRef = useRef(false);

  const bind = useDrag(
    ({ active, movement: [, my] }) => {
      if (disabled || isRefreshing) return;

      // Only pull down from the top
      const scrollTop = scrollRef.current?.scrollTop ?? 0;
      if (scrollTop > 0) return;

      const pullAmount = Math.max(0, Math.min(my, MAX_PULL));

      if (active && my > 0) {
        isDraggingRef.current = true;
        setPullDistance(pullAmount);
      } else if (!active) {
        isDraggingRef.current = false;

        if (pullAmount >= PULL_THRESHOLD) {
          // Trigger refresh
          setIsRefreshing(true);
          setPullDistance(40);
          Promise.resolve(onRefreshRef.current()).finally(() => {
            setIsRefreshing(false);
            setPullDistance(0);
          });
        } else {
          setPullDistance(0);
        }
      }
    },
    {
      filterTaps: true,
      axis: "y",
      bounds: { top: 0, bottom: 0 },
      rubberband: true,
      enabled: !disabled && !isRefreshing,
    }
  );

  const progress = Math.min(pullDistance / PULL_THRESHOLD, 1);
  const showText = pullDistance > 10;
  const releaseText = pullDistance >= PULL_THRESHOLD;

  return (
    <div className={cn("flex flex-col h-full overflow-hidden", className)}>
      {/* Pull indicator — shown above content */}
      <div
        className={cn(
          "flex items-center justify-center gap-2 transition-opacity duration-150 overflow-hidden",
          isRefreshing ? "opacity-100" : showText ? "opacity-100" : "opacity-0"
        )}
        style={{
          height: isRefreshing ? 32 : pullDistance,
          marginTop: isRefreshing ? 0 : -pullDistance,
          transition: isDraggingRef.current ? "none" : "all 0.3s ease-out",
        }}
      >
        {isRefreshing ? (
          <>
            <RefreshCw className="w-4 h-4 text-primary animate-spin" />
            <span className="text-xs font-medium text-primary">Refreshing...</span>
          </>
        ) : (
          <>
            <RefreshCw
              className="w-4 h-4 text-muted-foreground transition-transform duration-150"
              style={{ transform: `rotate(${progress * 360}deg)` }}
            />
            <span className="text-xs font-medium text-muted-foreground">
              {releaseText ? "Release to refresh" : "Pull to refresh"}
            </span>
          </>
        )}
      </div>

      {/* Scrollable content */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto"
        style={{
          transform: `translateY(${pullDistance}px)`,
          transition: isDraggingRef.current ? "none" : "transform 0.3s ease-out",
        }}
      >
        <div ref={contentRef} {...bind()}>
          {children}
        </div>
      </div>
    </div>
  );
}
