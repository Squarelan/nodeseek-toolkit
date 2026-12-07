function getInitials(label: string): string {
  const cleaned = label.replace(/[<>"'()]/g, '').trim();
  if (!cleaned) return '?';
  const firstChar = cleaned[0];
  if (/[\u4e00-\u9fff]/.test(firstChar)) return firstChar;
  const parts = cleaned.split(/[\s._@-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function getPeerIndex(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return String(hash % 7);
}

function annotateRow(row: Element): void {
  const shell = row.querySelector('.mail-list-row-shell');
  if (!shell) return;
  const senderNode =
    row.querySelector('.mail-list-row-content [title]') ||
    row.querySelector('.mail-list-row-content span');
  const rawSender =
    senderNode?.getAttribute('title')?.trim() ||
    senderNode?.textContent?.trim() ||
    row.getAttribute('aria-label')?.trim() ||
    'M';
  const initials = getInitials(rawSender);
  const peer = getPeerIndex(rawSender);
  if (shell.getAttribute('data-sm-initials') !== initials) {
    shell.setAttribute('data-sm-initials', initials);
  }
  if (shell.getAttribute('data-sm-peer') !== peer) {
    shell.setAttribute('data-sm-peer', peer);
  }
}

export function startTgAvatarAnnotator(): () => void {
  let scheduled = false;

  const scan = () => {
    scheduled = false;
    if (document.documentElement.getAttribute('data-sm-skin') !== 'tg') return;
    const rows = document.querySelectorAll('.mail-list-row');
    rows.forEach(annotateRow);
  };

  const scheduleScan = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(scan);
  };

  const observer = new MutationObserver(scheduleScan);
  const target = document.getElementById('app') || document.body;
  if (target) {
    observer.observe(target, { childList: true, subtree: true });
  }
  scheduleScan();

  return () => {
    observer.disconnect();
  };
}
