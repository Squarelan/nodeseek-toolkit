import { useEffect, useRef, useState } from 'preact/hooks';
import type { NsUser, NsVoteInfo } from '@ns-shared/types/nodeseek';
import { apiVoteInfo, apiVoteSubmit } from '@ns-shared/services/nodeseek-api';
import { NativeVoteFrame } from '@ns-shared/components/NativeVoteFrame';
import { useNativeVote } from '@ns-shared/hooks/useNativeVote';
import { IconCheck } from './Icons';

interface VoteCardProps {
  postId: number;
  voteId: number;
  user: NsUser | null;
  onToast: (text: string, tone?: 'default' | 'success' | 'error' | 'warning') => void;
}

export function VoteCard({ postId, voteId, user, onToast }: VoteCardProps) {
  const [vote, setVote] = useState<NsVoteInfo | null>(null);
  const [useOriginal, setUseOriginal] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const reqIdRef = useRef(0);

  const load = async () => {
    const reqId = ++reqIdRef.current;
    setUseOriginal(false);
    setError('');
    setLoading(true);
    try {
      const info = await apiVoteInfo(voteId, postId);
      if (reqId !== reqIdRef.current) return;
      setVote(info);
      setSelected(info.items.filter(it => it.voted).map(it => it.id));
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setVote(null);
      setUseOriginal(err instanceof Error && 'status' in err && err.status === 403);
      setError(err instanceof SyntaxError ? '站点未返回 JSON，请打开原帖检查验证状态' :
        err instanceof Error ? err.message : '网络请求失败');
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    setVote(null);
    setSelected([]);
    void load();
    return () => {
      reqIdRef.current++;
    };
  }, [voteId, postId]);

  const activeVote = vote && vote.id === voteId ? vote : null;

  const native = useNativeVote(voteId, !loading && !activeVote && !useOriginal);
  if (loading || !activeVote) {
    if (!loading) {
      return (
        <div class="ns-vote-card" role="status">
          {useOriginal ? <NativeVoteFrame key={postId} postId={postId} voteId={voteId} /> :
          <div class="ns-vote-head">
            <div class="ns-vote-title">{native?.title || `投票 #${voteId}`}</div>
            {native && <ul>{native.options.map((text, i) => <li key={i}>{text}</li>)}</ul>}
            <div class="ns-vote-sub">{native ? '原帖预览，请在原站参与投票' : error}</div>
          </div>}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
            <a class="ns-btn ns-btn-secondary" href={`/post-${postId}-1?ns_native=1#0`}
              target="_blank" rel="noopener noreferrer">查看原站投票</a>
            <button type="button" class="ns-btn ns-btn-secondary" onClick={() => void load()}>重试</button>
          </div>
        </div>
      );
    }
    return (
      <div class="ns-vote-card">
        <div class="ns-skel" style={{ width: '48%', height: '16px', marginBottom: '10px' }} />
        <div class="ns-skel" style={{ width: '100%', height: '34px', marginBottom: '6px' }} />
        <div class="ns-skel" style={{ width: '100%', height: '34px' }} />
      </div>
    );
  }

  const alreadyVoted = activeVote.items.some((it) => it.voted);
  const hasCounts = activeVote.items.every(it => it.count != null);
  const totalVotes = activeVote.items.reduce((acc, it) => acc + (it.count || 0), 0);
  const canSubmit = Boolean(user && !alreadyVoted && !activeVote.locked && selected.length > 0);

  const toggleItem = (id: number) => {
    if (alreadyVoted || activeVote.locked) return;
    if (!activeVote.multiple) {
      setSelected([id]);
    } else {
      setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }
  };

  const handleSubmit = async () => {
    if (!canSubmit || submitting) return;
    if (!confirm('确认提交投票？提交后不可修改。')) return;
    setSubmitting(true);
    try {
      const res = await apiVoteSubmit(selected);
      if (res.success) {
        onToast('投票成功', 'success');
        await load();
      } else {
        onToast(res.message || '提交投票失败', 'error');
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : '提交投票失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div class="ns-vote-card">
      <div class="ns-vote-head">
        <div>
          <div class="ns-vote-title">{activeVote.title}</div>
          <div class="ns-vote-sub ns-num">
            {activeVote.multiple ? '多选投票' : '单选投票'}{hasCounts && ` · 共 ${totalVotes} 票`}
            {activeVote.locked ? ' · 已结束' : alreadyVoted ? ' · 已投票' : ''}
          </div>
        </div>
      </div>

      <div class="ns-vote-options">
        {activeVote.items.map((item) => {
          const pct = totalVotes > 0 ? Math.round(((item.count ?? 0) / totalVotes) * 100) : 0;
          const isPicked = selected.includes(item.id);
          return (
            <button
              key={item.id}
              type="button"
              class={`ns-vote-option${isPicked ? ' is-selected' : ''}${alreadyVoted || activeVote.locked ? ' is-result' : ''}`}
              onClick={() => toggleItem(item.id)}
              disabled={alreadyVoted || activeVote.locked}
            >
              {hasCounts && (alreadyVoted || activeVote.locked) && (
                <div class="ns-vote-bar" style={{ width: `${pct}%` }} />
              )}
              <span class="ns-vote-opt-label">
                <span class={`ns-vote-check${isPicked ? ' is-checked' : ''}`}>
                  {isPicked && <IconCheck size={11} />}
                </span>
                <span>{item.text}</span>
              </span>
              {hasCounts && (alreadyVoted || activeVote.locked) && (
                <span class="ns-vote-stat ns-num">
                  {item.count} 票 ({pct}%)
                </span>
              )}
            </button>
          );
        })}
      </div>

      {!alreadyVoted && !activeVote.locked && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
          {user ? (
            <button
              type="button"
              class="ns-btn ns-btn-primary ns-btn-sm"
              disabled={!canSubmit || submitting}
              onClick={() => void handleSubmit()}
            >
              {submitting ? '提交中…' : '提交投票'}
            </button>
          ) : (
            <a href="/signIn.html" class="ns-btn ns-btn-secondary ns-btn-sm">
              登录后参与投票
            </a>
          )}
        </div>
      )}
    </div>
  );
}
