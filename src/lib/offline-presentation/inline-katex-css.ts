/**
 * Rewrite KaTeX CSS so woff2 faces are data URLs.
 * The offline page is opened via file:// — relative font files are easy to
 * drop, and a missing face is worse than a larger stylesheet.
 */
export function inlineKatexWoff2(css: string, fonts: Record<string, string>): string {
  let out = css;
  for (const [name, dataUrl] of Object.entries(fonts)) {
    if (!dataUrl.startsWith("data:")) {
      throw new Error(`KaTeX font ${name} is not a data URL.`);
    }
    const embedded = `url("${dataUrl}")`;
    out = out.split(`url(fonts/${name})`).join(embedded);
    out = out.split(`url("fonts/${name}")`).join(embedded);
    out = out.split(`url('fonts/${name}')`).join(embedded);
  }
  // Drop woff/ttf fallbacks we do not ship. They sit after the woff2 url:
  // url(fonts/X.woff2) format("woff2"),url(fonts/X.woff) format("woff"),...
  out = out.replace(/,url\((?:["']?)fonts\/[^)]+\)\s*format\([^)]*\)/g, "");
  if (out.includes("url(fonts/")) {
    throw new Error("KaTeX CSS still points at external font files.");
  }
  return out;
}
