import { useEffect, useRef } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Banknote, Download, MessageCircle, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { formatRs } from "@shared/money";
import { reminderText, whatsappLink } from "@shared/whatsapp";
import { customerForm } from "../../components/CustomerForm";
import { ask } from "../../components/Dialogs";
import { Gone, SubHead, TYPE_LABEL } from "../../components/Kit";
import { receivePayment } from "../../components/MoneyForms";
import { AgeingBar } from "../../components/StockUi";
import { PartyCard, Statement } from "../../components/Statement";
import { toast } from "../../components/Toaster";
import { holdCart } from "../../lib/bills";
import { EMPTY_CART, getCart, setCart } from "../../lib/cart";
import { deleteCustomer } from "../../lib/people";
import { useApi } from "../../lib/query";

/** One customer: what they owe, every bill, return and payment, and what to do next. */
export function CustomerPage() {
  const { id = "" } = useParams();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const list = useApi(["customers", "list"], () => window.api.customers.list());
  const biz = useApi(["settings"], () => window.api.settings.get());
  const c = list.data?.find((x) => x.id === id && !x.isWalkIn);
  const statement = useApi(["customers", "statement", id], () => window.api.customers.statement(id));

  // Links that go straight to "Receive payment".
  const asked = useRef(false);
  const pay = sp.get("pay") === "1";
  useEffect(() => {
    if (!pay || !c || asked.current) return;
    asked.current = true;
    setSp({}, { replace: true });
    receivePayment(id);
  }, [pay, c, id, setSp]);

  if (!list.data) return <p className="note">{list.error?.message ?? "Loading…"}</p>;
  if (!c) return <Gone what="This customer was deleted" back="/customers" />;

  function newBill() {
    const start = () => {
      setCart({ ...EMPTY_CART, customerId: id, method: "credit" });
      nav("/sale");
    };
    const cart = getCart();
    if (!cart.lines.length || cart.edit) return start();
    ask({
      title: "You have an unsaved bill",
      text: "Put it on hold and start this one?",
      yes: "Hold it and start",
      danger: false,
      run: async () => {
        if (!(await holdCart())) throw new Error("The bill could not be put on hold");
      },
      done: start,
    });
  }
  async function remind() {
    await window.api.app.copy(reminderText({ customer: c!.name, business: biz.data?.businessName ?? "", balance: c!.balance, pastDue: c!.pastDue }));
    toast("Reminder copied. Paste it in WhatsApp.");
  }
  async function excel() {
    try {
      const r = await window.api.customers.statementExcel(id);
      if (r) toast(`Saved ${r.path}`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  const wa = whatsappLink(c.whatsapp || c.phone);

  return (
    <>
      <SubHead back="/customers" backLabel="Customers" title={c.name} sub={TYPE_LABEL[c.type]}>
        <button type="button" className="btn btn-outline" onClick={() => customerForm(id)}>
          <Pencil size={18} strokeWidth={1.75} aria-hidden /> Edit customer
        </button>
        <button type="button" className="btn btn-outline btn-del" onClick={() => deleteCustomer(c, () => nav("/customers"))}>
          <Trash2 size={18} strokeWidth={1.75} aria-hidden /> Delete
        </button>
      </SubHead>
      <div className="det">
        <section className="card" aria-labelledby="h-st">
          <div className="card-head">
            <h2 id="h-st" className="m-0 text-[15px] font-semibold">
              Statement
            </h2>
            <button type="button" className="btn btn-ghost" onClick={() => void excel()}>
              <Download size={18} strokeWidth={1.75} aria-hidden /> Export
            </button>
          </div>
          {statement.data ? <Statement rows={statement.data} party={c} editParty={() => customerForm(id)} /> : <p className="note p-5">{statement.error?.message ?? "Loading…"}</p>}
        </section>
        <aside className="side">
          <PartyCard
            label={c.balance < 0 ? "Paid in advance" : "Owes you"}
            amount={c.balance}
            details={[
              ["Phone", c.phone],
              ["WhatsApp", c.whatsapp],
              ["Email", c.email],
              ["Place", c.location],
              ["Past due", c.pastDue > 0 ? formatRs(c.pastDue) : ""],
            ]}
          />
          <AgeingBar a={c.ageing} />
          <button type="button" className="btn btn-accent" onClick={() => receivePayment(id)}>
            <Banknote size={18} strokeWidth={1.75} aria-hidden /> Receive payment
          </button>
          <button type="button" className="btn btn-outline" onClick={newBill}>
            <Plus size={18} strokeWidth={1.75} aria-hidden /> New bill
          </button>
          {c.balance > 0 ? (
            <button type="button" className="btn btn-outline" onClick={() => void remind()}>
              <MessageCircle size={18} strokeWidth={1.75} aria-hidden /> Copy WhatsApp reminder
            </button>
          ) : null}
          {wa ? (
            <button type="button" className="btn btn-outline" onClick={() => void window.api.app.openExternal(wa)}>
              <MessageCircle size={18} strokeWidth={1.75} aria-hidden /> Open WhatsApp
            </button>
          ) : null}
          <Link to={`/inventory?tab=price&for=${id}`} className="btn btn-outline">
            <Tag size={18} strokeWidth={1.75} aria-hidden /> Price list
          </Link>
        </aside>
      </div>
    </>
  );
}
