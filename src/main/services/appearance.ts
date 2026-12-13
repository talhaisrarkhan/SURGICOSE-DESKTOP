/**
 * Appearance is saved on this PC in userData/appearance.json (not in the database), so it
 * can be read synchronously before the window draws, and survives a data restore.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { cleanAppearance, DEFAULT_APPEARANCE, type Appearance } from "@shared/appearance";

export function readAppearance(file: string): Appearance {
  try {
    return cleanAppearance(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function writeAppearance(file: string, a: Appearance): Appearance {
  const clean = cleanAppearance(a);
  writeFileSync(file, JSON.stringify(clean, null, 2));
  return clean;
}
