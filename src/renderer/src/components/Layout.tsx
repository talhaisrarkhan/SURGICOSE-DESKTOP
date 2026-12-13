import { useEffect } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { ChartColumn, House, LifeBuoy, Package, ScanSearch, ShoppingCart, SlidersHorizontal, Users, Warehouse } from "lucide-react";
import { useApi } from "../lib/query";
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
] as const;

/** The app shell: the sidebar is always visible (desktop only, no phone layout). */
export function Layout() {
  const s = useApi(["settings"], () => window.api.settings.get());
  const unread = useApi(["support", "unread"], () => window.api.support.unread());
  const loc = useLocation();
  const nav = useNavigate();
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
        <Outlet />
      </main>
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
