/**
 * Support (brief §6.14): labels, limits and the sync wire format. The web app's
 * POST /api/desktop/support/sync accepts SyncRequest and answers SyncResponse.
 */
import { z } from "zod";

export type TicketTopic = "question" | "problem" | "feature" | "account";
export type TicketStatus = "open" | "answered" | "closed";

export const TOPIC_LABEL: Record<TicketTopic, string> = {
  question: "Question",
  problem: "Something isn't working",
  feature: "Idea or request",
  account: "Account or billing",
};
export const STATUS_LABEL: Record<TicketStatus, string> = { open: "Waiting for SURGICOZ", answered: "Answered", closed: "Closed" };

/** The server enforces these too: at most 15 unresolved questions and 20 new ones a day. */
export const MAX_UNRESOLVED = 15;
export const MAX_PER_DAY = 20;

const iso = z.string().max(40);
export const SyncRequest = z.object({
  v: z.literal(1),
  licence: z.object({ machineId: z.string().max(64), business: z.string().max(200), key: z.string().max(200) }),
  push: z.object({
    tickets: z
      .array(
        z.object({
          ref: z.string().max(64),
          remoteId: z.string().max(64).nullable(),
          subject: z.string().min(1).max(120),
          topic: z.enum(["question", "problem", "feature", "account"]),
          status: z.enum(["open", "closed"]),
          messages: z.array(z.object({ ref: z.string().max(64), body: z.string().min(1).max(4000), createdAt: iso })).max(50),
        }),
      )
      .max(30),
  }),
  since: iso.nullable(),
});
export type SyncRequest = z.infer<typeof SyncRequest>;

export const SyncResponse = z.object({
  pushed: z.array(z.object({ ref: z.string(), remoteId: z.string(), number: z.number(), messages: z.array(z.object({ ref: z.string(), remoteId: z.string() })) })),
  rejected: z.array(z.object({ ref: z.string(), reason: z.string() })),
  pull: z.object({
    tickets: z.array(z.object({ remoteId: z.string(), status: z.enum(["open", "answered", "closed"]), lastMessageAt: iso })),
    replies: z.array(z.object({ remoteId: z.string(), ticketRemoteId: z.string(), body: z.string(), createdAt: iso })),
  }),
  cursor: iso,
});
export type SyncResponse = z.infer<typeof SyncResponse>;
