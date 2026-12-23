# 06 · Deployment, runbook and go-live

Version 1.0 · 15 Dec 2026 · Phase 6 (Deployment)

## 1. Environments

| Environment | Purpose | Data | Updated when |
|---|---|---|---|
| Local (developer) | Development | Own data folder or `pnpm seed:demo` | Any time |
| CI (GitHub Actions, windows-latest) | Typecheck, lint, unit, service, e2e | Seed in memory; demo database copy | Every push and pull request |
| Demo | Showing the app, testing by hand | `demo/` folder, 60 days of fake data (`pnpm demo`) | On demand |
| Production | The shop PC | Real data, `%APPDATA%\SURGICOZ\surgicoz.db` | When the owner accepts "Restart to update?" after a tagged release |

There is no staging server: a release is tested by CI on Windows, then on the developer's Windows machine or the shop PC before telling the owner.

## 2. Infrastructure

| Resource | Why | Cost |
|---|---|---|
| GitHub repository `talhaisrarkhan/SURGICOSE-DESKTOP` | Code, issues, CI, releases | Free |
| GitHub Actions (`ci.yml`, `release.yml`) | Build and test on Windows; publish releases | Free tier |
| GitHub Releases | Installer, blockmap and `latest.yml` for updates | Free |
| SURGICOZ web app (Vercel) | Support inbox: `/api/desktop/support/sync` | Existing |
| Licence private key | Signs licence keys | Developer PC, offline copy |
| Code signing (planned) | Azure Trusted Signing | ≈ USD 10/month |

No cloud database, no servers per shop. Infrastructure as code = the two workflow files and `electron-builder.yml`.

## 3. CI/CD pipeline

1. **Every push / PR (`ci.yml`):** `pnpm install --frozen-lockfile` → `typecheck` → `lint` → `test` → `test:e2e`; on failure the Playwright report is uploaded.
2. **Release tag `v*` (`release.yml`):** install → typecheck → test → test:e2e → `electron-vite build` → `electron-builder --win --x64 --publish never` → `gh release create <tag> --generate-notes` with `SURGICOZ-Setup-<v>.exe`, `.blockmap` and `latest.yml` in one step.
3. **Installed copies:** check GitHub about a minute after start and then daily; download in the background; take a `before_update` backup; ask "Restart to update?" when no bill is open. Migrations run on the next start.
4. **Planned:** code signing step with secrets from GitHub Secrets; manual approval environment for releases if more shops are added.

## 4. Runbook

### Release a new version
1. All work merged on `master`, CI green.
2. Bump `version` in `package.json`; add a [CHANGELOG](../../CHANGELOG.md) entry; commit.
3. `git tag vX.Y.Z && git push origin master vX.Y.Z`.
4. Watch the Release workflow (about 10–15 min). Check the release has the `.exe`, `.blockmap` and `latest.yml`, and that `latest.yml` shows the new version.
5. Tell the owner: "An update is ready; click Restart to update when no bill is open" (or Help → Check for updates).

### Roll back a bad release
1. On GitHub, delete the bad release (or mark the previous one as Latest) so no more PCs download it.
2. Release a fix with a **higher** version number (electron-updater never downgrades). Quickest: revert the bad commit, bump the patch version, tag.
3. If the bad version changed the database: on the shop PC, Settings → Backup → Restore the `before_update` backup taken just before the update, after installing the fixed version. (Backups from a newer schema are refused by an older app.)
4. Manual route: download the previous `SURGICOZ-Setup-<v>.exe` from Releases and install it over the top; the data folder is kept.

### Restore the database
1. Settings → Backup → **Restore** → pick the file (newest in `Documents\SURGICOZ Backups` or the second folder).
2. The app checks it, takes a `before_restore` backup, swaps the data and restarts.
3. Check Dashboard and the last bill number. Expected time: under 15 minutes (RTO).

### Move to a new PC (or after a disk failure)
1. Install SURGICOZ on the new PC.
2. Send the new **machine ID** to SURGICOZ; enter the new licence key (the old key won't work on a new PC).
3. Restore the newest backup from the second folder (USB / cloud).
4. Check Settings: the second backup folder and default printer come back with the data but may not exist on the new PC; choose them again.

### Issue a licence key
```bash
export PATH=$HOME/.local/bin:$PATH   # if pnpm isn't on PATH
pnpm make-licence <MACHINE-ID> "<Business name exactly as on the licence screen>"
```
Send the key by WhatsApp. Keep a record of machine ID, business and date.

### Rotate the licence key pair (only if the private key leaks)
`pnpm make-licence --new-key-pair` (refuses to overwrite), put the new public key in `src/main/licence-core.ts` and in the web app's `DESKTOP_LICENCE_PUBLIC_KEY`, release, then issue new keys to every shop. Old keys stop working.

### Support sync is down
Nothing to do in the shop: questions wait and retry every 10 minutes. Check the web app on Vercel; logs on the PC note the HTTP status.

### The app won't start
1. Ask for Help → Support export if it opens; otherwise the log files in `%APPDATA%\SURGICOZ\logs`.
2. If the integrity check fails: restore the newest good backup.
3. If Windows blocks the installer: [INSTALL.md](../INSTALL.md) §1; Smart App Control blocks unsigned apps entirely (turn it off, or wait for the signed build).

## 5. Go-live checklist (shop PC)
- [ ] Windows 10/11 x64, 4 GB+, date, time and time zone (Karachi) correct
- [ ] Installer ran; desktop and Start menu shortcuts present
- [ ] Licence key entered; machine ID and key recorded
- [ ] Business details, warranty signatory and printer set
- [ ] Second backup folder set; **one restore tested**
- [ ] Opening data checked by the owner: products, wholesaler balances, opening cash, customers' opening balances
- [ ] Barcode scanner tested; labels printed for current stock
- [ ] Owner trained with the [USER_GUIDE](../USER_GUIDE.md); guide printed
- [ ] UAT signed ([05](05-testing.md) §6)
- [ ] Rollback plan agreed (above): previous installer kept on GitHub
- [ ] Code signing in place (or Smart App Control off, agreed with the owner)

## 6. Release notes format
Each release has a [CHANGELOG](../../CHANGELOG.md) entry and GitHub's generated notes:
- version (semantic: MAJOR.MINOR.PATCH) and date;
- new features, fixes, known issues;
- **action needed** by the owner (for example "set the warranty signatory in Settings").

## Moving a shop from the web app (once)
1. The shop stops using the web app.
2. In the web project: `pnpm live:export` (reads only). It saves `full-database.dump`.
3. Here: `pnpm import:web <full-database.dump> <folder> ["Shop name"]`. It writes a backup file, and stops if prices, bills, balances or stock differ from the export, or if it meets something it does not know.
4. On the shop PC: install the app, enter the licence key, then **Settings → Backup → Restore from a backup…**. This **replaces** the data on that PC.
5. Compare the number of products and bills, the stock value and what is owed with the web app.

The dump and the backup file hold the shop's private data. Hand them over by USB; never put them in Git, a release or a public link.

---
Change log: 1.0 (15 Dec 2026) first version.
