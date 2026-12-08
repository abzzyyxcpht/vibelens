import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://sample-not-real.supabase.co';
const SERVICE_ROLE_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNhbXBsZS1ub3QtcmVhbCIsInJvbGUiOiJzZXJ2aWNlX3JvbGUiLCJpYXQiOjE3MzAwMDAwMDAsImV4cCI6MjA1MDAwMDAwMH0.dmliZWxlbnMtZml4dHVyZS1zaWduYXR1cmUtbm90LXZhbGlk';
const EMBEDDING_KEY = 'sk-proj-sample-fixture-9fK2mQ7xR4tB8vN1cL6p';

export const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

export function embeddingHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${EMBEDDING_KEY}`,
    'Content-Type': 'application/json',
  };
}
