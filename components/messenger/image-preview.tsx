"use client";

import { useState, useCallback, useEffect } from "react";
import { X, ZoomIn, ZoomOut, Minimize2, Maximize2, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface ImagePreviewProps {
  src: string;
  alt: string;
  onClose: () => void;
}

export function ImagePreview({ src, alt, onClose }: ImagePreviewProps) {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);

  // Handle keyboard events
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "+" || e.key === "=") setScale(s => Math.min(s + 0.25, 4));
      if (e.key === "-") setScale(s => Math.max(s - 0.25, 0.25));
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Toggle fullscreen
  const toggleFullscreen = useCallback(() => {
    setFullscreen(f => !f);
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

  // Zoom handlers
  const zoomIn = useCallback(() => {
    setScale(s => Math.min(s + 0.25, 4));
  }, []);

  const zoomOut = useCallback(() => {
    setScale(s => Math.max(s - 0.25, 0.25));
  }, []);

  const resetZoom = useCallback(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

  // Drag handlers
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (scale > 1) {
      setIsDragging(true);
      setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
    }
  }, [scale, position]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (isDragging && scale > 1) {
      setPosition({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y,
      });
    }
  }, [isDragging, dragStart, scale]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Wheel zoom
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    setScale(s => Math.max(0.25, Math.min(4, s + delta)));
  }, []);

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-sm"
      onClick={onClose}
    >
      {/* Toolbar */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 z-50">
        <div className="flex items-center gap-1 bg-black/60 backdrop-blur-md rounded-full px-2 py-1.5 border border-white/10">
          <button
            onClick={(e) => { e.stopPropagation(); zoomOut(); }}
            className="p-2 rounded-full hover:bg-white/10 transition text-white"
            title="Zoom out (-)"
          >
            <ZoomOut className="w-5 h-5" />
          </button>
          <span className="text-white text-sm font-medium px-2 min-w-[60px] text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            onClick={(e) => { e.stopPropagation(); zoomIn(); }}
            className="p-2 rounded-full hover:bg-white/10 transition text-white"
            title="Zoom in (+)"
          >
            <ZoomIn className="w-5 h-5" />
          </button>
          {scale !== 1 && (
            <button
              onClick={(e) => { e.stopPropagation(); resetZoom(); }}
              className="p-2 rounded-full hover:bg-white/10 transition text-white"
              title="Reset zoom"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          )}
          <div className="w-px h-4 bg-white/20 mx-1" />
          <button
            onClick={(e) => { e.stopPropagation(); toggleFullscreen(); }}
            className="p-2 rounded-full hover:bg-white/10 transition text-white"
            title="Toggle fullscreen"
          >
            {fullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            className="p-2 rounded-full hover:bg-red-500/80 transition text-white"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Image container */}
      <div 
        className={cn(
          "relative overflow-hidden cursor-grab active:cursor-grabbing",
          fullscreen ? "w-full h-full" : "max-w-[90vw] max-h-[90vh]"
        )}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        <img
          src={src}
          alt={alt}
          className="max-w-none select-none pointer-events-none"
          style={{
            transform: `translate(${position.x}px, ${position.y}px) scale(${scale})`,
            transition: isDragging ? "none" : "transform 0.1s ease-out",
            maxWidth: fullscreen ? "100vw" : "90vw",
            maxHeight: fullscreen ? "100vh" : "90vh",
          }}
          draggable={false}
        />
      </div>
    </div>
  );
}
