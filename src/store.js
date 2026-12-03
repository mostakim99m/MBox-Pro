// Tiny JSON config store in the user's app-data folder (%APPDATA%\MBox Pro\config.json).
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  version: 1,
  services: [], // { id, type, name, url, notify, sound, muted }
  activeId: 'home',
  settings: {
    notifications: true,
    hidePreview: false,
    taskbarBadge: true,
    closeToTray: true,
    startAtLogin: false,
    startMinimized: false,
    startInBackground: true, // when started by Windows: stay in the tray
    dnd: false,
    theme: 'system',
    railSize: 'normal',      // 'compact' | 'normal'
    railLabels: false,       // show app names under icons
    hwAccel: true,
    lock: { enabled: false, salt: '', hash: '', autoLockMin: 0, lockOnStart: true },
    quiet: { enabled: false, from: '23:30', to: '07:00' },
  },
  window: { width: 1280, height: 800, x: undefined, y: undefined, maximized: false },
};

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'config.json');
    this.data = JSON.parse(JSON.stringify(DEFAULTS));
    this.isNew = !fs.existsSync(this.file);
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...this.data, ...raw, settings: { ...this.data.settings, ...(raw.settings || {}) } };
      this.data.settings.quiet = { ...DEFAULTS.settings.quiet, ...((raw.settings || {}).quiet || {}) };
      this.data.settings.lock = { ...DEFAULTS.settings.lock, ...((raw.settings || {}).lock || {}) };
    } catch (_) { /* first run */ }
    this._timer = null;
  }

  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    clearTimeout(this._timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) {
      console.error('Could not save config', e);
    }
  }
}

module.exports = { Store };
