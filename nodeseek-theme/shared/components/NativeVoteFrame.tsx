import { useEffect, useRef, useState } from 'preact/hooks';

// Keep the site's own interactive poll in its original document. Never copy its
// form, initiate a vote, or display an unrelated page when the frame redirects.
export function NativeVoteFrame({ postId, voteIds }: { postId: number; voteIds: number[] }) {
  const voteId = voteIds[0];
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
        const panels = Array.from(doc.querySelectorAll<HTMLElement>('article.post-content .vote-panel'))
          .filter(panel => voteIds.some(id =>
            panel.querySelector(`input[id^="vote-item-${id}-"]`) ||
            new RegExp(`nsapp://vote[?]id=${id}(?![0-9])`).test(panel.textContent || '')));
        if (!panels.length || panels.some(panel => {
          const options = panel.querySelectorAll('.embed-vote .vote-item-text');
          return !panel.querySelector('.embed-vote h2')?.textContent?.trim() ||
            !options.length || Array.from(options).some(el => !el.textContent?.trim());
        })) return;
        observer?.disconnect();
        clearTimeout(timer);
        // NodeSeek mounts confirmation overlays beside the page shell. Leave those
        // siblings intact, including portals created after the submit button is clicked.
        const style = doc.createElement('style');
        style.textContent = `
          html,body { margin:0!important; padding:0!important; overflow:hidden!important; background:transparent!important }
          body > :is(header,footer,#nsk-frame,#fast-nav-button-group,.hover-user-card,.image-box) { display:none!important }
          body { min-width:0!important; padding:0!important }
          [data-toolkit-poll] .vote-panel { max-width:100%; box-sizing:border-box }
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
        const host = doc.createElement('div');
        host.setAttribute('data-toolkit-poll', '');
        doc.body.prepend(host);
        host.append(...panels);
        // Fixed dialogs are outside normal flow, so reserve room even for short polls.
        const fit = () => {
          frame.style.height = Math.max(280, Math.ceil(host.getBoundingClientRect().height + 4)) + 'px';
        };
        resize = new ResizeObserver(fit);
        resize.observe(host);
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
  }, [postId, voteIds]);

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
