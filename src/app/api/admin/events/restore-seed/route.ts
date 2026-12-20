import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { eventPath } from "@/lib/regions";
import { readEvents, restoreEventsFromSeed } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const slugs = Array.isArray(body.slugs)
    ? body.slugs.map((value: unknown) => String(value).trim()).filter(Boolean)
    : undefined;

  try {
    const result = await restoreEventsFromSeed(slugs);
    const { events } = await readEvents({ fresh: true });

    for (const slug of result.restored) {
      const event = events.find((entry) => entry.slug === slug);
      if (event) {
        const base = eventPath(event);
        revalidatePath(base);
        revalidatePath(`${base}/hlasovanie`);
      }
      revalidatePath(`/kvizy/prievidza/${slug}`);
      revalidatePath(`/kvizy/prievidza/${slug}/hlasovanie`);
    }

    revalidatePath("/kvizy");
    revalidatePath("/admin/udalosti");

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("restore-seed failed:", error);
    return NextResponse.json({ error: "Nepodarilo sa obnoviť udalosti." }, { status: 500 });
  }
}
