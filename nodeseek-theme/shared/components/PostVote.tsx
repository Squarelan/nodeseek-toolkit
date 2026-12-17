import { NativeVoteFrame } from './NativeVoteFrame';

export function PostVote({ postId, voteIds, className }: { postId: number; voteIds?: number[]; className: string }) {
  return (
    <div class="ns-vote-card" style={{ marginTop: '14px' }}>
      {voteIds?.length ? <NativeVoteFrame key={postId} postId={postId} voteIds={voteIds} /> : null}
      <a
        style={{ marginTop: '8px', background: 'var(--ns-bg-elevated)', color: 'var(--ns-text-primary)', border: '1px solid var(--ns-border-control)' }}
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
