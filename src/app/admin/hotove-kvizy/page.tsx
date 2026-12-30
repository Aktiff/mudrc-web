import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, Recycle, ShieldCheck } from "lucide-react";
import HotoveKvizyList from "@/components/HotoveKvizyList";
import { getServerAdminContext } from "@/lib/admin-session-server";
import { readModeratorQuizGrants } from "@/lib/moderator-grants";

export const dynamic = "force-dynamic";

export default async function HotoveKvizyPage() {
  const { session } = await getServerAdminContext();
  if (!session) redirect("/admin/login");
  const isModerator = session.role === "moderator";

  const moderatorsByQuizId: Record<string, string[]> = {};
  if (!isModerator) {
    const quizGrants = await readModeratorQuizGrants().catch(() => []);
    for (const grant of quizGrants) {
      const list = moderatorsByQuizId[grant.quizId] ?? [];
      if (!list.includes(grant.username)) list.push(grant.username);
      moderatorsByQuizId[grant.quizId] = list;
    }
  }

  return (
    <div className="w-full">
      <div className="mb-8 xl:mb-10 flex flex-col xl:flex-row xl:items-start xl:justify-between gap-5 xl:gap-6">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">Kvízy</h1>
          <p className="text-brand-muted text-sm max-w-3xl leading-relaxed">
            {isModerator
              ? "Kvízy, ktoré máš pridelené. Môžeš ich prehrať na projektore, pozrieť správne odpovede alebo stiahnuť offline prezentáciu."
              : "Knižnica kvízov. Otvor kvíz, uprav otázky alebo ho prehraj na projektore."}
          </p>
        </div>
        {!isModerator && (
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 xl:shrink-0 xl:mt-1">
            <Link
              href="/admin/moderatori"
              className="btn-outline text-sm py-2.5 px-5 inline-flex items-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              Moderátori
            </Link>
            <Link
              href="/admin/hotove-kvizy/specialna-banka"
              className="inline-flex items-center gap-2 rounded-full border border-emerald-600/60 text-emerald-700 dark:text-emerald-300 font-semibold hover:bg-emerald-600/10 text-sm py-2.5 px-5"
            >
              <Recycle className="w-4 h-4" />
              Špeciálna banka
            </Link>
            <Link
              href="/admin/hotove-kvizy/banka"
              className="btn-primary text-sm py-2.5 px-5 inline-flex items-center gap-2"
            >
              <BookOpen className="w-4 h-4" />
              Banka otázok
            </Link>
          </div>
        )}
      </div>
      <HotoveKvizyList
        role={session.role}
        username={session.username}
        moderatorsByQuizId={moderatorsByQuizId}
      />
    </div>
  );
}
