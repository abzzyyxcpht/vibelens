import { useEffect, useState } from 'react';
import { renderHtml } from '../../lib/dom';
import { getSession } from '../../state/session';
import { loadPermissions } from '../../state/permissions';

export function CommentBoard({ postId }) {
  const [comments, setComments] = useState([]);
  const [preview, setPreview] = useState('');
  const session = getSession();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setPreview(params.get('preview') ?? '');
    loadPermissions(postId).then(() => setComments([]));
  }, [postId]);

  return (
    <section className="comment-board">
      <h2>评论预览</h2>
      <span className="badge">{session ? session.role : 'guest'}</span>
      <div dangerouslySetInnerHTML={{ __html: preview }} />
      <div
        ref={(node) => {
          if (node) renderHtml(node, preview);
        }}
      />
      <a href="https://example.com/help" target="_blank">
        帮助
      </a>
      <p>{comments.length} 条评论</p>
    </section>
  );
}
