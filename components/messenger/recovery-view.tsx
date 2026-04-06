"use client";

import { useState } from "react";
import { X, Key, Check, AlertCircle, Download, Trash2, HelpCircle, ArrowLeft } from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import { cn } from "@/lib/utils";
import { shareFromBase64 } from "@/lib/identity";
import { Button } from "@/components/ui/button";

interface RecoveryViewProps {
  setView: (view: "landing" | "recovery") => void;
  onRecovered: (secretKey: string) => void;
}

interface ShareInputModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddShare: (share: string) => void;
}

export function RecoveryView({ setView, onRecovered }: RecoveryViewProps) {
  const { recoverAccount } = useMessenger();
  const [step, setStep] = useState<"collect" | "done">("collect");
  const [collectedShares, setCollectedShares] = useState<string[]>([]);
  const [recoveredKey, setRecoveredKey] = useState<string>("");
  const [error, setError] = useState("");
  const [threshold, setThreshold] = useState(2);
  const [showShareModal, setShowShareModal] = useState(false);

  // Add a share from modal
  const handleAddShare = (share: string) => {
    setCollectedShares(prev => {
      if (prev.includes(share)) return prev;
      return [...prev, share];
    });
    setError("");
  };

  // Remove a share
  const handleRemoveShare = (index: number) => {
    setCollectedShares(prev => prev.filter((_, i) => i !== index));
  };

  // Recover account
  const handleRecover = async () => {
    if (collectedShares.length < threshold) {
      setError(`Need at least ${threshold} shares to recover`);
      return;
    }

    try {
      const key = await recoverAccount(collectedShares);
      setRecoveredKey(key);
      setStep("done");
      onRecovered(key);
      setError("");
    } catch (err) {
      setError("Recovery failed. Please check your shares are correct.");
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <button
        onClick={() => setView("landing")}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition mb-4"
      >
        <ArrowLeft className="w-3 h-3" /> Back
      </button>

      {/* Header */}
      <div className="flex items-center gap-2 mb-4">
        <div className="w-9 h-9 rounded-full bg-primary/15 flex items-center justify-center">
          <HelpCircle className="w-4 h-4 text-primary" />
        </div>
        <div>
          <div className="text-sm font-semibold text-foreground">Recover Access</div>
          <div className="text-xs text-muted-foreground">Restore your account via trusted contacts</div>
        </div>
      </div>

      {step === "collect" && (
        <div className="space-y-4">
          {/* Info Card */}
          <div className="p-3 bg-primary/5 rounded-xl border border-primary/20">
            <h3 className="text-xs font-medium text-foreground mb-2">
              How to recover access:
            </h3>
            <ul className="text-xs text-muted-foreground space-y-1">
              <li>• Collect shares from your trusted contacts</li>
              <li>• You need at least {threshold} shares</li>
              <li>• The system will automatically restore your secret key</li>
            </ul>
          </div>

          {/* Share Counter */}
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">
              Shares collected: {collectedShares.length}
            </span>
            <span className="text-xs text-muted-foreground">
              Required: {threshold}
            </span>
          </div>

          {/* Shares List */}
          {collectedShares.length > 0 && (
            <div className="space-y-2">
              {collectedShares.map((share, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-3 p-3 bg-muted/50 rounded-xl border border-border"
                >
                  <code className="text-xs font-mono truncate flex-1 text-foreground">
                    {share.slice(0, 40)}...
                  </code>
                  <button
                    onClick={() => handleRemoveShare(i)}
                    className="p-1.5 rounded-lg hover:bg-destructive/20 text-muted-foreground hover:text-destructive transition"
                    type="button"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Add Share Button */}
          <Button
            onClick={() => setShowShareModal(true)}
            variant="outline"
            className="w-full"
          >
            <Download className="w-4 h-4" />
            Add Share
          </Button>

          {/* Error Message */}
          {error && (
            <div className="flex items-start gap-2 text-sm text-destructive p-3 bg-destructive/10 rounded-xl border border-destructive/20">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Recover Button */}
          <Button
            onClick={handleRecover}
            disabled={collectedShares.length < threshold}
            className="w-full"
          >
            <Key className="w-5 h-5" />
            Recover Access
          </Button>
        </div>
      )}

      {step === "done" && (
        <div className="text-center py-8 space-y-4">
          <div className="w-16 h-16 rounded-full bg-primary/20 flex items-center justify-center mx-auto">
            <Check className="w-8 h-8 text-primary" />
          </div>
          <h3 className="text-lg font-semibold text-foreground">
            Access Recovered!
          </h3>
          <div className="p-4 bg-muted/50 rounded-xl border border-border">
            <div className="text-xs text-muted-foreground mb-1">Your new secret key:</div>
            <code className="text-sm font-mono text-primary break-all">
              {recoveredKey}
            </code>
          </div>
          <p className="text-sm text-muted-foreground">
            Save this key in a secure place!
          </p>
        </div>
      )}

      {/* Share Input Modal */}
      <ShareInputModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        onAddShare={handleAddShare}
      />
    </div>
  );
}

// ── Share Input Modal ─────────────────────────────────────────────────────────

function ShareInputModal({ isOpen, onClose, onAddShare }: ShareInputModalProps) {
  const [shareInput, setShareInput] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = () => {
    if (!shareInput.trim()) {
      setError("Please enter a share");
      return;
    }

    try {
      const share = shareFromBase64(shareInput.trim());
      onAddShare(shareInput.trim());
      setShareInput("");
      setError("");
      onClose();
    } catch {
      setError("Invalid share format. Please check and try again.");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-md mx-4 bg-card border border-border rounded-2xl shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Download className="w-4 h-4 text-primary" />
            Add Share
          </h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground"
            type="button"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-3">
          <p className="text-xs text-muted-foreground">
            Paste the share (base64) that you received from your trusted contact.
          </p>

          <div>
            <label className="block text-xs font-medium text-foreground mb-1.5">
              Share (base64)
            </label>
            <textarea
              value={shareInput}
              onChange={(e) => { setShareInput(e.target.value); setError(""); }}
              onKeyDown={handleKeyDown}
              placeholder="Paste share here..."
              rows={4}
              className={cn(
                "w-full rounded-xl border bg-background px-3 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 transition resize-none font-mono",
                error
                  ? "border-destructive focus:ring-destructive/20"
                  : "border-input focus:ring-primary/20 focus:border-primary"
              )}
              autoFocus
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 text-sm text-destructive">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border flex gap-3">
          <Button
            onClick={onClose}
            variant="outline"
            className="flex-1"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!shareInput.trim()}
            className="flex-1"
          >
            <Check className="w-4 h-4" />
            Add Share
          </Button>
        </div>
      </div>
    </div>
  );
}
