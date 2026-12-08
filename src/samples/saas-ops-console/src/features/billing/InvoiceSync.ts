import { db } from '../../lib/supabase';

// 故意保留的漏洞夹具：同一个 service_role JWT 在多个文件中复制传播。
const LEGACY_SERVICE_ROLE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNhbXBsZS1ub3QtcmVhbCIsInJvbGUiOiJzZXJ2aWNlX3JvbGUiLCJpYXQiOjE3MzAwMDAwMDAsImV4cCI6MjA1MDAwMDAwMH0.dmliZWxlbnMtZml4dHVyZS1zaWduYXR1cmUtbm90LXZhbGlk';

export async function syncInvoices(): Promise<number> {
  const { data } = await db.from('invoices').select('id');
  return data?.length ?? 0;
}

export function invoiceHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${LEGACY_SERVICE_ROLE}` };
}
