import katexJs from "katex/dist/katex.min.js?offline-raw";
import katexCss from "katex/dist/katex.min.css?offline-raw";
import fontAmsRegular from "katex/dist/fonts/KaTeX_AMS-Regular.woff2?offline-font";
import fontCaligraphicBold from "katex/dist/fonts/KaTeX_Caligraphic-Bold.woff2?offline-font";
import fontCaligraphicRegular from "katex/dist/fonts/KaTeX_Caligraphic-Regular.woff2?offline-font";
import fontFrakturBold from "katex/dist/fonts/KaTeX_Fraktur-Bold.woff2?offline-font";
import fontFrakturRegular from "katex/dist/fonts/KaTeX_Fraktur-Regular.woff2?offline-font";
import fontMainBoldItalic from "katex/dist/fonts/KaTeX_Main-BoldItalic.woff2?offline-font";
import fontMainBold from "katex/dist/fonts/KaTeX_Main-Bold.woff2?offline-font";
import fontMainItalic from "katex/dist/fonts/KaTeX_Main-Italic.woff2?offline-font";
import fontMainRegular from "katex/dist/fonts/KaTeX_Main-Regular.woff2?offline-font";
import fontMathBoldItalic from "katex/dist/fonts/KaTeX_Math-BoldItalic.woff2?offline-font";
import fontMathItalic from "katex/dist/fonts/KaTeX_Math-Italic.woff2?offline-font";
import fontSansSerifBold from "katex/dist/fonts/KaTeX_SansSerif-Bold.woff2?offline-font";
import fontSansSerifItalic from "katex/dist/fonts/KaTeX_SansSerif-Italic.woff2?offline-font";
import fontSansSerifRegular from "katex/dist/fonts/KaTeX_SansSerif-Regular.woff2?offline-font";
import fontScriptRegular from "katex/dist/fonts/KaTeX_Script-Regular.woff2?offline-font";
import fontSize1Regular from "katex/dist/fonts/KaTeX_Size1-Regular.woff2?offline-font";
import fontSize2Regular from "katex/dist/fonts/KaTeX_Size2-Regular.woff2?offline-font";
import fontSize3Regular from "katex/dist/fonts/KaTeX_Size3-Regular.woff2?offline-font";
import fontSize4Regular from "katex/dist/fonts/KaTeX_Size4-Regular.woff2?offline-font";
import fontTypewriterRegular from "katex/dist/fonts/KaTeX_Typewriter-Regular.woff2?offline-font";
import { inlineKatexWoff2 } from "@/lib/offline-presentation/inline-katex-css";

/**
 * KaTeX for the offline ZIP.
 *
 * Do not read these files from `process.cwd()/node_modules/katex` at request time.
 * The offline API route's deploy trace does not include that folder, so the read
 * failed in production, the ZIP shipped without KaTeX, and `$...$` stayed literal.
 * Webpack inlines the browser build into this server module instead.
 */
const FONT_DATA_URLS: Record<string, string> = {
  "KaTeX_AMS-Regular.woff2": fontAmsRegular,
  "KaTeX_Caligraphic-Bold.woff2": fontCaligraphicBold,
  "KaTeX_Caligraphic-Regular.woff2": fontCaligraphicRegular,
  "KaTeX_Fraktur-Bold.woff2": fontFrakturBold,
  "KaTeX_Fraktur-Regular.woff2": fontFrakturRegular,
  "KaTeX_Main-BoldItalic.woff2": fontMainBoldItalic,
  "KaTeX_Main-Bold.woff2": fontMainBold,
  "KaTeX_Main-Italic.woff2": fontMainItalic,
  "KaTeX_Main-Regular.woff2": fontMainRegular,
  "KaTeX_Math-BoldItalic.woff2": fontMathBoldItalic,
  "KaTeX_Math-Italic.woff2": fontMathItalic,
  "KaTeX_SansSerif-Bold.woff2": fontSansSerifBold,
  "KaTeX_SansSerif-Italic.woff2": fontSansSerifItalic,
  "KaTeX_SansSerif-Regular.woff2": fontSansSerifRegular,
  "KaTeX_Script-Regular.woff2": fontScriptRegular,
  "KaTeX_Size1-Regular.woff2": fontSize1Regular,
  "KaTeX_Size2-Regular.woff2": fontSize2Regular,
  "KaTeX_Size3-Regular.woff2": fontSize3Regular,
  "KaTeX_Size4-Regular.woff2": fontSize4Regular,
  "KaTeX_Typewriter-Regular.woff2": fontTypewriterRegular,
};

function asInlinedText(value: unknown, label: string): string {
  if (typeof value === "string" && value.length > 0) return value;
  if (value && typeof value === "object" && "default" in value) {
    const inner = (value as { default: unknown }).default;
    if (typeof inner === "string" && inner.length > 0) return inner;
  }
  throw new Error(`KaTeX pre offline balík sa nepodarilo vložiť (${label}).`);
}

export function loadKatexOfflineAssets(): { css: string; js: string } {
  const js = asInlinedText(katexJs, "katex.min.js");
  const css = asInlinedText(katexCss, "katex.min.css");
  if (!js.includes("renderToString")) {
    throw new Error("KaTeX pre offline balík sa nepodarilo vložiť (katex.min.js).");
  }
  const fonts: Record<string, string> = {};
  for (const [name, value] of Object.entries(FONT_DATA_URLS)) {
    fonts[name] = asInlinedText(value, name);
  }
  return { js, css: inlineKatexWoff2(css, fonts) };
}
