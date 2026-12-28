import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-session";
import { triggerFinanceSyncWebhook } from "@/lib/finance-webhook";
import { registrationOnTerm } from "@/lib/future-quizzes";
import {
  isPayRegistrationId,
  mergeRegistrationsWithPayBookings,
  payTeamIdFromRegistrationId,
} from "@/lib/pay-admin";
import {
  cancelPayTeamById,
  cancelPayTeamsByIds,
  readPayTeams,
  scrubStrayMockPayTeamsOffRealEvents,
} from "@/lib/pay-storage";
import { dedupeRegistrationsPreferNewest, registrationMatchesEvent } from "@/lib/registration-utils";
import {
  deleteRegistrationById,
  deleteRegistrationsByIds,
  deleteRegistrationsForEvent,
  readEvents,
  readRegistrations,
  updateRegistrationById,
  upsertRegistration,
} from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" } as const;

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: "Neautorizované" }, { status: 401 });
  }

  // Drop mock/staging pay teams that landed on real venues (e.g. Alipub).
  await scrubStrayMockPayTeamsOffRealEvents().catch((error) => {
    console.error("scrubStrayMockPayTeamsOffRealEvents failed:", error);
  });

  // Read-only: never rewrite the registrations blob on GET.
  // A previous destructive dedupe-on-load raced with public signup and dropped
  // teams after the admin notification email had already been sent.
  const [{ registrations: rawRegistrations }, payTeams] = await Promise.all([
    readRegistrations(),
    readPayTeams(),
  ]);
  const registrations = dedupeRegistrationsPreferNewest(rawRegistrations).kept;
  const slug = req.nextUrl.searchParams.get("slug");
  const venue = req.nextUrl.searchParams.get("venue");
  const quizDate = req.nextUrl.searchParams.get("quizDate") ?? req.nextUrl.searchParams.get("date");
  if (slug || venue) {
    return NextResponse.json(
      {
        registrations: mergeRegistrationsWithPayBookings(registrations, payTeams, {
          slug: slug ?? "",
          venue: venue ?? "",
          quizDate: quizDate ?? "",
        }),
      },
      { headers: NO_STORE }
    );
  }
  return NextResponse.json(
    { registrations: mergeRegistrationsWithPayBookings(registrations, payTeams) },
    { headers: NO_STORE }
  );
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const eventSlug = typeof body.eventSlug === "string" ? body.eventSlug.trim() : "";
  const venue = typeof body.venue === "string" ? body.venue.trim() : "";
  const teamName = typeof body.teamName === "string" ? body.teamName.trim() : "";
  const phoneRaw = typeof body.phone === "string" ? body.phone.trim() : "";
  const quizDate = typeof body.quizDate === "string" ? body.quizDate.trim() : "";
  const eventDate = typeof body.eventDate === "string" ? body.eventDate.trim() : "";
  const playersRaw = body.players;

  if (!venue || !teamName) {
    return NextResponse.json({ error: "Vyplň názov tímu a podnik." }, { status: 400 });
  }

  const players =
    typeof playersRaw === "number" ? playersRaw : parseInt(String(playersRaw ?? ""), 10);
  if (!Number.isFinite(players) || players < 1 || players > 99) {
    return NextResponse.json({ error: "Počet hráčov musí byť medzi 1 a 99." }, { status: 400 });
  }

  const termDate = quizDate || eventDate;
  const reg = {
    id: randomUUID(),
    eventSlug,
    venue,
    teamName,
    players: String(players),
    phone: phoneRaw || "—",
    createdAt: new Date().toLocaleString("sk-SK", { timeZone: "Europe/Bratislava" }),
    ...(termDate ? { quizDate: termDate } : {}),
  };

  try {
    // Same team + venue + term overwrites (no duplicate rows).
    const upserted = await upsertRegistration(reg, {
      nearestDate: eventDate || termDate || undefined,
    });
    triggerFinanceSyncWebhook("registration.create", { eventSlug: upserted.registration.eventSlug });
    return NextResponse.json({
      ok: true,
      registration: upserted.registration,
      replaced: upserted.replaced,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chyba pri ukladaní registrácie";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const hasPlayers = body.players !== undefined && body.players !== null && body.players !== "";
  const hasQuizDate = typeof body.quizDate === "string";

  if (!id) {
    return NextResponse.json({ error: "Chýba id registrácie" }, { status: 400 });
  }
  if (isPayRegistrationId(id)) {
    return NextResponse.json(
      { error: "Predplatné rezervácie upravuj cez pay dashboard tímu." },
      { status: 400 }
    );
  }
  if (!hasPlayers && !hasQuizDate) {
    return NextResponse.json({ error: "Chýba úprava registrácie" }, { status: 400 });
  }

  const patch: { players?: string; quizDate?: string } = {};
  if (hasPlayers) {
    const players = typeof body.players === "number" ? body.players : parseInt(String(body.players ?? ""), 10);
    if (!Number.isFinite(players) || players < 1 || players > 99) {
      return NextResponse.json({ error: "Počet hráčov musí byť medzi 1 a 99" }, { status: 400 });
    }
    patch.players = String(players);
  }

  if (hasQuizDate) {
    const quizDate = body.quizDate.trim();
    const eventDate = typeof body.eventDate === "string" ? body.eventDate.trim() : "";
    if (!quizDate) {
      return NextResponse.json({ error: "Chýba termín" }, { status: 400 });
    }
    const { registrations } = await readRegistrations();
    const current = registrations.find((reg) => reg.id === id);
    if (!current) {
      return NextResponse.json({ error: "Registrácia neexistuje" }, { status: 404 });
    }
    const nearest = eventDate || quizDate;
    const teamKey = current.teamName.trim().toLowerCase();
    const venueKey = (current.venue ?? "").trim().toLowerCase();
    const duplicate = registrations.some((reg) => {
      if (reg.id === id) return false;
      if (reg.teamName.trim().toLowerCase() !== teamKey) return false;
      if ((reg.venue ?? "").trim().toLowerCase() !== venueKey) return false;
      if (current.eventSlug && reg.eventSlug && reg.eventSlug !== current.eventSlug) return false;
      return registrationOnTerm(reg, quizDate, nearest);
    });
    if (duplicate) {
      return NextResponse.json(
        { error: "Tím s týmto názvom je už na tomto termíne registrovaný." },
        { status: 409 }
      );
    }
    patch.quizDate = quizDate;
  }

  try {
    const updated = await updateRegistrationById(id, patch);
    if (!updated) {
      return NextResponse.json({ error: "Registrácia neexistuje" }, { status: 404 });
    }
    triggerFinanceSyncWebhook("registration.update", { eventSlug: updated.eventSlug });
    return NextResponse.json({ ok: true, registration: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chyba pri ukladaní registrácie";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

type DeletePayload = {
  ids: string[];
  slug: string;
  venue: string;
  quizDate: string;
  eventDate: string;
};

async function parseDeleteRequest(req: NextRequest): Promise<DeletePayload> {
  const fromQueryIds = (req.nextUrl.searchParams.get("ids") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const contentType = req.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json")
    ? ((await req.json().catch(() => null)) as {
        ids?: unknown;
        slug?: unknown;
        venue?: unknown;
        quizDate?: unknown;
        eventDate?: unknown;
      } | null)
    : null;
  const fromBodyIds = Array.isArray(body?.ids)
    ? body.ids.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    : [];
  const read = (queryKey: string, bodyValue: unknown) => {
    if (typeof bodyValue === "string" && bodyValue.trim()) return bodyValue.trim();
    return (req.nextUrl.searchParams.get(queryKey) ?? "").trim();
  };
  return {
    ids: Array.from(new Set([...fromQueryIds, ...fromBodyIds])),
    slug: read("slug", body?.slug),
    venue: read("venue", body?.venue),
    quizDate:
      read("quizDate", body?.quizDate) ||
      (req.nextUrl.searchParams.get("date") ?? "").trim(),
    eventDate: read("eventDate", body?.eventDate),
  };
}

async function deleteRegistrationsForTerm(options: {
  slug: string;
  venue: string;
  quizDate: string;
  eventDate: string;
}): Promise<number> {
  const { slug, venue, quizDate } = options;
  let nearestDate = options.eventDate;
  if (!nearestDate && slug) {
    const { events } = await readEvents();
    nearestDate = events.find((event) => event.slug === slug)?.date ?? "";
  }
  nearestDate = nearestDate || quizDate;

  const [{ registrations }, payTeams] = await Promise.all([readRegistrations(), readPayTeams()]);
  const classicIds = registrations
    .filter((reg) => registrationMatchesEvent(reg, slug, venue) && registrationOnTerm(reg, quizDate, nearestDate))
    .map((reg) => reg.id);
  const payTeamIds = payTeams
    .filter(
      (team) =>
        team.status !== "cancelled" &&
        ((slug && team.eventSlug === slug) ||
          (!slug && venue && team.venue.trim().toLowerCase() === venue.trim().toLowerCase())) &&
        registrationOnTerm({ quizDate: team.quizDate }, quizDate, nearestDate)
    )
    .map((team) => team.id);

  const [removedClassic, removedPay] = await Promise.all([
    classicIds.length > 0 ? deleteRegistrationsByIds(classicIds) : Promise.resolve(0),
    payTeamIds.length > 0 ? cancelPayTeamsByIds(payTeamIds) : Promise.resolve(0),
  ]);
  return removedClassic + removedPay;
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  const payload = id ? null : await parseDeleteRequest(req);
  const slug = payload?.slug || req.nextUrl.searchParams.get("slug");
  const venue = payload?.venue || req.nextUrl.searchParams.get("venue");
  const quizDate = payload?.quizDate ?? "";
  const ids = payload?.ids ?? [];

  try {
    if (id) {
      const payTeamId = payTeamIdFromRegistrationId(id);
      if (payTeamId) {
        const cancelled = await cancelPayTeamById(payTeamId);
        if (!cancelled) return NextResponse.json({ error: "Predplatná rezervácia neexistuje" }, { status: 404 });
        triggerFinanceSyncWebhook("registration.cancel", { eventSlug: cancelled.eventSlug });
        return NextResponse.json({ ok: true, removed: 1, id, source: "pay" });
      }
      const ok = await deleteRegistrationById(id);
      if (!ok) return NextResponse.json({ error: "Registrácia neexistuje" }, { status: 404 });
      triggerFinanceSyncWebhook("registration.delete");
      return NextResponse.json({ ok: true, removed: 1, id });
    }

    if (ids.length > 0) {
      const classicIds = ids.filter((value) => !isPayRegistrationId(value));
      const payTeamIds = ids
        .map((value) => payTeamIdFromRegistrationId(value))
        .filter((value): value is string => Boolean(value));
      const [removedClassic, removedPay] = await Promise.all([
        classicIds.length > 0 ? deleteRegistrationsByIds(classicIds) : Promise.resolve(0),
        payTeamIds.length > 0 ? cancelPayTeamsByIds(payTeamIds) : Promise.resolve(0),
      ]);
      const removed = removedClassic + removedPay;
      if (removed > 0) {
        triggerFinanceSyncWebhook("registration.delete");
      }
      return NextResponse.json({
        ok: true,
        removed,
        ids: [...classicIds, ...payTeamIds.map((teamId) => `pay:${teamId}`)],
      });
    }

    if ((slug || venue) && quizDate) {
      const removed = await deleteRegistrationsForTerm({
        slug: slug ?? "",
        venue: venue ?? "",
        quizDate,
        eventDate: payload?.eventDate ?? "",
      });
      if (removed > 0) {
        triggerFinanceSyncWebhook("registration.delete", { eventSlug: slug ?? undefined });
      }
      return NextResponse.json({ ok: true, removed, quizDate });
    }

    if (slug || venue) {
      const removed = await deleteRegistrationsForEvent(slug ?? "", venue ?? undefined);
      if (removed > 0) {
        triggerFinanceSyncWebhook("registration.delete", { eventSlug: slug ?? undefined });
      }
      return NextResponse.json({ ok: true, removed });
    }

    return NextResponse.json({ error: "Chýba parameter id, ids, slug, venue alebo quizDate" }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chyba pri mazaní registrácie";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
