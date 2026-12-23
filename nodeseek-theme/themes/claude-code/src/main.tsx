import { render } from 'preact';
import './styles/tokens.css';
import './styles/shell.css';
import './styles/canvas.css';
import './styles/overlays.css';
import './styles/tier3.css';
import { bootstrapNodeSeekTheme } from '@ns-shared/bootstrap/prepaint';
import { configureStorageNamespace, loadSettings, saveSettings } from '@ns-shared/services/storage';
import { App } from './App';

configureStorageNamespace('ns_claude_code');
bootstrapNodeSeekTheme({
  classPrefix: 'ns-claude-code',
  mountId: 'ns-claude-code-mount',
  lightBg: '#faf9f5',
  darkBg: '#262624',
  menuToggleLabel: '切换 NodeSeek Claude Code / 原版 NodeSeek',
  loadSettings,
  saveSettings,
  mountApp: host => render(<App />, host),
});
