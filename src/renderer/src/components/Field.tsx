import { useId } from "react";

/** A labelled text input; `invalid` marks it when the main process rejected this field. */
export function Field({ label, invalid, hint, className, ...rest }: { label: string; invalid?: boolean; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <label className={["field", className].filter(Boolean).join(" ")} htmlFor={id}>
      <span>{label}</span>
      <input id={id} className="input" aria-invalid={invalid || undefined} {...rest} />
      {hint ? <small className="mt-1 block text-[13px] text-muted">{hint}</small> : null}
    </label>
  );
}
