import { formatSkWeekday, parseSkEventDateTime, type QuizEvent } from "@/lib/data";
import { slugifyEvent } from "@/lib/event-normalize";
import { SK_MONTHS_GENITIVE } from "@/lib/facebook-event-post";
import { quizTypeOrDefault, splitVenueQuizType } from "@/lib/quiz-type";
import { formatEuroAmount } from "@/lib/registration-utils";

export type PosterEvent = Partial<
  Pick<
    QuizEvent,
    "slug" | "venue" | "city" | "address" | "date" | "time" | "entryFee" | "quizType" | "minPlayers" | "maxPlayers" | "ownerPhone"
  >
>;

/** Prázdny text = riadok sa na plagát nedá. */
export type PosterFields = {
  theme: string;
  date: string;
  time: string;
  fee: string;
  teamSize: string;
  venue: string;
  address: string;
};

/** A4 na výšku pri 300 dpi. */
const WIDTH = 2480;
const HEIGHT = 3508;
const CONTENT_WIDTH = 2060;
const YELLOW = "#f0c800";
const DARK = "#1a1a1a";
const LIGHT = "#f0f0f0";
const MUTED = "#c4c4c4";

const clean = (value: unknown) => String(value ?? "").trim();

function posterDate(raw: string): string {
  const parsed = parseSkEventDateTime(raw);
  if (!parsed) return raw;
  const day = `${parsed.getDate()}. ${SK_MONTHS_GENITIVE[parsed.getMonth()]}`;
  return [formatSkWeekday(raw), day].filter(Boolean).join(" ");
}

function posterTeamSize(event: PosterEvent): string {
  const min = Number(event.minPlayers) || 0;
  const max = Number(event.maxPlayers) || 0;
  if (min > 0 && max > 0) return min === max ? String(max) : `${min} – ${max}`;
  if (max > 0) return `max. ${max}`;
  return min > 0 ? `min. ${min}` : "";
}

export function posterFields(event: PosterEvent): PosterFields {
  const place = splitVenueQuizType(clean(event.venue), event.quizType);
  const city = clean(event.city);
  const address = clean(event.address);
  const cityInAddress = address.toLocaleLowerCase("sk").includes(city.toLocaleLowerCase("sk"));
  const fee = Number(event.entryFee);
  return {
    theme: quizTypeOrDefault(place.quizType),
    date: posterDate(clean(event.date)),
    time: clean(event.time),
    // Nevyplnené vstupné sa ukladá ako 0, preto z nuly nerobíme „zadarmo“.
    fee: fee > 0 ? formatEuroAmount(fee) : "",
    teamSize: posterTeamSize(event),
    venue: place.venue,
    address: cityInAddress ? address : [address, city].filter(Boolean).join(", "),
  };
}

export function posterFileName(event: PosterEvent): string {
  const { venue } = splitVenueQuizType(clean(event.venue), event.quizType);
  const parsed = parseSkEventDateTime(clean(event.date));
  const date = parsed
    ? [
        parsed.getFullYear(),
        String(parsed.getMonth() + 1).padStart(2, "0"),
        String(parsed.getDate()).padStart(2, "0"),
      ].join("-")
    : slugifyEvent(clean(event.date));
  return `${["plagat", slugifyEvent(venue) || clean(event.slug), date].filter(Boolean).join("-")}.png`;
}

/** Sprievodný text k plagátu pre majiteľa podniku. */
export function posterMessage(event: PosterEvent): string {
  const { venue, date, time } = posterFields(event);
  const when = [date, time].filter(Boolean).join(" o ");
  const quiz = [venue, when].filter(Boolean).join(", ");
  return `Dobrý deň, posielam plagát na kvíz${quiz ? `: ${quiz}` : ""}. Budem rád, ak ho u vás vyvesíte. Ďakujem, Mudrc kvíz`;
}

type Block = { height: number; draw: (top: number) => void };

function wrapLines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && ctx.measureText(joined).width <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

/** Text na stred. Dlhý sa najprv zmenší, potom zalomí na dva riadky. */
function textBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  style: { family: string; weight?: number; size: number; color: string; width?: number; x?: number }
): Block {
  const { family, weight = 400, color, width = CONTENT_WIDTH, x = WIDTH / 2 } = style;
  const font = (size: number) => `${weight} ${size}px ${family}`;
  let size = style.size;
  let lines: string[] = [];
  for (; size > 40; size -= 4) {
    ctx.font = font(size);
    lines = wrapLines(ctx, text, width);
    const maxLines = size > style.size * 0.65 ? 1 : 2;
    if (lines.length <= maxLines && lines.every((line) => ctx.measureText(line).width <= width)) break;
  }
  const lineHeight = size * 1.08;
  return {
    height: lines.length * lineHeight,
    draw: (top) => {
      ctx.font = font(size);
      ctx.fillStyle = color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      lines.forEach((line, index) => ctx.fillText(line, x, top + lineHeight * (index + 0.5), width));
    },
  };
}

function stack(blocks: Block[], gap: number): Block {
  return {
    height: blocks.reduce((sum, block) => sum + block.height, 0) + gap * Math.max(0, blocks.length - 1),
    draw: (top) => {
      let y = top;
      for (const block of blocks) {
        block.draw(y);
        y += block.height + gap;
      }
    },
  };
}

function drawPoster(ctx: CanvasRenderingContext2D, fields: PosterFields, display: string, body: string) {
  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, "#141414");
  background.addColorStop(0.5, DARK);
  background.addColorStop(1, "#2c2800");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `400 3000px ${display}`;
  ctx.fillStyle = "rgba(240, 200, 0, 0.045)";
  ctx.fillText("?", WIDTH / 2, HEIGHT / 2 + 180);

  ctx.fillStyle = YELLOW;
  ctx.fillRect(0, 0, WIDTH, 44);

  ctx.font = `400 460px ${display}`;
  const brand = "MUDRC ";
  const brandWidth = ctx.measureText(brand).width;
  const kvizWidth = ctx.measureText("KVÍZ").width;
  const brandLeft = (WIDTH - brandWidth - kvizWidth) / 2;
  ctx.textAlign = "left";
  ctx.fillStyle = LIGHT;
  ctx.fillText(brand, brandLeft, 390);
  const accent = ctx.createLinearGradient(brandLeft + brandWidth, 0, brandLeft + brandWidth + kvizWidth, 0);
  accent.addColorStop(0, YELLOW);
  accent.addColorStop(1, "#fb923c");
  ctx.fillStyle = accent;
  ctx.fillText("KVÍZ", brandLeft + brandWidth, 390);
  textBlock(ctx, "Otestuj vedomosti. Zabav sa s partiou.", {
    family: body, weight: 500, size: 74, color: MUTED,
  }).draw(620);

  const footerTop = HEIGHT - 330;
  ctx.fillStyle = YELLOW;
  ctx.fillRect(0, footerTop, WIDTH, HEIGHT - footerTop);
  textBlock(ctx, "WWW.MUDRC.SK", { family: display, size: 220, color: DARK }).draw(footerTop + 52);

  const labelled = (label: string, value: string, size: number, column?: { width: number; x: number }) =>
    stack(
      [
        textBlock(ctx, label, { family: body, weight: 600, size: 68, color: YELLOW, ...column }),
        textBlock(ctx, value.toLocaleUpperCase("sk"), { family: display, size, color: LIGHT, ...column }),
      ],
      14
    );

  const rows: Block[] = [];

  if (fields.theme) {
    const theme = textBlock(ctx, fields.theme.toLocaleUpperCase("sk"), {
      family: display, size: 300, color: DARK, width: CONTENT_WIDTH - 160,
    });
    const label = textBlock(ctx, "Téma", { family: body, weight: 600, size: 68, color: DARK });
    const content = stack([label, theme], 8);
    rows.push({
      height: content.height + 110,
      draw: (top) => {
        ctx.fillStyle = YELLOW;
        ctx.beginPath();
        ctx.roundRect((WIDTH - CONTENT_WIDTH) / 2, top, CONTENT_WIDTH, content.height + 110, 60);
        ctx.fill();
        content.draw(top + 55);
      },
    });
  }

  if (fields.date) rows.push(labelled("Dátum", fields.date, 290));

  const details = [
    { label: "Čas", value: fields.time },
    { label: "Vstupné na hráča", value: fields.fee },
    { label: "Hráčov v tíme", value: fields.teamSize },
  ].filter((item) => item.value);
  if (details.length) {
    const width = CONTENT_WIDTH / details.length;
    const columns = details.map((item, index) =>
      labelled(item.label, item.value, 290, {
        width: width - 40,
        x: (WIDTH - CONTENT_WIDTH) / 2 + width * (index + 0.5),
      })
    );
    rows.push({
      height: Math.max(...columns.map((column) => column.height)),
      draw: (top) => columns.forEach((column) => column.draw(top)),
    });
  }

  if (fields.venue || fields.address) {
    const place = fields.venue ? [labelled("Miesto", fields.venue, 290)] : [];
    if (fields.address) {
      place.push(
        fields.venue
          ? textBlock(ctx, fields.address, { family: body, weight: 500, size: 84, color: MUTED })
          : labelled("Miesto", fields.address, 220)
      );
    }
    rows.push(stack(place, 10));
  }

  const areaTop = 780;
  const free = footerTop - areaTop - rows.reduce((sum, row) => sum + row.height, 0);
  const gap = Math.min(200, free / (rows.length + 1));
  const block = stack(rows, gap);
  block.draw(areaTop + (footerTop - areaTop - block.height) / 2);
}

export async function renderPosterPng(event: PosterEvent): Promise<Blob> {
  const fields = posterFields(event);
  // Len prvé písmo: za ním je náhradné local("Arial"), a kde Arial chýba (Android), load() hneď zlyhá.
  const styles = getComputedStyle(document.body);
  const family = (name: string) => `${styles.getPropertyValue(name).split(",")[0].trim() || "Arial"}, sans-serif`;
  const display = family("--font-bebas");
  const body = family("--font-poppins");

  // Písma sú rozdelené podľa znakov, preto sa musí načítať aj časť so slovenskou diakritikou.
  const text = `${Object.values(fields).join("")}MUDRCKVÍZ?ÁáČčĎďĽľŇňŠšŤťŽž€`;
  const sample = text + text.toLocaleUpperCase("sk");
  await Promise.all(
    [`400 100px ${display}`, `500 100px ${body}`, `600 100px ${body}`].map((font) =>
      document.fonts.load(font, sample).catch(() => undefined)
    )
  );

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nie je dostupný.");
  drawPoster(ctx, fields, display, body);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Prázdny obrázok."))), "image/png")
  );
}
