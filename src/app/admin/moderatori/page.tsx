import { redirect } from "next/navigation";
import ModeratorsManager from "@/components/admin/ModeratorsManager";
import { getServerAdminSession } from "@/lib/admin-session-server";

export const dynamic = "force-dynamic";

export default function AdminModeratoriPage() {
  const session = getServerAdminSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "owner") redirect("/admin/udalosti");

  return (
    <div className="w-full min-w-0">
      <div className="mb-8">
        <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">Moderátori</h1>
        <p className="text-brand-muted text-sm max-w-3xl leading-relaxed">
          Nastav každému moderátorovi, ku ktorým podnikom a hotovým kvízom má prístup. Predvolene nemá
          nový moderátor povolený žiadny kvíz, kým mu ho neoznačíš.
        </p>
      </div>
      <ModeratorsManager />
    </div>
  );
}
