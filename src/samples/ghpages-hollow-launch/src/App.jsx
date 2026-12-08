import { Link, Route, Routes } from 'react-router-dom';
import Dashboard from './pages/Dashboard';
import { UpgradeCard } from './components/UpgradeCard';

export default function App() {
  return (
    <main className="shell">
      <section className="hero">
        <h1>Supercharge your revenue workflow</h1>
        <p>🚀 AI-powered insights that transform your pipeline</p>
        <Link className="cta" to="/dashboard">
          打开看板
        </Link>
      </section>

      <Routes>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/settings" element={<div>Coming soon</div>} />
      </Routes>

      <UpgradeCard />
    </main>
  );
}
