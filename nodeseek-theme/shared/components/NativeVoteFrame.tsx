import { useEffect, useRef, useState } from 'preact/hooks';

// Keep the site's own interactive poll in its original document. Never copy its
// form, initiate a vote, or display an unrelated page when the frame redirects.
export function NativeVoteFrame({ postId, voteId }: { postId: number; voteId: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let observer: MutationObserver | undefined;
    let resize: ResizeObserver | undefined;
    const stop = () => {
      observer?.disconnect();
      resize?.disconnect();
      clearTimeout(timer);
    };
    const fail = () => {
      stop();
      setPhase('failed');
    };
    const timer = window.setTimeout(fail, 12000);
    const loaded = () => {
      const doc = frame.contentDocument;
      if (!doc) return fail();
      if (doc.URL === 'about:blank') return;
      if (doc.location.pathname !== `/post-${postId}-1` || resize) return fail();
      const show = () => {
        const panels = doc.querySelectorAll<HTMLElement>('article.post-content .vote-panel');
        const panel = Array.from(panels).find(el =>
          el.querySelector(`input[id^="vote-item-${voteId}-"]`) ||
          new RegExp(`nsapp://vote[?]id=${voteId}(?![0-9])`).test(el.textContent || ''));
        if (!panel?.querySelector('.embed-vote h2')?.textContent?.trim()) return;
        const options = panel.querySelectorAll('.embed-vote .vote-item-text');
        if (!options.length || Array.from(options).some(el => !el.textContent?.trim())) return;
        observer?.disconnect();
        clearTimeout(timer);
        // Only the matched poll remains visible. Preserve its Vue event handlers.
        const style = doc.createElement('style');
        style.textContent = `
          html,body { margin:0!important; padding:0!important; overflow:hidden!important; background:transparent!important }
          body > :not([data-toolkit-poll]) { display:none!important }
          body > [data-toolkit-poll] { color:var(--poll-text); background:var(--poll-bg) }
          [data-toolkit-poll] { display:flow-root!important; margin:0!important; overflow-wrap:anywhere }
        `;
        doc.head.append(style);
        const syncColors = () => {
          const css = getComputedStyle(frame);
          doc.body.style.setProperty('--poll-text', css.getPropertyValue('--ns-text-primary'));
          doc.body.style.setProperty('--poll-bg', css.getPropertyValue('--ns-bg-surface'));
          const dark = document.documentElement.dataset.nsTheme === 'dark';
          doc.body.classList.toggle('dark-layout', dark);
          doc.body.classList.toggle('light-layout', !dark);
          doc.documentElement.style.colorScheme = dark ? 'dark' : 'light';
        };
        syncColors();
        observer = new MutationObserver(syncColors);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ns-theme'] });
        panel.setAttribute('data-toolkit-poll', '');
        doc.body.append(panel);
        const fit = () => { frame.style.height = Math.ceil(panel.getBoundingClientRect().height + 4) + 'px'; };
        resize = new ResizeObserver(fit);
        resize.observe(panel);
        fit();
        setPhase('ready');
      };
      observer = new MutationObserver(show);
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      show();
    };
    frame.addEventListener('load', loaded);
    frame.src = `/post-${postId}-1?ns_native=1&ns_poll=${voteId}`;
    return () => {
      stop();
      frame.removeEventListener('load', loaded);
    };
  }, [postId, voteId]);

  if (phase === 'failed') return <div role="status">原站投票未能嵌入，请打开原帖查看。</div>;
  return (
    <div>
      {phase === 'loading' && <div role="status">正在加载原站投票 #{voteId}…</div>}
      <iframe ref={ref} title={`原站投票 #${voteId}`} class="ns-native-vote"
        style={{ display: 'block', width: '100%', border: 0, visibility: phase === 'ready' ? 'visible' : 'hidden',
          maxHeight: phase === 'ready' ? 'none' : '1px' }} />
    </div>
  );
}
