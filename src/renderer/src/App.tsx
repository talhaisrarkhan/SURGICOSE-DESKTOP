import { Navigate, Route, Routes, useParams, useSearchParams } from "react-router";
import { Layout } from "./components/Layout";
import { Bill } from "./pages/bill/Bill";
import { Bills } from "./pages/bill/Bills";
import { CustomerPage } from "./pages/customers/CustomerPage";
import { Customers } from "./pages/customers/Customers";
import { Deleted } from "./pages/Deleted";
import { Help, LicencePage } from "./pages/help/Help";
import { Home } from "./pages/Home";
import { Inventory } from "./pages/inventory/Inventory";
import { ProductPage } from "./pages/inventory/ProductPage";
import { Money } from "./pages/Money";
import { PurchaseEditor } from "./pages/purchases/PurchaseEditor";
import { PurchasePage } from "./pages/purchases/PurchasePage";
import { Purchases } from "./pages/purchases/Purchases";
import { SupplierPage } from "./pages/purchases/SupplierPage";
import { Reports } from "./pages/reports/Reports";
import { NewSale } from "./pages/sale/NewSale";
import { Settings } from "./pages/Settings";
import { Support } from "./pages/support/Support";
import { Labels } from "./pages/trace/Labels";
import { Trace } from "./pages/trace/Trace";

/** Old address of the stock ledger, now part of the product's page. */
function OldLedger() {
  return <Navigate to={`/inventory/${useParams().id}`} replace />;
}

/** Old address of the price list, now a tab of Inventory. */
function OldPriceList() {
  const who = useSearchParams()[0].get("for");
  return <Navigate to={`/inventory?tab=price${who ? `&for=${who}` : ""}`} replace />;
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="sale" element={<NewSale />} />
        <Route path="bills" element={<Bills />} />
        <Route path="bills/:id" element={<Bill />} />
        <Route path="returns" element={<Navigate to="/bills?tab=returns" replace />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="inventory/ledger/:id" element={<OldLedger />} />
        <Route path="inventory/:id" element={<ProductPage />} />
        <Route path="price-list" element={<OldPriceList />} />
        <Route path="purchases" element={<Purchases />} />
        <Route path="purchases/edit/:id?" element={<PurchaseEditor />} />
        <Route path="purchases/:id" element={<PurchasePage />} />
        <Route path="wholesalers/:id" element={<SupplierPage />} />
        <Route path="customers" element={<Customers />} />
        <Route path="customers/:id" element={<CustomerPage />} />
        <Route path="money" element={<Money />} />
        <Route path="reports" element={<Reports />} />
        <Route path="deleted" element={<Deleted />} />
        <Route path="trace" element={<Trace />} />
        <Route path="trace/labels" element={<Labels />} />
        <Route path="support" element={<Support />} />
        <Route path="settings" element={<Settings />} />
        <Route path="help" element={<Help />} />
        <Route path="licence" element={<LicencePage />} />
      </Route>
    </Routes>
  );
}
