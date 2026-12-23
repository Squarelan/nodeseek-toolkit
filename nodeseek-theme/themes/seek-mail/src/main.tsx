import { render } from 'preact';
import './styles/site-themes.css';
import { ThemeDock } from './components/ThemeDock';
import { loadSettings, resolveColorMode, saveSettings } from './services/storage';
import { startTgAvatarAnnotator } from './utils/tg-avatars';
import type { ColorMode, ShellSkin, ThemeSettings } from './types/mail';

declare function GM_registerMenuCommand(caption: string, onClick: () => void): void;

const DOCK_MOUNT_ID = 'seek-mail-sidebar-dock';
const SKIN_CLASS = 'seek-mail-skin';
const AUTH_PATH_RE = /^\/(login|signin|sign-in|register|signup|sign-up|auth|forgot|reset|verify)(?:\/|$)/i;
const FLOATING_FALLBACK_DELAY_MS = 450;

function isSecurityCheckPage(): boolean {
  if (
    document.getElementById('sl-box') ||
    document.getElementById('slg-box') ||
    document.getElementById('slg-bg')
  ) {
    return true;
  }
  if (document.querySelector('script[src*="safeline"], script[src*="challenge.rivers.chaitin.cn"]')) {
    return true;
  }
  const title = (document.title || '').trim().toLowerCase();
  return title === 'security check' || title === '安全检查' || title === '安全校验';
}

function isRealSeekApp(): boolean {
  return window.top === window.self && Boolean(document.getElementById('app')) && !isSecurityCheckPage();
}

if (isRealSeekApp()) {
  let currentSettings: ThemeSettings = loadSettings();
  let savedOriginalDarkClass: boolean | null = null;
  let stopAvatarAnnotator: (() => void) | null = null;
  let mountScheduled = false;
  let floatingTimer: number | null = null;
  let hasSeenShell = false;
  let mutatingSelf = false;
  const trackedDarkMediaRules = new Map<CSSMediaRule, string>();

  const clearFloatingTimer = () => {
    if (floatingTimer !== null) {
      window.clearTimeout(floatingTimer);
      floatingTimer = null;
    }
  };

  const removeDock = () => {
    const existing = document.getElementById(DOCK_MOUNT_ID);
    if (existing) {
      render(null, existing);
      existing.remove();
    }
  };

  const setViewAttr = (view: 'shell' | 'auth' | null) => {
    const html = document.documentElement;
    if (!html) return;
    if (!view || !currentSettings.enabled) {
      if (html.hasAttribute('data-sm-view')) html.removeAttribute('data-sm-view');
      return;
    }
    if (html.getAttribute('data-sm-view') !== view) {
      html.setAttribute('data-sm-view', view);
    }
  };

  const syncDarkMediaRules = (target: 'native' | 'auto' | 'light' | 'dark') => {
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of Array.from(rules)) {
        if (rule.type !== CSSRule.MEDIA_RULE) continue;
        const mediaRule = rule as CSSMediaRule;
        if (!trackedDarkMediaRules.has(mediaRule)) {
          const rawText = mediaRule.media.mediaText;
          if (/prefers-color-scheme:\s*dark/i.test(rawText)) {
            trackedDarkMediaRules.set(mediaRule, rawText);
          }
        }
      }
    }

    for (const [mediaRule, originalText] of trackedDarkMediaRules.entries()) {
      let nextText = originalText;
      if (target === 'light') {
        nextText = 'not all';
      } else if (target === 'dark') {
        nextText = 'all';
      }
      if (mediaRule.media.mediaText !== nextText) {
        try {
          mediaRule.media.mediaText = nextText;
        } catch {
          // ignore immutable rules
        }
      }
    }
  };

  const applyToDocument = () => {
    const html = document.documentElement;
    if (!html) return;
    const resolvedMode = resolveColorMode(currentSettings.colorMode);

    mutatingSelf = true;
    if (!currentSettings.enabled) {
      if (html.classList.contains(SKIN_CLASS)) html.classList.remove(SKIN_CLASS);
      if (html.hasAttribute('data-sm-skin')) html.removeAttribute('data-sm-skin');
      if (html.hasAttribute('data-sm-mode')) html.removeAttribute('data-sm-mode');
      if (html.hasAttribute('data-sm-view')) html.removeAttribute('data-sm-view');
      if (savedOriginalDarkClass !== null) {
        html.classList.toggle('dark', savedOriginalDarkClass);
        savedOriginalDarkClass = null;
      }
      syncDarkMediaRules('native');
      if (stopAvatarAnnotator) {
        stopAvatarAnnotator();
        stopAvatarAnnotator = null;
      }
    } else {
      if (savedOriginalDarkClass === null) {
        savedOriginalDarkClass = html.classList.contains('dark');
      }
      if (!html.classList.contains(SKIN_CLASS)) html.classList.add(SKIN_CLASS);
      if (html.getAttribute('data-sm-skin') !== currentSettings.skin) {
        html.setAttribute('data-sm-skin', currentSettings.skin);
      }
      if (html.getAttribute('data-sm-mode') !== resolvedMode) {
        html.setAttribute('data-sm-mode', resolvedMode);
      }
      const desiredDark = resolvedMode === 'dark';
      if (html.classList.contains('dark') !== desiredDark) {
        html.classList.toggle('dark', desiredDark);
      }
      syncDarkMediaRules(currentSettings.colorMode);

      if (currentSettings.skin === 'tg' && !stopAvatarAnnotator) {
        stopAvatarAnnotator = startTgAvatarAnnotator();
      } else if (currentSettings.skin !== 'tg' && stopAvatarAnnotator) {
        stopAvatarAnnotator();
        stopAvatarAnnotator = null;
      }
    }
    mutatingSelf = false;

    renderDock();
  };

  const updateSettings = (patch: Partial<ThemeSettings>) => {
    currentSettings = { ...currentSettings, ...patch };
    saveSettings(currentSettings);
    applyToDocument();
  };

  const renderDock = () => {
    if (!document.body) return;
    const sidebar = document.querySelector('aside.mail-sidebar');
    const hasShell = Boolean(sidebar || document.querySelector('.theme-app-shell'));
    if (hasShell) {
      hasSeenShell = true;
      clearFloatingTimer();
      setViewAttr('shell');
      if (!sidebar) {
        // Shell is mounted or transitioning before sidebar settles; never flash floating auth dock.
        const existing = document.getElementById(DOCK_MOUNT_ID);
        if (existing?.classList.contains('is-floating-auth')) removeDock();
        return;
      }
    } else if (AUTH_PATH_RE.test(location.pathname)) {
      clearFloatingTimer();
      setViewAttr('auth');
    } else {
      // Route transition gap when sidebar unmounts before next view mounts: suppress transient dock.
      const existing = document.getElementById(DOCK_MOUNT_ID);
      if (existing?.classList.contains('is-floating-auth')) removeDock();
      if (floatingTimer === null) {
        floatingTimer = window.setTimeout(() => {
          floatingTimer = null;
          if (!document.querySelector('aside.mail-sidebar') && !document.querySelector('.theme-app-shell')) {
            setViewAttr('auth');
            mountDockInto(document.body, true);
          }
        }, hasSeenShell ? FLOATING_FALLBACK_DELAY_MS : 260);
      }
      return;
    }

    mountDockInto(sidebar || document.body, !sidebar);
  };

  const mountDockInto = (targetHost: Element, isFloatingHost: boolean) => {
    let mount = document.getElementById(DOCK_MOUNT_ID);
    if (!mount) {
      mount = document.createElement('div');
      mount.id = DOCK_MOUNT_ID;
      targetHost.appendChild(mount);
    } else if (mount.parentElement !== targetHost) {
      targetHost.appendChild(mount);
    }
    mount.classList.toggle('is-floating-auth', isFloatingHost);
    render(
      <ThemeDock
        settings={currentSettings}
        resolvedMode={resolveColorMode(currentSettings.colorMode)}
        onChangeSkin={(skin: ShellSkin) => updateSettings({ enabled: true, skin })}
        onChangeColorMode={(colorMode: ColorMode) => updateSettings({ enabled: true, colorMode })}
        onToggleEnabled={() => updateSettings({ enabled: !currentSettings.enabled })}
      />,
      mount
    );
  };

  const scheduleDockCheck = () => {
    if (mountScheduled) return;
    const sidebar = document.querySelector('aside.mail-sidebar');
    const existing = document.getElementById(DOCK_MOUNT_ID);
    if (sidebar && existing && existing.parentElement === sidebar && !existing.classList.contains('is-floating-auth')) {
      return;
    }
    mountScheduled = true;
    requestAnimationFrame(() => {
      mountScheduled = false;
      renderDock();
    });
  };

  const classObserver = new MutationObserver(() => {
    if (mutatingSelf || !currentSettings.enabled) return;
    const desiredDark = resolveColorMode(currentSettings.colorMode) === 'dark';
    if (document.documentElement.classList.contains('dark') !== desiredDark) {
      mutatingSelf = true;
      document.documentElement.classList.toggle('dark', desiredDark);
      mutatingSelf = false;
    }
  });
  classObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  const appEl = document.getElementById('app');
  if (appEl) {
    const sidebarObserver = new MutationObserver(scheduleDockCheck);
    sidebarObserver.observe(appEl, { childList: true, subtree: true });
  }

  if (document.head) {
    const attachStylesheetLoadListener = (node: Node) => {
      if (node instanceof HTMLLinkElement && node.rel.toLowerCase().includes('stylesheet')) {
        node.addEventListener(
          'load',
          () => {
            if (currentSettings.enabled) {
              syncDarkMediaRules(currentSettings.colorMode);
            }
          },
          { once: true }
        );
      }
    };
    for (const existingLink of Array.from(document.head.querySelectorAll('link[rel~="stylesheet"]'))) {
      attachStylesheetLoadListener(existingLink);
    }
    const headObserver = new MutationObserver(mutations => {
      if (!currentSettings.enabled) return;
      for (const mutation of mutations) {
        for (const added of Array.from(mutation.addedNodes)) {
          attachStylesheetLoadListener(added);
        }
      }
      syncDarkMediaRules(currentSettings.colorMode);
    });
    headObserver.observe(document.head, { childList: true });
  }

  window.addEventListener('load', () => {
    if (currentSettings.enabled) {
      syncDarkMediaRules(currentSettings.colorMode);
    }
  });

  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  media?.addEventListener?.('change', () => {
    if (currentSettings.colorMode === 'auto') applyToDocument();
  });

  window.addEventListener('popstate', applyToDocument);

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('切换主题：Apple UI', () => updateSettings({ enabled: true, skin: 'apple-ui' }));
    GM_registerMenuCommand('切换主题：Modern Board', () => updateSettings({ enabled: true, skin: 'modern-board' }));
    GM_registerMenuCommand('切换主题：TG', () => updateSettings({ enabled: true, skin: 'tg' }));
    GM_registerMenuCommand('切换主题：Claude Code', () => updateSettings({ enabled: true, skin: 'claude-code' }));
    GM_registerMenuCommand('外观模式：跟随系统', () => updateSettings({ enabled: true, colorMode: 'auto' }));
    GM_registerMenuCommand('外观模式：浅色', () => updateSettings({ enabled: true, colorMode: 'light' }));
    GM_registerMenuCommand('外观模式：深色', () => updateSettings({ enabled: true, colorMode: 'dark' }));
    GM_registerMenuCommand('切换 主题 / 原版 seek.li', () =>
      updateSettings({ enabled: !currentSettings.enabled })
    );
  }

  applyToDocument();
}
