"use client";

import { useState, useCallback } from "react";
import { X, UserPlus, Check, AlertCircle, Search, AtSign, Hash } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";

interface AddPeerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartChat: (peerId: string, alias: string, publicKey: string) => void;
}

function AddPeerForm({ onClose, onStartChat }: { onClose: () => void; onStartChat: (peerId: string, alias: string, publicKey: string) => void }) {
  const [inputValue, setInputValue] = useState("");
  const [error, setError] = useState("");
  const [searchResult, setSearchResult] = useState<{
    peerId: string;
    alias: string;
    publicKey: string;
    online: boolean;
    searchType: "username" | "peerId";
  } | null>(null);
  const [searching, setSearching] = useState(false);

  const isLikelyUsername = (value: string): boolean => {
    return !value.includes('-') && value.length < 32 && value.length >= 2;
  };

  const handleSearch = async () => {
    const trimmed = inputValue.trim();
    if (!trimmed) {
      setError("Enter a username or Peer ID");
      return;
    }

    if (trimmed.length < 2) {
      setError("Input must be at least 2 characters");
      return;
    }

    setError("");
    setSearching(true);
    setSearchResult(null);

    try {
      const res = await fetch(`/api/resolve?q=${encodeURIComponent(trimmed)}`);
      const data = await res.json();

      if (data.found) {
        setSearchResult({
          peerId: data.peerId,
          alias: data.alias,
          publicKey: data.publicKey,
          online: data.online,
          searchType: data.type,
        });
      } else {
        setError(data.message || "User not found. Make sure the username or Peer ID is correct.");
      }
    } catch {
      setError("Search failed. Please try again later.");
    } finally {
      setSearching(false);
    }
  };

  const handleStartChat = useCallback(() => {
    if (!searchResult) return;
    onStartChat(searchResult.peerId, searchResult.alias, searchResult.publicKey);
    onClose();
  }, [searchResult, onStartChat, onClose]);

  const searchHint = isLikelyUsername(inputValue) ? "Searching by username" : "Searching by Peer ID";

  return (
    <div className="flex flex-col h-full">
      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-4">
        {/* Search Section */}
        <div>
          <h3 className="text-xs font-medium text-foreground mb-2">
            Search by Username or Peer ID
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Enter username or Peer ID..."
              className={cn(
                "flex-1 h-11 px-3 rounded-xl border bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 transition min-h-[44px]",
                error
                  ? "border-destructive focus:ring-destructive/20"
                  : "border-input focus:ring-primary/20 focus:border-primary"
              )}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              disabled={searching}
              aria-label="Search by username or Peer ID"
            />
            <Button
              onClick={handleSearch}
              disabled={searching || !inputValue.trim()}
              size="sm"
              className="min-h-[44px] min-w-[44px] px-3"
            >
              {searching ? (
                <Search className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span className="ml-1 hidden sm:inline">Search</span>
            </Button>
          </div>
          {error && !searchResult && (
            <div className="flex items-start gap-1.5 mt-1.5 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {inputValue.length >= 2 && !searching && !searchResult && !error && (
            <div className="flex items-center gap-1.5 mt-1.5 text-xs text-muted-foreground">
              {isLikelyUsername(inputValue) ? <AtSign className="w-3 h-3" /> : <Hash className="w-3 h-3" />}
              <span>{searchHint}</span>
            </div>
          )}
        </div>

        {/* Search Result */}
        {searchResult && (
          <div className="p-3 bg-primary/5 rounded-xl border border-primary/20">
            <div className="flex flex-col sm:flex-row items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-foreground">
                  {searchResult.alias}
                </div>
                <div className="text-xs text-muted-foreground font-mono mt-1 truncate">
                  {searchResult.peerId}
                </div>
                {searchResult.searchType === "username" && (
                  <div className="flex items-center gap-1 mt-1">
                    <AtSign className="w-3 h-3 text-primary" />
                    <span className="text-xs text-primary font-medium">Found by username</span>
                  </div>
                )}
                <div className="flex items-center gap-1 mt-1">
                  <span className={cn(
                    "w-2 h-2 rounded-full",
                    searchResult.online ? "bg-green-500" : "bg-gray-400"
                  )} />
                  <span className="text-xs text-muted-foreground">
                    {searchResult.online ? "Online" : "Offline"}
                  </span>
                </div>
              </div>
              <Button
                size="sm"
                onClick={handleStartChat}
                className="w-full sm:w-auto min-h-[44px]"
              >
                <UserPlus className="w-4 h-4" />
                Start Chat
              </Button>
            </div>
          </div>
        )}

        {/* Help text */}
        <div className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground space-y-1">
          <p className="font-medium text-foreground">How to find someone:</p>
          <p>• <strong>Username:</strong> Short name without dashes (e.g., <code className="bg-muted px-1 rounded">alice</code>)</p>
          <p>• <strong>Peer ID:</strong> Long identifier with dashes</p>
          <p>• Ask your friend to share their username or Peer ID from the menu</p>
        </div>
      </div>
    </div>
  );
}

export function AddPeerModal({ isOpen, onClose, onStartChat }: AddPeerModalProps) {
  const isMobile = useIsMobile();

  // Mobile: Drawer
  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DrawerContent className="max-h-[90vh] safe-bottom">
          <DrawerHeader className="pb-3 flex flex-row items-center justify-between">
            <DrawerTitle className="text-base font-semibold flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-primary" />
              Start New Chat
            </DrawerTitle>
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-muted transition text-muted-foreground min-w-[44px] min-h-[44px] flex items-center justify-center"
              type="button"
              aria-label="Close add contact"
            >
              <X className="w-5 h-5" />
            </button>
          </DrawerHeader>
          <AddPeerForm onClose={onClose} onStartChat={onStartChat} />
        </DrawerContent>
      </Drawer>
    );
  }

  // Desktop: Modal
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-lg mx-4 bg-card border border-border rounded-2xl shadow-xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border shrink-0">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-primary" />
            Start New Chat
          </h2>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-muted transition text-muted-foreground min-w-[44px] min-h-[44px] flex items-center justify-center"
            type="button"
            aria-label="Close add contact"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <AddPeerForm onClose={onClose} onStartChat={onStartChat} />
      </div>
    </div>
  );
}
