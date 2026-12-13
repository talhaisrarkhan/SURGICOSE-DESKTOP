/**
 * Product photos. Every image is re-encoded by sharp: EXIF (including GPS) is dropped,
 * orientation is applied, and two WebP sizes are stored in the database.
 */
import sharp from "sharp";
import { UserError } from "@shared/errors";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const LARGE = 1600;
const THUMB = 400;

export type ProcessedImage = { large: Buffer; thumb: Buffer; width: number; height: number };

/** Turns any JPEG/PNG/WebP/AVIF/HEIF into a large WebP (up to 1600px) and a square 400px thumbnail. */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  if (input.byteLength > MAX_UPLOAD_BYTES) throw new UserError("That photo is too big. Use one under 8 MB.");
  if (!photoFormat(input)) throw new UserError("That file isn't a photo we can read. Use a JPG, PNG or WebP.");
  // No sharp().metadata() here: on Linux it segfaults inside Electron for PNGs. Decoding
  // is the real test, and the encode result gives the size.
  try {
    const { data: large, info } = await sharp(input, { limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: LARGE, height: LARGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer({ resolveWithObject: true });
    // Square thumbnail on white. Built by compositing onto a white canvas instead of
    // resize({ fit: "contain" }): libvips' embed step segfaults inside Electron on Linux
    // (sharp's SharpElectronLinux warning), and this gives the same picture everywhere.
    const thumb = await makeThumb(input);
    return { large, thumb, width: info.width, height: info.height };
  } catch {
    throw new UserError("That photo could not be read. Try saving it as a JPG first.");
  }
}

/** The photo type from the file's first bytes, or null when it is not one we accept. */
export function photoFormat(b: Buffer): string | null {
  const ascii = (from: number, to: number) => b.subarray(from, to).toString("latin1");
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "gif";
  if (ascii(4, 8) === "ftyp" && /^(avif|avis|heic|heix|hevc|hevx|mif1|msf1)$/.test(ascii(8, 12))) return "heif";
  if (ascii(0, 4) === "II*\0" || ascii(0, 4) === "MM\0*") return "tiff";
  return null;
}

/** Square 400px thumbnail on white (see processImage for why it composites). */
async function makeThumb(input: Buffer): Promise<Buffer> {
  const inner = await sharp(input).rotate().resize({ width: THUMB, height: THUMB, fit: "inside" }).flatten({ background: "#ffffff" }).png().toBuffer();
  return sharp({ create: { width: THUMB, height: THUMB, channels: 3, background: "#ffffff" } })
    .composite([{ input: inner, gravity: "centre" }])
    .webp({ quality: 80 })
    .toBuffer();
}

/**
 * For the bundled example photos only: they are already WebP, at most 1600px, with no
 * EXIF, so the file is stored as-is as the large image and only the thumbnail is made.
 * This keeps the first-run seed fast. Owner uploads always go through processImage.
 */
export async function catalogImage(webp: Buffer): Promise<ProcessedImage> {
  const meta = await sharp(webp).metadata();
  if (meta.format !== "webp" || !meta.width || !meta.height || meta.width > LARGE || meta.height > LARGE) return processImage(webp);
  return { large: webp, thumb: await makeThumb(webp), width: meta.width, height: meta.height };
}
