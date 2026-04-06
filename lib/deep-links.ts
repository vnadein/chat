/**
 * Deep Link Handler for Jimmix Messenger
 *
 * Supports:
 *  - jimmix://peerId?username=xxx  — open chat with specific peer
 *  - jimmix://qr-data              — handle QR code deep links
 *  - ?peerId=xxx                   — web URL parameter fallback
 */

import { logger } from "./logger";

const DEEP_LINK_SCHEME = "jimmix://";

export interface DeepLinkPayload {
  peerId?: string;
  username?: string;
  qrData?: string;
  raw: string;
}

/**
 * Parse a jimmix:// URI into a structured payload.
 *
 * Supported formats:
 *   jimmix://<peerId>
 *   jimmix://<peerId>?username=<username>
 *   jimmix://qr-data
 *   jimmix://qr-data?peerId=<peerId>&username=<username>
 */
export function parseDeepLink(uri: string): DeepLinkPayload | null {
  try {
    if (!uri.startsWith(DEEP_LINK_SCHEME)) {
      return null;
    }

    const rest = uri.slice(DEEP_LINK_SCHEME.length);
    const [path, queryString] = rest.split("?");
    const params = new URLSearchParams(queryString || "");

    const peerId = params.get("peerId") || path || undefined;
    const username = params.get("username") || undefined;
    const qrData = !peerId && !username ? path : undefined;

    return { peerId, username, qrData, raw: uri };
  } catch (err) {
    logger.error("deep-links", "Failed to parse deep link:", err);
    return null;
  }
}

/**
 * Build a jimmix:// deep link URL for sharing.
 */
export function buildDeepLink(peerId: string, username?: string): string {
  const url = `${DEEP_LINK_SCHEME}${peerId}`;
  if (username) {
    return `${url}?username=${encodeURIComponent(username)}`;
  }
  return url;
}

/**
 * Check if the current browser URL contains a ?peerId= parameter.
 */
export function getPeerIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  return params.get("peerId");
}

/**
 * Register deep link handlers:
 *  - window.addEventListener('message') for jimmix:// protocol (from native app)
 *  - Parse URL search params for web fallback (?peerId=xxx)
 *  - Register protocol handler via navigator.registerProtocolHandler (if supported)
 *
 * Returns a cleanup function.
 */
export function registerDeepLinkHandlers(onLink: (payload: DeepLinkPayload) => void): () => void {
  // 1. Handle custom protocol links dispatched from app (e.g. via intent redirect)
  const handleMessage = (event: MessageEvent) => {
    if (typeof event.data === "string" && event.data.startsWith(DEEP_LINK_SCHEME)) {
      const payload = parseDeepLink(event.data);
      if (payload) {
        logger.info("deep-links", "Deep link received via postMessage:", payload);
        onLink(payload);
      }
    }
  };

  window.addEventListener("message", handleMessage);

  // 2. Check URL search params for ?peerId=xxx
  const urlPeerId = getPeerIdFromUrl();
  if (urlPeerId) {
    const params = new URLSearchParams(window.location.search);
    const username = params.get("username") || undefined;
    logger.info("deep-links", "Peer ID from URL:", urlPeerId);
    onLink({ peerId: urlPeerId, username, raw: window.location.href });

    // Clean the URL to avoid re-triggering on navigation
    const cleanUrl = window.location.pathname + window.location.hash;
    window.history.replaceState({}, "", cleanUrl);
  }

  // 3. Register as protocol handler (for web — lets browser handle jimmix:// links)
  if ("registerProtocolHandler" in navigator) {
    try {
      navigator.registerProtocolHandler(
        "web+jimmix",
        `${window.location.origin}/?peerId=%s`
      );
      logger.info("deep-links", "Protocol handler registered: web+jimmix");
    } catch (err) {
      logger.warn("deep-links", "Failed to register protocol handler", err);
    }
  }

  // 4. Handle hash-based deep links (some browsers redirect deep links to hash)
  const handleHashChange = () => {
    const hash = window.location.hash;
    if (hash.startsWith("#jimmix://")) {
      const uri = hash.slice(1);
      const payload = parseDeepLink(uri);
      if (payload) {
        logger.info("deep-links", "Deep link from hash:", payload);
        onLink(payload);
        window.location.hash = "";
      }
    }
  };

  window.addEventListener("hashchange", handleHashChange);
  handleHashChange(); // Check on init

  return () => {
    window.removeEventListener("message", handleMessage);
    window.removeEventListener("hashchange", handleHashChange);
  };
}
