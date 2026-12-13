/**
 * Help → Support export (§6.15): one zip with the newest backup, the log files and a short
 * note about this PC, for the owner to send to SURGICOZ when something goes wrong.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { zipSync } from "fflate";

/** The newest .db file in a backup folder, or null. */
export function newestBackup(folder: string): string | null {
  if (!existsSync(folder)) return null;
  const files = readdirSync(folder)
    .filter((f) => f.toLowerCase().endsWith(".db"))
    .map((f) => join(folder, f))
    .filter((f) => statSync(f).isFile())
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return files[0] ?? null;
}

/** Log files: electron-log's main.log and its rotated copies (main.old.log). */
export function logFiles(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((f) => f.endsWith(".log"))
    .map((f) => join(folder, f))
    .filter((f) => statSync(f).isFile());
}

export function supportZip(o: { backup: string | null; logs: string[]; about: Record<string, string> }): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const note = Object.entries(o.about)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\r\n");
  files["about.txt"] = new TextEncoder().encode(`SURGICOZ support export\r\n\r\n${note}\r\n\r\nBackup: ${o.backup ? basename(o.backup) : "none found"}\r\n`);
  if (o.backup) files[`backup/${basename(o.backup)}`] = readFileSync(o.backup);
  for (const l of o.logs) files[`logs/${basename(l)}`] = readFileSync(l);
  return zipSync(files, { level: 6 });
}

/** "SURGICOZ support 2026-12-13.zip", or "… (2).zip" if that name is taken. */
export function freeName(folder: string, stem: string): string {
  let name = `${stem}.zip`;
  for (let i = 2; existsSync(join(folder, name)); i++) name = `${stem} (${i}).zip`;
  return name;
}
