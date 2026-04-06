"use client";
import { logger } from "@/lib/logger"

import { Check, CheckCheck, Download, FileText, Image as ImageIcon, Film, Play, Pause, Volume2, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import type { ChatMessage } from "@/lib/peer";
import { useEffect, useRef, useState, useCallback } from "react";
import { useVoiceMessage, VoiceMessageProvider, pauseOtherMessages } from "@/hooks/use-voice-message";
import { ImagePreview } from "./image-preview";
import { VideoPlayer } from "./video-player";
import { parseMarkdown, escapeHtml } from "@/lib/utils-text";
import { sanitizeHtml } from "@/lib/sanitize";
import { QuickReactions } from "./quick-reactions";

// ── Mini Voice Player for Reply Preview ─────────────────────────────────────

interface VoiceReplyPlayerProps {
  src: string;
  isOutgoing: boolean;
}

function VoiceReplyPlayer({ src, isOutgoing }: VoiceReplyPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    audioRef.current = new Audio(src);
    audioRef.current.preload = "metadata";

    const audio = audioRef.current;

    const handleLoadedMetadata = () => {
      setDuration(audio.duration);
    };

    const handleTimeUpdate = () => {
      setProgress((audio.currentTime / audio.duration) * 100);
    };

    const handleEnded = () => {
      setIsPlaying(false);
      setProgress(0);
    };

    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("ended", handleEnded);

    return () => {
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("ended", handleEnded);
      audio.src = "";
      audioRef.current = null;
    };
  }, [src]);

  const togglePlay = useCallback(async () => {
    if (!audioRef.current) return;

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      // Pause other playing messages
      pauseOtherMessages(null);
      
      try {
        await audioRef.current.play();
        setIsPlaying(true);
      } catch (err) {
        logger.error("message-bubble", "Failed to play:", err);
      }
    }
  }, [isPlaying]);

  const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (!audioRef.current) return;
    const newTime = (parseFloat(e.target.value) / 100) * duration;
    audioRef.current.currentTime = newTime;
    setProgress(parseFloat(e.target.value));
  }, [duration]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  // Cleanup
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  return (
    <div className="flex items-center gap-1.5 min-w-[140px] max-w-[200px]">
      {/* Play/Pause button */}
      <button
        onClick={togglePlay}
        className={cn(
          "w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition",
          isOutgoing ? "bg-chat-bubble-out-fg/20 hover:bg-chat-bubble-out-fg/30" : "bg-primary/20 hover:bg-primary/30"
        )}
        aria-label={isPlaying ? "Pause voice message" : "Play voice message"}
      >
        {isPlaying ? (
          <Pause className={cn("w-3 h-3", isOutgoing ? "text-chat-bubble-out-fg" : "text-primary")} aria-hidden="true" />
        ) : (
          <Play className={cn("w-3 h-3 ml-0.5", isOutgoing ? "text-chat-bubble-out-fg" : "text-primary")} aria-hidden="true" />
        )}
      </button>

      {/* Progress bar */}
      <input
        type="range"
        min="0"
        max="100"
        value={progress}
        onChange={handleSeek}
        className={cn(
          "flex-1 h-1 appearance-none rounded-full cursor-pointer",
          isOutgoing
            ? "bg-chat-bubble-out-fg/20 [&::-webkit-slider-thumb]:bg-chat-bubble-out-fg"
            : "bg-primary/20 [&::-webkit-slider-thumb]:bg-primary",
          "[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:h-2 [&::-webkit-slider-thumb]:rounded-full"
        )}
      />

      {/* Duration */}
      <span className={cn("text-xxs font-mono w-8 text-right", isOutgoing ? "text-chat-bubble-out-fg/70" : "text-muted-foreground/70")}>
        {formatTime(duration)}
      </span>
    </div>
  );
}

interface MessageBubbleProps {
  message: ChatMessage;
  showAvatar?: boolean;
  peerAlias?: string;
  nextVoiceMessageId?: string | null;
  onContextMenu?: (e: React.MouseEvent) => void;
  onAddReaction?: (emoji: string) => void;
  onRemoveReaction?: () => void;
  myAlias?: string;
}

function StatusIcon({ status }: { status: ChatMessage["status"] }) {
  if (status === "sent") return <Check className="w-3 h-3 text-chat-bubble-out-fg/70" />;
  if (status === "delivered") return <CheckCheck className="w-3 h-3 text-chat-bubble-out-fg/70" />;
  if (status === "read") return <CheckCheck className="w-3 h-3 text-chat-bubble-out-fg" />;
  return null;
}

// ── Voice Message Player ─────────────────────────────────────────────────────

interface VoiceMessagePlayerProps {
  src: string;
  duration?: number;
  isOutgoing?: boolean;
  messageId: string;
  onEnded?: () => void;
}

function VoiceMessagePlayer({ src, isOutgoing, messageId, onEnded }: VoiceMessagePlayerProps) {
  const { playingId, setPlayingId, registerMessage, unregisterMessage } = useVoiceMessage();
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [waveformData, setWaveformData] = useState<number[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const animationRef = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const isPlayingRef = useRef(false);

  // Register/unregister message controls
  useEffect(() => {
    const controls = {
      play: async () => {
        if (!audioRef.current) return;
        // Pause other playing messages before playing this one
        pauseOtherMessages(messageId);
        try {
          await audioRef.current.play();
          setIsPlaying(true);
          setPlayingId(messageId);
        } catch (err) {
          logger.error("message-bubble", "Failed to play:", err);
        }
      },
      pause: () => {
        if (!audioRef.current) return;
        audioRef.current.pause();
      },
      seekTo: (prog: number) => {
        if (!audioRef.current || !duration) return;
        audioRef.current.currentTime = (prog / 100) * duration;
      },
      isPlaying,
      setIsPlaying,
    };
    registerMessage(messageId, controls);
    return () => {
      unregisterMessage(messageId);
    };
  }, [messageId, duration, isPlaying, registerMessage, unregisterMessage]);

  // Generate waveform data from audio file
  const generateWaveformData = useCallback(async (audioSrc: string) => {
    try {
      const response = await fetch(audioSrc);
      const arrayBuffer = await response.arrayBuffer();
      const audioContext = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      
      const rawData = audioBuffer.getChannelData(0);
      const samples = 24; // Fewer bars for cleaner look
      const blockSize = Math.floor(rawData.length / samples);
      const data: number[] = [];
      
      for (let i = 0; i < samples; i++) {
        let sum = 0;
        for (let j = 0; j < blockSize; j++) {
          sum += Math.abs(rawData[i * blockSize + j]);
        }
        data.push(sum / blockSize);
      }
      
      // Normalize
      const max = Math.max(...data);
      const normalized = data.map(d => d / max);
      
      setWaveformData(normalized);
      audioContext.close();
    } catch (err) {
      logger.error("message-bubble", "Failed to generate waveform:", err);
      // Fallback to random data
      setWaveformData(Array.from({ length: 24 }, () => 0.3 + Math.random() * 0.7));
    }
  }, []);

  // Initialize audio
  useEffect(() => {
    audioRef.current = new Audio(src);
    audioRef.current.preload = "metadata";

    const audio = audioRef.current;

    const handleLoadedMetadata = () => {
      setDuration(audio.duration);
      generateWaveformData(src);
    };

    const handleTimeUpdate = () => {
      setProgress((audio.currentTime / audio.duration) * 100);
    };

    const handleEnded = () => {
      setIsPlaying(false);
      setPlayingId(null);
      setProgress(0);
      onEnded?.();
    };

    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("ended", handleEnded);

    return () => {
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("ended", handleEnded);
      audio.src = "";
      audioRef.current = null;
    };
  }, [src, generateWaveformData, onEnded]);

  // Setup audio context and analyser for real-time visualization during playback
  const setupAudioContext = useCallback(() => {
    if (!audioRef.current || audioContextRef.current) return;

    try {
      audioContextRef.current = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      analyserRef.current = audioContextRef.current.createAnalyser();
      analyserRef.current.fftSize = 64;
      analyserRef.current.smoothingTimeConstant = 0.8;

      sourceRef.current = audioContextRef.current.createMediaElementSource(audioRef.current);
      sourceRef.current.connect(analyserRef.current);
      analyserRef.current.connect(audioContextRef.current.destination);
    } catch (err) {
      logger.error("message-bubble", "Failed to setup audio context:", err);
    }
  }, []);

  const togglePlay = useCallback(async () => {
    if (!audioRef.current) return;

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
      setPlayingId(null);
    } else {
      // Setup audio context on first user interaction
      if (!audioContextRef.current) {
        setupAudioContext();
      }

      // Resume audio context if suspended
      if (audioContextRef.current?.state === "suspended") {
        await audioContextRef.current.resume();
      }

      // Play this message directly (pauseOtherMessages is called inside controls.play)
      try {
        await audioRef.current.play();
        setIsPlaying(true);
        setPlayingId(messageId);
      } catch (err) {
        logger.error("message-bubble", "Failed to play audio:", err);
      }
    }
  }, [isPlaying, setupAudioContext, messageId, setPlayingId]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (!audioRef.current) return;
    const newTime = (parseFloat(e.target.value) / 100) * duration;
    audioRef.current.currentTime = newTime;
    setProgress(parseFloat(e.target.value));
  }, [duration]);

  // Cleanup
  useEffect(() => {
    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
    };
  }, []);

  // Colors: outgoing = white, incoming = green
  const activeColor = isOutgoing ? "rgb(255, 255, 255)" : "rgb(34, 197, 94)";
  const inactiveColor = isOutgoing ? "rgba(255, 255, 255, 0.2)" : "rgba(34, 197, 94, 0.2)";

  return (
    <div className="flex items-center gap-2 px-2 py-1.5 min-w-[220px] max-w-xs">
      {/* Play/Pause button */}
      <button
        onClick={togglePlay}
        className={cn(
          "w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition",
          isOutgoing
            ? "bg-chat-bubble-out-fg/20 hover:bg-chat-bubble-out-fg/30"
            : "bg-primary/15 hover:bg-primary/25"
        )}
        aria-label={isPlaying ? "Pause voice message" : "Play voice message"}
      >
        {isPlaying ? (
          <Pause className={cn("w-4 h-4", isOutgoing ? "text-chat-bubble-out-fg" : "text-primary")} aria-hidden="true" />
        ) : (
          <Play className={cn("w-4 h-4 ml-0.5", isOutgoing ? "text-chat-bubble-out-fg" : "text-primary")} aria-hidden="true" />
        )}
      </button>

      {/* Waveform display */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1 h-8">
          {waveformData.map((amplitude, index) => {
            const barPosition = (index / waveformData.length) * 100;
            const isPast = barPosition <= progress;
            const height = Math.max(6, amplitude * 28);
            
            return (
              <div
                key={index}
                className="flex-1 rounded-full transition-all duration-75"
                style={{
                  height: `${height}px`,
                  backgroundColor: isPast ? activeColor : inactiveColor,
                }}
              />
            );
          })}
        </div>
        
        {/* Progress seek bar */}
        <input
          type="range"
          min="0"
          max="100"
          value={progress}
          onChange={handleSeek}
          className={cn(
            "w-full h-1 mt-1 appearance-none rounded-full cursor-pointer",
            isOutgoing
              ? "bg-chat-bubble-out-fg/20 [&::-webkit-slider-thumb]:bg-chat-bubble-out-fg"
              : "bg-primary/20 [&::-webkit-slider-thumb]:bg-primary",
            "[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2.5 [&::-webkit-slider-thumb]:h-2.5 [&::-webkit-slider-thumb]:rounded-full"
          )}
        />
        
        {/* Time display */}
        <div className="flex items-center justify-between mt-0.5">
          <span className={cn("text-xxs", isOutgoing ? "text-chat-bubble-out-fg/60" : "text-muted-foreground/70")}>
            {formatTime((progress / 100) * duration)}
          </span>
          <span className={cn("text-xxs", isOutgoing ? "text-chat-bubble-out-fg/60" : "text-muted-foreground/70")}>
            {formatTime(duration)}
          </span>
        </div>
      </div>
    </div>
  );
}

// ── File Bubble ───────────────────────────────────────────────────────────────

function FileBubble({ message, onEnded }: { message: ChatMessage; onEnded?: () => void }) {
  const [showPreview, setShowPreview] = useState(false);
  
  const mime = message.fileMimeType ?? "";
  const isImage = mime.startsWith("image/");
  const isVideo = mime.startsWith("video/");
  const isAudio = mime.startsWith("audio/");
  const name = message.fileName ?? "File";
  const size = message.fileSize
    ? message.fileSize > 1024 * 1024
      ? `${(message.fileSize / 1024 / 1024).toFixed(1)} MB`
      : `${Math.round(message.fileSize / 1024)} KB`
    : "";

  if (isImage && message.fileDataUrl) {
    return (
      <>
        <div className="rounded-xl overflow-hidden max-w-[280px] cursor-zoom-in hover:ring-2 hover:ring-primary/50 transition" onClick={() => setShowPreview(true)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={message.fileDataUrl}
            alt={name}
            className="max-w-full max-h-80 object-cover"
          />
          <div className="px-2 py-1 flex items-center justify-between gap-2 text-xs">
            <span className="truncate opacity-80">{name}</span>
            {message.fromMe && <StatusIcon status={message.status} />}
          </div>
        </div>
        {showPreview && (
          <ImagePreview
            src={message.fileDataUrl}
            alt={name}
            onClose={() => setShowPreview(false)}
          />
        )}
      </>
    );
  }

  if (isVideo && message.fileDataUrl) {
    return (
      <div className="max-w-[320px]">
        <VideoPlayer
          src={message.fileDataUrl}
          poster={message.fileDataUrl}
        />
        <div className="px-2 py-1.5 flex items-center justify-between gap-2 text-xs mt-1">
          <span className={cn("truncate", message.fromMe ? "text-chat-bubble-out-fg/80" : "text-muted-foreground")}>{name}</span>
          {message.fromMe && <StatusIcon status={message.status} />}
        </div>
      </div>
    );
  }

  // Audio/Voice message
  if (isAudio && message.fileDataUrl) {
    return (
      <VoiceMessagePlayer
        src={message.fileDataUrl}
        isOutgoing={message.fromMe}
        messageId={message.id}
        onEnded={onEnded}
      />
    );
  }

  const FileIcon = isImage ? ImageIcon : isVideo ? Film : FileText;

  return (
    <div className="flex items-center gap-3 px-1 py-0.5 min-w-[180px] max-w-xs">
      <div className={cn(
        "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
        message.fromMe ? "bg-chat-bubble-out-fg/20" : "bg-primary/15"
      )}>
        <FileIcon className={cn("w-5 h-5", message.fromMe ? "text-chat-bubble-out-fg" : "text-primary")} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{name}</div>
        <div className="text-xs opacity-70">{size} {isAudio ? "· Audio" : isVideo ? "· Video" : isImage ? "· Image" : ""}</div>
      </div>
      {message.fileDataUrl && (
        <a
          href={message.fileDataUrl}
          download={name}
          className={cn(
            "p-1.5 rounded-full shrink-0 hover:opacity-80 transition",
            message.fromMe ? "bg-chat-bubble-out-fg/20 text-chat-bubble-out-fg" : "bg-primary/15 text-primary"
          )}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Download file: ${name}, ${size}`}
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

export { VoiceMessageProvider };

export function MessageBubble({ message, peerAlias, nextVoiceMessageId, onContextMenu, onAddReaction, onRemoveReaction, myAlias }: MessageBubbleProps) {
  const isOut = message.fromMe;
  const time = format(message.timestamp, "HH:mm");
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTargetRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const LONG_PRESS_DURATION = 500;

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0];
    longPressTargetRef.current = { clientX: touch.clientX, clientY: touch.clientY };
    longPressTimerRef.current = setTimeout(() => {
      if (!onContextMenu || !longPressTargetRef.current) return;
      // Trigger vibration feedback if available
      if (navigator.vibrate) navigator.vibrate(50);
      // Synthesize a MouseEvent-like event for the context menu handler
      const syntheticEvent = {
        preventDefault: () => {},
        stopPropagation: () => {},
        clientX: longPressTargetRef.current!.clientX,
        clientY: longPressTargetRef.current!.clientY,
      } as unknown as React.MouseEvent;
      onContextMenu(syntheticEvent);
      longPressTimerRef.current = null;
    }, LONG_PRESS_DURATION);
  }, [onContextMenu]);

  const handleTouchEnd = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressTargetRef.current = null;
  }, []);

  const handleTouchMove = useCallback(() => {
    // Cancel long-press if finger moves (scroll intent)
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressTargetRef.current = null;
  }, []);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const handleVoiceEnded = useCallback(() => {
    // Autoplay next voice message if exists
    if (nextVoiceMessageId) {
      setTimeout(() => {
        const controls = window.__voiceControls?.get(nextVoiceMessageId);
        if (controls) {
          controls.play().catch(console.error);
        }
      }, 500);
    }
  }, [nextVoiceMessageId]);

  // Scroll to reply-to message
  const handleReplyClick = useCallback(() => {
    if (message.replyTo?.messageId) {
      const replyElement = document.getElementById(`msg-${message.replyTo.messageId}`);
      if (replyElement) {
        replyElement.scrollIntoView({ behavior: "smooth", block: "center" });
        
        // Create shimmer overlay that extends beyond the message
        const shimmer = document.createElement("div");
        shimmer.className = "absolute -inset-1 bg-gradient-to-r from-transparent via-emerald-500/20 to-transparent animate-shimmer rounded-2xl";
        shimmer.style.pointerEvents = "none";
        shimmer.style.zIndex = "-1";
        replyElement.classList.add("relative", "overflow-visible");
        replyElement.appendChild(shimmer);
        
        setTimeout(() => {
          shimmer.remove();
          replyElement.classList.remove("relative", "overflow-visible");
        }, 2000);
      }
    }
  }, [message.replyTo]);

  return (
    <div
      id={`msg-${message.id}`}
      className={cn("flex items-end gap-2 group animate-slide-in touch-pan-y", isOut ? "flex-row-reverse" : "flex-row")}
      onContextMenu={onContextMenu}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      role="article"
      aria-label={`${isOut ? "You" : peerAlias || "Contact"}: ${message.content.slice(0, 50)}${message.content.length > 50 ? "..." : ""}`}
    >
      {/* Spacer where avatar would go in group chats */}
      <div className="w-1" />

      <div className={cn("flex flex-col gap-0.5 max-w-[72%] relative", isOut ? "items-end" : "items-start")}>
        {/* Quick reactions on hover */}
        {onAddReaction && (
          <QuickReactions
            onSelect={onAddReaction}
            currentReactions={message.reactions}
            myPeerId={myAlias}
            className={isOut ? "left-0" : "right-0"}
          />
        )}

        {!isOut && peerAlias && (
          <span className="text-xs font-medium text-primary px-1">{peerAlias}</span>
        )}

        <div className="relative">
          {/* SVG tail for outgoing messages (bottom-right, Telegram-style) */}
          {isOut && (
            <svg
              className="absolute -right-1.5 bottom-0 w-3 h-3 text-chat-bubble-out"
              viewBox="0 0 12 12"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M0 0 L12 0 L12 12 Q6 8 0 12 Z" />
            </svg>
          )}
          {/* SVG tail for incoming messages (bottom-left, Telegram-style) */}
          {!isOut && (
            <svg
              className="absolute -left-1.5 bottom-0 w-3 h-3 text-chat-bubble-in"
              viewBox="0 0 12 12"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 0 L0 0 L0 12 Q6 8 12 12 Z" />
            </svg>
          )}

          <div
            className={cn(
              "rounded-2xl px-3.5 py-2 shadow-sm relative",
              isOut
                ? "bg-chat-bubble-out text-chat-bubble-out-fg rounded-br-none"
                : "bg-chat-bubble-in text-chat-bubble-in-fg rounded-bl-none"
            )}
          >
            {message.type === "file" ? (
              <FileBubble message={message} onEnded={handleVoiceEnded} />
            ) : (
            <div className="flex flex-col gap-1">
              {/* Reply preview */}
              {message.replyTo && (
                <div
                  className={cn(
                    "text-xs py-1.5 px-2 rounded-lg mb-1 border-l-2 cursor-pointer hover:bg-black/5 transition",
                    isOut
                      ? "bg-chat-bubble-out-fg/15 border-chat-bubble-out-fg/50 hover:bg-black/10"
                      : "bg-primary/10 border-primary/50 hover:bg-black/5"
                  )}
                  onClick={handleReplyClick}
                >
                  <div className="font-medium mb-0.5" style={{ color: isOut ? '#ffffff' : 'var(--color-primary)' }}>
                    {message.replyTo.fromMe ? "You" : peerAlias}
                  </div>
                  <div className="flex items-center gap-2">
                    {/* Audio/Voice preview with mini player */}
                    {message.replyTo.type === "file" && message.replyTo.fileName?.match(/\.(mp3|wav|ogg|webm)$/i) && message.replyTo.fileDataUrl && (
                      <VoiceReplyPlayer
                        src={message.replyTo.fileDataUrl}
                        isOutgoing={isOut}
                      />
                    )}
                    {/* Audio/Voice without player (no data URL) */}
                    {message.replyTo.type === "file" && message.replyTo.fileName?.match(/\.(mp3|wav|ogg|webm)$/i) && !message.replyTo.fileDataUrl && (
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-black/5">
                        <Volume2 className={cn("w-3.5 h-3.5", isOut ? "text-chat-bubble-out-fg" : "text-primary")} />
                        <span className={cn("truncate text-xxs", isOut ? "text-chat-bubble-out-fg/70" : "text-muted-foreground/80")}>
                          Голосовое сообщение
                        </span>
                      </div>
                    )}
                    {/* Image preview with thumbnail */}
                    {message.replyTo.type === "file" && message.replyTo.fileName?.match(/\.(jpg|jpeg|png|gif|webp)$/i) && message.replyTo.fileDataUrl && (
                      <div className="flex items-center gap-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={message.replyTo.fileDataUrl}
                          alt="Preview"
                          className={cn(
                            "w-16 h-16 rounded-lg object-cover",
                            isOut ? "bg-chat-bubble-out-fg/20" : "bg-primary/20"
                          )}
                        />
                        <span className={cn("truncate text-xxs", isOut ? "text-chat-bubble-out-fg/70" : "text-muted-foreground/80")}>
                          Фото
                        </span>
                      </div>
                    )}
                    {/* Image without thumbnail */}
                    {message.replyTo.type === "file" && message.replyTo.fileName?.match(/\.(jpg|jpeg|png|gif|webp)$/i) && !message.replyTo.fileDataUrl && (
                      <div className={cn(
                        "flex items-center gap-1.5 px-2 py-1 rounded",
                        isOut ? "bg-chat-bubble-out-fg/10" : "bg-primary/10"
                      )}>
                        <ImageIcon className={cn("w-3.5 h-3.5", isOut ? "text-chat-bubble-out-fg" : "text-primary")} />
                        <span className={cn("truncate text-xxs", isOut ? "text-chat-bubble-out-fg/70" : "text-muted-foreground/80")}>
                          Фото
                        </span>
                      </div>
                    )}
                    {/* Video preview - icon and filename only */}
                    {message.replyTo.type === "file" && message.replyTo.fileName?.match(/\.(mp4|webm|mov)$/i) && (
                      <div className={cn(
                        "flex items-center gap-1.5 px-2 py-1 rounded",
                        isOut ? "bg-chat-bubble-out-fg/10" : "bg-primary/10"
                      )}>
                        <Film className={cn("w-3.5 h-3.5", isOut ? "text-chat-bubble-out-fg" : "text-primary")} />
                        <span className={cn("truncate text-xxs max-w-[120px]", isOut ? "text-chat-bubble-out-fg/70" : "text-muted-foreground/80")}>
                          {escapeHtml(message.replyTo.fileName)}
                        </span>
                      </div>
                    )}
                    {/* Other files */}
                    {(!message.replyTo.type || message.replyTo.type === "text" || (message.replyTo.type === "file" && !message.replyTo.fileName?.match(/\.(jpg|jpeg|png|gif|webp|mp4|webm|mov|mp3|wav|ogg)$/i))) && (
                      <div className={cn("truncate text-xxs", isOut ? "text-chat-bubble-out-fg/70" : "text-muted-foreground/80")}>
                        {message.replyTo.type === "file" && message.replyTo.fileName 
                          ? `📎 ${escapeHtml(message.replyTo.fileName)}`
                          : escapeHtml(message.replyTo.content)
                        }
                      </div>
                    )}
                  </div>
                </div>
              )}
              {/* Deleted message */}
              {message.isDeleted ? (
                <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
                  🚫 This message was deleted
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  <div className="text-sm leading-relaxed break-words" dangerouslySetInnerHTML={{ __html: sanitizeHtml(parseMarkdown(message.content)) }} />
                  {message.isEdited && (
                    <span className="text-xxs text-muted-foreground self-end">(edited)</span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Time + status row — inside the bubble */}
          <div
            className={cn(
              "flex items-center gap-0.5 mt-0.5",
              isOut ? "justify-end" : "justify-start"
            )}
          >
            {message.expiresAt && (
              <Timer className="w-3 h-3 text-amber-500" />
            )}
            <span
              className={cn(
                "text-xxs leading-none",
                isOut ? "text-chat-bubble-out-fg/60" : "text-timestamp"
              )}
            >
              {time}
            </span>
            {isOut && <StatusIcon status={message.status} />}
          </div>
        </div>
        </div>

        {/* Reactions bar */}
        {message.reactions && message.reactions.length > 0 && (
          <ReactionsBar
            reactions={message.reactions}
            isOutgoing={isOut}
            myAlias={myAlias}
            onAddReaction={onAddReaction}
            onRemoveReaction={onRemoveReaction}
          />
        )}
      </div>
    </div>
  );
}

// ── Reactions Bar ─────────────────────────────────────────────────────────────

interface ReactionsBarProps {
  reactions: Array<{ emoji: string; peerId: string; peerAlias: string }>;
  isOutgoing: boolean;
  myAlias?: string;
  onAddReaction?: (emoji: string) => void;
  onRemoveReaction?: () => void;
}

type ReactionCount = [string, number];

function ReactionsBar({ reactions, isOutgoing, myAlias, onAddReaction, onRemoveReaction }: ReactionsBarProps) {
  const grouped: ReactionCount[] = Object.entries(
    reactions.reduce((acc: Record<string, number>, r) => {
      acc[r.emoji] = (acc[r.emoji] || 0) + 1;
      return acc;
    }, {})
  );

  return (
    <div className={cn("flex gap-1 mt-0.5", isOutgoing ? "justify-end" : "justify-start")}>
      {grouped.map(([emoji, reactionCount]) => {
        const hasMy = reactions.some(r => r.emoji === emoji && r.peerId === myAlias);
        return (
          <button
            key={emoji}
            onClick={() => hasMy ? onRemoveReaction?.() : onAddReaction?.(emoji)}
            className={cn(
              "text-xs px-1.5 py-0.5 rounded-full border transition hover:scale-110",
              hasMy
                ? "bg-primary/20 border-primary/40 ring-1 ring-primary/30"
                : "bg-primary/10 border-primary/20"
            )}
            aria-label={`${reactionCount} ${emoji} reaction${reactionCount > 1 ? 's' : ''}${hasMy ? ' (click to remove)' : ''}`}
          >
            {emoji} {reactionCount > 1 && <span className="text-xxs opacity-70">{reactionCount}</span>}
          </button>
        );
      })}
    </div>
  );
}
