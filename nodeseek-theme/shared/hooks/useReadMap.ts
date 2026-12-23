import { useCallback, useEffect, useState } from 'preact/hooks';
import { loadReadMap, markPostRead } from '../services/storage';

export function useReadMap() {
  const [readMap, setReadMap] = useState(loadReadMap);
  const markRead = useCallback((postId: number, comments: number) => {
    setReadMap(markPostRead(postId, comments));
  }, []);

  useEffect(() => {
    // A post opened in a separate tab updates storage outside this reader.
    const refresh = () => {
      if (document.hidden) return;
      const next = loadReadMap();
      setReadMap(prev => {
        const ids = Object.keys(next);
        return ids.length === Object.keys(prev).length &&
          ids.every(id => prev[id]?.ts === next[id]?.ts && prev[id]?.comments === next[id]?.comments)
          ? prev : next;
      });
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return { readMap, markRead, setReadMap };
}
