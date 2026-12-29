import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, ChevronLeft, Recycle } from "lucide-react";
import SpecialBankManager from "@/components/SpecialBankManager";
import { getServerAdminSession } from "@/lib/admin-session-server";

export const dynamic = "force-dynamic";

export default async function SpecialnaBankaPage() {
  const session = getServerAdminSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "owner") redirect("/admin/hotove-kvizy");

  return (
    <div className="min-w-0 max-w-full space-y-6 pb-6">
      <Link href="/admin/hotove-kvizy" className="inline-flex items-center gap-1 text-sm text-brand-muted hover:text-brand-orange-readable">
        <ChevronLeft className="w-4 h-4" />
        Späť na kvízy
      </Link>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="flex items-start gap-4 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-emerald-600/15 flex items-center justify-center shrink-0">
            <Recycle className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">Špeciálna banka</h1>
            <p className="text-brand-muted text-sm leading-relaxed max-w-3xl">
              Kópie otázok a ukážok zo starých kvízov. Pôvodné kvízy aj bežná banka ostávajú bez zmeny a každú otázku odtiaľto môžeš použiť opakovane.
            </p>
          </div>
        </div>
        <Link href="/admin/hotove-kvizy/banka" className="btn-outline text-sm py-2.5 px-5 self-start shrink-0">
          <BookOpen className="w-4 h-4" />
          Bežná banka
        </Link>
      </div>
      <SpecialBankManager />
    </div>
  );
}
