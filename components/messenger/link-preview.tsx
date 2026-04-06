"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { ExternalLink, Play, X, Loader2, Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import { fetchOGPreview, type OGPreviewData } from "@/lib/link-preview";

// ── URL extraction & validation ──────────────────────────────────────────────

const YOUTUBE_REGEX = /(?:https?:\/\/)?(?:www\.|music\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
const VIMEO_REGEX = /(?:https?:\/\/)?(?:www\.)?vimeo\.com\/(\d+)/;

export interface LinkInfo {
  url: string;
  type: "youtube" | "vimeo" | "generic";
  embedId?: string;
  thumbnailUrl?: string;
}

export function extractLinkInfo(text: string): LinkInfo | null {
  // Find first URL in text
  const urlRegex = /https?:\/\/[^\s<]+/;
  const match = text.match(urlRegex);
  if (!match) return null;

  const url = match[0];

  // Check YouTube
  const ytMatch = text.match(YOUTUBE_REGEX);
  if (ytMatch) {
    const videoId = ytMatch[1];
    return {
      url,
      type: "youtube",
      embedId: videoId,
      thumbnailUrl: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
    };
  }

  // Check Vimeo
  const vimeoMatch = text.match(VIMEO_REGEX);
  if (vimeoMatch) {
    const videoId = vimeoMatch[1];
    return {
      url,
      type: "vimeo",
      embedId: videoId,
    };
  }

  return { url, type: "generic" };
}

// ── Link Preview Component ───────────────────────────────────────────────────

interface LinkPreviewProps {
  info: LinkInfo;
  isOutgoing?: boolean;
}

export function LinkPreview({ info, isOutgoing }: LinkPreviewProps) {
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState(false);

  const handleExpand = useCallback(() => {
    setExpanded(true);
  }, []);

  const handleClose = useCallback(() => {
    setExpanded(false);
    setError(false);
  }, []);

  const handleError = useCallback(() => {
    setError(true);
  }, []);

  // YouTube embed
  if (info.type === "youtube" && info.embedId) {
    if (error) {
      // Fallback to thumbnail + link
      return (
        <div className={cn(
          "mt-2 rounded-xl overflow-hidden border max-w-[280px]",
          isOutgoing ? "border-chat-bubble-out-fg/20" : "border-primary/20"
        )}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={info.thumbnailUrl}
            alt="YouTube video thumbnail"
            className="w-full h-36 object-cover"
            onError={handleError}
          />
          <a
            href={info.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={cn(
              "flex items-center gap-2 px-3 py-2 text-xs font-medium transition hover:opacity-80",
              isOutgoing ? "text-chat-bubble-out-fg/80" : "text-primary"
            )}
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="truncate">Watch on YouTube</span>
          </a>
        </div>
      );
    }

    if (expanded) {
      return (
        <div className={cn(
          "mt-2 rounded-xl overflow-hidden border relative max-w-[320px]",
          isOutgoing ? "border-chat-bubble-out-fg/20" : "border-primary/20"
        )}>
          {/* Close button */}
          <button
            onClick={handleClose}
            className="absolute top-2 right-2 z-10 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 transition"
            aria-label="Close video player"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {/* 16:9 aspect ratio iframe */}
          <div className="relative w-full" style={{ paddingBottom: "56.25%" }}>
            <iframe
              src={`https://www.youtube.com/embed/${info.embedId}`}
              className="absolute inset-0 w-full h-full rounded-xl"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              title="YouTube video player"
              onError={handleError}
            />
          </div>
        </div>
      );
    }

    // Thumbnail with play button (click to expand)
    return (
      <button
        onClick={handleExpand}
        className={cn(
          "mt-2 rounded-xl overflow-hidden border relative cursor-pointer group max-w-[280px] transition hover:ring-2 hover:ring-primary/50",
          isOutgoing ? "border-chat-bubble-out-fg/20" : "border-primary/20"
        )}
        aria-label="Play YouTube video"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={info.thumbnailUrl}
          alt="YouTube video thumbnail"
          className="w-full h-36 object-cover group-hover:opacity-80 transition"
          onError={handleError}
        />
        {/* Play button overlay */}
        <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition">
          <div className="w-12 h-12 rounded-full bg-black/70 flex items-center justify-center group-hover:scale-110 transition-transform">
            <Play className="w-5 h-5 text-white ml-0.5" aria-hidden="true" />
          </div>
        </div>
        {/* URL hint */}
        <div className={cn(
          "px-2 py-1.5 text-xxs truncate",
          isOutgoing ? "bg-chat-bubble-out-fg/10 text-chat-bubble-out-fg/70" : "bg-primary/10 text-primary/70"
        )}>
          youtube.com/watch?v={info.embedId}
        </div>
      </button>
    );
  }

  // Vimeo embed
  if (info.type === "vimeo" && info.embedId) {
    if (error) {
      return (
        <a
          href={info.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className={cn(
            "mt-2 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition hover:opacity-80 max-w-[280px]",
            isOutgoing ? "border-chat-bubble-out-fg/20 text-chat-bubble-out-fg/80" : "border-primary/20 text-primary"
          )}
        >
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="truncate">Watch on Vimeo</span>
        </a>
      );
    }

    if (expanded) {
      return (
        <div className={cn(
          "mt-2 rounded-xl overflow-hidden border relative max-w-[320px]",
          isOutgoing ? "border-chat-bubble-out-fg/20" : "border-primary/20"
        )}>
          <button
            onClick={handleClose}
            className="absolute top-2 right-2 z-10 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 transition"
            aria-label="Close video player"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <div className="relative w-full" style={{ paddingBottom: "56.25%" }}>
            <iframe
              src={`https://player.vimeo.com/video/${info.embedId}`}
              className="absolute inset-0 w-full h-full rounded-xl"
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              title="Vimeo video player"
              onError={handleError}
            />
          </div>
        </div>
      );
    }

    // Vimeo thumbnail (no direct thumbnail API without auth, use generic)
    return (
      <button
        onClick={handleExpand}
        className={cn(
          "mt-2 rounded-xl overflow-hidden border relative cursor-pointer group max-w-[280px] transition hover:ring-2 hover:ring-primary/50",
          isOutgoing ? "border-chat-bubble-out-fg/20" : "border-primary/20"
        )}
        aria-label="Play Vimeo video"
      >
        <div className="w-full h-36 bg-gradient-to-br from-cyan-600 to-blue-700 flex items-center justify-center group-hover:opacity-80 transition">
          <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center group-hover:scale-110 transition-transform">
            <Play className="w-5 h-5 text-white ml-0.5" aria-hidden="true" />
          </div>
        </div>
        <div className={cn(
          "px-2 py-1.5 text-xxs truncate",
          isOutgoing ? "bg-chat-bubble-out-fg/10 text-chat-bubble-out-fg/70" : "bg-primary/10 text-primary/70"
        )}>
          vimeo.com/{info.embedId}
        </div>
      </button>
    );
  }

  // Generic link
  return (
    <a
      href={info.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn(
        "mt-2 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition hover:opacity-80 max-w-[280px]",
        isOutgoing
          ? "border-chat-bubble-out-fg/20 text-chat-bubble-out-fg/80 hover:bg-chat-bubble-out-fg/5"
          : "border-primary/20 text-primary hover:bg-primary/5"
      )}
    >
      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{info.url}</span>
    </a>
  );
}

// ── OG Preview Card ──────────────────────────────────────────────────────────

interface OGCardProps {
  url: string;
  isOutgoing?: boolean;
}

export function OGCard({ url, isOutgoing }: OGCardProps) {
  const [data, setData] = useState<OGPreviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [imageError, setImageError] = useState(false);
  const fetchedRef = useRef(false);

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;

    let cancelled = false;
    setLoading(true);

    fetchOGPreview(url).then(result => {
      if (!cancelled) {
        setData(result);
        setLoading(false);
      }
    });

    return () => { cancelled = true; };
  }, [url]);

  if (loading) {
    return (
      <div className={cn(
        "mt-2 rounded-xl border overflow-hidden max-w-[280px]",
        isOutgoing ? "border-chat-bubble-out-fg/20" : "border-primary/20"
      )}>
        <div className="px-3 py-2.5 flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin opacity-50" />
          <span className={cn("text-xs", isOutgoing ? "text-chat-bubble-out-fg/50" : "text-muted-foreground/50")}>
            Loading preview…
          </span>
        </div>
      </div>
    );
  }

  if (!data || data.error || (!data.title && !data.description && !data.image)) {
    // Fallback: just show the link
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={cn(
          "mt-2 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition hover:opacity-80 max-w-[280px]",
          isOutgoing
            ? "border-chat-bubble-out-fg/20 text-chat-bubble-out-fg/80 hover:bg-chat-bubble-out-fg/5"
            : "border-primary/20 text-primary hover:bg-primary/5"
        )}
      >
        <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{url}</span>
      </a>
    );
  }

  const hasContent = data.title || data.description;
  if (!hasContent && !data.image) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={cn(
          "mt-2 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition hover:opacity-80 max-w-[280px]",
          isOutgoing
            ? "border-chat-bubble-out-fg/20 text-chat-bubble-out-fg/80 hover:bg-chat-bubble-out-fg/5"
            : "border-primary/20 text-primary hover:bg-primary/5"
        )}
      >
        <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{url}</span>
      </a>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn(
        "mt-2 block rounded-xl border overflow-hidden transition hover:opacity-90 hover:ring-1 max-w-[320px]",
        isOutgoing
          ? "border-chat-bubble-out-fg/20 hover:ring-chat-bubble-out-fg/30"
          : "border-primary/20 hover:ring-primary/30"
      )}
    >
      {/* Image */}
      {data.image && !imageError && (
        <div className="relative w-full aspect-video bg-muted/30">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={data.image}
            alt={data.title || "Link preview"}
            className="w-full h-full object-cover"
            onError={() => setImageError(true)}
            loading="lazy"
          />
        </div>
      )}

      {/* Content */}
      <div className={cn("px-3 py-2.5", data.image && !imageError ? "" : "")}>
        {/* Favicon + Site name */}
        <div className="flex items-center gap-1.5 mb-1">
          {data.favicon && !imageError && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={data.favicon}
              alt=""
              className="w-3.5 h-3.5 rounded-sm object-contain"
              onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
              loading="lazy"
            />
          )}
          {!data.favicon && (
            <Globe className={cn("w-3 h-3 shrink-0", isOutgoing ? "text-chat-bubble-out-fg/40" : "text-muted-foreground/40")} />
          )}
          <span className={cn(
            "text-xxs truncate",
            isOutgoing ? "text-chat-bubble-out-fg/50" : "text-muted-foreground/60"
          )}>
            {data.siteName || new URL(url).hostname.replace("www.", "")}
          </span>
        </div>

        {/* Title */}
        {data.title && (
          <div className={cn(
            "text-xs font-semibold leading-tight line-clamp-2 mb-0.5",
            isOutgoing ? "text-chat-bubble-out-fg" : "text-foreground"
          )}>
            {data.title}
          </div>
        )}

        {/* Description */}
        {data.description && (
          <div className={cn(
            "text-xs leading-relaxed line-clamp-2",
            isOutgoing ? "text-chat-bubble-out-fg/70" : "text-muted-foreground"
          )}>
            {data.description}
          </div>
        )}
      </div>
    </a>
  );
}
