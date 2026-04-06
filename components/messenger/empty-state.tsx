"use client";

import { ShieldCheck, MessageCircle, Lock, Copy, Check, Users } from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import { useState } from "react";

export function EmptyState() {
  const { myId, peers } = useMessenger();
  const [copied, setCopied] = useState(false);

  const copyId = async () => {
    await navigator.clipboard.writeText(myId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const onlinePeers = peers.filter((p) => p.online);

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-[var(--chat-bg)] text-center p-8">
      <div className="max-w-sm w-full">
        {/* Icon cluster */}
        <div className="flex items-center justify-center gap-4 mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
            <MessageCircle className="w-7 h-7 text-primary" strokeWidth={1.5} />
          </div>
          <div className="w-20 h-20 rounded-3xl bg-primary flex items-center justify-center shadow-xl shadow-primary/25">
            <ShieldCheck className="w-10 h-10 text-primary-foreground" strokeWidth={1.5} />
          </div>
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
            <Lock className="w-7 h-7 text-primary" strokeWidth={1.5} />
          </div>
        </div>

        <h2 className="text-2xl font-bold text-foreground mb-2 text-balance">Jimmix Messenger</h2>
        <p className="text-muted-foreground text-sm leading-relaxed mb-6">
          {onlinePeers.length > 0
            ? `${onlinePeers.length} peer${onlinePeers.length !== 1 ? "s" : ""} online. Select one from the sidebar to start chatting.`
            : "Select a peer from the sidebar or invite someone to start an encrypted conversation."}
        </p>

        {/* Online peers indicator */}
        {onlinePeers.length > 0 && (
          <div className="flex items-center justify-center gap-2 mb-5 px-4 py-2 rounded-xl bg-primary/5 border border-primary/10">
            <Users className="w-4 h-4 text-primary" />
            <span className="text-sm text-primary font-medium">
              {onlinePeers.map((p) => p.alias).join(", ")} online
            </span>
          </div>
        )}

        {/* Peer ID card */}
        <div className="bg-card border border-border rounded-2xl p-4 text-left">
          <p className="text-xs font-medium text-foreground mb-1">Your Peer ID</p>
          <p className="text-xs text-muted-foreground mb-2.5">
            Share this with someone — they&apos;ll see you in their sidebar automatically.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-xs bg-muted rounded-lg px-3 py-2 text-foreground font-mono truncate">
              {myId || "Connecting…"}
            </code>
            <button
              onClick={copyId}
              disabled={!myId}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition shrink-0 disabled:opacity-50"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        {/* How it works */}
        <div className="mt-4 rounded-xl border border-dashed border-border p-3.5 text-left space-y-1.5">
          {[
            "Both users open this app in their browser",
            "You appear in each other's sidebar automatically",
            "Click a peer to connect — messages are E2EE",
          ].map((step, i) => (
            <div key={i} className="flex items-start gap-2">
              <div className="w-4 h-4 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xxs font-bold shrink-0 mt-0.5">
                {i + 1}
              </div>
              <p className="text-xs text-muted-foreground">{step}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
