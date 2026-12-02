import { useEffect, useState } from 'preact/hooks';
import {
  clearSearchHistory,
  loadSearchHistory,
  removeSearchHistory,
  subscribeSearchHistory,
} from '../services/storage';

/** Shares keyword changes between search surfaces in this userscript only. */
export function useSearchHistory() {
  const [searchHistory, setSearchHistory] = useState<string[]>(loadSearchHistory);
  useEffect(() => {
    const refresh = () => setSearchHistory(loadSearchHistory());
    const unsubscribe = subscribeSearchHistory(refresh);
    // Close the render/subscription gap without cross-script events or polling.
    refresh();
    return unsubscribe;
  }, []);
  return { searchHistory, removeSearchHistory, clearSearchHistory };
}
