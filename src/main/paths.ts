import { app } from "electron";
import { join } from "node:path";

/**
 * Where bundled files live: the project folder in development, the installed app's
 * resources folder when packaged (electron-builder extraResources, see electron-builder.yml).
 */
export const resourcesRoot = () => (app.isPackaged ? process.resourcesPath : app.getAppPath());
export const migrationsDir = () => join(resourcesRoot(), "drizzle");
export const dataFile = () => join(app.getPath("userData"), "surgicoz.db");
export const appearanceFile = () => join(app.getPath("userData"), "appearance.json");
/** Documents\\SURGICOZ Backups. SURGICOZ_BACKUPS_DIR overrides it for tests. */
export const backupsDir = () => process.env["SURGICOZ_BACKUPS_DIR"] || join(app.getPath("documents"), "SURGICOZ Backups");
export const restoreStaging = () => join(app.getPath("userData"), "restore-staging.db");
/** Written just before a restore restarts the app; read (and removed) on the next start. */
export const restoredMarker = () => join(app.getPath("userData"), "restored.json");
export const tmpFile = (name: string) => join(app.getPath("temp"), name);
