/** Zod schemas for IPC inputs. The main process parses every call with these (rule 7). */
import { z } from "zod";
import { ACCENTS, MODES } from "./appearance";
import { isIsoDay } from "./dates";
import { OTHER_UNIT } from "./stock";
import { rupees, text } from "./validation";

export const BusinessInput = z.object({
  businessName: text("Business name", 120, true),
  address: text("Address", 200),
  phone: text("Phone", 40),
  openingCash: rupees("Opening cash"),
  invoicePrefix: z
    .string()
    .trim()
    .max(12, "Bill numbers start with: at most 12 characters")
    .regex(/^[\w-]*$/, "Bill numbers start with: use letters, numbers and dashes only"),
});
export type BusinessInput = z.input<typeof BusinessInput>;

export const WarrantyInput = z.object({
  warrantyName: text("Name", 80),
  warrantyFather: text("Father's name", 80),
  warrantyCnic: z
    .string()
    .trim()
    .regex(/^(\d{5}-\d{7}-\d)?$/, "CNIC: enter it like 12345-1234567-1"),
  warrantyNotes: text("Notes", 1500),
});
export type WarrantyInput = z.input<typeof WarrantyInput>;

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

/* --------------------------------------------------------------- inventory */

const Id = z.string().uuid("This item no longer exists");

/** A whole number typed in a box ("" counts as 0). */
const count = (label: string, max = 1_000_000) =>
  z
    .string()
    .trim()
    .transform((s, ctx) => {
      if (s === "") return 0;
      if (!/^\d+$/.test(s.replace(/,/g, ""))) {
        ctx.addIssue({ code: "custom", message: `${label}: enter a whole number like 10` });
        return z.NEVER;
      }
      const n = Number(s.replace(/,/g, ""));
      if (n > max) {
        ctx.addIssue({ code: "custom", message: `${label} is too big` });
        return z.NEVER;
      }
      return n;
    });

/** A price that may be left empty (a new product then gets cost + 15%; an existing one keeps its price). */
const optionalPrice = (label: string) =>
  z
    .string()
    .trim()
    .pipe(z.union([z.literal("").transform(() => null), rupees(label)]));

const isoDayOrEmpty = z
  .string()
  .trim()
  .refine((s) => s === "" || isIsoDay(s), "Expiry date: pick a real date")
  .transform((s) => (s === "" ? null : s));

const productFields = {
  name: text("Name", 160, true),
  sku: text("Code or barcode", 60, true).refine((s) => !/\s/.test(s), "Code or barcode can't have spaces"),
  categoryId: z.string().min(1, "Choose a category"),
  unit: z.string().trim().min(1, "Choose a unit").max(40),
  unitOther: text("Unit", 40),
  cost: rupees("Cost"),
  hospital: optionalPrice("Hospital price"),
  pharmacy: optionalPrice("Pharmacy price"),
  minStock: count("Minimum stock"),
  batchNo: text("Batch no.", 60),
  expiryDate: isoDayOrEmpty,
};

const toProduct = <T extends z.infer<z.ZodObject<typeof productFields>>>(i: T) => {
  const unit = i.unit === OTHER_UNIT ? i.unitOther : i.unit;
  return { ...i, unit };
};
const unitTyped = (i: { unit: string }) => i.unit !== "";

export const NewProductInput = z
  .object({ ...productFields, qty: count("Stock in hand now") })
  .transform(toProduct)
  .refine(unitTyped, { message: "Type the unit", path: ["unitOther"] });
export type NewProductInput = z.input<typeof NewProductInput>;
export type NewProduct = z.output<typeof NewProductInput>;

export const EditProductInput = z
  // qty: stock in hand, only for a product with no stock yet (e.g. the starting product list).
  .object({ id: Id, ...productFields, qty: count("Stock in hand now").optional() })
  .transform(toProduct)
  .refine(unitTyped, { message: "Type the unit", path: ["unitOther"] });
export type EditProductInput = z.input<typeof EditProductInput>;
export type EditProduct = z.output<typeof EditProductInput>;

export const IdInput = Id;

const optionalMoney = (label: string) => rupees(label).optional();
export const PriceEditsInput = z.array(z.object({ id: Id, cost: optionalMoney("Cost"), hospital: optionalMoney("Hospital price"), pharmacy: optionalMoney("Pharmacy price") })).max(5000);
export type PriceEdits = z.output<typeof PriceEditsInput>;

export const AddStockInput = z.object({
  productId: Id,
  qty: count("How many to add").refine((n) => n > 0, "Enter how many to add"),
  cost: rupees("Cost of one"),
  batchNo: text("Batch number", 60),
  expiryDate: isoDayOrEmpty,
});
export type AddStock = z.output<typeof AddStockInput>;

export const EditBatchInput = z.object({
  id: Id,
  batchNo: text("Batch number", 60),
  expiryDate: isoDayOrEmpty,
  counted: z
    .string()
    .refine((s) => s.trim() !== "", "Enter how many are on the shelf")
    .pipe(count("Counted on the shelf")),
  why: z.enum(["Counted", "Damaged", "Lost", "Found"]),
});
export type EditBatch = z.output<typeof EditBatchInput>;

export const WriteOffInput = z.object({ id: Id, why: z.enum(["Expired", "Damaged", "Lost", "Counted wrong"]) });

export const EditStockChangeInput = z.object({
  id: Id,
  qty: z
    .string()
    .trim()
    .regex(/^[-+]?\d{1,7}$/, "Change in stock: enter a whole number like 5 or -5")
    .transform(Number),
  day: z.string().refine(isIsoDay, "Date: pick a date"),
  note: text("Reason", 120, true),
});
export type EditStockChange = z.output<typeof EditStockChangeInput>;

export const CategoriesInput = z
  .array(z.object({ id: Id.optional(), name: text("Category name", 60, true) }))
  .min(1, "You need at least one category")
  .max(200);
export type CategoriesInput = z.input<typeof CategoriesInput>;

export const DeleteCategoryInput = z.object({ id: Id, moveToId: Id.nullable() });

/* --------------------------------------------------------------- purchases */

const day = (label: string) => z.string().trim().refine(isIsoDay, `${label}: pick a date`);
const optionalDay = (label: string) => z.string().trim().refine((s) => s === "" || isIsoDay(s), `${label}: pick a real date`).transform((s) => (s === "" ? null : s));
export const METHODS = ["cash", "jazzcash", "bank"] as const;

export const SupplierInput = z.object({
  name: text("Name", 120, true),
  address: text("Address", 200),
  phone: text("Phone", 40),
  openingBalance: rupees("Opening balance", { allowNegative: true }),
});
export type SupplierInput = z.output<typeof SupplierInput>;
export const EditSupplierInput = SupplierInput.extend({ id: Id });

/** A payment to, or a refund from, a wholesaler. */
export const MoneyInput = z.object({
  supplierId: Id,
  amount: rupees("Amount", { min: 1 }),
  method: z.enum(METHODS, { message: "Choose how the money was paid" }),
  date: day("Date"),
  note: text("Note", 200),
});
export type MoneyInput = z.output<typeof MoneyInput>;

export const NewPoInput = z.object({
  supplierId: z.string().min(1, "Choose a wholesaler"),
  date: day("Date"),
  lines: z
    .array(
      z.object({
        productId: Id,
        qty: count("Quantity").refine((n) => n > 0, "Each item needs a quantity above 0"),
        rate: rupees("Rate"),
      }),
    )
    .max(500),
});
export type NewPoInput = z.output<typeof NewPoInput>;

export const ReceiveInput = z.object({
  id: Id,
  billRef: text("Bill no.", 60),
  date: day("Date received"),
  lines: z.array(
    z.object({
      lineId: Id,
      qtyReceived: count("Qty received"),
      rate: rupees("Rate"),
      batchNo: text("Batch no.", 60),
      mfgDate: optionalDay("Made on"),
      expiryDate: optionalDay("Expiry date"),
    }),
  ),
});
export type ReceiveInput = z.output<typeof ReceiveInput>;

/** A whole purchase from the one-page form. ordered: on the way. received: it is here. */
export const PurchaseInput = z.object({
  id: Id.optional(),
  supplierId: z.string().min(1, "Choose the wholesaler"),
  billRef: text("Their bill number", 60),
  date: day("Date"),
  status: z.enum(["ordered", "received"]),
  lines: z
    .array(
      z.object({
        productId: Id,
        qty: count("Quantity").refine((n) => n > 0, "Each item needs a quantity above 0"),
        rate: rupees("Rate"),
        batchNo: text("Batch no.", 60),
        expiryDate: optionalDay("Expiry date"),
      }),
    )
    .min(1, "Add at least one product")
    .max(500),
});
export type PurchaseInput = z.output<typeof PurchaseInput>;

export const SupplierReturnInput = z.object({
  supplierId: Id,
  date: day("Date"),
  note: text("Reason or note", 200),
  lines: z.array(z.object({ batchId: Id, qty: count("Quantity") })).max(500),
});
export type SupplierReturnInput = z.output<typeof SupplierReturnInput>;
export const EditSupplierReturnInput = SupplierReturnInput.extend({ id: Id });

/* ---------------------------------------------------------- customers, sales */

export const CustomerInput = z.object({
  name: text("Name", 120, true),
  type: z.enum(["hospital", "pharmacy", "person"], { message: "Choose hospital, pharmacy or person" }),
  location: text("Location", 120),
  phone: text("Phone", 40),
  whatsapp: text("WhatsApp", 40),
  email: z
    .string()
    .trim()
    .max(120)
    .refine((s) => s === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), "Email: check the address"),
  /** What they owed before SURGICOZ; left alone when missing. */
  openingBalance: rupees("Opening balance", { allowNegative: true }).optional(),
});
export type CustomerInput = z.output<typeof CustomerInput>;
export const EditCustomerInput = CustomerInput.extend({ id: Id });

export const CustomerPaymentInput = z.object({
  customerId: Id,
  amount: rupees("Amount"),
  taxDeducted: rupees("Income tax deducted"),
  method: z.enum(METHODS, { message: "Choose how the money was paid" }),
  date: day("Date"),
  note: text("Note", 200),
});
export type CustomerPaymentInput = z.output<typeof CustomerPaymentInput>;

export const SaleInput = z.object({
  customerId: z.string().min(1, "Choose a customer"),
  lines: z
    .array(
      z.object({
        productId: Id,
        qty: count("Quantity").refine((n) => n > 0, "Each line needs a quantity above 0"),
        unitPrice: rupees("Price"),
        batchId: Id.nullable(),
      }),
    )
    .min(1, "The bill is empty")
    .max(300),
  discount: rupees("Discount"),
  method: z.enum(["cash", "jazzcash", "bank", "credit"], { message: "Choose how the bill is paid" }),
  advance: rupees("Advance"),
  note: text("Note", 200),
  /** The customer order this bill was made from (marked billed when it saves). */
  orderId: Id.nullable().optional(),
});
export type SaleInput = z.output<typeof SaleInput>;
export const EditSaleInput = SaleInput.extend({ id: Id, date: day("Bill date") });

export const BillsQuery = z.object({ q: z.string().max(200), filter: z.enum(["all", "today", "week", "credit", "cash", "jazzcash", "bank"]), page: z.number().int().min(0) });
export type BillsQuery = z.output<typeof BillsQuery>;

/** "Hold": the bill being made, kept whole as JSON (only the screen reads it back). */
export const HoldInput = z.object({
  customerId: Id.nullable(),
  orderId: Id.nullable().optional(),
  cart: z.string().max(200_000),
  lines: z.array(z.object({ productId: Id, qty: z.number().int().min(1).max(1_000_000), unitPrice: z.number().int().min(0) })).min(1, "The bill is empty").max(300),
});
export type HoldInput = z.output<typeof HoldInput>;

export const ReturnInput = z.object({
  saleId: Id,
  /** damaged: credited, then written off instead of going back on sale. */
  lines: z.array(z.object({ saleLineId: Id, qty: count("Quantity"), damaged: z.boolean().default(false) })).max(300),
  refundMethod: z.enum(METHODS),
  note: text("Note", 200),
  /** Missing: today (or, when editing, the day it had). */
  date: day("Date").optional(),
});
export type ReturnInput = z.output<typeof ReturnInput>;
export const EditReturnInput = ReturnInput.omit({ saleId: true }).extend({ id: Id });

export const ExpenseInput = z.object({
  date: day("Date"),
  title: text("What it was for", 120, true),
  amount: rupees("Amount"),
  method: z.enum(METHODS, { message: "Choose how it was paid" }),
});
export type ExpenseInput = z.output<typeof ExpenseInput>;
export const EditExpenseInput = ExpenseInput.extend({ id: Id });

/** Changes a payment (from a customer, to a wholesaler, or back from one). */
export const EditMoneyInput = z.object({
  id: Id,
  amount: rupees("Amount"),
  taxDeducted: rupees("Income tax deducted"),
  method: z.enum(METHODS, { message: "Choose how the money was paid" }),
  date: day("Date"),
  note: text("Note", 200),
});
export type EditMoneyInput = z.output<typeof EditMoneyInput>;

export const BIN_KINDS = ["sale", "return", "product", "customer", "supplier", "purchase", "sent_back", "payment", "expense", "stock", "category"] as const;
export const BinInput = z.object({ kind: z.enum(BIN_KINDS), id: Id });

export const ReportQuery = z.object({ kind: z.enum(["daily", "7", "30", "90", "custom"]), end: day("Date"), start: day("From").optional() });

export const SupportOpenInput = z.object({
  topic: z.enum(["question", "problem", "feature", "account"], { message: "Choose a topic" }),
  subject: text("Subject", 120, true),
  body: z.string().trim().min(1, "Write your message").max(4000, "Message: at most 4000 characters"),
});
export type SupportOpenInput = z.output<typeof SupportOpenInput>;
export const SupportReplyInput = z.object({ id: Id, body: z.string().trim().min(1, "Write your message").max(4000, "Message: at most 4000 characters") });

export const LicenceInput = z.object({
  business: text("Business name", 200, true),
  key: z.string().trim().min(1, "Paste the licence key").max(200, "That is too long for a licence key"),
});

export const LabelsInput = z.object({ batchId: Id.nullable().optional(), productId: Id.nullable().optional() });
export const SearchInput = z.string().max(200);

export const PrinterInput = z.object({ defaultPrinter: z.string().max(200).nullable(), printOnSave: z.boolean() });
export type PrinterInput = z.output<typeof PrinterInput>;

/* ------------------------------------------- price list, customer screen, orders */

export const PriceListInput = z.object({ type: z.enum(["hospital", "pharmacy"]) });
export const PriceListExcelInput = PriceListInput.extend({
  categoryId: Id.nullable(),
  inStockOnly: z.boolean(),
  forName: z.string().trim().max(120),
});
export type PriceListExcelInput = z.output<typeof PriceListExcelInput>;

/** Staff open the customer screen for a customer (null: walk-in). */
export const CustomerScreenInput = z.object({ customerId: Id.nullable() });

/** An order from the customer screen. Prices are NOT sent: the app prices it. */
export const KioskOrderInput = z.object({
  name: z.string().trim().max(60, "Name: at most 60 characters"),
  note: text("Note", 200),
  lines: z
    .array(z.object({ productId: Id, qty: z.number().int().min(1, "Each item needs a quantity").max(100_000) }))
    .min(1, "Your order is empty")
    .max(200),
});
export type KioskOrderInput = z.output<typeof KioskOrderInput>;
