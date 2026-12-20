import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  deletePollTeamVote,
  getPollAdminData,
  resetPollVotes,
  setPollActive,
  setPollOptions,
} from "@/lib/poll-storage";
import { eventPath } from "@/lib/regions";
import { readEvents } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function revalidatePollPages(slug: string) {
  try {
    const { events } = await readEvents({ fresh: true });
    const event = events.find((entry) => entry.slug === slug);
    if (event) {
      const base = eventPath(event);
      revalidatePath(base);
      revalidatePath(`${base}/hlasovanie`);
    }
  } catch (error) {
    console.warn("poll revalidate failed:", error);
  }
}

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug");
  const venue = req.nextUrl.searchParams.get("venue") ?? undefined;
  if (!slug) {
    return NextResponse.json({ error: "Chýba parameter slug." }, { status: 400 });
  }

  try {
    const data = await getPollAdminData(slug, venue);
    const { events } = await readEvents({ fresh: true });
    const event = events.find((entry) => entry.slug === slug);
    const publicPath = event ? eventPath(event) : `/kvizy/prievidza/${slug}`;

    return NextResponse.json({
      ...data,
      publicPath: `${publicPath}/hlasovanie`,
    });
  } catch (error) {
    console.error("admin poll GET failed:", error);
    return NextResponse.json({ error: "Nepodarilo sa načítať anketu." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const slug = String(body?.slug ?? "").trim();
  const venue = String(body?.venue ?? "").trim();
  const active = body?.active;
  const options = body?.options;

  if (!slug) {
    return NextResponse.json({ error: "Chybajú údaje." }, { status: 400 });
  }

  try {
    if (Array.isArray(options)) {
      const normalizedOptions = options.map((value: unknown) => String(value).trim()).filter(Boolean);
      await setPollOptions(slug, venue, normalizedOptions);
    } else if (typeof active === "boolean") {
      await setPollActive(slug, venue, active);
    } else {
      return NextResponse.json({ error: "Chybajú údaje." }, { status: 400 });
    }

    await revalidatePollPages(slug);

    const data = await getPollAdminData(slug, venue);
    const { events } = await readEvents({ fresh: true });
    const event = events.find((entry) => entry.slug === slug);
    const publicPath = event ? `${eventPath(event)}/hlasovanie` : `/kvizy/prievidza/${slug}/hlasovanie`;
    return NextResponse.json({ ok: true, ...data, publicPath });
  } catch (error) {
    console.error("admin poll PATCH failed:", error);
    return NextResponse.json({ error: "Nepodarilo sa upraviť anketu." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug");
  const voteId = req.nextUrl.searchParams.get("voteId");
  const team = req.nextUrl.searchParams.get("team");
  const venue = req.nextUrl.searchParams.get("venue") ?? undefined;

  if (!slug) {
    return NextResponse.json({ error: "Chýba parameter slug." }, { status: 400 });
  }

  try {
    if (voteId) {
      const ok = await deletePollTeamVote(slug, voteId);
      if (!ok) return NextResponse.json({ error: "Hlas tímu neexistuje." }, { status: 404 });
      await revalidatePollPages(slug);
      const data = await getPollAdminData(slug, venue);
      return NextResponse.json({ ok: true, removed: 1, ...data });
    }

    if (team) {
      const current = await getPollAdminData(slug, venue);
      const target = current.votes.find((vote) => vote.teamName === team);
      if (!target) return NextResponse.json({ error: "Hlas tímu neexistuje." }, { status: 404 });
      const ok = await deletePollTeamVote(slug, target.id);
      if (!ok) return NextResponse.json({ error: "Hlas tímu neexistuje." }, { status: 404 });
      await revalidatePollPages(slug);
      const data = await getPollAdminData(slug, venue);
      return NextResponse.json({ ok: true, removed: 1, ...data });
    }

    const removed = await resetPollVotes(slug, venue);
    await revalidatePollPages(slug);
    const data = await getPollAdminData(slug, venue);
    return NextResponse.json({ ok: true, removed, ...data });
  } catch (error) {
    console.error("admin poll DELETE failed:", error);
    return NextResponse.json({ error: "Nepodarilo sa vymazať hlasy." }, { status: 500 });
  }
}
