import { useEffect, useRef, useCallback, useState } from "react";
import { toast } from "sonner";

// ── Browser Notification Permission ─────────────────────────────────────────

export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission !== "denied") {
    const perm = await Notification.requestPermission();
    return perm === "granted";
  }
  return false;
}

// ── Service Worker & Push (for background notifications) ────────────────────

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    return reg;
  } catch {
    return null;
  }
}

export async function subscribeToPush(): Promise<PushSubscription | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ""
      ),
    });
    return sub;
  } catch {
    return null;
  }
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const base64Encoded = base64.replace(/-/g, "+").replace(/_/g, "/") + padding;
  const source = atob(base64Encoded);
  return Uint8Array.from(source, (c) => c.charCodeAt(0));
}

// ── Browser Notification ────────────────────────────────────────────────────

export function showBrowserNotification(title: string, body: string, tag?: string) {
  if (typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;
  new Notification(title, {
    body,
    icon: "/icon.svg",
    badge: "/icon.svg",
    tag: tag || "jimmix-message",
  });
}

// ── In-App Notification (Sonner Toast) ──────────────────────────────────────

export function showInAppNotification(
  title: string,
  body: string,
  onClick?: () => void
) {
  toast(title, {
    description: body,
    duration: 4000,
    ...(onClick ? { action: { label: "Open", onClick } } : {}),
  });
}

// ── Specific Event Toasts ───────────────────────────────────────────────────

export function toastContactOnline(alias: string, onClick?: () => void) {
  toast.success(`${alias} is now online`, {
    description: "Contact came online",
    duration: 3000,
    ...(onClick ? { action: { label: "Open", onClick } } : {}),
  });
}

export function toastMessageSent() {
  toast.success("✓ Message delivered", {
    duration: 2000,
  });
}

export function toastFileTransferComplete(direction: "sent" | "received", fileName?: string) {
  toast.success(direction === "sent" ? "File sent" : "File received", {
    description: fileName || "File transfer complete",
    duration: 3000,
  });
}

export function toastVoiceMessageSent() {
  toast.success("Voice message delivered", {
    duration: 2000,
  });
}

export function toastContactRequestAccepted(alias: string, onClick?: () => void) {
  toast.success(`You're now friends with ${alias}`, {
    description: "Contact request accepted",
    duration: 4000,
    ...(onClick ? { action: { label: "Open", onClick } } : {}),
  });
}

export function toastGroupCreated(name: string) {
  toast.success(`Group ${name} created`, {
    description: "Group created",
    duration: 3000,
  });
}

export function toastMessageFailed() {
  toast.error("Message failed to send", {
    description: "Tap the ⚠️ icon to retry",
    duration: 4000,
  });
}

export function showMessageNotification(
  senderName: string,
  messagePreview: string,
  onClick?: () => void
) {
  // In-app toast
  showInAppNotification(senderName, messagePreview, onClick);

  // Browser notification (if permission granted)
  showBrowserNotification(senderName, messagePreview);

  // Sound
  playNotificationSound();

  // Vibration (mobile)
  vibrate();
}

// ── Sound (Web Audio API Beep) ──────────────────────────────────────────────

let _audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!_audioCtx) {
    try {
      _audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    } catch {
      return null;
    }
  }
  if (_audioCtx.state === "suspended") {
    _audioCtx.resume();
  }
  return _audioCtx;
}

export function playNotificationSound() {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, ctx.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.15);

    gainNode.gain.setValueAtTime(0.3, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);

    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + 0.3);
  } catch {
    // Silently fail if audio is blocked (e.g., autoplay policy)
  }
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  const stored = localStorage.getItem("jimmix:notificationSound");
  return stored === null ? true : stored === "true";
}

export function setSoundEnabled(enabled: boolean) {
  if (typeof window === "undefined") return;
  localStorage.setItem("jimmix:notificationSound", String(enabled));
}

// ── Vibration (Mobile) ──────────────────────────────────────────────────────

export function vibrate(pattern: number | number[] = 200) {
  if (typeof navigator === "undefined") return;
  if (!("vibrate" in navigator)) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Silently fail
  }
}

// ── Notification Preferences ────────────────────────────────────────────────

export interface NotificationPrefs {
  soundEnabled: boolean;
  badgeEnabled: boolean;
  messagePreview: boolean;
  browserPermission: "granted" | "denied" | "default";
}

export function getNotificationPrefs(): NotificationPrefs {
  if (typeof window === "undefined") {
    return { soundEnabled: true, badgeEnabled: true, messagePreview: true, browserPermission: "default" };
  }
  return {
    soundEnabled: localStorage.getItem("jimmix:notificationSound") !== "false",
    badgeEnabled: localStorage.getItem("jimmix:notificationBadge") !== "false",
    messagePreview: localStorage.getItem("jimmix:messagePreview") !== "false",
    browserPermission: typeof Notification !== "undefined" ? Notification.permission : "default",
  };
}

export function updateNotificationPrefs(prefs: Partial<NotificationPrefs>) {
  if (typeof window === "undefined") return;
  if (prefs.soundEnabled !== undefined) localStorage.setItem("jimmix:notificationSound", String(prefs.soundEnabled));
  if (prefs.badgeEnabled !== undefined) localStorage.setItem("jimmix:notificationBadge", String(prefs.badgeEnabled));
  if (prefs.messagePreview !== undefined) localStorage.setItem("jimmix:messagePreview", String(prefs.messagePreview));
}

// ── React Hook ──────────────────────────────────────────────────────────────

export function useNotificationSettings() {
  const [prefs, setPrefs] = useState<NotificationPrefs>(getNotificationPrefs);

  const update = useCallback((updates: Partial<NotificationPrefs>) => {
    updateNotificationPrefs(updates);
    setPrefs(getNotificationPrefs());
  }, []);

  const requestPermission = useCallback(async () => {
    const granted = await requestNotificationPermission();
    setPrefs(getNotificationPrefs());
    return granted;
  }, []);

  return { prefs, update, requestPermission };
}

// ── Auto-request permission on mount (once) ─────────────────────────────────

export function useAutoRequestPermission() {
  const requested = useRef(false);

  useEffect(() => {
    if (requested.current) return;
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "default" && !requested.current) {
      requested.current = true;
      requestNotificationPermission();
    }
  }, []);
}
