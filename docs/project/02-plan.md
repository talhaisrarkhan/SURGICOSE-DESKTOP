# 02 · Plan, statement of work and risks

Version 1.0 · 15 Dec 2026 · Phase 2 (Planning) · Status: draft for signature

## 1. Statement of work (SOW)

**Between:** SURGICOZ (Talha Israr), the supplier, and Sajjad Surgical Supply, Abbottabad, the client.

1. **Summary and objectives:** build, install and support SURGICOZ Desktop, an offline Windows POS and inventory app, to the goals in the [charter](00-charter.md).
2. **Deliverables:**
   - The Windows installer `SURGICOZ-Setup-<version>.exe` and automatic updates through GitHub Releases.
   - A licence key for the shop PC.
   - Documentation: [INSTALL](../INSTALL.md), [USER_GUIDE](../USER_GUIDE.md), and this documentation set.
   - Training: one session at installation (about 1 hour), following the user guide.
   - Source code stays with SURGICOZ unless agreed otherwise (see 8).
3. **Scope:** as in [01 Requirements](01-requirements.md) version 1.0. Anything else is a change request.
4. **Milestones and payment terms** (suggested; fill in the amounts):

   | Milestone | Content | Payment |
   |---|---|---|
   | Advance | Signed SOW | 30% |
   | UAT | App installed at the shop; UAT checklist ([05](05-testing.md) §6) passed | 40% |
   | Go-live | Two weeks of live use with no critical bug; handover signed | 30% |

5. **Acceptance:** the client tests on the shop PC with the UAT checklist. Each milestone is accepted in writing (WhatsApp message is fine) within 5 working days, or it counts as accepted.
6. **Change requests:** using the form in [01](01-requirements.md) §B10, priced at an hourly rate of Rs ______.
7. **Warranty:** 90 days of free bug fixes after go-live, then the maintenance plan in [07](07-handover.md) §4.
8. **IP and confidentiality:** SURGICOZ owns the software and licenses it per PC. The client owns its business data, which stays on the client's PC. SURGICOZ keeps client data confidential and does not access it except through a support export the client sends.
9. **Hosting:** none for the client. Updates are on GitHub; support questions go to the SURGICOZ web app at SURGICOZ's cost.
10. **Termination:** either side with 30 days' notice. The client keeps a working licensed copy and all its data.

| Signed for the client | Signed for SURGICOZ |
|---|---|
| Name / date: | Name / date: |

## 2. Work breakdown structure and estimates

Estimates in developer days, with the milestone that delivered each. Total includes a 25% buffer.

| # | Module | Main tasks | Days |
|---|---|---|---|
| M1 | Foundation | Electron + Vite + React + Tailwind, security settings, typed IPC, SQLite with WAL and migrations, shared modules ported with tests, first-run seed with photos, layout, appearance, Settings, installer | 5 |
| M2 | Backup and restore | Online backups, schedule, second folder, restore with restart, export everything, dashboard warning | 2 |
| M3 | Inventory | Products, photos, categories, units, batches, product form, tabs, detail, stock ledger, moveStock | 4 |
| M4 | Purchases | Wholesalers, pay, refunds, return stock, ageing, POs, receiving with cost update | 4 |
| M5 | New sale | POS, scanning, FEFO, pinning, payments, sale transaction, bill view, printing, WhatsApp, returns | 5 |
| M6 | Customers | List, form, statement, payments with tax, reminders | 2 |
| M7 | Batch trace | Trace, stop and release, recall list, Code 128 labels | 2 |
| M8 | Dashboard and reports | Tiles, chart, Today's work, report tabs, breakdowns, Excel, print, expenses | 5 |
| M9 | Support | Local tickets, offline queue, sync client, web endpoint | 3 |
| M10 | Licence and ship | Licence and read-only mode, updates, Help, e2e suite, guides, release workflow | 4 |
| M11 | Change requests 1–3 | Returns condition and page, price list, customer screen and orders | 4 |
| CR-04 | Warranty | Warranty settings, bill section, tests | 0.5 |
| | Buffer (25%) | | 10 |
| | **Total** | | **50.5** |

## 3. Timeline and milestones

| Milestone | Planned | Actual | Gate |
|---|---|---|---|
| Design approved (brief and prototype) | 8 Dec 2026 | 8 Dec 2026 | Brief signed off |
| M1–M10 built, CI green | 13 Dec 2026 | 13 Dec 2026 | v0.1.0 released |
| M11 (CR-01 to CR-03) | 14 Dec 2026 | 14 Dec 2026 | v0.2.0 released |
| CR-04 warranty | 15 Dec 2026 | 15 Dec 2026 | v0.2.1 released |
| Installed at the shop, UAT | | | UAT signed ([05](05-testing.md) §6) |
| Code signing in place | | | Signed installer runs under Smart App Control |
| Go-live | | | Go-live checklist ([06](06-deployment.md) §5) |
| Handover | | | Handover signed ([07](07-handover.md) §9) |

Work is tracked as commits on `master` (one per milestone) and GitHub issues for bugs and requests.

## 4. Out of scope
See [00 Charter](00-charter.md) §4.

## 5. Risk register

| Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|
| Data loss: PC dies, disk fails, theft | Medium | High | Automatic backups every 3 h, on start and close; second copy on USB or cloud folder; dashboard warning after 3 days without one; restore tested at go-live | Owner (USB), developer (feature) |
| Windows blocks the unsigned installer (SmartScreen, Smart App Control) | High | High | Code signing (Azure Trusted Signing, about USD 10/month); until then, INSTALL guide steps | Developer |
| Licence private key lost or leaked | Low | High | Key outside the repo (`~/.surgicoz/licence-private.pem`), `.gitignore` blocks `*.pem`, `make-licence` refuses keys inside the repo; offline encrypted copy of the key | Developer |
| Update breaks the shop's data | Low | High | `before_update` backup before every migration; migrations tested in CI; restore; previous installer kept on GitHub | Developer |
| Wrong money or stock rule | Medium | High | Rules in the brief, decided with the client; 190+ unit tests; "don't guess" rule | Developer |
| Key developer unavailable | Medium | High | This documentation, README, tests, CI, release workflow; code in GitHub | Developer |
| Client delays feedback or data | Medium | Medium | Fixed review windows; timeline moves by the delay | Developer |
| Scope creep | High | Medium | Change request form, priced separately | Developer |
| Support service (web app) down | Low | Low | Questions queue offline and retry; phone/WhatsApp fallback | Developer |
| PC clock wrong | Low | Medium | Dates in Karachi time; future dates refused for payments and returns | Owner |

## 6. Team, budget and communication

- **Team (RACI):** Talha Israr is responsible for product, design, development, QA, release and support. The client owner is accountable for approvals and is consulted on business rules.
- **Budget:** developer time (WBS above); code signing about USD 10/month; GitHub free; no server cost per shop.
- **Communication:** a WhatsApp group with the owner; a short demo at each milestone; in-app Support questions for issues; decisions written in the decision log below.

## 7. Decision log

| # | Date | Decision | Decided by |
|---|---|---|---|
| D1 | 8 Dec 2026 | Product cost on receive = latest rate, not average | Client |
| D2 | 8 Dec 2026 | Overpaying a wholesaler allowed (advance) | Client |
| D3 | 8 Dec 2026 | Wholesaler refunds capped at what they owe; count as money received | Client |
| D4 | 8 Dec 2026 | Walk-ins pay the pharmacy price; no credit for walk-ins | Client |
| D5 | 8 Dec 2026 | Sales tax off by default | Client |
| D6 | 14 Dec 2026 | Customer returns ask: back on shelf or damaged | Client |
| D7 | 14 Dec 2026 | Credit customers' refunds come off the balance | Client |
| D8 | 14 Dec 2026 | Customer "dashboard" = ordering screen on the shop PC, not a website | Client |
| D9 | 15 Dec 2026 | Warranty signatory's ID details kept only in the shop database, not in the code | Developer |

---
Change log: 1.0 (15 Dec 2026) first version.
