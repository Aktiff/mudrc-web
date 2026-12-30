"use client";

import { useRef, useState } from "react";
import { ImageDown, MessageCircle } from "lucide-react";
import { parseSkEventDateTime } from "@/lib/data";
import { toSmsNumber } from "@/lib/sms-number";
import { posterFields, posterFileName, renderPosterPng, type PosterEvent } from "@/lib/venue-poster";
import { formatTeamPhone } from "@/lib/venue-team-contact";

type Props = { event: PosterEvent; disabled?: boolean };

const FAILED = "Plagát sa nepodarilo vytvoriť. Skús to znova.";

function pastDateNote(date: string | undefined): string {
  const day = parseSkEventDateTime(date ?? "");
  if (!day || day.getTime() >= new Date().setHours(0, 0, 0, 0)) return "";
  return `Pozor, termín ${date} na plagáte už prešiel.`;
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Zápis musí začať hneď pri kliknutí (Safari), preto dostane ešte nehotový obrázok. */
async function copyImage(image: Promise<Blob>): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
    return true;
  } catch {
    return false;
  }
}

export default function VenuePosterButton({ event, disabled = false }: Props) {
  const [busy, setBusy] = useState<"download" | "whatsapp" | null>(null);
  const [note, setNote] = useState("");
  const [chatLink, setChatLink] = useState<{ href: string; label: string } | null>(null);
  const readyFile = useRef<{ key: string; file: File } | null>(null);

  async function run(kind: "download" | "whatsapp", action: () => Promise<string[]>) {
    setBusy(kind);
    setNote("");
    setChatLink(null);
    try {
      const messages = await action();
      setNote([...messages, pastDateNote(event.date)].filter(Boolean).join(" "));
    } catch (error) {
      console.error("poster:", error);
      setNote(FAILED);
    } finally {
      setBusy(null);
    }
  }

  async function download(): Promise<string[]> {
    downloadBlob(await renderPosterPng(event), posterFileName(event));
    return [];
  }

  async function sendWhatsApp(): Promise<string[]> {
    const phone = event.ownerPhone?.trim() ?? "";
    const number = toSmsNumber(phone);
    if (!number) {
      await download();
      return [
        phone ? `Plagát je stiahnutý, ale číslo „${phone}“ nie je platné.` : "Plagát je stiahnutý, ale chýba telefón majiteľa.",
        "Doplň ho v podniku v záložke Základné info.",
      ];
    }

    const contact = formatTeamPhone(phone);
    // Priamo do aplikácie: wa.me by najprv otvoril medzistránku api.whatsapp.com.
    const appChat = `whatsapp://send?phone=${number}`;
    const onPhone = window.matchMedia("(pointer: coarse)").matches;
    const name = posterFileName(event);
    const key = JSON.stringify([name, posterFields(event)]);

    const image =
      readyFile.current?.key === key ? Promise.resolve<Blob>(readyFile.current.file) : renderPosterPng(event);
    const copying = onPhone ? null : copyImage(image);
    const blob = await image;

    if (onPhone) {
      const file = new File([blob], name, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        setNote(`V zdieľaní vyber WhatsApp a kontakt ${contact}.`);
        try {
          await navigator.share({ files: [file] });
          readyFile.current = null;
          setChatLink({ href: appChat, label: "Otvoriť chat" });
          return [`Skontroluj, či plagát odišiel na ${contact}.`];
        } catch (error) {
          const reason = error instanceof DOMException ? error.name : "";
          if (reason === "AbortError") return ["Zdieľanie je zrušené, nič sa neposlalo."];
          // Kreslenie trvalo dlhšie, než prehliadač dovolí od kliknutia. Druhé kliknutie už má hotový obrázok.
          if (reason === "NotAllowedError" && readyFile.current?.key !== key) {
            readyFile.current = { key, file };
            return ["Plagát je pripravený. Klikni na Poslať cez WhatsApp ešte raz."];
          }
        }
      }
    }

    downloadBlob(blob, name);
    // Kopírovanie funguje len v aktívnom okne, preto musí skončiť skôr, než sa otvorí WhatsApp.
    const copied = copying ? await copying : false;
    window.location.href = appChat;
    if (!onPhone) {
      setChatLink({
        href: `https://web.whatsapp.com/send?phone=${number}`,
        label: "Nemáš aplikáciu? Pokračuj vo WhatsApp Web",
      });
    }
    return [
      `Vo WhatsAppe sa otvorí chat s ${contact}.`,
      copied ? "Plagát vlož cez Ctrl+V (na Macu Cmd+V) a odošli." : "Prilož stiahnutý plagát a odošli.",
    ];
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
      <button
        type="button"
        onClick={() => void run("download", download)}
        disabled={busy !== null || disabled}
        className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full sm:w-auto text-sm font-semibold px-4 py-2 rounded-xl border border-brand-orange/40 text-brand-orange-readable bg-brand-tint/40 hover:bg-brand-tint transition-colors disabled:opacity-60"
      >
        <ImageDown className="w-4 h-4" />
        {busy === "download" ? "Vytváram plagát…" : "Vygenerovať plagát"}
      </button>
      <button
        type="button"
        onClick={() => void run("whatsapp", sendWhatsApp)}
        disabled={busy !== null || disabled}
        className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full sm:w-auto text-sm font-semibold px-4 py-2 rounded-xl border border-green-500/40 text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-950/50 transition-colors disabled:opacity-60"
      >
        <MessageCircle className="w-4 h-4" />
        {busy === "whatsapp" ? "Pripravujem plagát…" : "Poslať cez WhatsApp"}
      </button>
      {(note || chatLink) && (
        <p role="status" className="text-sm text-amber-700 dark:text-amber-300 min-w-0">
          {note}{" "}
          {chatLink && (
            <a href={chatLink.href} className="font-semibold underline">
              {chatLink.label}
            </a>
          )}
        </p>
      )}
    </div>
  );
}
