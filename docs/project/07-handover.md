# 07 · Handover, support (SLA) and roadmap

Version 1.0 · 15 Dec 2026 · Phase 7 (Maintenance)

## 1. User manual
The owner's task guide is [USER_GUIDE.md](../USER_GUIDE.md): making a bill, warranty, customer returns, price list, customer screen, wholesalers, products, payments, batch trace and labels, reports, support and backups. Print it and keep it by the PC. Suggested short screen recordings (1–2 minutes each): make a bill; receive stock; take a payment; return an item; restore a backup.

## 2. Admin guide (owner)
There is one user, so the admin tasks are part of Settings and Help:

| Task | Where | Notes |
|---|---|---|
| Business name, address, phone, opening cash | Settings → Business | Name and address also go into the warranty |
| Warranty signatory | Settings → Warranty on bills | From the identity card; empty name = no warranty |
| Sales tax | Settings → Sales tax and FBR | Off unless registered |
| Printer | Settings → Printer | Default printer; print on save |
| Appearance | Sidebar footer or Settings | Per PC |
| Backups | Settings → Backup | Back up now; second folder; restore; export everything |
| Licence | Licence page (first run) / Help → About | New key needed for a new PC |
| Updates | Help → Check for updates | Restart when asked, with no bill open |
| Support | Support page; Help → Support export | Don't send passwords |
| Categories, units | Inventory → Categories | |
| Data import | First run only (seed); later by hand | Bulk import is on the roadmap |

## 3. Technical handover pack
| Item | Where / how |
|---|---|
| Source code | GitHub `talhaisrarkhan/SURGICOSE-DESKTOP` (access by invitation) |
| Architecture, database, API, security | [03b](03b-architecture.md), [03c](03c-database.md), [03d](03d-api.md), [03e](03e-security.md) |
| Build and release | [06](06-deployment.md), root [README](../../README.md) |
| Licence private key | Stays with SURGICOZ (developer). Transferred only by secure, offline means (encrypted USB or a password manager share), **never WhatsApp or email**. |
| Support service | SURGICOZ web app on Vercel (owned by SURGICOZ) |
| Client data | Only on the client's PC and their backups. SURGICOZ has no copy. |

## 4. Support and maintenance agreement (SLA)
Suggested terms; fill in the price.

- **Warranty period:** 90 days after go-live: bug fixes free.
- **After that:** maintenance plan at Rs ______ per month (or per year) per PC.
- **Channels:** in-app Support questions (preferred); WhatsApp to SURGICOZ for urgent issues.
- **Hours:** Monday–Saturday, 10:00–19:00 Pakistan time.

| Severity | Example | Response | Fix or workaround |
|---|---|---|---|
| Critical | Can't save bills; data wrong; app won't open | 1 working hour | 8 working hours (restore or patch release) |
| High | A feature fails (reports, receiving, printing) | 4 working hours | 2 working days |
| Medium | Works with a workaround | 1 working day | Next release |
| Low | Cosmetic, wording | 3 working days | When convenient |

**Included:** bug fixes, security updates, Windows compatibility, updates delivered automatically, licence key for a replacement PC, help with restore.
**Billed extra (change request):** new features, new reports, data entry or import, on-site visits, more PCs (licence each).

## 5. Monitoring and on-call
- No remote monitoring (offline app; nothing is sent without the owner asking).
- **Signals:** support questions in the SURGICOZ web inbox; GitHub CI and Release workflow emails; the owner's WhatsApp.
- **On the PC:** the dashboard warns when the second backup is over 3 days old; Help → About shows the integrity check, licence and version.
- **Escalation:** the owner → SURGICOZ support (Talha Israr). No second-line team yet (see risk "key developer" in [02](02-plan.md) §5).

## 6. Incident postmortem template (blameless)
```markdown
# Incident: <short title>        Date: <dd Mon yyyy>   Severity: <critical/high/…>
## Summary
What happened, in two sentences.
## Timeline (Pakistan time)
- hh:mm  first sign …
- hh:mm  reported by …
- hh:mm  fixed / worked around by …
## Impact
Bills affected, hours of work lost, money or stock wrong (and corrected how).
## Root cause
The technical and process causes. No blame on people.
## What fixed it
## Actions to stop it happening again
| Action | Owner | Due |
|---|---|---|
| Regression test … | | |
```

## 7. Changelog
[CHANGELOG.md](../../CHANGELOG.md) at the repository root, newest first, one entry per release.

## 8. Product roadmap (version 2 candidates)

From client feedback, the brief's out-of-scope list and gaps found while documenting. Prioritise with the owner.

| Item | Why | Size |
|---|---|---|
| **Code signing** (Azure Trusted Signing) | Smart App Control blocks unsigned installers on new Windows 11 PCs; needed before selling to other shops | S |
| **Machine ID override off in the installed app** | Licence keys could be reused on another PC ([03e](03e-security.md) §8) | XS |
| Optional PIN lock (SET-008) | Brief §6.11; protect an unattended PC | S |
| Bulk product import from Excel | Faster setup for new shops | M |
| Warranty on the WhatsApp bill text | Same warranty as the printed bill | XS |
| Live FBR digital invoicing | If the client registers as a Tier-1 retailer | L |
| Encrypted backups | A lost USB exposes data | M |
| Dependabot / `pnpm audit` in CI | Dependency security | XS |
| Phone view of reports (read-only sync) | Owner wants to check sales away from the shop | L |
| Multiple PCs or users | If the shop grows | XL |

## 9. Handover sign-off
| | Name | Signature | Date |
|---|---|---|---|
| Client | | | |
| SURGICOZ | Talha Israr | | |

Confirms: app installed and accepted (UAT), user guide handed over, backups and restore tested, support terms agreed.

---
Change log: 1.0 (15 Dec 2026) first version.
