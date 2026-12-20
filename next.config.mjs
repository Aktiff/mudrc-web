import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const configDir = path.dirname(fileURLToPath(import.meta.url));

function fixUtf16File(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 2) return false;

  let text = null;
  if (buf[0] === 0xff && buf[1] === 0xfe) {
    text = buf.slice(2).toString("utf16le");
  } else if (buf.includes(0) && buf.slice(0, 40).filter((byte, index) => index % 2 === 1 && byte === 0).length >= 8) {
    text = buf.toString("utf16le");
  }

  if (!text) return false;
  fs.writeFileSync(filePath, text, "utf8");
  return true;
}

function walkAndFix(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkAndFix(fullPath);
      continue;
    }
    if (/\.(tsx?|jsx?|mjs|cjs)$/.test(entry.name)) {
      fixUtf16File(fullPath);
    }
  }
}

walkAndFix(path.join(process.cwd(), "src"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config) => {
    // Inline KaTeX's browser build into the offline-package server route.
    // A runtime read of node_modules/katex is omitted from that route's file
    // trace, so production ZIPs used to ship without KaTeX.
    const oneOfRule = config.module.rules.find((rule) => Array.isArray(rule.oneOf));
    if (!oneOfRule) {
      throw new Error("Next webpack config has no oneOf rule; cannot inline KaTeX for offline packs.");
    }
    oneOfRule.oneOf.unshift(
      {
        test: /\.woff2$/,
        resourceQuery: /offline-font/,
        type: "javascript/auto",
        use: [{ loader: path.join(configDir, "scripts/offline-font-loader.cjs") }],
      },
      {
        test: /\.(js|css)$/,
        resourceQuery: /offline-raw/,
        type: "javascript/auto",
        use: [{ loader: path.join(configDir, "scripts/offline-raw-loader.cjs") }],
      }
    );
    return config;
  },
  async headers() {
    const noStore = [
      { key: "Cache-Control", value: "private, no-cache, no-store, max-age=0, must-revalidate" },
    ];
    const publicShortCache = [
      { key: "Cache-Control", value: "public, max-age=0, s-maxage=30, stale-while-revalidate=120" },
    ];
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "pay.mudrc.sk" }],
        headers: noStore,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "pay.localhost" }],
        headers: noStore,
      },
      { source: "/admin/:path*", headers: noStore },
      { source: "/pay/:path*", headers: noStore },
      { source: "/zasadacie/:path*", headers: noStore },
      { source: "/kvizy/:region/:slug/hlasovanie", headers: noStore },
      { source: "/api/admin/:path*", headers: noStore },
      { source: "/api/pay/:path*", headers: noStore },
      { source: "/api/register", headers: noStore },
      { source: "/api/poll", headers: noStore },
      { source: "/api/zasadacie/:path*", headers: noStore },
      { source: "/api/finance/:path*", headers: noStore },
      {
        source: "/((?!admin|api|pay|zasadacie|_next).*)",
        headers: publicShortCache,
      },
    ];
  },
};

export default nextConfig;