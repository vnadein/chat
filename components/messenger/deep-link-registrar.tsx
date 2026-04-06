"use client";

import { useEffect } from "react";
import { registerDeepLinkHandlers } from "@/lib/deep-links";
import { logger } from "@/lib/logger";

/**
 * DeepLinkRegistrar — client-only component that registers
 * deep link handlers when the app mounts.
 *
 * Handles:
 *  - jimmix:// protocol links (via postMessage / hash)
 *  - ?peerId=xxx URL parameter
 *  - registerProtocolHandler for web+jimmix://
 */
export function DeepLinkRegistrar() {
  useEffect(() => {
    const cleanup = registerDeepLinkHandlers((payload) => {
      logger.info("deep-links", "[layout] Deep link payload received:", payload);

      // Dispatch a custom event so the messenger can react
      window.dispatchEvent(
        new CustomEvent("jimmix:deep-link", { detail: payload })
      );
    });

    return cleanup;
  }, []);

  return null;
}
