/**
 * Link preview utility — fetches OG metadata via server-side API route.
 * Provides caching to avoid redundant requests.
 */

export interface OGPreviewData {
  title: string;
  description: string;
  image: string | null;
  favicon: string | null;
  url: string;
  siteName: string;
  error?: string;
}

// Simple in-memory cache (per-session)
const cache = new Map<string, Promise<OGPreviewData>>();
const TTL = 30 * 60 * 1000; // 30 min cache
const cacheTimestamps = new Map<string, number>();

/**
 * Extract URLs from text
 */
export function extractUrls(text: string): string[] {
  const urlRegex = /https?:\/\/[^\s<]+/g;
  const matches = text.match(urlRegex);
  if (!matches) return [];
  // Deduplicate and filter out common false positives
  return [...new Set(matches.filter(url => {
    // Remove trailing punctuation that's not part of URL
    const cleaned = url.replace(/[.,;:!?)]+$/, "");
    try {
      new URL(cleaned);
      return true;
    } catch {
      return false;
    }
  }))];
}

/**
 * Fetch OG preview data for a URL
 */
export async function fetchOGPreview(url: string): Promise<OGPreviewData> {
  // Check cache
  const cached = cache.get(url);
  const timestamp = cacheTimestamps.get(url);
  if (cached && timestamp && Date.now() - timestamp < TTL) {
    return cached;
  }

  const promise = (async (): Promise<OGPreviewData> => {
    try {
      const response = await fetch("/api/og-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({}));
        return {
          title: "",
          description: "",
          image: null,
          favicon: null,
          url,
          siteName: "",
          error: errorBody.error || "Failed to fetch preview",
        };
      }

      return await response.json();
    } catch {
      return {
        title: "",
        description: "",
        image: null,
        favicon: null,
        url,
        siteName: "",
        error: "Network error",
      };
    }
  })();

  cache.set(url, promise);
  cacheTimestamps.set(url, Date.now());

  // Cleanup expired entries periodically
  if (cache.size > 100) {
    const cutoff = Date.now() - TTL;
    for (const [key, ts] of cacheTimestamps.entries()) {
      if (ts < cutoff) {
        cache.delete(key);
        cacheTimestamps.delete(key);
      }
    }
  }

  return promise;
}

/**
 * Check if a string contains any URLs
 */
export function hasUrls(text: string): boolean {
  return /https?:\/\/[^\s<]+/.test(text);
}
