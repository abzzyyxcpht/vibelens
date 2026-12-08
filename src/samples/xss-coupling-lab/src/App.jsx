import { CommentBoard } from './features/comments/CommentBoard';
import { ProfileCard } from './features/profile/ProfileCard';

export default function App() {
  return (
    <main className="lab">
      <CommentBoard postId="42" />
      <ProfileCard />
    </main>
  );
}
