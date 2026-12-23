export type ShellSkin = 'apple-ui' | 'modern-board' | 'tg' | 'claude-code';
export type ColorMode = 'auto' | 'light' | 'dark';
export type ResolvedColorMode = 'light' | 'dark';

export interface ThemeSettings {
  enabled: boolean;
  skin: ShellSkin;
  colorMode: ColorMode;
}
