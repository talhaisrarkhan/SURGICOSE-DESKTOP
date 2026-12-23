# SURGICOZ Desktop: project documentation

Version 1.1 · 23 Dec 2026 · Covers app version **0.4.0**

This folder holds the full project documentation for SURGICOZ Desktop, the offline Windows POS and inventory app for Sajjad Surgical Supply. It follows the 8-phase lifecycle in the *Software Development Documentation and Architecture Guide* (9 Dec 2026), scaled to a **small client project**: one shop, one PC, one user.

## Documents

| Phase | Document | What it answers |
|---|---|---|
| 0 · Idea | [00 Charter and business case](00-charter.md) | Why the app exists, goals, scope, stakeholders |
| 1 · Requirements | [01 Requirements (BRD + SRS)](01-requirements.md) | What the business needs and what the software must do, with IDs |
| 2 · Planning | [02 Plan, SOW and risks](02-plan.md) | Deliverables, milestones, estimates, risks, communication |
| 3a · Design | [03a UI/UX design](03a-ux-design.md) | Personas, flows, sitemap, design system, screen list |
| 3b · Design | [03b Architecture (SAD) and ADRs](03b-architecture.md) | How the app is built, and why |
| 3c · Design | [03c Database design](03c-database.md) | ERD, data dictionary, indexes, migrations, backups |
| 3d · Design | [03d IPC API contract](03d-api.md) | Every call between screens and logic, plus the two HTTPS calls |
| 3e · Design | [03e Security design](03e-security.md) | Threat model, Electron checklist, licence, privacy |
| 4 · Development | [04 Development guide](04-development.md) and the root [README](../../README.md), [CONTRIBUTING](../../CONTRIBUTING.md) | How to set up, code, branch, review and finish work |
| 5 · Testing | [05 Test strategy, cases and UAT](05-testing.md) | How the app is tested, traceability, UAT sign-off form |
| 6 · Deployment | [06 Deployment, runbook and go-live](06-deployment.md) | Build, release, update, roll back, restore |
| 7 · Maintenance | [07 Handover, SLA and roadmap](07-handover.md) | Admin guide, support terms, incidents, version 2 |
| 7 · Maintenance | [CHANGELOG](../../CHANGELOG.md) | Every release, newest first |

## Related documents (already in the repo)

- [DESKTOP_BRIEF.md](../DESKTOP_BRIEF.md): the original build brief. It is the detailed specification, and the SRS refers to its sections (written `Brief §5`).
- [INSTALL.md](../INSTALL.md): step-by-step installation at the shop.
- [USER_GUIDE.md](../USER_GUIDE.md): the one-page guide for the owner.
- [prototype-SURGICOZ.html](../prototype-SURGICOZ.html): the approved clickable prototype.

## Document status

| Document | Status | Approved by | Date |
|---|---|---|---|
| Charter | Draft for signature | Client (Sajjad Surgical Supply) | |
| Requirements | Built against; draft for signature | Client | |
| SOW | Draft for signature | Client and SURGICOZ | |
| Design (3a–3e) | Reviewed by the developer | Tech lead (Talha Israr) | 15 Dec 2026 |
| Test results | Current at 0.4.0: all passing | Tech lead | 23 Dec 2026 |
| UAT sign-off | Not yet done | Client | |

Rule: every document carries a version and date. Change the version when the content changes, and add a line to its change log at the bottom.
