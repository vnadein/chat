"use client";

import { useState } from "react";
import { X, Search, Forward } from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar } from "./sidebar";
import type { PeerInfo } from "@/lib/peer";

interface ForwardModalProps {
  peers: PeerInfo[];
  knownPeers: Array<{ peerId: string; username: string; publicKeyRaw: string }>;
  currentPeerId: string;
  onSelect: (peerId: string) => void;
  onClose: () => void;
}

export function ForwardModal({ peers, knownPeers, currentPeerId, onSelect, onClose }: ForwardModalProps) {
  const [query, setQuery] = useState("");

  const allContacts = [
    ...peers.filter(p => p.peerId !== currentPeerId),
    ...knownPeers
      .filter(kp => kp.peerId !== currentPeerId && !peers.find(p => p.peerId === kp.peerId))
      .map(kp => ({
        peerId: kp.peerId,
        alias: kp.username.startsWith("@") ? kp.username : `@${kp.username}`,
        publicKeyRaw: kp.publicKeyRaw,
        online: false,
      })),
  ];

  const filtered = query.trim()
    ? allContacts.filter(c =>
        c.alias.toLowerCase().includes(query.toLowerCase()) ||
        c.peerId.toLowerCase().includes(query.toLowerCase())
      )
    : allContacts;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-sm mx-4 bg-card border border-border rounded-2xl shadow-xl max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <Forward className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">Forward to</h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted transition">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-border shrink-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search contacts…"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-muted border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
              autoFocus
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {query ? "No contacts found" : "No contacts to forward to"}
            </div>
          ) : (
            filtered.map((contact) => (
              <button
                key={contact.peerId}
                onClick={() => onSelect(contact.peerId)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-muted transition text-left"
              >
                <Avatar alias={contact.alias} size="sm" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground truncate">{contact.alias}</div>
                  <div className={cn("text-xs", contact.online ? "text-green-500" : "text-muted-foreground")}>
                    {contact.online ? "Online" : "Offline"}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
