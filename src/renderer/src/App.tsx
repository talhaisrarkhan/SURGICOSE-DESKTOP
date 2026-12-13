import { Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { Dashboard } from "./pages/Dashboard";
import { Placeholder } from "./pages/Placeholder";
import { Settings } from "./pages/Settings";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="sale" element={<Placeholder title="New sale" milestone={5} />} />
        <Route path="inventory" element={<Placeholder title="Inventory" milestone={3} />} />
        <Route path="purchases" element={<Placeholder title="Purchases" milestone={4} />} />
        <Route path="customers" element={<Placeholder title="Customers" milestone={6} />} />
        <Route path="trace" element={<Placeholder title="Batch trace" milestone={7} />} />
        <Route path="reports" element={<Placeholder title="Reports" milestone={8} />} />
        <Route path="support" element={<Placeholder title="Support" milestone={9} />} />
        <Route path="settings" element={<Settings />} />
      </Route>
    </Routes>
  );
}
