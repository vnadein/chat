"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { Search, MessageSquare, Users, Hash, FileText, ArrowRight } from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { formatDistanceToNowStrict } from "date-fns";

interface GlobalSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectChat: (peerId: string) => void;
  onSelectGroup: (groupId: string) => void;
}

type SearchResult =
  | { type: "contact"; peerId: string; alias: string; online: boolean; score: number }
  | { type: "group"; groupId: string; name: string; memberCount: number; score: number }
  | { type: "message"; peerId: string; peerAlias: string; messageId: string; content: string; timestamp: number; fileName?: string; score: number }
  | { type: "file"; peerId: string; peerAlias: string; messageId: string; fileName: string; fileMimeType: string; timestamp: number; score: number };

export function GlobalSearch({ open, onOpenChange, onSelectChat, onSelectGroup }: GlobalSearchProps) {
  const [query, setQuery] = useState("");
  const {
    knownPeers,
    groups,
    messages,
    groupMessages,
    connectionStates,
    peerProfiles,
  } = useMessenger();

  // Perform search
  const results = useMemo((): SearchResult[] => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();

    const contacts: SearchResult[] = knownPeers
      .filter(kp =>
        kp.username.toLowerCase().includes(q) ||
        kp.peerId.toLowerCase().includes(q)
      )
      .map(kp => ({
        type: "contact" as const,
        peerId: kp.peerId,
        alias: kp.username.startsWith("@") ? kp.username : `@${kp.username}`,
        online: connectionStates[kp.peerId] === "connected",
        score: kp.username.toLowerCase().startsWith(q) ? 10 : 1,
      }));

    const groupResults: SearchResult[] = groups
      .filter(g =>
        g.name.toLowerCase().includes(q) ||
        g.id.toLowerCase().includes(q)
      )
      .map(g => ({
        type: "group" as const,
        groupId: g.id,
        name: g.name,
        memberCount: g.members.length,
        score: g.name.toLowerCase().startsWith(q) ? 10 : 1,
      }));

    // Search messages across all chats
    const messageResults: SearchResult[] = [];
    const fileResults: SearchResult[] = [];

    // Search in direct messages
    for (const [peerId, msgs] of Object.entries(messages)) {
      const peer = knownPeers.find(kp => kp.peerId === peerId);
      const peerAlias = peer?.username || peerId.slice(0, 8);

      for (const msg of msgs) {
        const contentMatch = msg.content.toLowerCase().includes(q);
        const fileMatch = msg.fileName?.toLowerCase().includes(q);

        if (contentMatch && !msg.isDeleted) {
          messageResults.push({
            type: "message",
            peerId,
            peerAlias,
            messageId: msg.id,
            content: msg.content.slice(0, 100),
            timestamp: msg.timestamp,
            score: msg.content.toLowerCase().includes(q) ? 5 : 1,
          });
        }

        if (fileMatch && msg.type === "file") {
          fileResults.push({
            type: "file",
            peerId,
            peerAlias,
            messageId: msg.id,
            fileName: msg.fileName || "File",
            fileMimeType: msg.fileMimeType || "application/octet-stream",
            timestamp: msg.timestamp,
            score: msg.fileName?.toLowerCase().startsWith(q) ? 8 : 2,
          });
        }
      }
    }

    // Search in group messages
    for (const [groupId, msgs] of Object.entries(groupMessages)) {
      const group = groups.find(g => g.id === groupId);
      if (!group) continue;

      for (const msg of msgs) {
        const contentMatch = msg.content.toLowerCase().includes(q);
        const fileMatch = msg.fileName?.toLowerCase().includes(q);

        if (contentMatch && !msg.isDeleted) {
          messageResults.push({
            type: "message",
            peerId: groupId,
            peerAlias: `#${group.name}`,
            messageId: msg.id,
            content: msg.content.slice(0, 100),
            timestamp: msg.timestamp,
            score: msg.content.toLowerCase().includes(q) ? 5 : 1,
          });
        }

        if (fileMatch && msg.type === "file") {
          fileResults.push({
            type: "file",
            peerId: groupId,
            peerAlias: `#${group.name}`,
            messageId: msg.id,
            fileName: msg.fileName || "File",
            fileMimeType: msg.fileMimeType || "application/octet-stream",
            timestamp: msg.timestamp,
            score: msg.fileName?.toLowerCase().startsWith(q) ? 8 : 2,
          });
        }
      }
    }

    // Sort each category by score then by recency
    const sortByScore = (a: SearchResult, b: SearchResult) => {
      if (b.score !== a.score) return b.score - a.score;
      return ("timestamp" in b ? (b as any).timestamp : 0) - ("timestamp" in a ? (a as any).timestamp : 0);
    };

    return [
      ...contacts.sort(sortByScore),
      ...groupResults.sort(sortByScore),
      ...messageResults.sort(sortByScore).slice(0, 20),
      ...fileResults.sort(sortByScore).slice(0, 10),
    ];
  }, [query, knownPeers, groups, messages, groupMessages, connectionStates]);

  const handleSelect = useCallback((result: SearchResult) => {
    if (result.type === "contact") {
      onSelectChat(result.peerId);
    } else if (result.type === "group") {
      onSelectGroup(result.groupId);
    } else if (result.type === "message" || result.type === "file") {
      // Navigate to the chat
      if (result.peerId.startsWith("#")) {
        // It's a group message — find the group
        const groupName = result.peerId.slice(1);
        const group = groups.find(g => g.name === groupName);
        if (group) onSelectGroup(group.id);
      } else {
        onSelectChat(result.peerId);
      }
    }
    onOpenChange(false);
  }, [onSelectChat, onSelectGroup, onOpenChange, groups]);

  // Group results
  const contacts = results.filter((r): r is SearchResult & { type: "contact" } => r.type === "contact");
  const groupResults = results.filter((r): r is SearchResult & { type: "group" } => r.type === "group");
  const messageResults = results.filter((r): r is SearchResult & { type: "message" } => r.type === "message");
  const fileResults = results.filter((r): r is SearchResult & { type: "file" } => r.type === "file");

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Global Search"
      description="Search contacts, groups, messages, and files"
    >
      <div className="px-3 py-2 border-b border-border flex items-center gap-2">
        <Search className="size-4 shrink-0 opacity-50" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search contacts, groups, messages, files…"
          className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          autoFocus
          aria-label="Search everything"
        />
        {query && (
          <kbd className="ml-auto text-xs text-muted-foreground px-1.5 py-0.5 rounded bg-muted">
            ESC
          </kbd>
        )}
      </div>

      <CommandList className="max-h-[400px] overflow-y-auto">
        <CommandEmpty>
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <Search className="w-8 h-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">No results found for "{query}"</p>
            <p className="text-xs text-muted-foreground/70">Try a different search term</p>
          </div>
        </CommandEmpty>

        {contacts.length > 0 && (
          <>
            <CommandGroup heading="Contacts">
              {contacts.map((c) => (
                <CommandItem
                  key={c.peerId}
                  value={`contact-${c.peerId}`}
                  onSelect={() => handleSelect(c)}
                >
                  <Users className="size-4 text-muted-foreground shrink-0" />
                  <span className="flex-1 truncate">{c.alias}</span>
                  <span className={cn(
                    "flex items-center gap-1 text-xs shrink-0",
                    c.online ? "text-green-500" : "text-muted-foreground"
                  )}>
                    <span className={cn("w-1.5 h-1.5 rounded-full", c.online ? "bg-green-500" : "bg-muted-foreground/40")} />
                    {c.online ? "Online" : "Offline"}
                  </span>
                  <ArrowRight className="size-3 text-muted-foreground/50 shrink-0" />
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {groupResults.length > 0 && (
          <>
            <CommandGroup heading="Groups">
              {groupResults.map((g) => (
                <CommandItem
                  key={g.groupId}
                  value={`group-${g.groupId}`}
                  onSelect={() => handleSelect(g)}
                >
                  <Hash className="size-4 text-muted-foreground shrink-0" />
                  <span className="flex-1 truncate">{g.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {g.memberCount} members
                  </span>
                  <ArrowRight className="size-3 text-muted-foreground/50 shrink-0" />
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {messageResults.length > 0 && (
          <>
            <CommandGroup heading="Messages">
              {messageResults.map((m) => (
                <CommandItem
                  key={`${m.peerId}-${m.messageId}`}
                  value={`msg-${m.messageId}-${m.timestamp}`}
                  onSelect={() => handleSelect(m)}
                >
                  <MessageSquare className="size-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-medium text-primary shrink-0">{m.peerAlias}</span>
                      <span className="text-xxs text-muted-foreground">
                        {formatDistanceToNowStrict(m.timestamp, { addSuffix: true })}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {m.content}
                    </p>
                  </div>
                  <ArrowRight className="size-3 text-muted-foreground/50 shrink-0" />
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {fileResults.length > 0 && (
          <>
            <CommandGroup heading="Files">
              {fileResults.map((f) => (
                <CommandItem
                  key={`${f.peerId}-${f.messageId}`}
                  value={`file-${f.messageId}-${f.timestamp}`}
                  onSelect={() => handleSelect(f)}
                >
                  <FileText className="size-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-medium truncate">{f.fileName}</span>
                      <span className="text-xxs text-muted-foreground/60 shrink-0">
                        {f.fileMimeType.split("/")[1]?.toUpperCase()}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-muted-foreground">{f.peerAlias}</span>
                      <span className="text-xxs text-muted-foreground/50">
                        {formatDistanceToNowStrict(f.timestamp, { addSuffix: true })}
                      </span>
                    </div>
                  </div>
                  <ArrowRight className="size-3 text-muted-foreground/50 shrink-0" />
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>

      <div className="px-3 py-2 border-t border-border flex items-center gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 rounded bg-muted">↑↓</kbd>
          navigate
        </span>
        <span className="flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 rounded bg-muted">↵</kbd>
          open
        </span>
      </div>
    </CommandDialog>
  );
}
