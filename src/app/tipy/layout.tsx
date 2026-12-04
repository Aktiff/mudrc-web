import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tipovačka · local prototype",
  description:
    "Lokálny Next prototyp. Produkcia tipy.mudrc.sk beží na HostCreators (PHP), nie na Verceli.",
  robots: { index: false, follow: false },
};

export default function TipyLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-[100dvh] bg-brand-bg">{children}</div>;
}
