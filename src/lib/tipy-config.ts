/** tipy.mudrc.sk — celebrity tipovačka (gin bottle prize). */

function hostnameOnly(host: string | null | undefined): string {
  return String(host ?? "")
    .split(":")[0]
    .trim()
    .toLowerCase();
}

function isLocalHostname(host: string): boolean {
  return (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "tipy.localhost" ||
    host === "tipy.127.0.0.1" ||
    host.endsWith(".localhost")
  );
}

export function isTipyHostname(host: string | null | undefined): boolean {
  const h = hostnameOnly(host);
  if (!h) return false;
  if (h === "tipy.mudrc.sk") return true;
  if (h === "tipy.localhost" || h === "tipy.127.0.0.1") return true;
  if (process.env.TIPY_FORCE_HOST === "1") return true;
  return false;
}

/** On tipy.mudrc.sk URLs are root-relative; on main site use /tipy prefix. */
export function getTipyBasePath(host?: string | null): "" | "/tipy" {
  return isTipyHostname(host) ? "" : "/tipy";
}

export function tipyHref(basePath: "" | "/tipy", path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (!basePath) {
    if (clean === "/tipy") return "/";
    return clean.replace(/^\/tipy(?=\/|$)/, "") || "/";
  }
  if (clean === "/" || clean === "") return basePath || "/";
  if (clean.startsWith("/tipy")) return clean;
  return `${basePath}${clean}`;
}

function requestProtocol(proto?: string | null): "http" | "https" {
  const p = String(proto ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (p === "http" || p === "https") return p;
  if (process.env.VERCEL || process.env.NODE_ENV === "production") return "https";
  return "http";
}

function envPublicOrigin(): string | null {
  const site = process.env.NEXT_PUBLIC_TIPY_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!site) return null;
  try {
    return new URL(site).origin;
  } catch {
    return null;
  }
}

export function tipyPublicOrigin(host?: string | null, proto?: string | null): string {
  const rawHost = String(host ?? "")
    .split(",")[0]
    .trim();
  const h = hostnameOnly(rawHost);
  const protocol = requestProtocol(proto);
  const isProd = !!(process.env.VERCEL || process.env.NODE_ENV === "production");

  if (h && !(isLocalHostname(h) && isProd)) {
    return `${protocol}://${rawHost}`;
  }

  const fromEnv = envPublicOrigin();
  if (fromEnv) {
    try {
      const url = new URL(fromEnv);
      if (!(isLocalHostname(url.hostname) && isProd)) {
        return url.origin;
      }
    } catch {
      /* fall through */
    }
  }

  if (isProd || isTipyHostname(host)) {
    return "https://tipy.mudrc.sk";
  }

  return "http://localhost:3000";
}

export function tipyGoogleConfigured(): boolean {
  return !!(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function tipyAllowDevLogin(): boolean {
  if (process.env.TIPY_ALLOW_DEV_LOGIN === "1") return true;
  if (process.env.TIPY_ALLOW_DEV_LOGIN === "0") return false;
  return process.env.NODE_ENV !== "production" && !tipyGoogleConfigured();
}

export const TIPY_PICK_COUNT = 3;
export const TIPY_SESSION_COOKIE = "tipy_session";
export const TIPY_OAUTH_STATE_COOKIE = "tipy_oauth_state";
