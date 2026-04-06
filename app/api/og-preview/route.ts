import { NextRequest, NextResponse } from "next/server";

interface OGData {
  title: string;
  description: string;
  image: string | null;
  favicon: string | null;
  url: string;
  siteName: string;
}

function extractMetaTag(html: string, property: string, attrName: string): string | null {
  // Match meta tags by property or name
  const regex = new RegExp(
    `<meta[^>]+(?:${attrName}|property|name)=["']${property}["'][^>]*content=["']([^"']*)["'][^>]*>|<meta[^>]+content=["']([^"']*)["'][^>]+(?:${attrName}|property|name)=["']${property}["'][^>]*>`,
    "i"
  );
  const match = html.match(regex);
  return match?.[1] || match?.[2] || null;
}

function extractFavicon(html: string, baseUrl: string): string | null {
  // Try to find favicon link
  const linkRegex = /<link[^>]+(?:rel=["'](?:shortcut )?icon["'])[^>]+href=["']([^"']+)["'][^>]*>/i;
  const match = html.match(linkRegex);
  if (match?.[1]) {
    const href = match[1];
    if (href.startsWith("http")) return href;
    if (href.startsWith("//")) return `https:${href}`;
    return new URL(href, baseUrl).href;
  }
  // Fallback to /favicon.ico
  try {
    const url = new URL(baseUrl);
    return `${url.origin}/favicon.ico`;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { url } = body;

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "Missing URL" }, { status: 400 });
    }

    // Validate URL
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
      // Only allow http/https
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        return NextResponse.json({ error: "Invalid protocol" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
    }

    // Fetch the page content
    const response = await fetch(parsedUrl.href, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Jimmix-OG-Bot/1.0; +https://jimmix.app)",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(10000), // 10s timeout
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Failed to fetch: ${response.status}` },
        { status: 502 }
      );
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) {
      return NextResponse.json(
        { error: "Not an HTML page" },
        { status: 400 }
      );
    }

    const html = await response.text();
    // Only parse the head section for efficiency
    const headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
    const headContent = headMatch?.[1] || html;

    // Extract Open Graph and meta tags
    const title =
      extractMetaTag(headContent, "og:title", "property") ||
      extractMetaTag(headContent, "twitter:title", "name") ||
      html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() ||
      "";

    const description =
      extractMetaTag(headContent, "og:description", "property") ||
      extractMetaTag(headContent, "description", "name") ||
      extractMetaTag(headContent, "twitter:description", "name") ||
      "";

    const image =
      extractMetaTag(headContent, "og:image", "property") ||
      extractMetaTag(headContent, "twitter:image", "name") ||
      null;

    // Resolve relative image URLs
    let resolvedImage: string | null = null;
    if (image) {
      if (image.startsWith("http")) {
        resolvedImage = image;
      } else if (image.startsWith("//")) {
        resolvedImage = `https:${image}`;
      } else {
        try {
          resolvedImage = new URL(image, parsedUrl.origin).href;
        } catch {
          resolvedImage = image;
        }
      }
    }

    const siteName =
      extractMetaTag(headContent, "og:site_name", "property") ||
      parsedUrl.hostname.replace("www.", "") ||
      "";

    const favicon = extractFavicon(headContent, parsedUrl.href);

    const ogData: OGData = {
      title: title.slice(0, 200),
      description: description.slice(0, 500),
      image: resolvedImage,
      favicon,
      url: parsedUrl.href,
      siteName: siteName.slice(0, 100),
    };

    return NextResponse.json(ogData);
  } catch (error: any) {
    if (error?.name === "TimeoutError" || error?.message?.includes("timeout")) {
      return NextResponse.json(
        { error: "Request timed out" },
        { status: 504 }
      );
    }
    return NextResponse.json(
      { error: "Failed to fetch page metadata" },
      { status: 500 }
    );
  }
}
