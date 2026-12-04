import type { Metadata } from "next";
import RollPicker from "@/components/RollPicker";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Losovač",
  description:
    "Náhodný výber možnosti pre kvízovú noc. Vyplň možnosti a vylosuj jednu — bez reklám, bez prihlásenia.",
  path: "/roll",
});

export default function RollPage() {
  return (
    <div className="min-h-screen bg-brand-bg pt-16">
      <section className="bg-brand-warm border-b border-brand-border">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <span className="text-brand-orange-readable text-sm font-semibold uppercase tracking-wider">
            Pub kvíz · nástroj
          </span>
          <h1 className="font-display text-6xl sm:text-7xl text-brand-text tracking-wide mt-3">
            LOSOVAČ
          </h1>
          <p className="text-brand-muted text-lg mt-3 max-w-xl">
            Napíš možnosti (napr. svetadiely), stlač Vylosovať — jedna sa vyberie náhodne pre tím.
          </p>
        </div>
      </section>

      <section className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <RollPicker />
        <p className="mt-10 text-xs text-brand-muted-light leading-relaxed">
          Beží len v prehliadači. Bez prihlásenia, bez reklám. Zoznam možností sa nikam neodosiela.
        </p>
      </section>
    </div>
  );
}
