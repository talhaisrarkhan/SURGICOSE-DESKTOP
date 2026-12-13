import { useId } from "react";

/** A labelled text input; `invalid` marks it when the main process rejected this field. */
export function Field({ label, invalid, className, ...rest }: { label: string; invalid?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <label className={["field", className].filter(Boolean).join(" ")} htmlFor={id}>
      <span>{label}</span>
      <input id={id} className="input" aria-invalid={invalid || undefined} {...rest} />
    </label>
  );
}
