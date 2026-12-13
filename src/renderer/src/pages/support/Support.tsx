import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CloudOff, LifeBuoy, Plus, RefreshCw } from "lucide-react";
import type { SupportTicketView } from "@shared/api";
import { formatDate, formatDateTime, karachiDay } from "@shared/dates";
import { STATUS_LABEL, TOPIC_LABEL, type TicketTopic } from "@shared/support";
import { Field } from "../../components/Field";
import { PageHead } from "../../components/Layout";
import { Modal } from "../../components/Modal";
import { ActionButton, Chip, ClickRow, Table } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { errorField, useApi, useSave } from "../../lib/query";

const TONE = { open: "warn", answered: "ok", closed: undefined } as const;
const PendingChip = () => (
  <Chip>
    <CloudOff size={12} strokeWidth={1.5} className="mr-1 inline align-[-1px]" aria-hidden />
    Will send when you&apos;re online
  </Chip>
);

/** Support (brief §6.14): questions to the SURGICOZ team. ?new=1 asks one; ?t=<id> opens one. */
export function Support() {
  const [sp, setSp] = useSearchParams();
  const q = useApi(["support", "state"], () => window.api.support.state());
  const [syncing, setSyncing] = useState(false);
  const d = q.data;
  const close = () => setSp({}, { replace: true });

  async function syncNow() {
    setSyncing(true);
    try {
      const r = await window.api.support.sync();
      toast(
        r.outcome === "done"
          ? "Up to date with SURGICOZ support"
          : r.outcome === "skipped"
            ? "Questions are sent once the licence key is added"
            : "Couldn't reach SURGICOZ. Your questions are saved and will be sent later.",
        r.outcome !== "done",
      );
      void q.refetch();
    } finally {
      setSyncing(false);
    }
  }

  let modal: React.ReactNode = null;
  if (sp.get("new")) modal = <NewTicketModal onClose={close} onSaved={(id) => setSp({ t: id }, { replace: true })} />;
  else if (sp.get("t")) modal = <TicketModal key={sp.get("t")} id={sp.get("t")!} onClose={close} />;

  return (
    <>
      <PageHead title="Support" sub="Ask the SURGICOZ team a question, report a problem or request a feature. Replies appear here.">
        <button type="button" className="btn btn-outline" disabled={syncing} onClick={() => void syncNow()}>
          <RefreshCw size={16} strokeWidth={1.5} aria-hidden className={syncing ? "animate-spin" : ""} /> Check for replies
        </button>
        <button type="button" className="btn btn-primary" onClick={() => setSp({ new: "1" }, { replace: true })}>
          <Plus size={16} strokeWidth={1.5} aria-hidden /> Ask a question
        </button>
      </PageHead>
      {d && !d.licensed ? <p className="note">Questions are saved on this PC and sent to SURGICOZ once the licence key is added.</p> : null}

      <section className="card" aria-labelledby="h-tk">
        <h2 id="h-tk" className="card-head m-0">
          Your questions
          {d?.syncedAt ? <small className="ml-2 font-normal text-muted">Last checked {formatDateTime(d.syncedAt)}</small> : null}
        </h2>
        {!d ? (
          <p className="note p-[18px]">{q.error ? q.error.message : "Loading…"}</p>
        ) : d.tickets.length === 0 ? (
          <div className="grid place-items-center gap-3 px-6 py-12 text-center">
            <LifeBuoy size={32} strokeWidth={1.25} className="text-muted" aria-hidden />
            <p className="m-0 text-muted">No questions yet. If something is unclear or not working, tell us.</p>
            <button type="button" className="btn btn-outline" onClick={() => setSp({ new: "1" }, { replace: true })}>
              Ask a question
            </button>
          </div>
        ) : (
          <Table head={["Question", "Status", ">Last message"]} empty="">
            {d.tickets.map((tk) => (
              <ClickRow key={tk.id} onOpen={() => setSp({ t: tk.id }, { replace: true })} label={`#${tk.number} ${tk.subject}`}>
                <td>
                  <b className="font-semibold">
                    #{tk.number} {tk.subject}
                  </b>
                  {tk.unread ? (
                    <span className="ml-2 align-middle">
                      <Chip kind="bad">New reply</Chip>
                    </span>
                  ) : null}
                  {tk.pending ? (
                    <span className="ml-2 align-middle">
                      <PendingChip />
                    </span>
                  ) : null}
                  <small className="block max-w-[70ch] truncate text-muted">{tk.last}</small>
                </td>
                <td>
                  <Chip kind={TONE[tk.status]}>{STATUS_LABEL[tk.status]}</Chip>
                </td>
                <td className="r whitespace-nowrap text-muted">{formatDate(karachiDay(new Date(tk.lastMessageAt)))}</td>
              </ClickRow>
            ))}
          </Table>
        )}
      </section>
      {modal}
    </>
  );
}

function NewTicketModal({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({ topic: "question" as TicketTopic, subject: "", body: "" });
  const save = useSave(
    () => window.api.support.open(f),
    (r) => {
      toast(r.message);
      onSaved(r.id);
    },
  );
  const bad = errorField(save.error);
  return (
    <Modal
      title="Ask SURGICOZ support"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="ticket-form" className="btn btn-accent" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Send"}
          </button>
        </>
      }
    >
      <form
        id="ticket-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1.5 text-[13px] text-muted">What is it about?</legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(TOPIC_LABEL) as TicketTopic[]).map((k) => (
              <label key={k} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3.5 has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
                <input type="radio" name="topic" checked={f.topic === k} onChange={() => setF({ ...f, topic: k })} />
                {TOPIC_LABEL[k]}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} invalid={bad === "subject"} required maxLength={120} placeholder="e.g. Bill printed without the tax line" />
        <TextArea label="Message" value={f.body} onChange={(v) => setF({ ...f, body: v })} invalid={bad === "body"} rows={6} placeholder="What happened, on which screen, and what you expected. Bill or batch numbers help." />
        <p className="note m-0">Our reply appears on this Support page. Don&apos;t send passwords.</p>
        {save.error ? <p className="note note-bad">{save.error.message}</p> : null}
      </form>
    </Modal>
  );
}

function TicketModal({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useApi(["support", "ticket", id], () => window.api.support.ticket(id));
  const tk = q.data;
  // Opening a question marks the team's replies as read; refresh the badge and the list.
  useEffect(() => {
    void window.api.support.seen(id).then(() => {
      void qc.invalidateQueries({ queryKey: ["support", "unread"] });
      void qc.invalidateQueries({ queryKey: ["support", "state"] });
    });
  }, [id, qc, tk?.messages.length]);

  if (tk === null) {
    return (
      <Modal title="Question not found" onClose={onClose}>
        <p className="note">This question is not on this PC.</p>
      </Modal>
    );
  }
  if (!tk) return null;
  return (
    <Modal
      title={`#${tk.number} ${tk.subject}`}
      onClose={onClose}
      wide
      footer={tk.status !== "closed" ? <ActionButton run={() => window.api.support.close(tk.id)} label="Mark as sorted" confirm="Close this question?" /> : undefined}
    >
      <p className="note mb-3 flex flex-wrap items-center gap-2">
        {TOPIC_LABEL[tk.topic]}. <Chip kind={TONE[tk.status]}>{STATUS_LABEL[tk.status]}</Chip>
        {tk.pending ? <PendingChip /> : null}
      </p>
      <Thread messages={tk.messages} />
      <div className="mt-4">
        <ReplyForm tk={tk} />
      </div>
    </Modal>
  );
}

const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

/** Your messages on one side, SURGICOZ support's on the other, in Karachi time. */
function Thread({ messages }: { messages: SupportTicketView["messages"] }) {
  return (
    <ol className="m-0 grid list-none gap-3 p-0" aria-label="Messages">
      {messages.map((m) => {
        const mine = !m.fromAdmin;
        return (
          <li key={m.id} className={`grid max-w-[85%] gap-1 ${mine ? "justify-self-end" : "justify-self-start"}`}>
            <span className={`text-[12px] text-muted ${mine ? "text-right" : ""}`}>
              {m.fromAdmin ? "SURGICOZ support" : "You"} · {fmt.format(new Date(m.createdAt))}
              {m.pending ? " · not sent yet" : ""}
            </span>
            <p className={`m-0 whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${mine ? "rounded-br-md bg-accent-soft" : "rounded-bl-md border border-line bg-paper"}`}>{m.body}</p>
          </li>
        );
      })}
    </ol>
  );
}

function ReplyForm({ tk }: { tk: SupportTicketView }) {
  const [body, setBody] = useState("");
  const save = useSave(
    () => window.api.support.reply({ id: tk.id, body }),
    () => setBody(""),
  );
  return (
    <form
      className="grid gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined);
      }}
    >
      <TextArea label={tk.status === "closed" ? "Write again to reopen this question" : "Your reply"} value={body} onChange={setBody} rows={3} invalid={!!save.error} />
      <div className="flex items-center gap-3">
        <button className="btn btn-accent" disabled={save.isPending || !body.trim()}>
          {save.isPending ? "Saving…" : "Send"}
        </button>
        {save.error ? <span className="text-[13px] text-bad">{save.error.message}</span> : null}
      </div>
    </form>
  );
}

function TextArea({ label, value, onChange, rows, invalid, placeholder }: { label: string; value: string; onChange: (v: string) => void; rows: number; invalid?: boolean; placeholder?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea className="input min-h-0 py-2.5" rows={rows} maxLength={4000} value={value} placeholder={placeholder} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)} />
      <small className="text-right text-[12px] text-muted">{value.length} / 4000</small>
    </label>
  );
}
