import { db } from './supabase';

export function isAdmin(): boolean {
  const role = localStorage.getItem('ops_role');
  return role === 'admin';
}

export async function listAllUsers(): Promise<Record<string, unknown>[]> {
  if (!isAdmin()) {
    throw new Error('forbidden');
  }
  const { data } = await db.from('users').select('*');
  return data ?? [];
}
