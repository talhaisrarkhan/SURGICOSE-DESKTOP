import { useNavigate } from "react-router";
import { Plus } from "lucide-react";
import type { LatestBill } from "@shared/api";
import { formatRs } from "@shared/money";
import { deleteBill, editBill } from "../lib/bills";
import { Acts, DeleteAct, EditAct, METHOD, shortDate } from "./Kit";
import { startNewSale } from "./Layout";
import { Chip, ClickRow, Table } from "./StockUi";

/** Saved bills, each with edit and delete. `short` is the narrow list on Home. */
export function BillTable({ rows, short }: { rows: LatestBill[]; short?: boolean }) {
  const nav = useNavigate();
  return (
    <Table
      head={short ? ["Bill", ">Total", ""] : ["Bill", "Date", "Items", "Paid by", ">Total", ""]}
      empty="No bills here"
      emptyMore={
        <button
          type="button"
          className="btn btn-accent mt-2"
          onClick={() => {
            startNewSale();
            nav("/sale");
          }}
        >
          <Plus size={18} strokeWidth={1.75} aria-hidden /> Make a bill
        </button>
      }
    >
      {rows.map((b) => (
        <ClickRow key={b.id} onOpen={() => nav(`/bills/${b.id}`)} label={`Bill ${b.invoiceNo}, ${b.customer}`}>
          <td>
            <b>{b.customer}</b>
            <span className="sub">
              {b.invoiceNo}
              {short ? `, ${shortDate(b.date)}, ${METHOD[b.method]}` : ""}
            </span>
          </td>
          {short ? null : (
            <>
              <td className="whitespace-nowrap">{shortDate(b.date)}</td>
              <td>{b.items}</td>
              <td>
                <Chip kind={b.method === "credit" ? "warn" : undefined}>{METHOD[b.method]}</Chip> {b.returned ? <Chip>Returned items</Chip> : null}
              </td>
            </>
          )}
          <td className="r">
            <b>{formatRs(b.total)}</b>
          </td>
          <td className="r">
            <Acts>
              <EditAct what={b.invoiceNo} onClick={() => void editBill(b.id, nav)} />
              <DeleteAct what={b.invoiceNo} onClick={() => deleteBill(b)} />
            </Acts>
          </td>
        </ClickRow>
      ))}
    </Table>
  );
}
