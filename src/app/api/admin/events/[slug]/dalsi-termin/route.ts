import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GONE = {
  error:
    "Ďalšie termíny v podniku sú zrušené. Publikuj len aktuálny kvíz; súkromnú poznámku ulož v detaile udalosti.",
} as const;

/** Special/next-quiz terms are retired — use adminNote instead. */
export async function POST() {
  return NextResponse.json(GONE, { status: 410 });
}

export async function PATCH() {
  return NextResponse.json(GONE, { status: 410 });
}

export async function DELETE() {
  return NextResponse.json(GONE, { status: 410 });
}
