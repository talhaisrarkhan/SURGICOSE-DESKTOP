import { z } from "zod";
import { parseRupees } from "./money";

/** A rupee amount typed by a person → integer paisa. Empty counts as 0. */
export const rupees = (label: string, opts: { min?: number; allowNegative?: boolean } = {}) =>
  z
    .string()
    .trim()
    .transform((s, ctx) => {
      const p = s === "" ? 0 : parseRupees(s);
      if (p === null) {
        ctx.addIssue({ code: "custom", message: `${label}: enter an amount like 1250 or 20.50` });
        return z.NEVER;
      }
      if (!opts.allowNegative && p < 0) {
        ctx.addIssue({ code: "custom", message: `${label} can't be negative` });
        return z.NEVER;
      }
      if (opts.min !== undefined && p < opts.min) {
        ctx.addIssue({ code: "custom", message: `${label} must be more than zero` });
        return z.NEVER;
      }
      return p;
    });

/** Text from a form; trimmed, with a max length. */
export const text = (label: string, max: number, required = false) => {
  const base = z.string().trim().max(max, `${label} is too long (max ${max} characters)`);
  return required ? base.min(1, `Enter the ${label.toLowerCase()}`) : base;
};
