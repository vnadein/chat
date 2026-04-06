"use client";
import { logger } from "@/lib/logger"

import { Check, CheckCheck, Download, FileText, Image as ImageIcon, Film, Play, Pause, Volume2, Timer, AlertTriangle, ArrowUpRight, Heart, Square, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatFileSize } from "@/lib/utils-text";
import { format } from "date-fns";
import type { ChatMessage } from "@/lib/peer";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { useVoiceMessage, VoiceMessageProvider, pauseOtherMessages } from "@/hooks/use-voice-message";
import { ImagePreview } from "./image-preview";
import { VideoPlayer } from "./video-player";
import { parseMarkdown, escapeHtml } from "@/lib/utils-text";
import { sanitizeHtml } from "@/lib/sanitize";
import { QuickReactions } from "./quick-reactions";
import { hapticHeavy } from "@/lib/haptic";
import { FileIcon } from "./file-icon";
import { extractLinkInfo, LinkPreview, OGCard } from "./link-preview";
import { hasSeenHint, markHintSeen } from "@/lib/hints";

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
  onRetry?: () => void;
  myAlias?: string;
  animateMessage?: boolean;
  onEdit?: (newContent: string) => void;
  isEditing?: boolean;
  onCancelEdit?: () => void;
  isSelected?: boolean;
  onToggleSelect?: () => void;
  isSelectionMode?: boolean;
  onLongPress?: () => void;
}

interface StatusIconProps {
  status: ChatMessage["status"] | "failed" | "queued";
  onRetry?: () => void;
  animateStatus?: boolean;
}

function StatusIcon({ status, onRetry, animateStatus }: StatusIconProps) {
  if (status === "queued") {
    return (
      <div className="group/queued relative flex items-center">
        <Clock className="w-3 h-3 text-amber-400 animate-pulse" />
        <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 bg-gray-900 text-white text-xxs rounded opacity-0 group-hover/queued:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
          Will send when online
        </span>
      </div>
    );
  }
  if (status === "failed") {
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          onRetry?.();
        }}
        className="group/failed relative flex items-center"
        title="Tap to retry"
        aria-label="Message failed to send, tap to retry"
      >
        <AlertTriangle className="w-3 h-3 text-red-500 hover:text-red-400 transition-colors" />
        <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 bg-gray-900 text-white text-xxs rounded opacity-0 group-hover/failed:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
          Tap to retry
        </span>
      </button>
    );
  }
  if (status === "sent") return (
    <Check
      className={cn(
        "w-3 h-3 text-chat-bubble-out-fg/70 transition-all duration-300",
        animateStatus && "animate-status-transition"
      )}
    />
  );
  if (status === "delivered") return (
    <CheckCheck
      className={cn(
        "w-3 h-3 text-chat-bubble-out-fg/70 transition-all duration-300",
        animateStatus && "animate-status-transition"
      )}
    />
  );
  if (status === "read") return (
    <CheckCheck
      className={cn(
        "w-3 h-3 text-chat-bubble-out-fg transition-all duration-300",
        animateStatus && "animate-status-transition"
      )}
    />
  );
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
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const animationRef = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const isPlayingRef = useRef(false);

  // Cycle through playback speeds
  const SPEEDS = [0.5, 1, 1.5, 2] as const;
  const cycleSpeedHandler = useCallback(() => {
    const currentIndex = SPEEDS.indexOf(playbackSpeed as typeof SPEEDS[number]);
    const nextIndex = (currentIndex + 1) % SPEEDS.length;
    const nextSpeed = SPEEDS[nextIndex];
    setPlaybackSpeed(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  }, [playbackSpeed]);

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
        
        {/* Time display + speed control */}
        <div className="flex items-center justify-between mt-0.5">
          <span className={cn("text-xxs", isOutgoing ? "text-chat-bubble-out-fg/60" : "text-muted-foreground/70")}>
            {formatTime((progress / 100) * duration)}
          </span>
          <div className="flex items-center gap-1">
            <span className={cn("text-xxs", isOutgoing ? "text-chat-bubble-out-fg/60" : "text-muted-foreground/70")}>
              {formatTime(duration)}
            </span>
            {/* Speed control button */}
            <button
              onClick={cycleSpeedHandler}
              className={cn(
                "px-1.5 py-0.5 rounded text-xxs font-medium transition hover:opacity-80 active:scale-95",
                isOutgoing
                  ? "bg-chat-bubble-out-fg/15 text-chat-bubble-out-fg/80 hover:bg-chat-bubble-out-fg/25"
                  : "bg-primary/15 text-primary/80 hover:bg-primary/25"
              )}
              aria-label={`Playback speed: ${playbackSpeed}x`}
              title="Change playback speed"
            >
              {playbackSpeed}x
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── File Bubble ───────────────────────────────────────────────────────────────

function FileBubble({ message, onEnded, onRetry, animateMessage }: { message: ChatMessage; onEnded?: () => void; onRetry?: () => void; animateMessage?: boolean }) {
  const [showPreview, setShowPreview] = useState(false);
  
  const mime = message.fileMimeType ?? "";
  const isImage = mime.startsWith("image/");
  const isVideo = mime.startsWith("video/");
  const isAudio = mime.startsWith("audio/");
  const name = message.fileName ?? "File";
  const size = message.fileSize ? formatFileSize(message.fileSize) : "";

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
            {message.fromMe && <StatusIcon status={message.status === "failed" ? "failed" : message.status} onRetry={onRetry} animateStatus={animateMessage} />}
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
          {message.fromMe && <StatusIcon status={message.status === "failed" ? "failed" : message.status} onRetry={onRetry} animateStatus={animateMessage} />}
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

  return (
    <div className="flex items-center gap-3 px-1 py-0.5 min-w-[180px] max-w-xs">
      <FileIcon
        fileName={name}
        mimeType={mime}
        variant="md"
        className={message.fromMe ? "ring-2 ring-chat-bubble-out-fg/10" : "ring-2 ring-primary/10"}
      />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{name}</div>
        <div className="text-xs opacity-70">{size}</div>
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

export { VoiceMessageProvider, InlineEdit };

// ── Inline Edit Component ─────────────────────────────────────────────────────

interface InlineEditProps {
  initialContent: string;
  onSave: (content: string) => void;
  onCancel: () => void;
  isOutgoing: boolean;
}

function InlineEdit({ initialContent, onSave, onCancel, isOutgoing }: InlineEditProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const ta = textareaRef.current;
    if (ta) {
      ta.focus();
      ta.select();
      ta.style.height = "auto";
      ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
    }
  }, []);

  const handleAutoResize = useCallback(() => {
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = "auto";
      ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
    }
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      const content = textareaRef.current?.value || "";
      if (content.trim()) {
        onSave(content.trim());
      }
    }
  }, [onCancel, onSave]);

  const handleSave = useCallback(() => {
    const content = textareaRef.current?.value || "";
    if (content.trim()) {
      onSave(content.trim());
    }
  }, [onSave]);

  return (
    <div className="flex flex-col gap-2">
      <textarea
        ref={textareaRef}
        defaultValue={initialContent}
        onKeyDown={handleKeyDown}
        onInput={handleAutoResize}
        className={cn(
          "w-full min-w-[200px] max-w-xs resize-none rounded-lg px-3 py-2 text-sm leading-relaxed focus:outline-none ring-2",
          isOutgoing
            ? "bg-chat-bubble-out-fg/10 ring-chat-bubble-out-fg/30 text-chat-bubble-out-fg placeholder:text-chat-bubble-out-fg/50"
            : "bg-primary/10 ring-primary/30 text-foreground placeholder:text-muted-foreground"
        )}
        rows={1}
        style={{ overflow: "hidden" }}
        aria-label="Edit message text"
      />
      <div className={cn("flex items-center gap-2", isOutgoing ? "justify-end" : "justify-start")}>
        <button
          onClick={onCancel}
          className={cn(
            "px-3 py-1.5 rounded-lg text-xs font-medium transition min-h-[32px]",
            isOutgoing
              ? "bg-chat-bubble-out-fg/10 text-chat-bubble-out-fg/70 hover:bg-chat-bubble-out-fg/20"
              : "bg-muted text-muted-foreground hover:bg-muted/80"
          )}
        >
          Cancel
        </button>
        <button
          onClick={handleSave}
          className={cn(
            "px-3 py-1.5 rounded-lg text-xs font-medium transition min-h-[32px]",
            isOutgoing
              ? "bg-chat-bubble-out-fg text-chat-bubble-bg hover:opacity-90"
              : "bg-primary text-primary-foreground hover:opacity-90"
          )}
        >
          Save
        </button>
      </div>
    </div>
  );
}

export function MessageBubble({
  message,
  peerAlias,
  nextVoiceMessageId,
  onContextMenu,
  onAddReaction,
  onRemoveReaction,
  onRetry,
  myAlias,
  animateMessage,
  onEdit,
  isEditing,
  onCancelEdit,
  isSelected,
  onToggleSelect,
  isSelectionMode,
  onLongPress,
}: MessageBubbleProps) {
  const isOut = message.fromMe;
  const time = format(message.timestamp, "HH:mm");
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTargetRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const LONG_PRESS_DURATION = 500;

  // "Tap to react" hint — shown once on first hover
  const [showReactHint, setShowReactHint] = useState(false);
  const [hasHovered, setHasHovered] = useState(false);
  const reactHintSeen = typeof window !== "undefined" ? hasSeenHint("tap-to-react") : true;

  const handleBubbleMouseEnter = useCallback(() => {
    if (!reactHintSeen && !hasHovered) {
      setHasHovered(true);
      setShowReactHint(true);
      markHintSeen("tap-to-react");
      // Auto-hide after 3s
      setTimeout(() => setShowReactHint(false), 3000);
    }
  }, [reactHintSeen, hasHovered]);

  // Detect links in text messages
  const linkInfo = useMemo(() => {
    if (message.type !== "text" || message.isDeleted) return null;
    return extractLinkInfo(message.content);
  }, [message.type, message.isDeleted, message.content]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0];
    longPressTargetRef.current = { clientX: touch.clientX, clientY: touch.clientY };
    longPressTimerRef.current = setTimeout(() => {
      if (!longPressTargetRef.current) return;
      // Trigger vibration feedback
      hapticHeavy();
      // In selection mode, long press toggles selection
      if (isSelectionMode) {
        onToggleSelect?.();
      } else {
        // Long press enters selection mode or shows context menu
        onLongPress?.();
        if (onContextMenu) {
          // Synthesize a MouseEvent-like event for the context menu handler
          const syntheticEvent = {
            preventDefault: () => {},
            stopPropagation: () => {},
            clientX: longPressTargetRef.current!.clientX,
            clientY: longPressTargetRef.current!.clientY,
          } as unknown as React.MouseEvent;
          onContextMenu(syntheticEvent);
        }
      }
      longPressTimerRef.current = null;
    }, LONG_PRESS_DURATION);
  }, [onContextMenu, isSelectionMode, onToggleSelect, onLongPress]);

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

  // ── Double-tap to like ─────────────────────────────────────────────────────
  const [showHeartExplosion, setShowHeartExplosion] = useState(false);
  const [heartParticles, setHeartParticles] = useState<Array<{ id: number; x: number; y: number; scale: number; rotation: number }>>([]);
  const lastDoubleTapRef = useRef<number>(0);

  const handleDoubleTap = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    const now = Date.now();
    // Throttle: не чаще 1 раза на 2 секунды
    if (now - lastDoubleTapRef.current < 2000) return;
    lastDoubleTapRef.current = now;

    // Add heart reaction
    onAddReaction?.("❤️");

    // Create heart explosion particles
    const particles = Array.from({ length: 12 }, (_, i) => ({
      id: i,
      x: (Math.random() - 0.5) * 120,
      y: -(20 + Math.random() * 80),
      scale: 0.5 + Math.random() * 1,
      rotation: (Math.random() - 0.5) * 60,
    }));
    setHeartParticles(particles);
    setShowHeartExplosion(true);

    // Haptic feedback
    hapticHeavy();

    // Clean up after animation
    setTimeout(() => {
      setShowHeartExplosion(false);
      setHeartParticles([]);
    }, 1200);
  }, [onAddReaction]);

  // ── Scroll to reply-to message ─────────────────────────────────────────────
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
      className={cn(
        "flex items-end gap-2 group touch-pan-y relative",
        isOut ? "flex-row-reverse" : "flex-row",
        animateMessage ? "animate-message-send" : "animate-slide-in",
        isSelected && "bg-blue-500/10 rounded-lg"
      )}
      onContextMenu={onContextMenu}
      onDoubleClick={handleDoubleTap}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      onMouseEnter={handleBubbleMouseEnter}
      role="article"
      aria-label={`${isOut ? "You" : peerAlias || "Contact"}: ${message.content.slice(0, 50)}${message.content.length > 50 ? "..." : ""}`}
    >
      {/* Selection checkbox */}
      {isSelectionMode && (
        <button
          onClick={onToggleSelect}
          className={cn(
            "shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all",
            isSelected
              ? "bg-blue-500 border-blue-500 text-white"
              : "border-muted-foreground/30 hover:border-muted-foreground/60"
          )}
          aria-label={isSelected ? "Deselect message" : "Select message"}
        >
          {isSelected && <Check className="w-4 h-4" />}
        </button>
      )}

      {/* Spacer where avatar would go in group chats */}
      <div className={cn("w-1", isSelectionMode && "hidden")} />

      {/* Editing overlay */}
      {isEditing && (
        <div className="absolute inset-0 bg-black/20 rounded-2xl z-10 flex items-center justify-center backdrop-blur-[1px]">
          <InlineEdit
            initialContent={message.content}
            onSave={onEdit!}
            onCancel={onCancelEdit!}
            isOutgoing={isOut}
          />
        </div>
      )}

      <div className={cn("flex flex-col gap-0.5 max-w-[72%] relative", isOut ? "items-end" : "items-start")}>
        {/* Quick reactions on hover */}
        {onAddReaction && (
          <div className="relative">
            <QuickReactions
              onSelect={onAddReaction}
              currentReactions={message.reactions}
              myPeerId={myAlias}
              className={isOut ? "left-0" : "right-0"}
            />
            {/* "Tap to react" hint */}
            {showReactHint && (
              <div
                className={cn(
                  "absolute -top-8 z-20 px-2.5 py-1 rounded-lg bg-popover text-popover-foreground",
                  "text-xs font-medium shadow-md border border-border",
                  "animate-tour-tooltip-in whitespace-nowrap",
                  isOut ? "left-0" : "right-0"
                )}
              >
                💡 Tap to react
                <div className={cn(
                  "absolute top-full w-2 h-2 bg-popover border-r border-b border-border rotate-45",
                  isOut ? "left-3" : "right-3"
                )} />
              </div>
            )}
          </div>
        )}

        {!isOut && peerAlias && (
          <span className="text-xs font-medium text-primary px-1">{peerAlias}</span>
        )}

        {/* Forwarded-from badge */}
        {message.forwardedFrom && (
          <span className="text-xs italic text-muted-foreground/70 px-1 flex items-center gap-0.5">
            <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
            Переслано от {message.forwardedFrom.alias || message.forwardedFrom.peerId.slice(0, 8)}
          </span>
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
              <FileBubble message={message} onEnded={handleVoiceEnded} onRetry={onRetry} animateMessage={animateMessage} />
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
                  <div
                    className="text-sm leading-relaxed break-words [user-select:text]"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(parseMarkdown(message.content)) }}
                  />
                  {/* Link preview for YouTube/Vimeo */}
                  {linkInfo && (linkInfo.type === "youtube" || linkInfo.type === "vimeo") && (
                    <LinkPreview info={linkInfo} isOutgoing={isOut} />
                  )}
                  {/* OG card for generic URLs */}
                  {linkInfo && linkInfo.type === "generic" && (
                    <OGCard url={linkInfo.url} isOutgoing={isOut} />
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
            {message.isEdited && (
              <span
                className={cn(
                  "text-xxs leading-none italic",
                  isOut ? "text-chat-bubble-out-fg/50" : "text-timestamp/70"
                )}
              >
                (ред.)
              </span>
            )}
            {isOut && <StatusIcon status={(message as ChatMessage & { status?: string }).status === "failed" ? "failed" : message.status} onRetry={onRetry} animateStatus={animateMessage} />}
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

        {/* Heart explosion animation (iMessage-style) */}
        {showHeartExplosion && (
          <div className="absolute inset-0 pointer-events-none overflow-visible z-50">
            {heartParticles.map((particle) => (
              <div
                key={particle.id}
                className="absolute left-1/2 top-1/2 animate-heart-explosion"
                style={{
                  '--tx': `${particle.x}px`,
                  '--ty': `${particle.y}px`,
                  '--rot': `${particle.rotation}deg`,
                  animationDelay: `${particle.id * 30}ms`,
                } as React.CSSProperties}
              >
                <Heart className="w-6 h-6 text-red-500 fill-red-500" />
              </div>
            ))}
            {/* Big center heart */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 animate-heart-pop">
              <Heart className="w-12 h-12 text-red-500 fill-red-500 drop-shadow-lg" />
            </div>
          </div>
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
  const [prevReactionKeys, setPrevReactionKeys] = useState<string>("");
  const [animatingEmojis, setAnimatingEmojis] = useState<Set<string>>(new Set());

  const grouped: ReactionCount[] = Object.entries(
    reactions.reduce((acc: Record<string, number>, r) => {
      acc[r.emoji] = (acc[r.emoji] || 0) + 1;
      return acc;
    }, {})
  );

  // Detect new reactions and trigger animation
  const currentKeys = grouped.map(([emoji]) => emoji).sort().join(",");
  useEffect(() => {
    if (prevReactionKeys) {
      const prevSet = new Set(prevReactionKeys.split(",").filter(Boolean));
      const currentSet = new Set(currentKeys.split(",").filter(Boolean));
      // Find newly added emojis
      const newEmojis = new Set<string>();
      for (const emoji of currentSet) {
        if (!prevSet.has(emoji)) {
          newEmojis.add(emoji);
        }
      }
      if (newEmojis.size > 0) {
        setAnimatingEmojis(newEmojis);
        setTimeout(() => setAnimatingEmojis(new Set()), 400);
      }
    }
    setPrevReactionKeys(currentKeys);
  }, [currentKeys, prevReactionKeys]);

  return (
    <div className={cn("flex gap-1 mt-0.5", isOutgoing ? "justify-end" : "justify-start")}>
      {grouped.map(([emoji, reactionCount]) => {
        const hasMy = reactions.some(r => r.emoji === emoji && r.peerId === myAlias);
        const isAnimating = animatingEmojis.has(emoji);
        return (
          <button
            key={emoji}
            onClick={() => hasMy ? onRemoveReaction?.() : onAddReaction?.(emoji)}
            className={cn(
              "text-xs px-1.5 py-0.5 rounded-full border transition hover:scale-110",
              isAnimating && "animate-reaction-pop",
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
