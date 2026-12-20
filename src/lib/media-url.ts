import { absoluteUrl } from "@/lib/site-url";

function supabaseProxyPath(objectPath: string): string {
  return `/api/media/supabase/${objectPath.split("/").map(encodeURIComponent).join("/")}`;
}

export function supabaseUploadsObjectPath(url: string): string | null {
  const match = url.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/uploads\/([^?#]+)/i);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function isSupabaseUploadsUrl(url: string): boolean {
  return url.includes(".supabase.co/storage/") && url.includes("/uploads/");
}

/**
 * Uložená URL → src pre img/audio/video.
 * Staré odkazy na cudzie úložisko a legacy /uploads/ idú cez /api/media/supabase/… (410, súbor treba nahrať znova).
 */
const COVER_WIDTH_PARAM = "w=1200";

/** Verejné karty a detail podniku: menšia verzia Blob coveru. */
export function coverMediaSrc(storedUrl: string | undefined): string | undefined {
  const resolved = resolveMediaSrc(storedUrl);
  if (!resolved) return undefined;
  if (!resolved.startsWith("/api/media/events/")) return resolved;
  if (/[?&]w=\d+/.test(resolved)) return resolved;
  return `${resolved}${resolved.includes("?") ? "&" : "?"}${COVER_WIDTH_PARAM}`;
}

export function resolveMediaSrc(storedUrl: string | undefined): string | undefined {
  const trimmed = storedUrl?.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith("/api/media/")) return trimmed;

  if (trimmed.startsWith("/uploads/")) {
    const sub = trimmed.replace(/^\/uploads\//, "");
    return supabaseProxyPath(sub);
  }

  if (/^(audio|video|events|images)\/[^/]+/.test(trimmed)) {
    return supabaseProxyPath(trimmed);
  }

  if (isSupabaseUploadsUrl(trimmed)) {
    const objectPath = supabaseUploadsObjectPath(trimmed);
    if (objectPath) return supabaseProxyPath(objectPath);
  }

  return trimmed;
}

/** @deprecated Použi resolveMediaSrc — zachované pre existujúce importy. */
export function mediaUrlForBrowser(storedUrl: string | undefined): string | undefined {
  return resolveMediaSrc(storedUrl);
}

export function playbackMediaSrc(storedUrl: string | undefined): string | undefined {
  return resolveMediaSrc(storedUrl);
}

export function absoluteMediaUrl(storedUrl: string | undefined): string | undefined {
  const browser = coverMediaSrc(storedUrl);
  if (!browser) return undefined;
  if (browser.startsWith("http://") || browser.startsWith("https://")) return browser;
  return absoluteUrl(browser);
}

export function rewriteStoredMediaUrl(url: string | undefined): string | undefined {
  return resolveMediaSrc(url);
}
