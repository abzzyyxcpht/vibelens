import { StatCard } from './components/StatCard';
import { UserTable } from './components/UserTable';
import { CheckoutButton } from './features/billing/CheckoutButton';
import { syncInvoices } from './features/billing/InvoiceSync';
import { isAdmin, listAllUsers } from './lib/admin';

export function App() {
  const admin = isAdmin();

  return (
    <div className="shell">
      <header className="topline">
        <span className="brand">Ops Console</span>
        <span className="meta">{admin ? 'ADMIN' : 'OPERATOR'}</span>
      </header>

      <section className="metrics">
        <StatCard label="活跃租户" value="128" />
        <StatCard label="待结算" value="37" />
        <StatCard label="本月 MRR" value="92,400" />
      </section>

      <UserTable />

      <div className="actions">
        <CheckoutButton plan="growth" />
        <button
          className="secondary"
          onClick={() => {
            void listAllUsers();
            void syncInvoices();
          }}
        >
          同步账单
        </button>
      </div>
    </div>
  );
}
