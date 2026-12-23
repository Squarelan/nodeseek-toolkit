import type { JSX } from 'preact';
import type { ColorMode, ResolvedColorMode, ShellSkin, ThemeSettings } from '../types/mail';

interface ThemeDockProps {
  settings: ThemeSettings;
  resolvedMode: ResolvedColorMode;
  onChangeSkin: (skin: ShellSkin) => void;
  onChangeColorMode: (mode: ColorMode) => void;
  onToggleEnabled: () => void;
}

const SKIN_ORDER: ShellSkin[] = ['apple-ui', 'modern-board', 'tg', 'claude-code'];
const SKIN_LABEL: Record<ShellSkin, string> = {
  'apple-ui': 'Apple UI',
  'modern-board': 'Modern Board',
  tg: 'TG',
  'claude-code': 'Claude Code',
};
const MODE_ORDER: ColorMode[] = ['auto', 'light', 'dark'];
const MODE_LABEL: Record<ColorMode, string> = {
  auto: '跟随系统',
  light: '浅色',
  dark: '深色',
};

function DockSvg({ size = 14, children }: { size?: number; children: JSX.Element | JSX.Element[] }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function SkinIcon({ skin, size = 13 }: { skin: ShellSkin; size?: number }) {
  if (skin === 'apple-ui') {
    return (
      <DockSvg size={size}>
        <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      </DockSvg>
    );
  }
  if (skin === 'modern-board') {
    return (
      <DockSvg size={size}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <line x1="9" y1="4" x2="9" y2="20" />
        <line x1="15" y1="4" x2="15" y2="20" />
      </DockSvg>
    );
  }
  if (skin === 'claude-code') {
    return (
      <DockSvg size={size}>
        <line x1="12" y1="3" x2="12" y2="21" />
        <line x1="4.2" y1="7.5" x2="19.8" y2="16.5" />
        <line x1="19.8" y1="7.5" x2="4.2" y2="16.5" />
      </DockSvg>
    );
  }
  return (
    <DockSvg size={size}>
      <path d="m21.5 3.5-6.6 17-3.4-7.1-7.1-3.4 17.1-6.5Z" />
      <path d="M21.5 3.5 11.5 13.4" />
    </DockSvg>
  );
}

function ModeIcon({ mode, size = 13 }: { mode: ColorMode; size?: number }) {
  if (mode === 'light') {
    return (
      <DockSvg size={size}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2" />
        <path d="M12 19.5v2" />
        <path d="m5.3 5.3 1.4 1.4" />
        <path d="m17.3 17.3 1.4 1.4" />
        <path d="M2.5 12h2" />
        <path d="M19.5 12h2" />
        <path d="m5.3 18.7 1.4-1.4" />
        <path d="m17.3 6.7 1.4-1.4" />
      </DockSvg>
    );
  }
  if (mode === 'dark') {
    return (
      <DockSvg size={size}>
        <path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7Z" />
      </DockSvg>
    );
  }
  return (
    <DockSvg size={size}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <line x1="8" y1="20" x2="16" y2="20" />
      <line x1="12" y1="16" x2="12" y2="20" />
    </DockSvg>
  );
}

function ResetNativeIcon({ size = 14 }: { size?: number }) {
  return (
    <DockSvg size={size}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </DockSvg>
  );
}

export function ThemeDock({
  settings,
  resolvedMode,
  onChangeSkin,
  onChangeColorMode,
  onToggleEnabled,
}: ThemeDockProps) {
  const handleCycleSkin = () => {
    if (!settings.enabled) {
      onChangeSkin(settings.skin);
      return;
    }
    const next = SKIN_ORDER[(SKIN_ORDER.indexOf(settings.skin) + 1) % SKIN_ORDER.length];
    onChangeSkin(next);
  };

  const handleCycleMode = () => {
    const next = MODE_ORDER[(MODE_ORDER.indexOf(settings.colorMode) + 1) % MODE_ORDER.length];
    onChangeColorMode(next);
  };

  return (
    <div
      className="sm-sidebar-dock"
      data-skin={settings.enabled ? settings.skin : 'native'}
      data-mode={resolvedMode}
    >
      <div className="sm-sidebar-dock-full">
        <div className="sm-dock-row">
          <div className="sm-dock-pills sm-dock-skin-pills" role="group" aria-label="切换全站主题">
            {(
              [
                ['apple-ui', 'Apple'],
                ['modern-board', 'Board'],
                ['tg', 'TG'],
                ['claude-code', 'Claude'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`sm-dock-pill${settings.enabled && settings.skin === id ? ' is-active' : ''}`}
                onClick={() => onChangeSkin(id)}
                title={`切换到 ${SKIN_LABEL[id]}`}
              >
                <SkinIcon skin={id} size={12} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`sm-dock-native-btn${!settings.enabled ? ' is-active' : ''}`}
            onClick={onToggleEnabled}
            title={settings.enabled ? '切回原版 seek.li 外观' : '重新启用主题'}
            aria-label={settings.enabled ? '切回原版' : '启用主题'}
          >
            <ResetNativeIcon size={13} />
          </button>
        </div>

        <div className="sm-dock-pills sm-dock-mode-pills" role="group" aria-label="明暗外观模式">
          {(
            [
              ['auto', '自动'],
              ['light', '浅色'],
              ['dark', '深色'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`sm-dock-pill${settings.enabled && settings.colorMode === mode ? ' is-active' : ''}`}
              onClick={() => onChangeColorMode(mode)}
              title={MODE_LABEL[mode]}
            >
              <ModeIcon mode={mode} size={12} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="sm-sidebar-dock-compact-group">
        <button
          type="button"
          className="sm-sidebar-dock-compact"
          onClick={handleCycleSkin}
          title={settings.enabled ? `当前主题：${SKIN_LABEL[settings.skin]}（点击切换）` : '当前：原版（点击启用主题）'}
          aria-label="切换主题"
        >
          {settings.enabled ? <SkinIcon skin={settings.skin} size={16} /> : <ResetNativeIcon size={15} />}
        </button>
        <button
          type="button"
          className="sm-sidebar-dock-compact"
          onClick={handleCycleMode}
          title={`外观模式：${MODE_LABEL[settings.colorMode]}（点击切换跟随系统/浅色/深色）`}
          aria-label="切换明暗外观"
        >
          <ModeIcon mode={settings.colorMode} size={16} />
        </button>
      </div>
    </div>
  );
}
