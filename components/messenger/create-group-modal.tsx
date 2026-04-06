"use client";
import { logger } from "@/lib/logger"

import { useState } from "react";
import { X, Users, Check, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMessenger } from "@/lib/messenger-store";
import { Button } from "@/components/ui/button";

interface CreateGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CreateGroupModal({ isOpen, onClose }: CreateGroupModalProps) {
  const { peers, createGroup } = useMessenger();
  const [groupName, setGroupName] = useState("");
  const [selectedPeers, setSelectedPeers] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  if (!isOpen) return null;

  const onlinePeers = peers.filter(p => p.online);

  const togglePeer = (peerId: string) => {
    setSelectedPeers(prev => {
      const next = new Set(prev);
      if (next.has(peerId)) {
        next.delete(peerId);
      } else {
        next.add(peerId);
      }
      return next;
    });
  };

  const handleCreate = async () => {
    setError("");
    const trimmed = groupName.trim();

    if (!trimmed) {
      setError("Enter a group name");
      return;
    }

    if (selectedPeers.size === 0) {
      setError("Select at least one member");
      return;
    }

    setCreating(true);
    try {
      await createGroup(trimmed, Array.from(selectedPeers));
      setGroupName("");
      setSelectedPeers(new Set());
      onClose();
    } catch (err) {
      setError("Failed to create group");
      logger.error("create-group-modal", "[CreateGroupModal]", err);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-md mx-4 bg-card border border-border rounded-2xl shadow-xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border shrink-0">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" />
            Create Group
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground"
            type="button"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Group Name */}
          <div>
            <label className="block text-xs font-medium text-foreground mb-1.5">
              Group Name
            </label>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Enter group name..."
              className={cn(
                "w-full px-3 py-2.5 rounded-xl border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 transition",
                error && !groupName.trim()
                  ? "border-destructive focus:ring-destructive/20"
                  : "border-input focus:ring-primary/20 focus:border-primary"
              )}
              autoFocus
            />
          </div>

          {/* Members Selection */}
          <div>
            <label className="block text-xs font-medium text-foreground mb-2">
              Members ({selectedPeers.size})
            </label>

            {onlinePeers.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground bg-muted/50 rounded-xl border border-border">
                <Users className="w-6 h-6 mx-auto mb-2 opacity-50" />
                No online users available
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1 border border-input rounded-xl p-2">
                {onlinePeers.map((peer) => (
                  <button
                    key={peer.peerId}
                    onClick={() => togglePeer(peer.peerId)}
                    type="button"
                    className={cn(
                      "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition text-left",
                      selectedPeers.has(peer.peerId)
                        ? "bg-primary/10 text-primary"
                        : "hover:bg-muted text-foreground"
                    )}
                  >
                    <div className={cn(
                      "w-4 h-4 rounded border flex items-center justify-center",
                      selectedPeers.has(peer.peerId)
                        ? "bg-primary border-primary"
                        : "border-input"
                    )}>
                      {selectedPeers.has(peer.peerId) && (
                        <Check className="w-3 h-3 text-primary-foreground" />
                      )}
                    </div>
                    <span className="text-xs font-medium">{peer.alias}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Error */}
          {error && (
            <div className="flex items-start gap-2 text-xs text-destructive p-3 bg-destructive/10 rounded-xl border border-destructive/20">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border shrink-0">
          <Button
            onClick={handleCreate}
            disabled={creating || !groupName.trim() || selectedPeers.size === 0}
            className="w-full"
          >
            {creating ? (
              <>
                <Users className="w-3.5 h-3.5 animate-spin" />
                Creating...
              </>
            ) : (
              <>
                <Users className="w-3.5 h-3.5" />
                Create Group
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
