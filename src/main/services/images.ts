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
  let meta;
  try {
    meta = await sharp(input, { limitInputPixels: 60_000_000 }).metadata();
  } catch {
    throw new UserError("That file isn't a photo we can read. Use a JPG, PNG or WebP.");
  }
  if (!meta.format || !["jpeg", "png", "webp", "avif", "heif", "gif", "tiff"].includes(meta.format)) {
    throw new UserError("That file isn't a photo we can read. Use a JPG, PNG or WebP.");
  }
  const base = () => sharp(input, { limitInputPixels: 60_000_000 }).rotate();
  const { data: large, info } = await base()
    .resize({ width: LARGE, height: LARGE, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 84 })
    .toBuffer({ resolveWithObject: true });
  // Square thumbnail on white. Built by compositing onto a white canvas instead of
  // resize({ fit: "contain" }): libvips' embed step segfaults inside Electron on Linux
  // (sharp's SharpElectronLinux warning), and this gives the same picture everywhere.
  const thumb = await makeThumb(input);
  return { large, thumb, width: info.width, height: info.height };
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
