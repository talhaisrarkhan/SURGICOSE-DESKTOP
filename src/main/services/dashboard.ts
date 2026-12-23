import type { BackupStatus, WorkItem } from "@shared/api";

/** Backup warnings for "Needs you" on Home (§6.1, §6.13). */
export function workItems(backup: BackupStatus, now = new Date()): WorkItem[] {
  const items: WorkItem[] = [];
  if (!backup.secondary) {
    items.push({ tone: "bad", icon: "backup", action: "Open", title: "Backups are only on this PC", detail: "Choose a second backup folder, such as a USB drive or Google Drive.", to: "/settings" });
  } else if (backup.secondaryMissing) {
    items.push({ tone: "bad", icon: "backup", action: "Open", title: "Second backup folder not found", detail: `Plug in the drive or check ${backup.secondary}.`, to: "/settings" });
  } else if (backup.secondaryStale) {
    const days = backup.lastSecondaryAt ? Math.floor((now.getTime() - Date.parse(backup.lastSecondaryAt)) / 864e5) : null;
    items.push({ tone: "bad", icon: "backup", action: "Open", title: days === null ? "No backup in the second folder yet" : `Last backup to the second folder was ${days} days ago`, detail: "Open Settings and press Back up now.", to: "/settings" });
  }
  return items;
}
