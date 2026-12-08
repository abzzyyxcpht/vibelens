import { can } from './permissions';

const TOKEN_KEY = 'lab_auth_token';

export function getSession() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return null;
  return {
    token,
    role: localStorage.getItem('lab_role') ?? 'viewer',
  };
}

export function saveSession(token) {
  localStorage.setItem('lab_auth_token', token);
  return can('read:comments');
}
