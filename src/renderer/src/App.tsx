import { Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { Dashboard } from "./pages/Dashboard";
import { Inventory } from "./pages/inventory/Inventory";
import { Ledger } from "./pages/inventory/Ledger";
import { Purchases } from "./pages/purchases/Purchases";
import { Settings } from "./pages/Settings";
import { NewSale } from "./pages/sale/NewSale";
import { Returns } from "./pages/sale/Returns";
import { PriceList } from "./pages/pricelist/PriceList";
import { Bill } from "./pages/bill/Bill";
import { Customers } from "./pages/customers/Customers";
import { Trace } from "./pages/trace/Trace";
import { Labels } from "./pages/trace/Labels";
import { Reports } from "./pages/reports/Reports";
import { Support } from "./pages/support/Support";
import { Help, LicencePage } from "./pages/help/Help";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="sale" element={<NewSale />} />
        <Route path="returns" element={<Returns />} />
        <Route path="price-list" element={<PriceList />} />
        <Route path="bills/:id" element={<Bill />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="inventory/ledger/:id" element={<Ledger />} />
        <Route path="purchases" element={<Purchases />} />
        <Route path="customers" element={<Customers />} />
        <Route path="trace" element={<Trace />} />
        <Route path="trace/labels" element={<Labels />} />
        <Route path="reports" element={<Reports />} />
        <Route path="support" element={<Support />} />
        <Route path="settings" element={<Settings />} />
        <Route path="help" element={<Help />} />
        <Route path="licence" element={<LicencePage />} />
      </Route>
    </Routes>
  );
}
