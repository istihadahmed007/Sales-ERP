import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CustomerProfilePage } from './features/customers/CustomerProfilePage';
import { CustomersPage } from './features/customers/CustomersPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { InventoryPage } from './features/inventory/InventoryPage';
import { InvoicesPage } from './features/invoices/InvoicesPage';
import { AppShell } from './features/layout/AppShell';
import { LeadsPage } from './features/leads/LeadsPage';
import { PipelinePage } from './features/leads/PipelinePage';
import { OrdersPage } from './features/orders/OrdersPage';
import { QuotesPage } from './features/quotes/QuotesPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { ErpProvider } from './features/store/ErpContext';

export function App() {
  return (
    <ErpProvider>
      <BrowserRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/leads" element={<LeadsPage />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/customers/:id" element={<CustomerProfilePage />} />
            <Route path="/pipeline" element={<PipelinePage />} />
            <Route path="/quotes" element={<QuotesPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/invoices" element={<InvoicesPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </BrowserRouter>
    </ErpProvider>
  );
}

export default App;
