/**
 * Support questions to the SURGICOZ team (brief §6.14). Everything is saved here first
 * (syncState "pending"); support-sync.ts sends it when the PC is online and pulls replies.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import type { SupportTicketRow, SupportTicketView } from "@shared/api";
import { UserError } from "@shared/errors";
import type { SupportOpenInput } from "@shared/schemas";
import { MAX_PER_DAY, MAX_UNRESOLVED, type SyncRequest, type SyncResponse } from "@shared/support";
import { audit } from "./audit";

const nowIso = () => new Date().toISOString();

const lastBody = sql<string>`(select m.body from support_messages m where m.ticket_id = "support_tickets"."id" order by m.created_at desc, m.rowid desc limit 1)`;
/**
 * A pulled reply clears owner_seen_at; opening the question sets it. So "unread" never
 * compares the server's clock with this PC's.
 */
const unread = sql<number>`("support_tickets"."owner_seen_at" is null and exists (select 1 from support_messages m where m.ticket_id = "support_tickets"."id" and m.from_admin = 1))`;
const pending = sql<number>`("support_tickets"."sync_state" = 'pending' or exists (select 1 from support_messages m where m.ticket_id = "support_tickets"."id" and m.sync_state = 'pending'))`;

/** The owner's questions: answered first, then waiting, then closed; newest activity first. */
export function listTickets(db: DbOrTx): SupportTicketRow[] {
  return db
    .select({
      id: t.supportTickets.id,
      number: t.supportTickets.number,
      subject: t.supportTickets.subject,
      topic: t.supportTickets.topic,
      status: t.supportTickets.status,
      lastMessageAt: t.supportTickets.lastMessageAt,
      last: lastBody,
      unread,
      pending,
    })
    .from(t.supportTickets)
    .orderBy(sql`case ${t.supportTickets.status} when 'answered' then 0 when 'open' then 1 else 2 end`, desc(t.supportTickets.lastMessageAt))
    .all()
    .map((r) => ({ ...r, unread: !!r.unread, pending: !!r.pending }));
}

/** Questions with a reply the owner hasn't opened (the sidebar badge). */
export function unreadCount(db: DbOrTx): number {
  return db.get<{ n: number }>(sql`select count(*) as n from support_tickets where ${unread}`)?.n ?? 0;
}

export function ticketView(db: DbOrTx, id: string): SupportTicketView | null {
  const tk = db.select().from(t.supportTickets).where(eq(t.supportTickets.id, id)).get();
  if (!tk) return null;
  const messages = db
    .select({ id: t.supportMessages.id, fromAdmin: t.supportMessages.fromAdmin, body: t.supportMessages.body, createdAt: t.supportMessages.createdAt, syncState: t.supportMessages.syncState })
    .from(t.supportMessages)
    .where(eq(t.supportMessages.ticketId, id))
    .orderBy(asc(t.supportMessages.createdAt), sql`rowid`)
    .all()
    .map(({ syncState, ...m }) => ({ ...m, pending: syncState === "pending" }));
  return { id: tk.id, number: tk.number, subject: tk.subject, topic: tk.topic, status: tk.status, pending: tk.syncState === "pending" || messages.some((m) => m.pending), messages };
}

/** Opening a question marks the team's replies as read. */
export function markSeen(tx: Tx, id: string) {
  tx.update(t.supportTickets).set({ ownerSeenAt: nowIso() }).where(eq(t.supportTickets.id, id)).run();
}

export function openTicket(tx: Tx, v: SupportOpenInput) {
  const c = tx.get<{ unresolved: number; today: number }>(sql`
    select coalesce(sum(status <> 'closed'), 0) as unresolved,
           coalesce(sum(created_at > ${new Date(Date.now() - 864e5).toISOString()}), 0) as today
    from support_tickets`)!;
  if (c.unresolved >= MAX_UNRESOLVED) throw new UserError(`You already have ${c.unresolved} open questions. Mark the sorted ones, or add to an existing one.`);
  if (c.today >= MAX_PER_DAY) throw new UserError("That is a lot of new questions for one day. Please add to an existing one.");
  const n = (tx.get<{ n: number }>(sql`select coalesce(max(number), 0) + 1 as n from support_tickets`)?.n ?? 1) as number;
  const now = nowIso();
  const tk = tx
    .insert(t.supportTickets)
    .values({ number: n, subject: v.subject, topic: v.topic, lastMessageAt: now, ownerSeenAt: now, createdAt: now, updatedAt: now })
    .returning({ id: t.supportTickets.id })
    .get();
  tx.insert(t.supportMessages).values({ ticketId: tk.id, fromAdmin: false, body: v.body, createdAt: now }).run();
  audit(tx, { action: "support.open", entity: "support_ticket", entityId: tk.id, after: { number: n, subject: v.subject, topic: v.topic } });
  return { id: tk.id, message: `Question #${n} saved` };
}

/** Writing again reopens a question. */
export function reply(tx: Tx, id: string, body: string) {
  const tk = tx.select().from(t.supportTickets).where(eq(t.supportTickets.id, id)).get();
  if (!tk) throw new UserError("Question not found");
  const now = nowIso();
  tx.insert(t.supportMessages).values({ ticketId: id, fromAdmin: false, body, createdAt: now }).run();
  tx.update(t.supportTickets).set({ status: "open", lastMessageAt: now, ownerSeenAt: now, syncState: "pending", updatedAt: now }).where(eq(t.supportTickets.id, id)).run();
  return { id, message: "Message saved" };
}

/** Mark as sorted. */
export function closeTicket(tx: Tx, id: string) {
  const tk = tx.select().from(t.supportTickets).where(eq(t.supportTickets.id, id)).get();
  if (!tk) throw new UserError("Question not found");
  if (tk.status === "closed") return { id, message: "Already closed" };
  tx.update(t.supportTickets).set({ status: "closed", syncState: "pending", updatedAt: nowIso() }).where(eq(t.supportTickets.id, id)).run();
  audit(tx, { action: "support.close", entity: "support_ticket", entityId: id, after: { number: tk.number } });
  return { id, message: `Question #${tk.number} marked as sorted` };
}

/* ------------------------------------------------------------------- sync */

/** What was sent, so a change made while the request was out is not marked as sent. */
export type SyncSnapshot = Map<string, string>;

/** The pending questions and messages (oldest first), and the pull cursor. */
export function buildSync(db: DbOrTx, licence: SyncRequest["licence"]): { req: SyncRequest; snapshot: SyncSnapshot } {
  const tickets = db
    .select()
    .from(t.supportTickets)
    .where(pending)
    .orderBy(asc(t.supportTickets.createdAt))
    .limit(30)
    .all();
  const msgs = tickets.length
    ? db
        .select()
        .from(t.supportMessages)
        .where(and(inArray(t.supportMessages.ticketId, tickets.map((x) => x.id)), eq(t.supportMessages.syncState, "pending"), eq(t.supportMessages.fromAdmin, false)))
        .orderBy(asc(t.supportMessages.createdAt), sql`rowid`)
        .all()
    : [];
  const snapshot: SyncSnapshot = new Map(tickets.map((x) => [x.id, x.updatedAt]));
  const since = db.select({ c: t.settings.supportCursor }).from(t.settings).get()?.c ?? null;
  return {
    snapshot,
    req: {
      v: 1,
      licence,
      since,
      push: {
        tickets: tickets.map((x) => ({
          ref: x.id,
          remoteId: x.remoteId,
          subject: x.subject,
          topic: x.topic,
          status: x.status === "closed" ? "closed" : "open",
          messages: msgs
            .filter((m) => m.ticketId === x.id)
            .slice(0, 50)
            .map((m) => ({ ref: m.id, body: m.body, createdAt: m.createdAt })),
        })),
      },
    },
  };
}

/** Records what the server took, and adds replies and status changes. Returns how many came in. */
export function applySync(tx: Tx, snapshot: SyncSnapshot, res: SyncResponse): number {
  for (const p of res.pushed) {
    const tk = tx.select().from(t.supportTickets).where(eq(t.supportTickets.id, p.ref)).get();
    if (!tk) continue;
    const unchanged = snapshot.get(tk.id) === tk.updatedAt;
    tx.update(t.supportTickets)
      .set({ remoteId: p.remoteId, ...(unchanged ? { syncState: "synced" as const } : {}) })
      .where(eq(t.supportTickets.id, tk.id))
      .run();
    for (const m of p.messages) tx.update(t.supportMessages).set({ remoteId: m.remoteId, syncState: "synced" }).where(eq(t.supportMessages.id, m.ref)).run();
  }

  const byRemote = new Map(
    tx
      .select({ id: t.supportTickets.id, remoteId: t.supportTickets.remoteId, syncState: t.supportTickets.syncState, lastMessageAt: t.supportTickets.lastMessageAt })
      .from(t.supportTickets)
      .where(sql`${t.supportTickets.remoteId} is not null`)
      .all()
      .map((x) => [x.remoteId!, x]),
  );
  let added = 0;
  for (const r of res.pull.replies) {
    const tk = byRemote.get(r.ticketRemoteId);
    if (!tk) continue;
    const seen = tx.select({ id: t.supportMessages.id }).from(t.supportMessages).where(eq(t.supportMessages.remoteId, r.remoteId)).get();
    if (seen) continue;
    tx.insert(t.supportMessages).values({ ticketId: tk.id, fromAdmin: true, body: r.body, createdAt: r.createdAt, remoteId: r.remoteId, syncState: "synced" }).run();
    const last = r.createdAt > tk.lastMessageAt ? r.createdAt : tk.lastMessageAt;
    tx.update(t.supportTickets).set({ lastMessageAt: last, ownerSeenAt: null }).where(eq(t.supportTickets.id, tk.id)).run();
    tk.lastMessageAt = last;
    added++;
  }
  // The server's status wins, except where the owner changed something not yet sent.
  for (const s of res.pull.tickets) {
    const tk = byRemote.get(s.remoteId);
    if (!tk || tk.syncState === "pending") continue;
    const hit = tx
      .update(t.supportTickets)
      .set({ status: s.status })
      .where(and(eq(t.supportTickets.id, tk.id), sql`${t.supportTickets.status} <> ${s.status}`))
      .run();
    added += hit.changes;
  }
  tx.update(t.settings).set({ supportCursor: res.cursor, supportSyncedAt: nowIso() }).where(eq(t.settings.id, 1)).run();
  return added;
}
