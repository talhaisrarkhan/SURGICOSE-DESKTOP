import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { eq } from "drizzle-orm";
import * as t from "@main/db/schema";
import type { Db } from "@main/db/client";
import { checkLicence, licenceMessage, machineId } from "@main/licence";
import * as sup from "@main/services/support";
import { SupportSync } from "@main/support-sync";
import { SupportOpenInput } from "@shared/schemas";
import { SyncRequest, type SyncResponse } from "@shared/support";
import { seededDb } from "./helpers";

process.env["SURGICOZ_MACHINE_ID"] = "test-pc-1";
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const run = <T>(db: Db, fn: (tx: Tx) => T) => db.transaction(fn);
const ask = (db: Db, subject = "Printer", body = "The bill doesn't print") => run(db, (tx) => sup.openTicket(tx, SupportOpenInput.parse({ topic: "problem", subject, body }))).id;

/** An in-memory stand-in for the web app's /api/desktop/support/sync. */
function fakeServer() {
  const tickets = new Map<string, { remoteId: string; ref: string; status: "open" | "answered" | "closed"; lastMessageAt: string }>();
  const msgs: { remoteId: string; ticketRemoteId: string; ref: string | null; fromAdmin: boolean; body: string; createdAt: string }[] = [];
  let n = 0;
  const requests: SyncRequest[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const req = SyncRequest.parse(JSON.parse(String(init.body)));
    requests.push(req);
    const pushed: SyncResponse["pushed"] = [];
    for (const tk of req.push.tickets) {
      let row = tk.remoteId ? [...tickets.values()].find((x) => x.remoteId === tk.remoteId) : [...tickets.values()].find((x) => x.ref === tk.ref);
      if (!row) {
        row = { remoteId: `R${++n}`, ref: tk.ref, status: "open", lastMessageAt: "" };
        tickets.set(row.remoteId, row);
      }
      const out = [];
      for (const m of tk.messages) {
        let mr = msgs.find((x) => x.ref === m.ref);
        if (!mr) {
          mr = { remoteId: `M${++n}`, ticketRemoteId: row.remoteId, ref: m.ref, fromAdmin: false, body: m.body, createdAt: m.createdAt };
          msgs.push(mr);
          row.status = "open";
        }
        out.push({ ref: m.ref, remoteId: mr.remoteId });
      }
      if (tk.status === "closed") row.status = "closed";
      pushed.push({ ref: tk.ref, remoteId: row.remoteId, number: Number(row.remoteId.slice(1)), messages: out });
    }
    const res: SyncResponse = {
      pushed,
      rejected: [],
      pull: {
        tickets: [...tickets.values()].map((x) => ({ remoteId: x.remoteId, status: x.status, lastMessageAt: x.lastMessageAt || "2026-12-13T00:00:00.000Z" })),
        replies: msgs.filter((m) => m.fromAdmin && (!req.since || m.createdAt > req.since)).map((m) => ({ remoteId: m.remoteId, ticketRemoteId: m.ticketRemoteId, body: m.body, createdAt: m.createdAt })),
      },
      cursor: "2026-12-13T09:00:00.000Z",
    };
    return new Response(JSON.stringify(res), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const answer = (remoteId: string, body: string, at = "2026-12-13T10:00:00.000Z") => {
    msgs.push({ remoteId: `M${++n}`, ticketRemoteId: remoteId, ref: null, fromAdmin: true, body, createdAt: at });
    tickets.get(remoteId)!.status = "answered";
  };
  return { fetcher, requests, tickets, msgs, answer };
}

function licensed(db: Db) {
  db.update(t.settings).set({ licenceBusiness: "Sajjad Surgical Supply", licenceKey: "x".repeat(86) }).run();
}

describe("support questions on this PC", () => {
  it("are saved first, pending, and listed with their last message", async () => {
    const { db } = await seededDb();
    const id = ask(db);
    const list = sup.listTickets(db);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, number: 1, status: "open", pending: true, unread: false, last: "The bill doesn't print" });
    run(db, (tx) => sup.reply(tx, id, "Also the PDF"));
    expect(sup.ticketView(db, id)!.messages.map((m) => m.body)).toEqual(["The bill doesn't print", "Also the PDF"]);
  });

  it("mark as sorted closes; writing again reopens", async () => {
    const { db } = await seededDb();
    const id = ask(db);
    run(db, (tx) => sup.closeTicket(tx, id));
    expect(sup.ticketView(db, id)!.status).toBe("closed");
    run(db, (tx) => sup.reply(tx, id, "It happened again"));
    expect(sup.ticketView(db, id)!.status).toBe("open");
  });

  it("caps unresolved questions at 15", async () => {
    const { db } = await seededDb();
    for (let i = 0; i < 15; i++) ask(db, `Q${i}`);
    expect(() => ask(db, "One more")).toThrow(/15 open questions/);
    expect(SupportOpenInput.safeParse({ topic: "question", subject: "x".repeat(121), body: "b" }).success).toBe(false);
    expect(SupportOpenInput.safeParse({ topic: "question", subject: "ok", body: "x".repeat(4001) }).success).toBe(false);
  });
});

describe("support sync", () => {
  it("waits without a licence; then sends, marks sent, and pulls a reply as unread", async () => {
    const { db } = await seededDb();
    const srv = fakeServer();
    let changed = 0;
    const sync = new SupportSync(db, () => changed++, srv.fetcher, "http://support.test");
    const id = ask(db);
    expect(await sync.run()).toBe("skipped");
    expect(srv.requests).toHaveLength(0);

    licensed(db);
    expect(await sync.run()).toBe("done");
    expect(srv.requests[0]!.licence).toEqual({ machineId: machineId(), business: "Sajjad Surgical Supply", key: "x".repeat(86) });
    expect(srv.requests[0]!.push.tickets[0]).toMatchObject({ ref: id, remoteId: null, subject: "Printer", status: "open" });
    expect(sup.listTickets(db)[0]).toMatchObject({ pending: false, unread: false });
    expect(changed).toBe(1);

    const remote = db.select().from(t.supportTickets).where(eq(t.supportTickets.id, id)).get()!.remoteId!;
    srv.answer(remote, "Please check the printer is set in Settings.");
    await sync.run();
    expect(srv.requests[1]!.push.tickets).toEqual([]);
    expect(srv.requests[1]!.since).toBe("2026-12-13T09:00:00.000Z");
    expect(sup.listTickets(db)[0]).toMatchObject({ status: "answered", unread: true });
    expect(sup.unreadCount(db)).toBe(1);
    // The same reply pulled twice is stored once.
    db.update(t.settings).set({ supportCursor: null }).run();
    await sync.run();
    expect(sup.ticketView(db, id)!.messages.filter((m) => m.fromAdmin)).toHaveLength(1);

    run(db, (tx) => sup.markSeen(tx, id));
    expect(sup.unreadCount(db)).toBe(0);
  });

  it("a close or reply is pushed with the remote id; offline is silent", async () => {
    const { db } = await seededDb();
    licensed(db);
    const srv = fakeServer();
    const sync = new SupportSync(db, () => {}, srv.fetcher, "http://support.test");
    const id = ask(db);
    await sync.run();
    run(db, (tx) => sup.reply(tx, id, "Thanks, sorted"));
    run(db, (tx) => sup.closeTicket(tx, id));
    await sync.run();
    const sent = srv.requests[1]!.push.tickets[0]!;
    expect(sent).toMatchObject({ remoteId: "R1", status: "closed" });
    expect(sent.messages.map((m) => m.body)).toEqual(["Thanks, sorted"]);
    expect([...srv.tickets.values()][0]!.status).toBe("closed");

    const offline = new SupportSync(db, () => {}, (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch);
    run(db, (tx) => sup.reply(tx, id, "Offline note"));
    expect(await offline.run()).toBe("offline");
    expect(sup.listTickets(db)[0]!.pending).toBe(true);
  });

  it("a change made while the request was out stays pending", async () => {
    const { db } = await seededDb();
    licensed(db);
    const srv = fakeServer();
    const id = ask(db);
    const { req, snapshot } = sup.buildSync(db, { machineId: "m", business: "b", key: "k" });
    const res = (await (await srv.fetcher("x", { method: "POST", body: JSON.stringify(req) })).json()) as SyncResponse;
    run(db, (tx) => sup.reply(tx, id, "Typed during the sync"));
    run(db, (tx) => sup.applySync(tx, snapshot, res));
    const v = sup.ticketView(db, id)!;
    expect(v.pending).toBe(true);
    expect(v.messages.map((m) => m.pending)).toEqual([false, true]);
  });
});

describe("licence key", () => {
  it("is an Ed25519 signature of the machine ID and business name", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const pub = publicKey.export({ type: "spki", format: "der" }).toString("base64");
    const key = sign(null, Buffer.from(licenceMessage("PC-1", "Sajjad Surgical Supply")), privateKey).toString("base64url");
    expect(checkLicence("PC-1", "Sajjad Surgical Supply", key, pub)).toBe(true);
    expect(checkLicence("PC-1", "  Sajjad Surgical Supply ", key, pub)).toBe(true);
    expect(checkLicence("PC-2", "Sajjad Surgical Supply", key, pub)).toBe(false);
    expect(checkLicence("PC-1", "Other Shop", key, pub)).toBe(false);
    expect(checkLicence("PC-1", "Sajjad Surgical Supply", "garbage", pub)).toBe(false);
    expect(checkLicence("PC-1", "Sajjad Surgical Supply", key)).toBe(false); // not signed with the app's key
    expect(machineId()).toMatch(/^([0-9A-F]{4}-){7}[0-9A-F]{4}$/);
  });
});
