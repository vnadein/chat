"use client";

import { useState, useEffect } from "react";
import { ShieldCheck, AlertTriangle, X, Copy, Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface TOFUPanelProps {
  peerAlias: string;
  publicKeyRaw: string;
  onVerified: () => void;
  onClose: () => void;
}

export function TOFUPanel({ peerAlias, publicKeyRaw, onVerified, onClose }: TOFUPanelProps) {
  const [fingerprint, setFingerprint] = useState("");
  const [copied, setCopied] = useState(false);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    computeFingerprint(publicKeyRaw).then(setFingerprint);
  }, [publicKeyRaw]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(fingerprint);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleVerify = () => {
    setVerified(true);
    setTimeout(onVerified, 500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-sm mx-4 bg-card border border-border rounded-2xl shadow-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            <h3 className="text-base font-semibold text-foreground">Verify Identity</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-muted transition">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <div className="flex items-center gap-2 mb-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
          <p className="text-xs text-amber-600 dark:text-amber-400">
            Verify this fingerprint with {peerAlias} through a separate channel (e.g. phone call).
          </p>
        </div>

        <div className="text-xs text-muted-foreground mb-2">Security number for <strong className="text-foreground">{peerAlias}</strong>:</div>

        <div className="rounded-xl bg-muted border border-border p-3 mb-4">
          <div className="flex items-center justify-between gap-2">
            <div className="font-mono text-sm text-foreground tracking-widest">
              {fingerprint ? formatFingerprint(fingerprint) : "Loading…"}
            </div>
            <button onClick={handleCopy} className="shrink-0 p-1.5 rounded-lg bg-card hover:bg-muted border border-border transition">
              {copied ? <Check className="w-3.5 h-3.5 text-primary" /> : <Copy className="w-3.5 h-3.5 text-muted-foreground" />}
            </button>
          </div>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer select-none mb-4">
          <input
            type="checkbox"
            checked={verified}
            onChange={(e) => setVerified(e.target.checked)}
            className="mt-0.5 rounded accent-primary"
          />
          <span className="text-xs text-muted-foreground leading-relaxed">
            I have verified this security number matches {peerAlias}'s device.
          </span>
        </label>

        <button
          onClick={handleVerify}
          disabled={!verified}
          className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 transition"
        >
          Confirm & Continue
        </button>
      </div>
    </div>
  );
}

async function computeFingerprint(publicKeyBase64: string): Promise<string> {
  try {
    const binary = Uint8Array.from(atob(publicKeyBase64), (c) => c.charCodeAt(0));
    const hashBuffer = await crypto.subtle.digest("SHA-256", binary);
    return Array.from(new Uint8Array(hashBuffer))
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return "unknown";
  }
}

function formatFingerprint(fp: string): string {
  return fp.match(/.{1,4}/g)?.join(" ") ?? fp;
}

export function useTOFU(peerId: string, publicKeyRaw: string) {
  const [needsVerification, setNeedsVerification] = useState(false);
  const [isVerified, setIsVerified] = useState(false);

  useEffect(() => {
    if (!peerId || !publicKeyRaw) return;
    const stored = localStorage.getItem(`jimmix-tofu-${peerId}`);
    if (!stored) {
      setNeedsVerification(true);
    } else {
      computeFingerprint(publicKeyRaw).then((fp) => {
        if (fp !== stored) {
          setNeedsVerification(true);
        } else {
          setIsVerified(true);
        }
      });
    }
  }, [peerId, publicKeyRaw]);

  const markVerified = (fp: string) => {
    localStorage.setItem(`jimmix-tofu-${peerId}`, fp);
    setNeedsVerification(false);
    setIsVerified(true);
  };

  return { needsVerification, isVerified, markVerified };
}
