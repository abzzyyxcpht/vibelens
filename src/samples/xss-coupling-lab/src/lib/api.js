import { getSession } from '../state/session';

const API_BASE = 'https://api.sample-not-real.dev';

export async function fetchComments(postId) {
  const session = getSession();
  const response = await fetch(`${API_BASE}/comments?post=${postId}`, {
    headers: session ? { Authorization: `Bearer ${session.token}` } : {},
  });
  return response.json();
}
