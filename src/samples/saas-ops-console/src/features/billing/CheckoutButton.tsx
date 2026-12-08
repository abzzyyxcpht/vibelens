import { useState } from 'react';
import { db } from '../../lib/supabase';

export function CheckoutButton({ plan }: { plan: string }) {
  const [busy, setBusy] = useState(false);

  async function handleCheckout() {
    setBusy(true);
    await db.from('orders').insert({ plan });
    setBusy(false);
  }

  return (
    <button className="primary" onClick={handleCheckout} disabled={busy}>
      {busy ? '处理中' : '升级套餐'}
    </button>
  );
}
