/**
 * Local Next.js prototype helpers for /tipy.
 * Production tipy.mudrc.sk runs on HostCreators (hosting/tipy.mudrc.sk), DNS A → 193.163.77.169.
 */

function hostnameOnly(host: string | null | undefined): string {
  return String(host ?? "")
    .split(":")[0]
    .trim()
    .toLowerCase();
}

export function isTipyHostname(host: string | null | undefined): boolean {
  const h = hostnameOnly(host);
  if (!h) return false;
  // Production tipy.mudrc.sk is HostCreators PHP — Next rewrite is local-only.
  if (h === "tipy.localhost" || h === "tipy.127.0.0.1") return true;
  if (process.env.TIPY_FORCE_HOST === "1") return true;
  return false;
}

/** On tipy.localhost URLs are root-relative; on main site use /tipy prefix. */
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
  return "http";
}

export function tipyPublicOrigin(host?: string | null, proto?: string | null): string {
  const rawHost = String(host ?? "")
    .split(",")[0]
    .trim();
  const h = hostnameOnly(rawHost);
  const protocol = requestProtocol(proto);
  if (h && (h === "tipy.localhost" || h.endsWith(".localhost") || h === "localhost" || h === "127.0.0.1")) {
    return `${protocol}://${rawHost || "localhost:3000"}`;
  }
  return "http://localhost:3000";
}

export function tipyAllowDevTools(): boolean {
  if (process.env.TIPY_ALLOW_DEV_TOOLS === "1" || process.env.TIPY_ALLOW_DEV_LOGIN === "1") return true;
  if (process.env.TIPY_ALLOW_DEV_TOOLS === "0") return false;
  return process.env.NODE_ENV !== "production";
}

export const TIPY_PICK_COUNT = 3;
export const TIPY_SESSION_COOKIE = "tipy_session";
