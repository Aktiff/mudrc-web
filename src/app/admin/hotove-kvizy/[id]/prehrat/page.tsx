import Link from "next/link";
import { redirect } from "next/navigation";
import QuizLibraryShowPageClient from "@/components/QuizLibraryShowPageClient";
import { getServerAdminSession } from "@/lib/admin-session-server";
import { moderatorCanAccessQuiz } from "@/lib/moderator-grants";

export const dynamic = "force-dynamic";

type PageProps = { params: { id: string } };

export default async function HotovyKvizPrehratPage({ params }: PageProps) {
  const session = getServerAdminSession();
  if (!session) redirect("/admin/login");

  if (session.role === "moderator") {
    const allowed = await moderatorCanAccessQuiz(session.username, params.id);
    if (!allowed) {
      return (
        <div className="fixed inset-0 z-[9999] bg-[#060606] flex flex-col items-center justify-center gap-4 text-white px-6 text-center">
          <p className="text-lg">Nemáš prístup k tomuto kvízu.</p>
          <p className="text-sm text-white/60 max-w-md">
            Požiadaj majiteľa, aby ti tento kvíz povolil v sekcii Moderátori.
          </p>
          <Link href="/admin/hotove-kvizy" className="text-[#f0c800] underline text-sm">
            Späť na povolené kvízy
          </Link>
        </div>
      );
    }
  }

  return <QuizLibraryShowPageClient quizId={params.id} />;
}
