import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChartColumn, CircleHelp, House, KeyRound, LifeBuoy, Package, ReceiptText, ShoppingCart, SlidersHorizontal, Trash2, Truck, Users, Wallet, type LucideIcon } from "lucide-react";
import { useApi } from "../lib/query";
import { clearCart, getCart, useCart } from "../lib/cart";
import { AppearanceButton } from "./Appearance";
import { DialogHost, dialogOpen } from "./Dialogs";
import { Toaster } from "./Toaster";

type NavItem = { to: string; label: string; Icon: LucideIcon; /** Other screens that belong to it. */ also?: string[] };
const NAV: NavItem[] = [
  { to: "/", label: "Home", Icon: House },
  { to: "/sale", label: "New sale", Icon: ShoppingCart },
  { to: "/bills", label: "Bills", Icon: ReceiptText },
  { to: "/inventory", label: "Inventory", Icon: Package, also: ["/trace", "/price-list"] },
  { to: "/purchases", label: "Purchases", Icon: Truck, also: ["/wholesalers"] },
  { to: "/customers", label: "Customers", Icon: Users },
  { to: "/money", label: "Money", Icon: Wallet },
  { to: "/reports", label: "Reports", Icon: ChartColumn },
];
const NAV_END: NavItem[] = [
  { to: "/deleted", label: "Deleted items", Icon: Trash2 },
  { to: "/settings", label: "Settings", Icon: SlidersHorizontal },
  { to: "/support", label: "Support", Icon: LifeBuoy },
  { to: "/help", label: "Help", Icon: CircleHelp },
];

/** New sale starts a new bill: a saved bill opened for changes is left as it was. */
export const startNewSale = () => {
  if (getCart().edit) clearCart();
};

/** Without a licence the app is read-only (§6.15): say so on every page, with the way out. */
function ReadOnlyBanner() {
  const lic = useApi(["licence"], () => window.api.licence.status());
  const loc = useLocation();
  if (!lic.data || lic.data.valid || loc.pathname === "/licence") return null;
  return (
    <div role="status" className="flex items-center gap-3 rounded-[12px] border border-warn/40 bg-warn/10 px-4 py-2.5 text-sm no-print" data-testid="read-only">
      <KeyRound size={18} strokeWidth={1.5} className="flex-none text-warn" aria-hidden />
      <span>
        <b className="font-semibold">Read-only.</b> Enter the licence key to save bills and other changes. Everything opens and backups still work.
      </span>
      <Link to="/licence" className="btn btn-outline ml-auto flex-none">
        Enter licence key
      </Link>
    </div>
  );
}

/** "Restart to update?" (§10), only when no bill is being made. */
function UpdatePrompt() {
  const qc = useQueryClient();
  const u = useApi(["update"], () => window.api.update.state());
  const cart = useCart();
  const [later, setLater] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => window.api.on.update((s) => qc.setQueryData(["update"], s)), [qc]);
  const s = u.data;
  if (!s || s.status !== "ready" || cart.lines.length > 0 || later === s.version) return null;
  return (
    <div role="dialog" aria-labelledby="upd-h" className="card fixed bottom-5 right-5 z-40 w-[360px] p-4 shadow-lg no-print">
      <h2 id="upd-h" className="m-0 text-base font-semibold">
        Restart to update?
      </h2>
      <p className="note mt-1.5">SURGICOZ {s.version} is ready. A backup is made first, and the app opens again in under a minute.</p>
      <div className="mt-3 flex justify-end gap-2.5">
        <button type="button" className="btn btn-outline" onClick={() => setLater(s.version)}>
          Later
        </button>
        <button
          type="button"
          className="btn btn-accent"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void window.api.update.install().finally(() => setBusy(false));
          }}
        >
          {busy ? "Backing up…" : "Restart now"}
        </button>
      </div>
    </div>
  );
}

/** The app shell: the sidebar is always visible (desktop only, no phone layout). */
export function Layout() {
  const s = useApi(["settings"], () => window.api.settings.get());
  const unread = useApi(["support", "unread"], () => window.api.support.unread());
  const orders = useApi(["orders", "waiting"], () => window.api.orders.waiting());
  const lic = useApi(["licence"], () => window.api.licence.status());
  const loc = useLocation();
  const nav = useNavigate();
  // First thing at start-up without a licence: ask for the key (once per launch).
  const licenceMissing = lic.data ? !lic.data.valid : false;
  useEffect(() => {
    if (licenceMissing && !sessionStorage.getItem("surgicoz:licence-asked")) {
      sessionStorage.setItem("surgicoz:licence-asked", "1");
      nav("/licence");
    }
  }, [licenceMissing, nav]);
  // F2 anywhere: go to New sale and put the cursor in its search box (brief §6.2).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F2") return;
      e.preventDefault();
      if (dialogOpen()) return;
      if (loc.pathname !== "/sale") startNewSale();
      if (loc.pathname !== "/sale") nav("/sale");
      setTimeout(() => window.dispatchEvent(new Event("surgicoz:focus-search")), 60);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [loc.pathname, nav]);
  const item = ({ to, label, Icon, also }: NavItem) => {
    const on = also?.some((x) => loc.pathname.startsWith(x)) ?? false;
    const count = to === "/sale" ? orders.data?.length : to === "/support" ? unread.data : 0;
    return (
      <NavLink
        key={to}
        to={to}
        end={to === "/"}
        onClick={to === "/sale" ? startNewSale : undefined}
        className={({ isActive }) =>
          [
            "flex min-h-11 flex-none items-center gap-3 whitespace-nowrap rounded-[12px] px-3 text-[15px] font-semibold transition-colors",
            isActive || on ? "bg-accent-soft text-accent-ink" : "text-ink/75 hover:bg-soft hover:text-ink",
          ].join(" ")
        }
      >
        <Icon size={20} strokeWidth={1.75} aria-hidden />
        <span>{label}</span>
        {count ? (
          <span
            className={`ml-auto grid min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold leading-5 text-white ${to === "/sale" ? "bg-accent" : "bg-bad"}`}
            aria-label={to === "/sale" ? `${count} order${count === 1 ? "" : "s"} waiting` : `${count} new repl${count === 1 ? "y" : "ies"}`}
          >
            {count}
          </span>
        ) : null}
      </NavLink>
    );
  };
  return (
    <div className="grid min-h-screen grid-cols-[232px_minmax(0,1fr)] print:block">
      <nav id="sidebar" aria-label="Main" className="sticky top-0 z-20 flex h-screen flex-col border-r border-line bg-paper px-3 py-5 no-print">
        <div className="flex items-center gap-3 px-2 pb-[22px]">
          <span className="mark" aria-hidden>
            S
          </span>
          <div>
            <b className="block text-lg font-semibold tracking-[.04em]">SURGICOZ</b>
            <small className="block text-[13px] leading-tight text-muted">{s.data?.businessName ?? " "}</small>
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-0.5 overflow-auto">
          {NAV.map(item)}
          <span className="flex-1" />
          {NAV_END.map(item)}
        </div>
        <div className="flex-none border-t border-line pt-3">
          <AppearanceButton />
        </div>
      </nav>
      <main id="main" key={loc.pathname} className="flex w-full max-w-[1500px] animate-page flex-col gap-[18px] px-10 pb-[60px] pt-7">
        <ReadOnlyBanner />
        <Outlet />
      </main>
      <UpdatePrompt />
      <DialogHost />
      <Toaster />
    </div>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="page-head no-print">
      <div>
        <h1 className="page-title">{title}</h1>
        {sub ? <p className="m-0 mt-1 text-muted">{sub}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2.5">{children}</div> : null}
    </header>
  );
}
