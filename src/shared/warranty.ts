/**
 * The drug warranty printed on every bill (Drugs Act 1976, section 23).
 * The person giving it is set once in Settings, from their national identity card.
 */

/** The notes under the warranty, one per line. The owner can change them in Settings. */
export const DEFAULT_WARRANTY_NOTES = [
  "Expiry will be accepted up to 6 months before the expiry date.",
  "We must be told about expiring stock 6 months before expiry.",
  "This warranty does not apply to unani, homeopathic, bio-chemic, herbal or nutraceutical products, or to consumer general trade products.",
  "Please check the stock against the quantities and values printed on this bill and tell us at once about any difference. We cannot accept responsibility afterwards.",
].join("\n");

export type WarrantyPerson = { name: string; fatherName: string; cnic: string };

/** The warranty statement. Empty when no person is set, so nothing prints. */
export function warrantyStatement(p: WarrantyPerson, business: { name: string; address: string }): string {
  if (!p.name.trim()) return "";
  const who = [p.name.trim(), p.fatherName.trim() ? `S/O ${p.fatherName.trim()}` : "", p.cnic.trim() ? `(CNIC ${p.cnic.trim()})` : ""].filter(Boolean).join(" ");
  const where = business.address.trim() ? ` at ${business.address.trim()}` : "";
  return (
    `I, ${who}, a resident of Pakistan carrying on business${where} under the name of ${business.name}, ` +
    "hereby give this warranty that the drugs sold by me and listed in this invoice do not contravene in any way " +
    "the provisions of section 23 of the Drugs Act 1976. This warranty does not apply to herbal or unani products."
  );
}

/** The notes as lines, blanks dropped. */
export const warrantyNotes = (notes: string): string[] =>
  notes
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
