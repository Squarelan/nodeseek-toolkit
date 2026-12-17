export function OriginalVoteLink({ postId, className }: { postId: number; className: string }) {
  return (
    <div class="ns-vote-card" style={{ marginTop: '14px' }}>
      <a
        class={className}
        href={`/post-${postId}-1?ns_native=1#0`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={event => event.stopPropagation()}
      >
        打开原帖投票 ↗
      </a>
    </div>
  );
}
