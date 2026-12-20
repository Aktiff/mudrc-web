import sharp from "sharp";

export const COVER_MAX_EDGE = 1600;
export const COVER_MAX_BYTES = 400_000;
export const COVER_SERVE_WIDTH = 1200;

export async function compressVenueCover(
  input: Buffer
): Promise<{ data: Buffer; contentType: "image/jpeg"; ext: "jpg" }> {
  let quality = 78;
  let data = await renderCoverJpeg(input, COVER_MAX_EDGE, quality);
  while (data.length > COVER_MAX_BYTES && quality > 50) {
    quality -= 8;
    data = await renderCoverJpeg(input, COVER_MAX_EDGE, quality);
  }
  if (data.length > COVER_MAX_BYTES) {
    data = await renderCoverJpeg(input, 1280, 52);
  }
  return { data, contentType: "image/jpeg", ext: "jpg" };
}

export async function resizeCoverForPublic(
  input: Buffer,
  width = COVER_SERVE_WIDTH
): Promise<{ data: Buffer; contentType: "image/jpeg" } | null> {
  try {
    const image = sharp(input, { failOn: "none", animated: false }).rotate();
    const meta = await image.metadata();
    const currentWidth = meta.width ?? 0;
    if (input.length <= COVER_MAX_BYTES && currentWidth > 0 && currentWidth <= width) {
      return null;
    }
    const data = await renderCoverJpeg(input, width, 76);
    if (data.length >= input.length && input.length <= COVER_MAX_BYTES) return null;
    return { data, contentType: "image/jpeg" };
  } catch {
    return null;
  }
}

async function renderCoverJpeg(input: Buffer, maxEdge: number, quality: number): Promise<Buffer> {
  return sharp(input, { failOn: "none", animated: false })
    .rotate()
    .resize({
      width: maxEdge,
      height: maxEdge,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer();
}
