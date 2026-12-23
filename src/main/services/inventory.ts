/**
 * Inventory changes (brief §6.5): products, categories, stop sale / release / write off,
 * and product photos. Every function takes a transaction and is synchronous, so the caller
 * runs it inside one `db.transaction` (rule 2). Stock only changes through moveStock.
 */
import { and, asc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { isExpired, type IsoDay } from "@shared/dates";
import { UserError, isUniqueViolation } from "@shared/errors";
import { DEFAULT_MARKUP_PCT, markupToWholeRupee } from "@shared/money";
import type { AddStock, EditBatch, EditProduct, EditStockChange, NewProduct, PriceEdits } from "@shared/schemas";
import { NOT_RECORDED } from "@shared/stock";
import type { Tx } from "../db/client";
import { batches, binHidden, categories, productImages, products, stockMoves } from "../db/schema";
import { audit, diff } from "./audit";
import { assertLeft, reviveBatches } from "./doc-stock";
import type { ProcessedImage } from "./images";
import { moveStock } from "./stock-moves";

const nowIso = () => new Date().toISOString();
const SKU_TAKEN = "That code is already used by another product";

/* ------------------------------------------------------------ products */

function assertCategory(tx: Tx, id: string) {
  const c = tx
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, id), isNull(categories.deletedAt)))
    .get();
  if (!c) throw new UserError("Choose a category", "categoryId");
}

function assertSkuFree(tx: Tx, sku: string, exceptId?: string) {
  const hit = tx
    .select({ id: products.id, deletedAt: products.deletedAt })
    .from(products)
    .where(and(sql`lower(${products.sku}) = lower(${sku})`, exceptId ? ne(products.id, exceptId) : undefined))
    .get();
  if (hit) throw new UserError(hit.deletedAt ? "That code belonged to a product you deleted. Use a different code." : SKU_TAKEN, "sku");
}

type PriceInput = { cost: number; hospital: number | null; pharmacy: number | null };

/** For a new product, an empty hospital or pharmacy price means cost + 15%, rounded to whole rupees. */
const priceFields = (i: PriceInput) => ({
  costPrice: i.cost,
  hospitalPrice: i.hospital ?? markupToWholeRupee(i.cost, DEFAULT_MARKUP_PCT),
  pharmacyPrice: i.pharmacy ?? markupToWholeRupee(i.cost, DEFAULT_MARKUP_PCT),
});

/** Adds a product, with any stock in hand as one opening batch. */
export function createProduct(tx: Tx, i: NewProduct, today: IsoDay) {
  assertCategory(tx, i.categoryId);
  assertSkuFree(tx, i.sku);
  let p: typeof products.$inferSelect;
  try {
    p = tx
      .insert(products)
      .values({
        sku: i.sku,
        name: i.name,
        categoryId: i.categoryId,
        unit: i.unit,
        ...priceFields(i),
        minStock: i.minStock,
        hasExpiry: i.expiryDate !== null,
        priceIsEstimate: false,
      })
      .returning()
      .get();
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError(SKU_TAKEN, "sku");
    throw e;
  }
  audit(tx, { action: "product.create", entity: "product", entityId: p.id, after: p });
  if (i.qty > 0) {
    const b = tx
      .insert(batches)
      .values({ productId: p.id, batchNo: i.batchNo || NOT_RECORDED, expiryDate: i.expiryDate, qtyOnHand: 0, cost: p.costPrice })
      .returning({ id: batches.id })
      .get();
    moveStock(tx, { batchId: b.id, qty: i.qty, reason: "opening", refTable: "products", refId: p.id, note: "Stock in hand when added" });
  }
  const expired = i.qty > 0 && isExpired(i.expiryDate, today);
  return {
    id: p.id,
    expiredStock: expired,
    message: expired ? `${p.name} added. Its expiry date has passed, so this stock is blocked from sale.` : `${p.name} added`,
  };
}

/**
 * Edits a product. A batch number or expiry date typed in the form is set on all of its
 * sellable stock (status ok, qty > 0); an empty field leaves the batches as they are.
 * An empty sale price keeps the one it has; it is never worked out again. Typing one makes
 * the prices the shop's own, no longer an estimate.
 */
export function updateProduct(tx: Tx, i: EditProduct, today: IsoDay) {
  const cur = tx.select().from(products).where(eq(products.id, i.id)).get();
  if (!cur || cur.deletedAt) throw new UserError("This product no longer exists");
  assertCategory(tx, i.categoryId);
  assertSkuFree(tx, i.sku, i.id);

  const next = {
    sku: i.sku,
    name: i.name,
    categoryId: i.categoryId,
    unit: i.unit,
    costPrice: i.cost,
    hospitalPrice: i.hospital ?? cur.hospitalPrice,
    pharmacyPrice: i.pharmacy ?? cur.pharmacyPrice,
    minStock: i.minStock,
    hasExpiry: i.expiryDate ? true : cur.hasExpiry,
    priceIsEstimate: cur.priceIsEstimate && i.hospital === null && i.pharmacy === null,
  };
  const d = diff(cur, next);
  if (d.changed) {
    try {
      tx.update(products).set(next).where(eq(products.id, i.id)).run();
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError(SKU_TAKEN, "sku");
      throw e;
    }
    const priceChanged = ["costPrice", "hospitalPrice", "pharmacyPrice"].some((k) => k in d.after);
    audit(tx, { action: priceChanged ? "product.price_change" : "product.update", entity: "product", entityId: i.id, before: d.before, after: d.after });
  }

  let batchesChanged = 0;
  if (i.batchNo || i.expiryDate) {
    const live = tx
      .select()
      .from(batches)
      .where(and(eq(batches.productId, i.id), eq(batches.status, "ok"), gt(batches.qtyOnHand, 0)))
      .all();
    const set: { batchNo?: string; expiryDate?: string } = {};
    if (i.batchNo) set.batchNo = i.batchNo;
    if (i.expiryDate) set.expiryDate = i.expiryDate;
    const changed = live.filter((b) => (set.batchNo && b.batchNo !== set.batchNo) || (set.expiryDate && b.expiryDate !== set.expiryDate));
    if (changed.length) {
      tx.update(batches)
        .set({ ...set, updatedAt: nowIso() })
        .where(
          inArray(
            batches.id,
            changed.map((b) => b.id),
          ),
        )
        .run();
      audit(tx, {
        action: "batch.bulk_update",
        entity: "product",
        entityId: i.id,
        before: changed.map((b) => ({ id: b.id, batchNo: b.batchNo, expiryDate: b.expiryDate })),
        after: set,
      });
      batchesChanged = changed.length;
    }
  }
  // Stock in hand for a product that has none yet: one opening batch at the cost price, the
  // same as when a product is added (no wholesaler, so nothing is owed).
  const added = i.qty ?? 0;
  if (added > 0) {
    const held = tx
      .select({ n: sql<number>`coalesce(sum(${batches.qtyOnHand}), 0)` })
      .from(batches)
      .where(and(eq(batches.productId, i.id), ne(batches.status, "written_off")))
      .get()!.n;
    if (held > 0) throw new UserError("This product already has stock. Add more with Add stock, or with a purchase.", "qty");
    const b = tx
      .insert(batches)
      .values({ productId: i.id, batchNo: i.batchNo || NOT_RECORDED, expiryDate: i.expiryDate, qtyOnHand: 0, cost: next.costPrice })
      .returning({ id: batches.id })
      .get();
    moveStock(tx, { batchId: b.id, qty: added, reason: "opening", refTable: "products", refId: i.id, note: "Stock in hand when entered" });
    audit(tx, { action: "stock.opening", entity: "product", entityId: i.id, after: { batchId: b.id, qty: added, batchNo: i.batchNo || NOT_RECORDED, expiryDate: i.expiryDate } });
  }
  const expired = isExpired(i.expiryDate, today);
  const changed = d.changed || batchesChanged > 0 || added > 0;
  return {
    id: i.id,
    changed,
    expiredStock: expired,
    message: !changed ? "Nothing changed" : expired ? `${i.name} saved. Its expiry date has passed, so this stock is now blocked from sale.` : `${i.name} saved`,
  };
}

/** Saves many prices at once ("Edit prices"). Only the boxes that were changed are sent. */
export function savePrices(tx: Tx, rows: PriceEdits) {
  let n = 0;
  for (const { id, ...v } of rows) {
    const cur = tx.select().from(products).where(eq(products.id, id)).get();
    if (!cur || cur.deletedAt) throw new UserError("A product was deleted meanwhile. Open the page again.");
    const next = {
      ...(v.cost === undefined ? {} : { costPrice: v.cost }),
      ...(v.hospital === undefined ? {} : { hospitalPrice: v.hospital }),
      ...(v.pharmacy === undefined ? {} : { pharmacyPrice: v.pharmacy }),
      // A sale price the shop typed is theirs from now on: it never follows the cost again.
      ...(v.hospital === undefined && v.pharmacy === undefined ? {} : { priceIsEstimate: false }),
    };
    const d = diff(cur, next);
    if (!d.changed) continue;
    tx.update(products).set(next).where(eq(products.id, id)).run();
    audit(tx, { action: "product.price_change", entity: "product", entityId: id, before: { name: cur.name, ...d.before }, after: d.after });
    n++;
  }
  return { changed: n, message: n ? `Prices of ${n} product${n === 1 ? "" : "s"} changed` : "Nothing changed" };
}

/** Deletes a product (soft): it leaves the sale screen and inventory with its stock; bills keep it, and it can be put back. */
export function deleteProduct(tx: Tx, id: string) {
  const p = tx.select().from(products).where(eq(products.id, id)).get();
  if (!p || p.deletedAt) throw new UserError("This product was already deleted");
  tx.update(products).set({ deletedAt: nowIso() }).where(eq(products.id, id)).run();
  audit(tx, { action: "product.delete", entity: "product", entityId: id, before: { name: p.name, sku: p.sku, inStock: onHand(tx, id) } });
  return { id, message: `${p.name} deleted` };
}

export function restoreProduct(tx: Tx, id: string) {
  const p = tx.select().from(products).where(eq(products.id, id)).get();
  if (!p?.deletedAt) throw new UserError("This product is not deleted");
  tx.update(products).set({ deletedAt: null }).where(eq(products.id, id)).run();
  audit(tx, { action: "product.restore", entity: "product", entityId: id, after: { name: p.name, sku: p.sku } });
  return { id, message: `${p.name} put back` };
}

const onHand = (tx: Tx, productId: string) =>
  tx
    .select({ n: sql<number>`coalesce(sum(${batches.qtyOnHand}), 0)` })
    .from(batches)
    .where(eq(batches.productId, productId))
    .get()!.n;

/**
 * Adds stock the shop already has as a new batch (nothing is owed for it). Stock from a
 * wholesaler comes in through Purchases, so what is owed stays right.
 */
export function addStock(tx: Tx, v: AddStock, today: IsoDay) {
  const p = tx.select().from(products).where(eq(products.id, v.productId)).get();
  if (!p || p.deletedAt) throw new UserError("This product no longer exists");
  const b = tx
    .insert(batches)
    .values({ productId: p.id, batchNo: v.batchNo || NOT_RECORDED, expiryDate: v.expiryDate, qtyOnHand: 0, cost: v.cost })
    .returning({ id: batches.id })
    .get();
  moveStock(tx, { batchId: b.id, qty: v.qty, reason: "opening", refTable: "products", refId: p.id, note: "Stock added", day: today });
  if (v.expiryDate && !p.hasExpiry) tx.update(products).set({ hasExpiry: true }).where(eq(products.id, p.id)).run();
  audit(tx, { action: "stock.add", entity: "product", entityId: p.id, after: { name: p.name, ...v } });
  return { id: p.id, message: `${v.qty} added to ${p.name}${isExpired(v.expiryDate, today) ? ". Its expiry date has passed, so it can't be sold" : ""}` };
}

/* -------------------------------------------------------------- photos */

/** Replaces the product's photo with the owner's own picture. */
export function setPhoto(tx: Tx, id: string, img: ProcessedImage) {
  const p = tx.select().from(products).where(eq(products.id, id)).get();
  if (!p || p.deletedAt) throw new UserError("This product no longer exists");
  const row = { large: img.large, thumb: img.thumb, width: img.width, height: img.height, sourceUrl: "upload", license: "", attribution: "", updatedAt: nowIso() };
  tx.insert(productImages)
    .values({ productId: id, ...row })
    .onConflictDoUpdate({ target: productImages.productId, set: row })
    .run();
  tx.update(products)
    .set({ imageVersion: p.imageVersion + 1 })
    .where(eq(products.id, id))
    .run();
  audit(tx, { action: "product.photo", entity: "product", entityId: id, after: { width: img.width, height: img.height } });
  return { id, message: `Photo saved for ${p.name}` };
}

/** Removes the photo (own or example). The version still goes up, so no screen shows the old one. */
export function removePhoto(tx: Tx, id: string) {
  const p = tx.select().from(products).where(eq(products.id, id)).get();
  if (!p || p.deletedAt) throw new UserError("This product no longer exists");
  const had = tx.delete(productImages).where(eq(productImages.productId, id)).returning({ src: productImages.sourceUrl }).get();
  if (!had) throw new UserError("This product has no photo");
  tx.update(products)
    .set({ imageVersion: p.imageVersion + 1 })
    .where(eq(products.id, id))
    .run();
  audit(tx, { action: "product.photo_remove", entity: "product", entityId: id, before: { sourceUrl: had.src } });
  return { id, message: "Photo removed" };
}

/* ---------------------------------------------------------- categories */

export type CategoryRow = { id?: string; name: string };

/** Saves renames and new categories from the category manager in one go. */
export function saveCategories(tx: Tx, rows: CategoryRow[]) {
  const active = tx.select().from(categories).where(isNull(categories.deletedAt)).orderBy(asc(categories.sortOrder)).all();
  const byId = new Map(active.map((c) => [c.id, c]));
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.id && !byId.has(r.id)) throw new UserError("A category was changed elsewhere. Close this window and open it again.");
    const k = r.name.toLowerCase();
    if (seen.has(k)) throw new UserError(`Two categories are called "${r.name}"`);
    seen.add(k);
  }
  for (const c of active) if (!rows.some((r) => r.id === c.id) && seen.has(c.name.toLowerCase())) throw new UserError(`"${c.name}" already exists`);

  let order = Math.max(-1, ...active.map((c) => c.sortOrder));
  let n = 0;
  try {
    for (const r of rows) {
      const cur = r.id ? byId.get(r.id) : undefined;
      if (cur) {
        if (cur.name !== r.name) {
          tx.update(categories).set({ name: r.name, updatedAt: nowIso() }).where(eq(categories.id, cur.id)).run();
          audit(tx, { action: "category.rename", entity: "category", entityId: cur.id, before: { name: cur.name }, after: { name: r.name } });
          n++;
        }
      } else {
        const c = tx
          .insert(categories)
          .values({ name: r.name, sortOrder: ++order })
          .returning()
          .get();
        audit(tx, { action: "category.create", entity: "category", entityId: c.id, after: { name: c.name } });
        n++;
      }
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("Category names must be different");
    throw e;
  }
  return { changed: n, message: n ? "Categories saved" : "Nothing changed" };
}

/** Soft-deletes a category, moving its products to another one. The last category can't go. */
export function deleteCategory(tx: Tx, id: string, moveToId: string | null) {
  const active = tx.select().from(categories).where(isNull(categories.deletedAt)).all();
  const cat = active.find((c) => c.id === id);
  if (!cat) throw new UserError("This category was already deleted");
  if (active.length < 2) throw new UserError("You need at least one category");
  // Deleted products move too, so nothing ever points at a deleted category.
  const used = tx.select({ id: products.id, deletedAt: products.deletedAt }).from(products).where(eq(products.categoryId, id)).all();
  let to: (typeof active)[number] | undefined;
  if (used.length) {
    to = active.find((c) => c.id === moveToId && c.id !== id);
    if (!to) throw new UserError("Choose where to move its products");
    tx.update(products).set({ categoryId: to.id }).where(eq(products.categoryId, id)).run();
  }
  tx.update(categories).set({ deletedAt: nowIso() }).where(eq(categories.id, id)).run();
  const live = used.filter((u) => !u.deletedAt).length;
  audit(tx, {
    action: "category.delete",
    entity: "category",
    entityId: id,
    before: { name: cat.name, products: live },
    after: to ? { movedTo: to.name } : null,
  });
  return { message: live && to ? `${cat.name} deleted. ${live} product${live === 1 ? "" : "s"} moved to ${to.name}.` : `${cat.name} deleted` };
}

export function restoreCategory(tx: Tx, id: string) {
  const c = tx.select().from(categories).where(eq(categories.id, id)).get();
  if (!c?.deletedAt) throw new UserError("This category is not deleted");
  try {
    tx.update(categories).set({ deletedAt: null }).where(eq(categories.id, id)).run();
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError(`There is already a category called "${c.name}"`);
    throw e;
  }
  audit(tx, { action: "category.restore", entity: "category", entityId: id, after: { name: c.name } });
  return { id, message: `Category ${c.name} put back` };
}

/* ------------------------------------------------------- batch actions */

function getBatch(tx: Tx, id: string) {
  const b = tx.select().from(batches).where(eq(batches.id, id)).get();
  if (!b) throw new UserError("Batch not found");
  return b;
}

const sameBatchNo = (b: { productId: string; batchNo: string }) => and(eq(batches.productId, b.productId), sql`lower(${batches.batchNo}) = lower(${b.batchNo})`);

/** Stop sale: blocks every batch of this product with the same batch number (§5). */
export function stopSale(tx: Tx, batchId: string) {
  const b = getBatch(tx, batchId);
  const hit = tx
    .update(batches)
    .set({ status: "stopped", updatedAt: nowIso() })
    .where(and(sameBatchNo(b), eq(batches.status, "ok")))
    .returning({ id: batches.id })
    .all();
  if (!hit.length) throw new UserError(`Batch ${b.batchNo} is not for sale right now`);
  audit(tx, { action: "batch.stop_sale", entity: "batch", entityId: batchId, before: { status: "ok" }, after: { status: "stopped", batches: hit.map((x) => x.id) } });
  return { message: `Sale stopped for batch ${b.batchNo}` };
}

/** Release: unblocks every stopped batch of this product with the same batch number. */
export function releaseSale(tx: Tx, batchId: string) {
  const b = getBatch(tx, batchId);
  const hit = tx
    .update(batches)
    .set({ status: "ok", updatedAt: nowIso() })
    .where(and(sameBatchNo(b), eq(batches.status, "stopped")))
    .returning({ id: batches.id })
    .all();
  if (!hit.length) throw new UserError(`Batch ${b.batchNo} is not stopped`);
  audit(tx, { action: "batch.release", entity: "batch", entityId: batchId, before: { status: "stopped" }, after: { status: "ok", batches: hit.map((x) => x.id) } });
  return { message: `Batch ${b.batchNo} is for sale again` };
}

/** Take off the shelf: every remaining unit of the batch leaves stock, and counts as lost in Reports. */
export function writeOff(tx: Tx, batchId: string, why = "Written off", today?: IsoDay) {
  const b = getBatch(tx, batchId);
  if (b.status === "written_off" || b.qtyOnHand <= 0) throw new UserError("This batch has no stock to write off");
  const qty = b.qtyOnHand;
  moveStock(tx, { batchId, qty: -qty, reason: "write_off", refTable: "batches", refId: batchId, note: why, day: today });
  tx.update(batches).set({ status: "written_off", updatedAt: nowIso() }).where(eq(batches.id, batchId)).run();
  audit(tx, { action: "batch.write_off", entity: "batch", entityId: batchId, before: { status: b.status, qty }, after: { status: "written_off", qty: 0, why } });
  return { message: `Wrote off ${qty} from batch ${b.batchNo}` };
}

/** Edits a batch: its number, its expiry, and how many are really on the shelf. */
export function editBatch(tx: Tx, v: EditBatch, today: IsoDay) {
  const b = getBatch(tx, v.id);
  const next = { batchNo: v.batchNo || NOT_RECORDED, expiryDate: v.expiryDate };
  const d = diff(b, next);
  if (d.changed) tx.update(batches).set(next).where(eq(batches.id, b.id)).run();
  if (v.expiryDate) tx.update(products).set({ hasExpiry: true }).where(and(eq(products.id, b.productId), eq(products.hasExpiry, false))).run();
  const change = v.counted - b.qtyOnHand;
  if (change) {
    const lost = change < 0 && (v.why === "Damaged" || v.why === "Lost");
    moveStock(tx, { batchId: b.id, qty: change, reason: lost ? "write_off" : "adjustment", refTable: "batches", refId: b.id, note: v.why, day: today });
    reviveBatches(tx, [b.id]);
  }
  if (!d.changed && !change) return { id: b.id, message: "Nothing changed" };
  audit(tx, { action: "batch.update", entity: "batch", entityId: b.id, before: { ...d.before, qty: b.qtyOnHand }, after: { ...d.after, qty: v.counted, ...(change ? { why: v.why } : {}) } });
  return { id: b.id, message: `Batch ${next.batchNo} changed` };
}

/* ------------------------------------------------------- stock changes */

/** A change staff made by hand (added, counted, taken off the shelf): the only moves that can be edited on their own. */
function handMove(tx: Tx, id: string) {
  const m = tx.select().from(stockMoves).where(eq(stockMoves.id, id)).get();
  if (!m || (m.refTable !== "batches" && m.refTable !== "products")) throw new UserError("This stock change belongs to a bill or a purchase. Change it there.");
  return m;
}

/** Takes a stock change back with an opposite move; both stay on record, and neither shows in the ledger. */
export function deleteStockChange(tx: Tx, id: string) {
  const m = handMove(tx, id);
  if (m.undoneAt) throw new UserError("This stock change was already deleted");
  if (m.qty > 0) assertLeft(tx, m.batchId, m.qty);
  moveStock(tx, { batchId: m.batchId, qty: -m.qty, reason: m.reason, refTable: "stock_moves", refId: m.id, note: "Stock change deleted" });
  tx.update(stockMoves).set({ undoneAt: nowIso() }).where(eq(stockMoves.id, id)).run();
  reviveBatches(tx, [m.batchId]);
  audit(tx, { action: "stock.change_delete", entity: "stock_move", entityId: id, before: { batchId: m.batchId, qty: m.qty, why: m.note } });
  return { id, message: "Stock change deleted" };
}

export function restoreStockChange(tx: Tx, id: string) {
  const m = handMove(tx, id);
  if (!m.undoneAt) throw new UserError("This stock change is not deleted");
  if (m.qty < 0) assertLeft(tx, m.batchId, -m.qty);
  moveStock(tx, { batchId: m.batchId, qty: m.qty, reason: m.reason, refTable: "stock_moves", refId: m.id, note: "Stock change put back" });
  tx.update(stockMoves).set({ undoneAt: null }).where(eq(stockMoves.id, id)).run();
  audit(tx, { action: "stock.change_restore", entity: "stock_move", entityId: id, after: { batchId: m.batchId, qty: m.qty, why: m.note } });
  return { id, message: "Stock change put back" };
}

/** Corrects a stock change: the old one is taken back and the right one is written in its place. */
export function editStockChange(tx: Tx, v: EditStockChange, today: IsoDay) {
  if (v.day > today) throw new UserError("The date can't be in the future", "day");
  if (!v.qty) throw new UserError("Enter a number. Use a minus to take stock out, like -5.", "qty");
  const m = handMove(tx, v.id);
  if (m.undoneAt) throw new UserError("This stock change was deleted");
  const change = v.qty - m.qty;
  if (change < 0) assertLeft(tx, m.batchId, -change);
  if (change) {
    // In the order that never dips below zero.
    const take = () => moveStock(tx, { batchId: m.batchId, qty: -m.qty, reason: m.reason, refTable: "stock_moves", refId: m.id, note: "Stock change edited" });
    const put = () => moveStock(tx, { batchId: m.batchId, qty: v.qty, reason: v.qty < 0 === m.qty < 0 ? m.reason : "adjustment", refTable: m.refTable, refId: m.refId, note: v.note, day: v.day });
    for (const step of m.qty < 0 ? [take, put] : [put, take]) step();
    tx.update(stockMoves).set({ undoneAt: nowIso() }).where(eq(stockMoves.id, m.id)).run();
    tx.insert(binHidden).values({ refId: m.id, kind: "stock" }).onConflictDoNothing().run(); // replaced, not deleted
    reviveBatches(tx, [m.batchId]);
  } else tx.update(stockMoves).set({ note: v.note, day: v.day }).where(eq(stockMoves.id, m.id)).run();
  audit(tx, { action: "stock.change_edit", entity: "stock_move", entityId: m.id, before: { qty: m.qty, why: m.note, day: m.day }, after: { qty: v.qty, why: v.note, day: v.day } });
  return { id: m.id, message: "Stock change edited" };
}
