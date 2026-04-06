"use client";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { Send, ChevronLeft, Lock, Wifi, Bookmark, Trash2, MoreVertical } from "lucide-react";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import {
  getSavedMessages,
  deleteSavedMessage,
  clearAllSavedMessages,
  saveSavedMessage,
  type SavedMessage,
} from "@/lib/history";
import { MessageBubble } from "./message-bubble";
import { parseMarkdown } from "@/lib/utils-text";
import { toast } from "sonner";

interface SavedMessagesProps {
  onBack?: () => void;
}

export function SavedMessages({ onBack }: SavedMessagesProps) {
  const [messages, setMessages] = useState<SavedMessage[]>([]);
  const [text, setText] = useState("");
  const [showMenu, setShowMenu] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Load saved messages
  const loadMessages = useCallback(async () => {
    const saved = await getSavedMessages();
    setMessages(saved);
  }, []);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // Scroll to bottom on new messages
  useEffect(() => {
    const timer = setTimeout(() => {
      if (messagesContainerRef.current) {
        messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [messages.length]);

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
  }, [text]);

  // Close menu on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    if (showMenu) {
      document.addEventListener("mousedown", handleClick);
      return () => document.removeEventListener("mousedown", handleClick);
    }
  }, [showMenu]);

  // Send a text note to saved messages
  const handleSend = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const { generateId } = await import("@/lib/crypto");

    const note: SavedMessage = {
      id: generateId(),
      fromMe: true,
      content: trimmed,
      type: "text",
      timestamp: Date.now(),
      status: "delivered",
      originalPeerId: "self",
      originalFromAlias: "You",
      savedAt: Date.now(),
    };

    await saveSavedMessage(note);
    setMessages(prev => [...prev, note].sort((a, b) => a.timestamp - b.timestamp));
    setText("");
    textareaRef.current?.focus();
  }, [text]);

  // Delete a saved message
  const handleDeleteMessage = useCallback(async (id: string) => {
    await deleteSavedMessage(id);
    setMessages(prev => prev.filter(m => m.id !== id));
    toast.success("Removed from Saved Messages");
  }, []);

  // Clear all saved messages
  const handleClearAll = useCallback(async () => {
    if (!confirm("Clear all saved messages? This cannot be undone.")) return;
    await clearAllSavedMessages();
    setMessages([]);
    setShowMenu(false);
    toast.success("All saved messages cleared");
  }, []);

  // Group messages by date
  const groupedMessages = useMemo(() => {
    const groups: { date: string; messages: SavedMessage[] }[] = [];
    let currentDate = "";

    for (const msg of messages) {
      const date = format(new Date(msg.timestamp), "MMMM d, yyyy");
      if (date !== currentDate) {
        currentDate = date;
        groups.push({ date, messages: [msg] });
      } else {
        groups[groups.length - 1].messages.push(msg);
      }
    }

    return groups;
  }, [messages]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex flex-col h-full bg-chat-bg animate-page-fade">
      {/* Top bar */}
      <header className="flex items-center gap-3 px-4 py-2.5 bg-topbar-bg text-topbar-fg border-b border-border shadow-sm z-10">
        {onBack && (
          <button
            onClick={onBack}
            className="min-h-[44px] min-w-[44px] p-1 rounded-lg hover:bg-topbar-fg/10 transition mr-1 md:hidden flex items-center justify-center"
            aria-label="Back to contacts"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <Bookmark className="w-4 h-4 text-primary" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold leading-tight truncate">Saved Messages</div>
            <div className="flex items-center gap-1.5 text-xs opacity-80">
              <Lock className="w-3 h-3" />
              <span>Only visible to you</span>
            </div>
          </div>
        </div>
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setShowMenu(!showMenu)}
            className="min-h-[44px] min-w-[44px] p-1.5 rounded-lg hover:bg-topbar-fg/10 transition flex items-center justify-center"
            aria-label="Saved messages menu"
          >
            <MoreVertical className="w-4 h-4" aria-hidden="true" />
          </button>
          {showMenu && (
            <div className="absolute right-0 top-full mt-2 bg-popover border border-border rounded-xl shadow-lg overflow-y-auto p-1.5 z-20 min-w-[200px]">
              <button
                className="min-h-[44px] w-full flex items-center gap-2 rounded-lg px-3 text-xs text-destructive hover:bg-destructive/10 transition text-left"
                onClick={handleClearAll}
              >
                <Trash2 className="size-3.5 shrink-0" />
                <span>Clear all saved messages</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Messages area */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto px-4 py-2"
        role="log"
        aria-label="Saved messages"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
              <Bookmark className="w-7 h-7 text-primary" strokeWidth={1.5} />
            </div>
            <p className="text-sm font-medium text-foreground mb-1">No saved messages yet</p>
            <p className="text-xs text-muted-foreground leading-relaxed max-w-[240px]">
              Right-click any message in your chats and select &quot;Save&quot; to add it here.
            </p>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto">
            {groupedMessages.map((group) => (
              <div key={group.date}>
                {/* Date separator */}
                <div className="flex items-center justify-center my-4">
                  <div className="bg-muted/60 text-muted-foreground text-xxs px-3 py-1 rounded-full">
                    {group.date}
                  </div>
                </div>

                {group.messages.map((msg, idx) => {
                  const isLastToday =
                    idx === group.messages.length - 1 &&
                    (groupedMessages.indexOf(group) === groupedMessages.length - 1);

                  // Convert SavedMessage to ChatMessage-compatible shape for MessageBubble
                  const chatMsg = {
                    id: msg.id,
                    peerId: "saved",
                    fromMe: msg.fromMe,
                    content: msg.content,
                    type: msg.type,
                    fileName: msg.fileName,
                    fileSize: msg.fileSize,
                    fileMimeType: msg.fileMimeType,
                    fileDataUrl: msg.fileDataUrl,
                    timestamp: msg.timestamp,
                    status: msg.status as "sent" | "delivered" | "read",
                    isEdited: msg.isEdited,
                    editedAt: msg.editedAt,
                    isDeleted: msg.isDeleted,
                    replyTo: msg.replyTo,
                    reactions: msg.reactions,
                    forwardedFrom: msg.forwardedFrom
                      ? {
                          peerId: msg.originalPeerId,
                          alias: msg.originalFromAlias,
                          originalPeerId: msg.forwardedFrom.peerId,
                          originalTimestamp: msg.forwardedFrom.originalTimestamp,
                        }
                      : undefined,
                  };

                  return (
                    <div key={msg.id} className="group/msg relative">
                      <MessageBubble
                        message={chatMsg}
                        myAlias="You"
                      />
                      {/* Per-message delete button on hover */}
                      <button
                        onClick={() => handleDeleteMessage(msg.id)}
                        className="absolute -left-8 top-1/2 -translate-y-1/2 p-1 rounded-lg bg-destructive/10 text-destructive opacity-0 group-hover/msg:opacity-100 transition-opacity hover:bg-destructive/20"
                        aria-label="Remove from saved"
                        title="Remove from saved"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input bar */}
      <div className="px-3 py-2 bg-chat-input border-t border-border">
        <div className="max-w-3xl mx-auto flex items-end gap-2">
          <div className="flex-1 flex items-end bg-muted rounded-xl px-3 py-2">
            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Write a note…"
              rows={1}
              className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none resize-none max-h-[120px]"
              aria-label="Write a note"
            />
          </div>
          <button
            onClick={handleSend}
            disabled={!text.trim()}
            className={cn(
              "min-h-[44px] min-w-[44px] p-2.5 rounded-xl transition shrink-0 flex items-center justify-center",
              text.trim()
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "bg-muted text-muted-foreground/50 cursor-not-allowed"
            )}
            aria-label="Send note"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
