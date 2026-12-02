import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tipovačka · tipy.mudrc.sk",
  description: "Tipni, ktorá celebrita odíde prvá. Výhra: fľaša ginu.",
  robots: { index: false, follow: false },
};

export default function TipyLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-[100dvh] bg-brand-bg">{children}</div>;
}
