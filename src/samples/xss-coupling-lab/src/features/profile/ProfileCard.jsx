import { getSession, saveSession } from '../../state/session';

export function ProfileCard() {
  const session = getSession();

  return (
    <aside className="profile">
      <p>{session ? session.role : 'guest'}</p>
      <a
        href="javascript:void(0)"
        onClick={() => saveSession('demo-token')}
      >
        刷新令牌
      </a>
    </aside>
  );
}
