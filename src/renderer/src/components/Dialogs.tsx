import { useSyncExternalStore } from "react";
import { Modal } from "./Modal";
import { toast } from "./Toaster";
import { useState } from "react";

/**
 * Boxes opened from anywhere: `openDialog((close) => <SomeModal onClose={close} />)`. Edit and
 * delete are offered on many screens, so the boxes don't belong to any one of them.
 */
type Entry = { id: number; render: (close: () => void) => React.ReactNode };
let stack: Entry[] = [];
let next = 1;
const subs = new Set<() => void>();
const publish = (s: Entry[]) => {
  stack = s;
  subs.forEach((f) => f());
};

export function openDialog(render: Entry["render"]): void {
  publish([...stack, { id: next++, render }]);
}
export const closeDialogs = () => publish([]);
export const dialogOpen = () => stack.length > 0;

export function DialogHost() {
  const list = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => stack,
  );
  return (
    <>
      {list.map((e) => (
        <div key={e.id}>{e.render(() => publish(stack.filter((x) => x.id !== e.id)))}</div>
      ))}
    </>
  );
}

/** Runs a change and shows its message (with Undo when it can be undone). False when it failed. */
export async function act(fn: () => Promise<{ message: string } | null | void>, opts: { onUndo?: () => void } = {}): Promise<boolean> {
  try {
    const r = await fn();
    if (r) toast(r.message, false, opts.onUndo);
    return true;
  } catch (e) {
    toast((e as Error).message, true);
    return false;
  }
}

type Ask = { title: string; text?: React.ReactNode; yes?: string; danger?: boolean; run: () => Promise<{ message: string } | null | void>; done?: () => void };

/** "Are you sure?" before anything is deleted. */
export function ask(a: Ask): void {
  openDialog((close) => <Confirm {...a} onClose={close} />);
}

function Confirm({ title, text, yes = "Delete", danger = true, run, done, onClose }: Ask & { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            data-autofocus
            className={`btn ${danger ? "btn-danger" : "btn-accent"}`}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              if (await act(run)) {
                onClose();
                done?.();
              } else setBusy(false);
            }}
          >
            {yes}
          </button>
        </>
      }
    >
      {text ? <div className="text-[15px]">{text}</div> : null}
    </Modal>
  );
}
