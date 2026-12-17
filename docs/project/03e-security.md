# 03e · Security design

Version 1.0 · 15 Dec 2026 · Phase 3e (Design) · Status: checklist reviewed by the tech lead

Scaled for a small client project: a threat model and checklist, no penetration test. The app is offline and single-user, so the main risks are data loss, tampering with money records, a malicious page or file, and misuse of the licence.

## 1. Threat model

**What we protect:** the shop's money and stock records (`surgicoz.db`, backups); the customers' and warranty signatory's personal data (names, phones, CNIC); the licence private key; the integrity of installers and updates.

**Who might attack:** a passer-by at the counter (customer screen); a staff member who wants to hide a sale or stock; malware on the PC; someone sharing a licence key; a fake update or installer.

| STRIDE | Threat | Mitigation |
|---|---|---|
| Spoofing | Customer screen calling staff functions | Separate page and preload (`window.kiosk`); each IPC call answers only its own page; customer calls can only read in-stock items and place a waiting order |
| Spoofing | Fake installer or update | Updates only from the GitHub release over HTTPS with a blockmap/sha512 in `latest.yml`; **code signing still to do** (see §8) |
| Tampering | Changing past bills or stock silently | No edit or delete of financial rows; corrections are returns/reversals; stock only through `moveStock`; audit log; CHECK constraints |
| Tampering | Malicious input (forms, backup file to restore, scanned text) | Zod on every call in main; restore checks it is a SURGICOZ database of a known schema; parameterised SQL through Drizzle |
| Repudiation | "I never changed that price" | `audit_log` with before/after for prices, products, stop/release, write-offs, supplier money, settings, backups, restores |
| Information disclosure | Customer sees costs or other prices | Main process sends the customer screen and price lists only the one price; no cost, no stock count (tests check the payload) |
| Information disclosure | Personal data leaving the PC | No telemetry; the only outbound data are support questions the owner writes, and the support export the owner chooses to send |
| Denial of service | Power cut mid-save; disk full; corrupt file | One transaction per action; WAL; integrity check at start; backups in two places; read-only mode never blocks access to data |
| Elevation of privilege | Page gaining Node or file access | `contextIsolation`, `sandbox`, `nodeIntegration: false`, strict CSP, no navigation, no new windows, no webviews, permissions denied |

## 2. Authentication
- No user logins (one user by design, Brief §1). The PC's Windows account is the boundary.
- **Licence key** authenticates the installation: Ed25519 signature over machine ID + business name; public key built in (the installed app ignores the public-key override; the machine-ID override is still honoured, see §8); private key never in the repo.
- Optional PIN lock (SET-008) is **not built yet**; until then, the owner should lock Windows (Win+L) when away.

## 3. Authorization
- Enforced in the main process, not the screens: page-bound IPC calls and read-only mode (see [03d](03d-api.md) §2 and [01](01-requirements.md) §B8).
- Read-only mode never stops the owner reading data, making backups or restoring (no lock-out).

## 4. Electron and OWASP checklist
| Item | State |
|---|---|
| `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true` | Done (both windows) |
| No `remote` module; preload exposes only typed functions | Done |
| Strict CSP: `default-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'` (images also `data: blob: surgicoz-img:`) | Done |
| Block navigation and redirects away from the app pages | Done (`will-navigate`, `will-redirect`) |
| Deny new windows; open only `https://` links in the browser | Done (`setWindowOpenHandler`, `shell.openExternal`) |
| Block `<webview>` | Done |
| Deny all permission requests (camera, mic, location, notifications) | Done |
| Validate the sender of every IPC message | Done (`senderFrame.url`) |
| Input validation | Zod on every call; CHECK constraints in SQLite |
| SQL injection | Drizzle query builder / bound parameters; LIKE searches escaped |
| XSS | React escapes output; no `dangerouslySetInnerHTML` with user data; CSP |
| Custom protocol | `surgicoz-img://product/<uuid>/<thumb|large>` only, id checked by regex, 404 otherwise |
| Single instance | `requestSingleInstanceLock()` |
| Dev-only hooks (`SURGICOZ_SMOKE*`) | Ignored when packaged |

## 5. Data protection
- **At rest:** the database is a plain SQLite file in the Windows user's AppData; protection relies on the Windows account and disk (BitLocker recommended on the shop PC). Backups are plain files too: keep the USB drive safe.
- **In transit:** HTTPS only (GitHub, support service).
- **Secrets:** the licence private key lives at `~/.surgicoz/licence-private.pem` on the developer's machine, outside the repo. `.gitignore` blocks `*.pem`; `make-licence` refuses a key file inside the repo. Keep an encrypted offline copy. GitHub Actions uses only the built-in `GITHUB_TOKEN`; a future signing secret goes in GitHub Secrets.
- **Personal ID data:** the warranty signatory's name, father's name and CNIC are stored only in the shop database, never in code or Git (ADR-008).

## 6. Audit and monitoring
- `audit_log` rows (who = the single owner; what; when; before; after). No IP (local app).
- `electron-log` files in the app-data folder: errors, licence status, update and sync results. Included in the Help → support export.
- No remote monitoring: the app sends nothing unless the owner asks a support question.

## 7. Privacy and compliance
| Data | Why | Kept | Who can see it |
|---|---|---|---|
| Customer name, location, phone, WhatsApp, email | Billing, credit, reminders | Forever (soft delete at zero balance) | The shop |
| Warranty signatory name, father's name, CNIC | Drugs Act 1976 s.23 warranty on bills | Until changed in Settings | The shop; printed on bills given to customers |
| Support questions | Getting help | On the PC and on the SURGICOZ web app | The shop and SURGICOZ support |
| Licence (machine ID, business name) | Licensing and support auth | On the PC and with SURGICOZ | SURGICOZ |

Local law: PECA 2016 (Pakistan); data stays on the client's PC. Export: Backup → Export everything gives the owner all their data as a zip (database + Excel). Deleting a customer's personal data on request: edit their contact fields to blank (bills must be kept for accounts).

## 8. Open security items
| Item | Risk | Plan |
|---|---|---|
| ~~Machine ID override works in the installed app~~ **Fixed in 0.3.0** | `SURGICOZ_MACHINE_ID` (meant for tests) is read even when packaged, so a key could be reused on another PC by setting it | Ignore it when `app.isPackaged`, like the public-key override; add a test |
| Code signing | Windows Smart App Control blocks the unsigned installer; users can't verify the publisher | Azure Trusted Signing (about USD 10/month); certificate secrets in GitHub Secrets; sign in `release.yml` |
| PIN lock (SET-008) | Anyone at an unlocked PC can use the app | Build the optional PIN (hash in `app_lock`) |
| Backup encryption | A lost USB drive exposes data | Recommend BitLocker To Go; consider an optional password on backups in v2 |
| Dependency scanning | Vulnerable packages | Enable Dependabot alerts and run `pnpm audit` before each release |

## 9. Sign-off
Security checklist reviewed by the tech lead (Talha Israr), 15 Dec 2026. Open items in §8 accepted for v0.2.x; code signing required before selling to other shops.

---
Change log: 1.0 (15 Dec 2026) first version.
