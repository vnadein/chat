"use client";
import { logger } from "@/lib/logger"

import { useEffect, useRef, useState, useCallback } from "react";
import {
  Send, Lock, Users, ChevronLeft, MoreVertical, Settings, Paperclip,
  Image as ImageIcon, Video as VideoIcon, File as FileIcon, Mic, Square,
  Loader2, X, Search, Smile,
} from "lucide-react";
import { type GroupMessage } from "@/lib/peer";
import { useMessenger } from "@/lib/messenger-store";
import { Avatar } from "./sidebar";
import { cn } from "@/lib/utils";
import { GroupSettingsModal } from "./group-settings-modal";
import { MessageContextMenu, type MessageActions } from "./message-context-menu";
import { parseMarkdown, formatMessageTime } from "@/lib/utils-text";
import { sanitizeHtml } from "@/lib/sanitize";
import { TypingIndicator } from "./typing-indicator";
import { MarkdownToolbar } from "./markdown-toolbar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { getChatBg, getPatternClass, type ChatBgConfig } from "@/lib/chat-bg";
import { ChatBgSettingsModal } from "./chat-bg-settings";
import { Grid } from "lucide-react";

interface GroupChatWindowProps {
  groupId: string;
  onBack?: () => void;
}

const MAX_FILE_SIZE = 50 * 1024 * 1024;

export function GroupChatWindow({ groupId, onBack }: GroupChatWindowProps) {
  const {
    groups, groupMessages, sendGroupText, sendGroupFile, myAlias, myId,
    editGroupMessage, deleteGroupMessage, typingPeers,
  } = useMessenger();

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [fileError, setFileError] = useState("");
  const [filePreview, setFilePreview] = useState<File | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isRecordingUi, setIsRecordingUi] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    messageId: string | null;
    position: { x: number; y: number } | null;
    message: { id: string; fromMe: boolean; type: "text" | "file"; content: string; isDeleted?: boolean } | null;
  }>({ messageId: null, position: null, message: null });

  // Reply state
  const [replyTo, setReplyTo] = useState<{ messageId: string; content: string; fromMe: boolean; fromAlias: string } | null>(null);

  // Search state
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GroupMessage[]>([]);

  // Chat background state
  const [chatBg, setChatBg] = useState<ChatBgConfig | null>(null);
  const [showBgSettings, setShowBgSettings] = useState(false);

  const group = groups.find((g) => g.id === groupId);
  const messages = groupMessages[groupId] ?? [];

  // Load chat background
  useEffect(() => {
    if (groupId) {
      getChatBg(groupId).then(setChatBg);
    }
  }, [groupId]);

  useEffect(() => {
    const timer = setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    return () => clearTimeout(timer);
  }, [messages.length]);

  useEffect(() => { textareaRef.current?.focus(); }, [groupId]);

  // Search
  useEffect(() => {
    if (!searchQuery.trim()) { setSearchResults([]); return; }
    const q = searchQuery.toLowerCase();
    const results = messages.filter(m =>
      m.content.toLowerCase().includes(q) || m.fileName?.toLowerCase().includes(q)
    );
    setSearchResults(results);
  }, [searchQuery, messages]);

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setText("");
    try {
      await sendGroupText(groupId, trimmed);
      setReplyTo(null);
    } catch (err) { logger.error("group-chat-window", "[GroupChatWindow] send error:", err); }
    finally { setSending(false); }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
  };

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) { setFileError("File size exceeds 50MB limit"); return; }
    setFileError("");
    setFilePreview(file);
    setShowAttach(false);
  }, []);

  const handleSendFile = useCallback(async () => {
    if (!filePreview || sending) return;
    setSending(true);
    try { await sendGroupFile(groupId, filePreview); setFilePreview(null); }
    catch (err) { logger.error("group-chat-window", "[GroupChatWindow] file send error:", err); setFileError("Failed to send file"); }
    finally { setSending(false); }
  }, [filePreview, sending, groupId, sendGroupFile]);

  const handleCancelFile = useCallback(() => {
    setFilePreview(null); setFileError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];
      mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const audioFile = new File([audioBlob], "voice-message.webm", { type: "audio/webm" });
        try { await sendGroupFile(groupId, audioFile); } catch (err) { logger.error("group-chat-window", "[GroupChatWindow] voice send error:", err); }
        stream.getTracks().forEach((track) => track.stop());
      };
      mediaRecorder.start();
      setIsRecording(true); setIsRecordingUi(true); setRecordingTime(0);
      recordingTimerRef.current = setInterval(() => setRecordingTime((prev) => prev + 1), 1000);
    } catch (err) { logger.error("group-chat-window", "[GroupChatWindow] recording error:", err); setFileError("Failed to access microphone"); }
  }, [groupId, sendGroupFile]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false); setIsRecordingUi(false);
      if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
    }
  }, [isRecording]);

  const formatRecordingTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  // Context menu handler
  const handleContextMenu = useCallback((e: React.MouseEvent, msg: GroupMessage) => {
    e.preventDefault();
    setContextMenu({
      messageId: msg.id,
      position: { x: e.clientX, y: e.clientY },
      message: { id: msg.id, fromMe: msg.fromMe, type: msg.type as "text" | "file", content: msg.content, isDeleted: msg.isDeleted },
    });
  }, []);

  // Message actions
  const handleMessageActions = useCallback((messageId: string): MessageActions => ({
    onReply: () => {
      const msg = messages.find(m => m.id === messageId);
      if (msg) setReplyTo({ messageId: msg.id, content: msg.content, fromMe: msg.fromMe, fromAlias: msg.fromAlias });
    },
    onEdit: async () => {
      const newContent = prompt("Edit message:");
      if (newContent && newContent.trim()) {
        await editGroupMessage(groupId, messageId, newContent.trim());
      }
    },
    onDelete: async () => {
      if (confirm("Delete this message for everyone?")) {
        await deleteGroupMessage(groupId, messageId);
      }
    },
  }), [messages, groupId, editGroupMessage, deleteGroupMessage]);

  if (!group) return <div className="flex-1 flex items-center justify-center text-muted-foreground">Group not found</div>;

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 animate-page-fade relative overflow-hidden">
      {/* Chat background layer */}
      <div
        className={cn(
          "absolute inset-0 bg-[var(--chat-bg)] transition-all duration-300",
          chatBg?.customImage && "bg-cover bg-center",
          chatBg?.pattern && chatBg.pattern !== "none" && getPatternClass(chatBg.pattern)
        )}
        style={chatBg?.customImage ? { backgroundImage: `url(${chatBg.customImage})` } : undefined}
        aria-hidden="true"
      />
      {/* Content layer */}
      <div className="relative z-10 flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border bg-[var(--chat-bg)] shrink-0">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          {onBack && (
            <button onClick={onBack} className="min-h-[44px] min-w-[44px] p-1.5 -ml-1 rounded-lg hover:bg-muted transition text-muted-foreground md:hidden flex items-center justify-center">
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          <div className="relative shrink-0">
            {group.avatar ? (
              <img src={group.avatar} alt={group.name} className="w-10 h-10 rounded-full object-cover" />
            ) : (
              <div className="w-10 h-10 rounded-full bg-violet-500 flex items-center justify-center text-white font-semibold text-lg">
                {group.name.charAt(0).toUpperCase()}
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-foreground truncate">{group.name}</div>
            <div className="text-xs text-muted-foreground flex items-center gap-1">
              <Users className="w-3 h-3" />
              <span>{group.members.length} members</span>
              <span className="mx-1">·</span>
              <Lock className="w-3 h-3 text-primary" />
              <span>E2EE</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setShowSearch(!showSearch)} className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground flex items-center justify-center">
            <Search className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowBgSettings(true)}
            className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground flex items-center justify-center"
            title="Chat background"
            aria-label="Change chat background"
          >
            <Grid className="w-4 h-4" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground hover:text-foreground flex items-center justify-center">
                <MoreVertical className="w-4 h-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => setShowBgSettings(true)}>
                <Grid className="w-4 h-4" /><span>Chat Background</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setShowSettings(true)}>
                <Settings className="w-4 h-4" /><span>Group Settings</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Search Bar */}
      {showSearch && (
        <div className="px-4 py-2 border-b border-border bg-muted/30 flex items-center gap-2">
          <Search className="w-4 h-4 text-muted-foreground shrink-0" />
          <input
            type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages..." autoFocus
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <span className="text-xs text-muted-foreground shrink-0">{searchResults.length} found</span>
          <button onClick={() => { setShowSearch(false); setSearchQuery(""); setSearchResults([]); }} className="min-h-[44px] min-w-[44px] p-1 rounded hover:bg-muted flex items-center justify-center">
            <X className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            <div className="w-16 h-16 rounded-full bg-violet-500/10 flex items-center justify-center">
              <Users className="w-7 h-7 text-violet-500" strokeWidth={1.5} />
            </div>
            <div>
              <p className="font-medium text-foreground text-sm">Group created</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">Start chatting — all messages are end-to-end encrypted.</p>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <GroupMessageBubble
              key={msg.id} message={msg} myAlias={myAlias}
              onContextMenu={(e) => handleContextMenu(e, msg)}
              actions={handleMessageActions(msg.id)}
              isSearchResult={searchResults.some(r => r.id === msg.id) && searchQuery.trim().length > 0}
            />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Typing indicator for group members */}
      <TypingIndicator
        typingNames={Object.keys(typingPeers).filter(id =>
          group?.members.includes(id) && typingPeers[id]
        ).map(id => {
          const msg = messages.find(m => m.fromPeerId === id);
          return msg?.fromAlias || id.slice(0, 8);
        })}
        className="px-4"
      />

      {/* File preview */}
      {filePreview && (
        <div className="px-4 py-2 bg-primary/5 border-t border-border flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            {filePreview.type.startsWith("image/") ? <ImageIcon className="w-4 h-4 text-primary" /> :
             filePreview.type.startsWith("video/") ? <VideoIcon className="w-4 h-4 text-primary" /> :
             filePreview.type.startsWith("audio/") ? <Mic className="w-4 h-4 text-primary" /> :
             <FileIcon className="w-4 h-4 text-primary" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-medium text-foreground truncate">{filePreview.name}</div>
            <div className="text-xs text-muted-foreground">{(filePreview.size / 1024).toFixed(0)} KB</div>
          </div>
          <button onClick={handleCancelFile} className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Reply preview */}
      {replyTo && (
        <div className="px-4 py-2 border-t border-border bg-muted/30 flex items-center gap-2">
          <div className="w-1 h-8 rounded-full bg-primary shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-medium text-primary">Replying to {replyTo.fromMe ? "You" : replyTo.fromAlias}</div>
            <div className="text-xs text-muted-foreground truncate">{replyTo.content}</div>
          </div>
          <button onClick={() => setReplyTo(null)} className="min-h-[44px] min-w-[44px] p-1 rounded hover:bg-muted flex items-center justify-center">
            <X className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
        </div>
      )}

      {/* File error */}
      {fileError && (
        <div className="px-4 py-2 bg-destructive/10 border-t border-destructive/20">
          <div className="flex items-center gap-2 text-xs text-destructive">
            <span>{fileError}</span>
            <button onClick={() => setFileError("")} className="hover:underline">Dismiss</button>
          </div>
        </div>
      )}

      {/* Input */}
      <div className="px-4 py-3 border-t border-border bg-[var(--chat-bg)] shrink-0">
        {showAttach && (
          <div className="mb-3 flex gap-2">
            <button onClick={() => fileInputRef.current?.click()} className="flex-1 flex flex-col items-center gap-1 p-3 rounded-xl bg-muted hover:bg-muted/80 transition">
              <FileIcon className="w-5 h-5 text-primary" /><span className="text-xs text-foreground">Document</span>
            </button>
            <button onClick={() => { const input = document.createElement("input"); input.type = "file"; input.accept = "image/*"; input.onchange = (e) => handleFileSelect(e as unknown as React.ChangeEvent<HTMLInputElement>); input.click(); }} className="flex-1 flex flex-col items-center gap-1 p-3 rounded-xl bg-muted hover:bg-muted/80 transition">
              <ImageIcon className="w-5 h-5 text-primary" /><span className="text-xs text-foreground">Photo</span>
            </button>
            <button onClick={() => { const input = document.createElement("input"); input.type = "file"; input.accept = "video/*"; input.onchange = (e) => handleFileSelect(e as unknown as React.ChangeEvent<HTMLInputElement>); input.click(); }} className="flex-1 flex flex-col items-center gap-1 p-3 rounded-xl bg-muted hover:bg-muted/80 transition">
              <VideoIcon className="w-5 h-5 text-primary" /><span className="text-xs text-foreground">Video</span>
            </button>
          </div>
        )}

        <div className="flex items-end gap-2">
          <button type="button" onClick={() => setShowAttach(!showAttach)} className="min-h-[44px] min-w-[44px] p-2.5 rounded-xl bg-muted text-muted-foreground hover:bg-muted/80 transition shrink-0 flex items-center justify-center">
            <Paperclip className="w-5 h-5" />
          </button>
          <div className="flex-1 bg-muted rounded-2xl flex flex-col">
            <MarkdownToolbar textareaRef={textareaRef} />
            <textarea
              ref={textareaRef} value={text} onChange={handleTextChange} onKeyDown={handleKeyDown}
              placeholder="Type a message..." disabled={sending || isRecordingUi} rows={1}
              className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground resize-none focus:outline-none leading-relaxed max-h-28 disabled:opacity-50 whitespace-pre-wrap px-3 py-2 rounded-b-2xl"
              style={{ overflow: "hidden" }}
            />
          </div>
          {isRecordingUi ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-mono w-10 text-right">{formatRecordingTime(recordingTime)}</span>
              <button onClick={stopRecording} className="min-h-[44px] min-w-[44px] p-2.5 rounded-xl bg-destructive text-destructive-foreground hover:opacity-90 active:scale-95 transition shrink-0 flex items-center justify-center">
                <Square className="w-5 h-5 fill-current" />
              </button>
            </div>
          ) : filePreview ? (
            <button onClick={handleSendFile} disabled={sending} className="min-h-[44px] min-w-[44px] p-2.5 rounded-xl bg-primary text-primary-foreground hover:opacity-90 active:scale-95 transition shrink-0 disabled:opacity-50 flex items-center justify-center">
              {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            </button>
          ) : (
            <button onClick={text.trim() ? handleSend : startRecording} disabled={sending}
              className={cn("min-h-[44px] min-w-[44px] p-2.5 rounded-xl transition shrink-0 flex items-center justify-center", !sending ? "bg-primary text-primary-foreground hover:opacity-90 active:scale-95" : "bg-muted text-muted-foreground")}>
              {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : text.trim() ? <Send className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
          )}
        </div>
        <div className="flex items-center justify-center gap-1 mt-2 text-xxs text-muted-foreground">
          <Lock className="w-2.5 h-2.5" /><span>Messages are end-to-end encrypted</span>
        </div>
      </div>

      <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelect} />

      {/* Group Settings Modal */}
      {showSettings && <GroupSettingsModal groupId={groupId} isOpen={showSettings} onClose={() => setShowSettings(false)} />}

      {/* Chat Background Settings Modal */}
      {group && (
        <ChatBgSettingsModal
          chatId={groupId}
          chatName={group.name}
          isOpen={showBgSettings}
          onClose={() => setShowBgSettings(false)}
          onBgChange={() => getChatBg(groupId).then(setChatBg)}
        />
      )}

      {/* Context Menu */}
      {contextMenu.position && contextMenu.message && (
        <MessageContextMenu
          message={contextMenu.message}
          actions={handleMessageActions(contextMenu.messageId!)}
          position={contextMenu.position}
          onClose={() => setContextMenu({ messageId: null, position: null, message: null })}
        />
      )}
    </div>
    </div>
  );
}

// ── Group Message Bubble ─────────────────────────────────────────────────────

function GroupMessageBubble({ message, myAlias, onContextMenu, actions, isSearchResult }: {
  message: GroupMessage; myAlias: string;
  onContextMenu?: (e: React.MouseEvent) => void;
  actions?: { onReply?: () => void; onEdit?: () => void; onDelete?: () => void };
  isSearchResult?: boolean;
}) {
  const isMe = message.fromMe;
  const time = formatMessageTime(message.timestamp);

  if (message.isDeleted) {
    return (
      <div className={cn("flex gap-2 mb-2 animate-slide-in", isMe ? "flex-row-reverse" : "flex-row")}>
        {!isMe && <div className="shrink-0 mt-1"><Avatar alias={message.fromAlias} size="sm" /></div>}
        <div className={cn("max-w-[75%] flex flex-col", isMe ? "items-end" : "items-start")}>
          {!isMe && <span className="text-xxs text-muted-foreground mb-0.5 px-1">{message.fromAlias}</span>}
          <div className="relative">
            {isMe && (
              <svg className="absolute -right-1.5 bottom-0 w-3 h-3 text-primary/50" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M0 0 L12 0 L12 12 Q6 8 0 12 Z" />
              </svg>
            )}
            {!isMe && (
              <svg className="absolute -left-1.5 bottom-0 w-3 h-3 text-muted/50" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M12 0 L0 0 L0 12 Q6 8 12 12 Z" />
              </svg>
            )}
            <div className={cn("rounded-2xl px-3 py-2 text-sm break-words italic", isMe ? "bg-primary/50 text-primary-foreground/50 rounded-br-none" : "bg-muted/50 text-muted-foreground rounded-bl-none")}>
              <p>This message was deleted</p>
              <span className="text-xxs mt-1 block" style={{ color: isMe ? 'rgba(255,255,255,0.5)' : 'var(--color-timestamp)' }}>{time}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (message.type === "file") {
    const fileUrl = message.fileDataUrl;
    const fileName = message.fileName || "File";
    const isImage = fileUrl && message.fileMimeType?.startsWith("image/");
    const isVideo = fileUrl && message.fileMimeType?.startsWith("video/");
    const isAudio = fileUrl && message.fileMimeType?.startsWith("audio/");

    return (
      <div className={cn("flex gap-2 mb-2 group animate-slide-in", isMe ? "flex-row-reverse" : "flex-row")} onContextMenu={onContextMenu}>
        {!isMe && <div className="shrink-0 mt-1"><Avatar alias={message.fromAlias} size="sm" /></div>}
        <div className={cn("max-w-[75%] flex flex-col", isMe ? "items-end" : "items-start")}>
          {!isMe && <span className="text-xxs text-muted-foreground mb-0.5 px-1">{message.fromAlias}</span>}
          <div className="relative">
            {isMe && (
              <svg className={cn("absolute -right-1.5 bottom-0 w-3 h-3", isSearchResult ? "text-amber-400" : "text-primary")} viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M0 0 L12 0 L12 12 Q6 8 0 12 Z" />
              </svg>
            )}
            {!isMe && (
              <svg className="absolute -left-1.5 bottom-0 w-3 h-3 text-chat-bubble-in" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M12 0 L0 0 L0 12 Q6 8 12 12 Z" />
              </svg>
            )}
            <div className={cn("rounded-2xl px-3 py-2 text-sm break-words relative", isMe ? "bg-primary text-primary-foreground rounded-br-none" : "bg-chat-bubble-in text-chat-bubble-in-fg rounded-bl-none", isSearchResult && "ring-2 ring-amber-400")}>
              {isImage && fileUrl ? <img src={fileUrl} alt={fileName} className="max-w-full rounded-lg mb-2" /> :
               isVideo && fileUrl ? <video src={fileUrl} controls className="max-w-full rounded-lg mb-2" /> :
               isAudio && fileUrl ? <audio src={fileUrl} controls className="mb-2" /> : null}
              <p className="whitespace-pre-wrap">{fileName}</p>
              <span className={cn("text-xxs mt-1 block", isMe ? "text-primary-foreground/60" : "text-timestamp")}>{time}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Text message with markdown
  return (
    <div className={cn("flex gap-2 mb-2 group animate-slide-in", isMe ? "flex-row-reverse" : "flex-row")} onContextMenu={onContextMenu}>
      {!isMe && <div className="shrink-0 mt-1"><Avatar alias={message.fromAlias} size="sm" /></div>}
      <div className={cn("max-w-[75%] flex flex-col", isMe ? "items-end" : "items-start")}>
        {!isMe && <span className="text-xxs text-muted-foreground mb-0.5 px-1">{message.fromAlias}</span>}
        <div className="relative">
          {isMe && (
            <svg className={cn("absolute -right-1.5 bottom-0 w-3 h-3", isSearchResult ? "text-amber-400" : "text-primary")} viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <path d="M0 0 L12 0 L12 12 Q6 8 0 12 Z" />
            </svg>
          )}
          {!isMe && (
            <svg className="absolute -left-1.5 bottom-0 w-3 h-3 text-chat-bubble-in" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <path d="M12 0 L0 0 L0 12 Q6 8 12 12 Z" />
            </svg>
          )}
          <div className={cn("rounded-2xl px-3 py-2 text-sm break-words relative", isMe ? "bg-primary text-primary-foreground rounded-br-none" : "bg-chat-bubble-in text-chat-bubble-in-fg rounded-bl-none", isSearchResult && "ring-2 ring-amber-400")}>
            <div className="whitespace-pre-wrap break-words" dangerouslySetInnerHTML={{ __html: sanitizeHtml(parseMarkdown(message.content)) }} />
            <span className={cn("text-xxs mt-1 block flex items-center gap-1", isMe ? "text-primary-foreground/60" : "text-timestamp")}>
              {time}
              {message.isEdited && (
                <span className="italic opacity-70">(ред.)</span>
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
