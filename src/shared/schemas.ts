/** Zod schemas for IPC inputs. The main process parses every call with these (rule 7). */
import { z } from "zod";
import { ACCENTS, MODES } from "./appearance";
import { rupees, text } from "./validation";

export const BusinessInput = z.object({
  businessName: text("Business name", 120, true),
  address: text("Address", 200),
  phone: text("Phone", 40),
  openingCash: rupees("Opening cash"),
});
export type BusinessInput = z.input<typeof BusinessInput>;

export const TaxInput = z.object({
  salesTaxEnabled: z.boolean(),
  salesTaxRate: z
    .string()
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, "Sales tax rate: enter a percent like 18 or 17.5")
    .transform((s) => Math.round(Number(s) * 100)),
});
export type TaxInput = z.input<typeof TaxInput>;

export const AppearanceInput = z.object({
  mode: z.enum(MODES.map((m) => m.key) as [string, ...string[]]),
  accent: z.enum(ACCENTS.map((a) => a.key) as [string, ...string[]]),
});

export const ExternalUrl = z.string().url().refine((u) => u.startsWith("https://"), "Only https links can be opened");
