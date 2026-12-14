import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChartColumn, CircleHelp, House, KeyRound, LifeBuoy, Package, ScanSearch, ShoppingCart, SlidersHorizontal, Users, Warehouse } from "lucide-react";
import { useApi } from "../lib/query";
import { useCart } from "../lib/cart";
import { AppearanceButton } from "./Appearance";
import { Toaster } from "./Toaster";

export const NAV = [
  { to: "/", label: "Dashboard", Icon: House },
  { to: "/sale", label: "New sale", Icon: ShoppingCart },
  { to: "/inventory", label: "Inventory", Icon: Package },
  { to: "/purchases", label: "Purchases", Icon: Warehouse },
  { to: "/customers", label: "Customers", Icon: Users },
  { to: "/trace", label: "Batch trace", Icon: ScanSearch },
  { to: "/reports", label: "Reports", Icon: ChartColumn },
  { to: "/support", label: "Support", Icon: LifeBuoy },
  { to: "/settings", label: "Settings", Icon: SlidersHorizontal },
  { to: "/help", label: "Help", Icon: CircleHelp },
] as const;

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
      if (loc.pathname !== "/sale") nav("/sale");
      setTimeout(() => window.dispatchEvent(new Event("surgicoz:focus-search")), 60);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [loc.pathname, nav]);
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
          {NAV.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                [
                  "flex min-h-11 items-center gap-3 whitespace-nowrap rounded-[10px] border px-3 text-sm font-medium transition-colors",
                  isActive ? "border-accent-line bg-accent-soft text-accent-ink" : "border-transparent text-ink/80 hover:bg-soft hover:text-ink",
                ].join(" ")
              }
            >
              <Icon size={18} strokeWidth={1.5} aria-hidden />
              <span>{label}</span>
              {to === "/sale" && orders.data?.length ? (
                <span className="ml-auto grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold leading-5 text-white" aria-label={`${orders.data.length} order${orders.data.length === 1 ? "" : "s"} waiting`}>
                  {orders.data.length}
                </span>
              ) : null}
              {to === "/support" && unread.data ? (
                <span className="ml-auto grid min-w-5 place-items-center rounded-full bg-bad px-1.5 text-[11px] font-semibold leading-5 text-white" aria-label={`${unread.data} new repl${unread.data === 1 ? "y" : "ies"}`}>
                  {unread.data}
                </span>
              ) : null}
            </NavLink>
          ))}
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
      <Toaster />
    </div>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1 className="page-title">{title}</h1>
        {sub ? <p className="m-0 mt-1 text-muted">{sub}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2.5">{children}</div> : null}
    </header>
  );
}
