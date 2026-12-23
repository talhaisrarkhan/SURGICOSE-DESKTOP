import { useId, useState } from "react";
import { Modal } from "./Modal";
import { toast } from "./Toaster";

export type FormError = { message: string; field?: string };

/** The save state of a form box: what is being saved, and what the last try complained about. */
export function useForm<R extends { message: string }>(submit: () => Promise<R>, done: (r: R) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await submit();
      toast(r.message);
      done(r);
    } catch (e) {
      const x = e as Error & { field?: string };
      setError({ message: x.message, field: x.field });
      setBusy(false);
    }
  };
  return { busy, error, save, bad: (field: string) => error?.field === field };
}

/** A box with a form: Cancel, Save, and Delete when it edits something. */
export function FormModal({
  title,
  sub,
  onClose,
  form,
  saveLabel = "Save",
  onDelete,
  extra,
  disabled,
  wide,
  children,
}: {
  title: string;
  sub?: React.ReactNode;
  onClose: () => void;
  form: { busy: boolean; error: FormError | null; save: () => Promise<void> };
  saveLabel?: string;
  onDelete?: { label: string; run: () => void };
  extra?: React.ReactNode;
  disabled?: boolean;
  wide?: boolean;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <Modal
      title={title}
      sub={sub}
      onClose={onClose}
      wide={wide}
      footer={
        <>
          {onDelete ? (
            <button
              type="button"
              className="btn btn-outline btn-del mr-auto"
              onClick={() => {
                onClose();
                onDelete.run();
              }}
            >
              {onDelete.label}
            </button>
          ) : null}
          {extra}
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={id} className="btn btn-accent" disabled={form.busy || disabled}>
            {form.busy ? "Saving…" : saveLabel}
          </button>
        </>
      }
    >
      <form
        id={id}
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.save();
        }}
      >
        {children}
        {form.error ? (
          <p className="note note-bad font-semibold" role="alert">
            {form.error.message}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
export const Two = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-3.5">{children}</div>;
