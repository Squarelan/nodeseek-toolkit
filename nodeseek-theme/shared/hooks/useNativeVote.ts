import { useEffect, useState } from 'preact/hooks';

interface NativeVote {
  id: number;
  title: string;
  options: string[];
}

// The original page can finish rendering its Vue poll after the theme has mounted.
// Read only visible strings, never clone forms or infer voting rights from markup.
export function useNativeVote(id: number, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<NativeVote | null>(null);
  useEffect(() => {
    setSnapshot(null);
    if (!enabled) return;
    const article = document.querySelector('#nsk-frame .content-item[id="0"] article.post-content');
    if (!article) return;
    const read = () => {
      const input = article.querySelector(`.vote-panel input[id^="vote-item-${id}-"]`);
      const panel = input?.closest('.embed-vote');
      const title = panel?.querySelector('h2')?.textContent?.trim();
      if (!panel || !title) return false;
      const options = Array.from(panel.querySelectorAll('.vote-item-text'), el => el.textContent?.trim() || '');
      if (!options.length || options.some(text => !text)) return false;
      setSnapshot({ id, title, options });
      return true;
    };
    if (read()) return;
    const observer = new MutationObserver(() => {
      if (read()) observer.disconnect();
    });
    observer.observe(article, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [id, enabled]);
  return enabled && snapshot?.id === id ? snapshot : null;
}
