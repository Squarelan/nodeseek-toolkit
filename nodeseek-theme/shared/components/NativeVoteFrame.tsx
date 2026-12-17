import { useEffect, useRef, useState } from 'preact/hooks';

// Keep the site's own interactive poll in its original document. Never copy its
// form, initiate a vote, or display an unrelated page when the frame redirects.
export function NativeVoteFrame({ postId, voteIds }: { postId: number; voteIds: number[] }) {
  const loading = '正在加载原站投票…';
  const voteKey = voteIds.join(',');
  const ref = useRef<HTMLIFrameElement>(null);
  const [notice, setNotice] = useState(loading);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const ids = voteKey.split(',');
    let current: Document | null = null;
    let observer: MutationObserver | undefined;
    let resize: ResizeObserver | undefined;
    let colors: MutationObserver | undefined;
    let widgets: MutationObserver | undefined;
    let ready = false;
    const disconnect = () => {
      observer?.disconnect();
      resize?.disconnect();
      colors?.disconnect();
      widgets?.disconnect();
    };

    // A slow image or third-party script can delay window.load long after the poll
    // is usable. Watch the same-origin document as soon as its body exists.
    const inspect = () => {
      const doc = frame.contentDocument;
      if (!doc?.body || doc.URL === 'about:blank') return;
      if (current === doc) return;
      disconnect();
      current = doc;
      ready = false;
      setNotice(loading);
      const path = /^\/post-(\d+)-1(?:\.html)?\/?$/.exec(doc.location.pathname);
      if (path?.[1] !== String(postId)) {
        setNotice('原帖发生跳转，请打开原帖查看。');
        return;
      }
      const show = () => {
        if (ready || doc !== frame.contentDocument) return;
        const panels = Array.from(doc.querySelectorAll<HTMLElement>('article.post-content .vote-panel'))
          .filter(panel => {
            const text = panel.textContent || '';
            const matches = ids.some(id => panel.querySelector(`input[id^="vote-item-${id}-"]`) ||
              new RegExp(`nsapp://vote[?]id=${id}(?![0-9])`).test(text));
            // Voted and closed polls may show only result rows without radio inputs.
            const widget = panel.querySelector('.embed-vote');
            return matches && !!widget && Array.from(widget.querySelectorAll('.vote-item-text, .vote-stat, label'))
              .some(row => row.textContent?.trim());
          });
        if (!panels.length) return;
        ready = true;
        observer?.disconnect();
        clearInterval(poll);
        // Preserve the site's controls and confirmation dialogs, even when the
        // options or results are populated asynchronously after mounting.
        const style = doc.createElement('style');
        style.textContent = `
          html,body { margin:0!important; padding:0!important; overflow:hidden!important; background:transparent!important }
          body > :is(header,footer,#nsk-frame,#fast-nav-button-group,.hover-user-card,.image-box) { display:none!important }
          body { min-width:0!important; padding:0!important }
          .ns-toggle-btn,.ns-sidebar,#ns-signin-float-ball,.ns-ss-toast,[data-poll-hide] { display:none!important }
          [data-toolkit-poll] .vote-stat [data-poll-count] { color:var(--poll-text, CanvasText)!important; opacity:1!important }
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
        colors = new MutationObserver(syncColors);
        colors.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ns-theme'] });
        const host = doc.createElement('div');
        host.setAttribute('data-toolkit-poll', '');
        doc.body.prepend(host);
        host.append(...panels);
        // Keep confirmation portals and the native controls. Only suppress compact,
        // floating edge widgets outside the poll, including late userscript mounts.
        const tidy = () => {
          for (const el of Array.from(doc.body.children)) {
            if (el === host || el.hasAttribute('data-poll-hide') ||
                el.matches('dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"]') ||
                el.querySelector('dialog,[role="dialog"],[aria-modal="true"]')) continue;
            if (doc.defaultView?.getComputedStyle(el).position !== 'fixed') continue;
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0 && rect.width <= 96 && rect.height <= 96 &&
                (rect.left <= 32 || rect.right >= doc.documentElement.clientWidth - 32)) {
              el.setAttribute('data-poll-hide', '');
            }
          }
          for (const el of host.querySelectorAll('.vote-stat span, .vote-stat div')) {
            if (!el.childElementCount && !el.closest('.vote-item-text, label')) {
              el.toggleAttribute('data-poll-count', /^[0-9,]+$/.test(el.textContent?.trim() || ''));
            }
          }
        };
        widgets = new MutationObserver(tidy);
        widgets.observe(doc.body, { childList: true });
        widgets.observe(host, { childList: true, characterData: true, subtree: true });
        tidy();
        // Fixed dialogs are outside normal flow, so reserve room even for short polls.
        const fit = () => {
          frame.style.height = Math.max(280, Math.ceil(host.getBoundingClientRect().height + 4)) + 'px';
        };
        resize = new ResizeObserver(fit);
        resize.observe(host);
        fit();
        setNotice('');
      };
      observer = new MutationObserver(show);
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['id', 'class'] });
      show();
    };
    const poll = window.setInterval(inspect, 200);
    const timer = window.setTimeout(() => {
      clearInterval(poll);
      if (!ready) setNotice('原站投票加载较慢，可重试或打开原帖。');
      // Keep the observer and load listener alive so late content can recover.
    }, 12000);
    frame.addEventListener('load', inspect);
    frame.src = `/post-${postId}-1?ns_native=1&ns_poll=${ids[0]}`;
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(timer);
      disconnect();
      frame.removeEventListener('load', inspect);
    };
  }, [postId, voteKey, attempt]);

  return (
    <div>
      {notice && <div role="status">{notice}
        {notice !== loading && (
          <button type="button" class="ns-btn ns-btn-secondary" onClick={() => {
            setNotice(loading);
            setAttempt(n => n + 1);
          }}>重试</button>
        )}
      </div>}
      <iframe key={attempt} name={`ns-toolkit-poll-${voteIds[0]}`} ref={ref} title={`原站投票 #${voteIds[0]}`} class="ns-native-vote"
        style={{ display: 'block', width: '100%', border: 0, visibility: notice ? 'hidden' : 'visible',
          maxHeight: notice ? '1px' : 'none' }} />
    </div>
  );
}
