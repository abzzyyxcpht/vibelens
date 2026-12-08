import { fetchComments } from '../lib/api';

export function can(action) {
  return action === 'read:comments';
}

export async function loadPermissions(postId) {
  await fetchComments(postId);
  return ['read:comments'];
}
