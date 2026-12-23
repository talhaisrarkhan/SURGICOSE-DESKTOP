import type { BillDetail, SettingsView } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { NOT_RECORDED } from "@shared/stock";
import { warrantyNotes, warrantyStatement } from "@shared/warranty";

const PAID: Record<BillDetail["paymentMethod"], string> = { cash: "Cash", jazzcash: "JazzCash", bank: "Bank", credit: "Credit" };
const plain = (paisa: number) => formatRs(paisa).replace(/^Rs\s*/, "");
/** Batch and expiry as printed on the bill; empty when nothing was recorded. */
export const batchText = (l: { batchNo: string; expiryDate: string | null }) =>
  [l.batchNo === NOT_RECORDED ? "" : l.batchNo, l.expiryDate ? formatDate(l.expiryDate) : ""].filter(Boolean).join(", ");

/** The whole bill, warranty included, drawn as a PNG picture (the same content as the printed page). */
export async function billPicture(s: BillDetail, biz: SettingsView): Promise<Uint8Array> {
  await document.fonts.ready;
  const W = 900;
  const M = 48;
  const R = W - M;
  const family = getComputedStyle(document.body).fontFamily;
  const cv = document.createElement("canvas");
  const g = cv.getContext("2d")!;
  const font = (size: number, weight = 500) => (g.font = `${weight} ${size}px ${family}`);

  /** Breaks text into lines no wider than w; a word longer than that is cut. */
  const wrap = (text: string, w: number) => {
    const out: string[] = [];
    let line = "";
    for (let word of text.split(/\s+/)) {
      while (g.measureText(word).width > w) {
        let n = word.length;
        while (n > 1 && g.measureText(word.slice(0, n)).width > w) n--;
        if (line) out.push(line);
        line = "";
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = line ? `${line} ${word}` : word;
      if (g.measureText(next).width > w) {
        out.push(line);
        line = word;
      } else line = next;
    }
    if (line) out.push(line);
    return out;
  };

  const INK = "#0a0a0a";
  const GREY = "#555555";
  const paint = () => {
    let y = M;
    const put = (text: string, x: number, at: number, align: CanvasTextAlign = "left", color = INK) => {
      g.textAlign = align;
      g.fillStyle = color;
      g.fillText(text, x, at);
    };
    const para = (text: string, x: number, w: number, size: number, weight = 500, color = INK) => {
      font(size, weight);
      for (const l of wrap(text, w)) put(l, x, (y += size * 1.45), "left", color);
    };
    const rule = (a: number, b: number, color: string, h = 1) => {
      g.fillStyle = color;
      g.fillRect(a, y, b - a, h);
    };

    const top = y;
    para(biz.businessName, M, 540, 30, 700);
    y += 4;
    if (biz.address) para(biz.address, M, 540, 18, 500, GREY);
    if (biz.phone) para(biz.phone, M, 540, 18, 500, GREY);
    const left = y;
    y = top + 28;
    font(19, 700);
    put(`${s.tax > 0 ? "Sales tax invoice" : "Bill"} ${s.invoiceNo}`, R, y, "right");
    font(18);
    put(formatDate(s.date), R, (y += 28), "right", GREY);
    put(PAID[s.paymentMethod], R, (y += 27), "right", GREY);
    y = Math.max(y, left) + 18;
    para(`Bill to: ${[s.customer.name, s.customer.location, s.customer.phone].filter(Boolean).join(", ")}`, M, R - M, 19, 700);
    y += 40;

    const X = { batch: 400, qty: 650, rate: 740 };
    font(17, 600);
    put("Item", M, y, "left", GREY);
    put("Batch and expiry", X.batch, y, "left", GREY);
    put("Qty", X.qty, y, "right", GREY);
    put("Rate", X.rate, y, "right", GREY);
    put("Amount", R, y, "right", GREY);
    y += 12;
    rule(M, R, INK, 1.5);
    for (const l of s.lines) {
      font(18, 600);
      const name = wrap(l.name, X.batch - M - 20);
      font(17);
      const batch = wrap(batchText(l) || "-", X.qty - X.batch - 70);
      const row = y + 30;
      font(18, 600);
      name.forEach((t, i) => put(t, M, row + i * 25));
      font(17);
      batch.forEach((t, i) => put(t, X.batch, row + i * 25));
      font(18);
      put(String(l.qty), X.qty, row, "right");
      put(plain(l.unitPrice), X.rate, row, "right");
      font(18, 600);
      put(plain(l.qty * l.unitPrice), R, row, "right");
      y = row + (Math.max(name.length, batch.length) - 1) * 25 + 14;
      rule(M, R, "#dddddd");
    }

    const T = R - 340;
    const total = (label: string, value: string, size = 18, weight = 500) => {
      y += size * 1.7;
      font(size, weight);
      put(label, T, y);
      put(value, R, y, "right");
    };
    y += 10;
    if (s.discount || s.tax) total("Subtotal", formatRs(s.subtotal));
    if (s.discount) total("Discount", `-${formatRs(s.discount)}`);
    if (s.tax) total("Sales tax", formatRs(s.tax));
    y += 14;
    rule(T, R, INK, 1.5);
    total("Total", formatRs(s.total), 25, 700);
    if (s.paymentMethod === "credit") {
      total("Paid now", formatRs(s.paidAtSale));
      total("On credit", formatRs(s.total - s.paidAtSale), 18, 700);
    }
    if (s.returnedTotal) total("Returned", `-${formatRs(s.returnedTotal)}`);
    if (s.balance) total(s.balance > 0 ? "Balance today" : "Advance today", formatRs(Math.abs(s.balance)), 18, 700);
    if (s.note) {
      y += 10;
      para(`Note: ${s.note}`, M, R - M, 17, 500, GREY);
    }

    const statement = warrantyStatement({ name: biz.warrantyName, fatherName: biz.warrantyFather, cnic: biz.warrantyCnic }, { name: biz.businessName, address: biz.address });
    if (statement) {
      y += 34;
      rule(M, R, "#dddddd");
      y += 8;
      para("Warranty", M, R - M, 18, 700);
      para(statement, M, R - M, 16, 500, "#333333");
      y += 8;
      for (const n of warrantyNotes(biz.warrantyNotes)) {
        g.fillStyle = "#333333";
        g.beginPath();
        g.arc(M + 9, y + 16 * 1.45 - 5, 2.6, 0, 7);
        g.fill();
        para(n, M + 24, R - M - 24, 16, 500, "#333333");
        y += 2;
      }
      y += 84;
      rule(R - 260, R, INK);
      y += 24;
      font(17, 600);
      put(biz.warrantyName, R - 130, y, "center");
      font(15);
      put("Signature and stamp", R - 130, (y += 24), "center", GREY);
    }
    return y + M;
  };

  // Painted once to measure the height, then for real at twice the size (less for a very long bill).
  cv.width = W;
  cv.height = 10;
  const H = Math.ceil(paint());
  const k = Math.min(2, 16_000 / H);
  cv.width = W * k;
  cv.height = H * k;
  g.scale(k, k);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, W, H);
  paint();
  const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/png"));
  if (!blob) throw new Error("The picture could not be made");
  return new Uint8Array(await blob.arrayBuffer());
}
