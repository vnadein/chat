"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { X, ZoomIn, ZoomOut, Minimize2, Maximize2, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

interface ImagePreviewProps {
  src: string;
  alt: string;
  onClose: () => void;
}

interface Point {
  x: number;
  y: number;
}

const MIN_SCALE = 0.25;
const MAX_SCALE = 8;
const ZOOM_STEP = 0.25;
const DOUBLE_TAP_DELAY = 300;

export function ImagePreview({ src, alt, onClose }: ImagePreviewProps) {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState<Point>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<Point>({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const [rotation, setRotation] = useState(0);

  // Pinch-to-zoom refs
  const containerRef = useRef<HTMLDivElement>(null);
  const initialPinchDistance = useRef<number>(0);
  const initialPinchScale = useRef<number>(1);
  const initialPinchCenter = useRef<Point>({ x: 0, y: 0 });
  const lastTouchEnd = useRef<number>(0);

  // ── Keyboard events ────────────────────────────────────────────────────────

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "+" || e.key === "=") setScale((s) => Math.min(s + ZOOM_STEP, MAX_SCALE));
      if (e.key === "-") setScale((s) => Math.max(s - ZOOM_STEP, MIN_SCALE));
      if (e.key === "r" || e.key === "R" || e.key === "к" || e.key === "К")
        setRotation((r) => (r + 90) % 360);
      if (e.key === "0") resetZoom();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // ── Zoom helpers ────────────────────────────────────────────────────────────

  const clampPosition = useCallback((newScale: number, pos: Point): Point => {
    if (!containerRef.current) return pos;
    const rect = containerRef.current.getBoundingClientRect();
    const imgWidth = rect.width * newScale;
    const imgHeight = rect.height * newScale;

    const maxX = Math.max(0, (imgWidth - rect.width) / 2);
    const maxY = Math.max(0, (imgHeight - rect.height) / 2);

    return {
      x: Math.max(-maxX, Math.min(maxX, pos.x)),
      y: Math.max(-maxY, Math.min(maxY, pos.y)),
    };
  }, []);

  const zoomAtPoint = useCallback(
    (newScale: number, point: Point) => {
      setScale((prevScale) => {
        const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, newScale));
        const scaleRatio = clampedScale / prevScale;

        setPosition((prevPos) => {
          const newX = point.x - (point.x - prevPos.x) * scaleRatio;
          const newY = point.y - (point.y - prevPos.y) * scaleRatio;
          return clampPosition(clampedScale, { x: newX, y: newY });
        });

        return clampedScale;
      });
    },
    [clampPosition],
  );

  const zoomIn = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const center = { x: rect.width / 2, y: rect.height / 2 };
    zoomAtPoint(scale + ZOOM_STEP, center);
  }, [scale, zoomAtPoint]);

  const zoomOut = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const center = { x: rect.width / 2, y: rect.height / 2 };
    zoomAtPoint(scale - ZOOM_STEP, center);
  }, [scale, zoomAtPoint]);

  const resetZoom = useCallback(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
    setRotation(0);
  }, []);

  const toggleFullscreen = useCallback(() => {
    setFullscreen((f) => !f);
    resetZoom();
  }, [resetZoom]);

  // ── Double click/tap for zoom ──────────────────────────────────────────────

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };

      if (scale > 1) {
        resetZoom();
      } else {
        zoomAtPoint(2.5, point);
      }
    },
    [scale, resetZoom, zoomAtPoint],
  );

  // ── Mouse drag (pan) ───────────────────────────────────────────────────────

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (scale > 1) {
        setIsDragging(true);
        setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
      }
    },
    [scale, position],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (isDragging && scale > 1) {
        const newPos = {
          x: e.clientX - dragStart.x,
          y: e.clientY - dragStart.y,
        };
        setPosition(clampPosition(scale, newPos));
      }
    },
    [isDragging, dragStart, scale, clampPosition],
  );

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // ── Wheel zoom ─────────────────────────────────────────────────────────────

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const delta = e.deltaY > 0 ? -ZOOM_STEP * 0.5 : ZOOM_STEP * 0.5;
      zoomAtPoint(scale + delta, point);
    },
    [scale, zoomAtPoint],
  );

  // ── Pinch-to-zoom (mobile) ─────────────────────────────────────────────────

  const getTouchDistance = (t1: React.Touch, t2: React.Touch): number => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  };

  const getTouchCenter = (t1: React.Touch, t2: React.Touch): Point => ({
    x: (t1.clientX + t2.clientX) / 2,
    y: (t1.clientY + t2.clientY) / 2,
  });

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const touches = e.touches;

      // Double-tap detection
      if (touches.length === 1) {
        const now = Date.now();
        const timeSinceLastTap = now - lastTouchEnd.current;

        if (timeSinceLastTap < DOUBLE_TAP_DELAY) {
          // Double tap detected — zoom in/out
          const touch = touches[0];
          if (!containerRef.current) return;
          const rect = containerRef.current.getBoundingClientRect();
          const point = { x: touch.clientX - rect.left, y: touch.clientY - rect.top };

          if (scale > 1) {
            resetZoom();
          } else {
            zoomAtPoint(2.5, point);
          }
          lastTouchEnd.current = 0; // Reset to prevent triple-tap issues
          return;
        }
        lastTouchEnd.current = now;
      }

      // Pinch-to-zoom
      if (touches.length === 2) {
        e.preventDefault();
        initialPinchDistance.current = getTouchDistance(touches[0], touches[1]);
        initialPinchScale.current = scale;

        if (containerRef.current) {
          const rect = containerRef.current.getBoundingClientRect();
          initialPinchCenter.current = {
            x: (touches[0].clientX - rect.left + touches[1].clientX - rect.left) / 2,
            y: (touches[0].clientY - rect.top + touches[1].clientY - rect.top) / 2,
          };
        }
      }
    },
    [scale, resetZoom, zoomAtPoint],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      const touches = e.touches;

      // Pinch zoom movement
      if (touches.length === 2 && initialPinchDistance.current > 0) {
        e.preventDefault();
        const currentDistance = getTouchDistance(touches[0], touches[1]);
        const scaleFactor = currentDistance / initialPinchDistance.current;
        const newScale = Math.max(
          MIN_SCALE,
          Math.min(MAX_SCALE, initialPinchScale.current * scaleFactor),
        );

        if (containerRef.current) {
          const rect = containerRef.current.getBoundingClientRect();
          const center = {
            x: (touches[0].clientX - rect.left + touches[1].clientX - rect.left) / 2,
            y: (touches[0].clientY - rect.top + touches[1].clientY - rect.top) / 2,
          };

          setScale(newScale);

          // Calculate pan offset based on zoom
          if (newScale > 1) {
            const panX = (center.x - initialPinchCenter.current.x) * (1 - 1 / scaleFactor);
            const panY = (center.y - initialPinchCenter.current.y) * (1 - 1 / scaleFactor);
            setPosition((prev) =>
              clampPosition(newScale, {
                x: prev.x + panX,
                y: prev.y + panY,
              }),
            );
          }
        }
      }

      // Single finger pan when zoomed
      if (touches.length === 1 && scale > 1) {
        const touch = touches[0];
        if (!containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();

        // Only pan if not scrolling vertically
        const deltaX = touch.clientX - dragStart.x;
        const deltaY = touch.clientY - dragStart.y;

        // Detect if this is primarily horizontal movement (pan intent)
        if (Math.abs(deltaX) > 5) {
          setPosition((prev) =>
            clampPosition(scale, {
              x: prev.x + deltaX * 0.5,
              y: prev.y + (Math.abs(deltaY) < Math.abs(deltaX) * 2 ? deltaY * 0.5 : 0),
            }),
          );
          setDragStart({ x: touch.clientX, y: touch.clientY });
        }
      }
    },
    [scale, dragStart, clampPosition],
  );

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      initialPinchDistance.current = 0;
    }
    if (e.touches.length === 0) {
      setIsDragging(false);
    }
  }, []);

  // ── Rotate ─────────────────────────────────────────────────────────────────

  const rotate = useCallback(() => {
    setRotation((r) => (r + 90) % 360);
  }, []);

  // ── Render ─────────────────────────────────────────────────────────────────

  const isZoomed = scale !== 1 || rotation !== 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Просмотр изображения: ${alt}`}
    >
      {/* Toolbar */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 z-50">
        <div className="flex items-center gap-1 bg-black/60 backdrop-blur-md rounded-full px-2 py-1.5 border border-white/10 shadow-xl">
          <button
            onClick={(e) => {
              e.stopPropagation();
              zoomOut();
            }}
            className="p-2 rounded-full hover:bg-white/10 transition text-white disabled:opacity-30"
            disabled={scale <= MIN_SCALE}
            title="Уменьшить (-)"
            aria-label="Уменьшить масштаб"
          >
            <ZoomOut className="w-5 h-5" />
          </button>

          {/* Zoom level indicator */}
          <span className="text-white text-sm font-medium px-2 min-w-[60px] text-center tabular-nums">
            {Math.round(scale * 100)}%
          </span>

          <button
            onClick={(e) => {
              e.stopPropagation();
              zoomIn();
            }}
            className="p-2 rounded-full hover:bg-white/10 transition text-white disabled:opacity-30"
            disabled={scale >= MAX_SCALE}
            title="Увеличить (+)"
            aria-label="Увеличить масштаб"
          >
            <ZoomIn className="w-5 h-5" />
          </button>

          {isZoomed && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                resetZoom();
              }}
              className="p-2 rounded-full hover:bg-white/10 transition text-white"
              title="Сбросить (0)"
              aria-label="Сбросить масштаб и вращение"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}

          <div className="w-px h-4 bg-white/20 mx-1" />

          <button
            onClick={(e) => {
              e.stopPropagation();
              rotate();
            }}
            className="p-2 rounded-full hover:bg-white/10 transition text-white"
            title="Повернуть (R)"
            aria-label="Повернуть изображение на 90 градусов"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleFullscreen();
            }}
            className="p-2 rounded-full hover:bg-white/10 transition text-white"
            title="Полный экран"
            aria-label={fullscreen ? "Выйти из полноэкранного режима" : "Полноэкранный режим"}
          >
            {fullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="p-2 rounded-full hover:bg-red-500/80 transition text-white"
            title="Закрыть (Esc)"
            aria-label="Закрыть просмотр"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Image container */}
      <div
        ref={containerRef}
        className={cn(
          "relative overflow-hidden",
          scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
          fullscreen ? "w-full h-full" : "max-w-[95vw] max-h-[95vh] w-full h-full",
        )}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDoubleClick={handleDoubleClick}
      >
        <img
          src={src}
          alt={alt}
          className="select-none"
          style={{
            transform: `translate(${position.x}px, ${position.y}px) scale(${scale}) rotate(${rotation}deg)`,
            transition: isDragging ? "none" : "transform 0.15s ease-out",
            maxWidth: fullscreen ? "100vw" : "95vw",
            maxHeight: fullscreen ? "100vh" : "95vh",
            width: "auto",
            height: "auto",
            objectFit: "contain",
            touchAction: scale > 1 ? "none" : "pan-y",
          }}
          draggable={false}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>

      {/* Hint text for mobile */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-white/40 text-xs pointer-events-none hidden sm:block">
        Колёсико — масштаб · Перетаскивание — перемещение · Двойной клик — приблизить
      </div>
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-white/40 text-xs pointer-events-none sm:hidden">
        Щипок — масштаб · Двойной тап — приблизить
      </div>
    </div>
  );
}
