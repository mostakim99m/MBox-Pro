// Runs inside every service tab (WhatsApp, Messenger, …) before the site's own scripts.
// It replaces the page's Notification API so MBox Pro can show Windows toasts, keep a
// feed of recent messages, and bring you to the right chat when a toast is clicked.
// It also captures navigator.setAppBadge() unread counts. Nothing else is read.

const { contextBridge, ipcRenderer, webFrame } = require('electron');

const clickHandlers = new Set();
ipcRenderer.on('svc:notification-click', (_e, id) => {
  for (const cb of clickHandlers) { try { cb(id); } catch (_) {} }
});

contextBridge.exposeInMainWorld('__chathub', {
  notify: (n) => ipcRenderer.send('svc:notify', {
    id: Number(n && n.id) || 0,
    title: String((n && n.title) || ''),
    body: String((n && n.body) || ''),
    silent: !!(n && n.silent),
  }),
  badge: (count) => ipcRenderer.send('svc:badge', Number(count)),
  onClick: (cb) => { if (typeof cb === 'function') clickHandlers.add(cb); },
});

function patchPage() {
  const bridge = window.__chathub;
  if (!bridge || window.__chathubPatched) return;
  window.__chathubPatched = true;

  const live = new Map();
  let seq = 0;

  class MBoxNotification extends EventTarget {
    constructor(title, options) {
      super();
      const o = options || {};
      this.title = String(title);
      this.body = o.body != null ? String(o.body) : '';
      this.tag = o.tag || '';
      this.icon = typeof o.icon === 'string' ? o.icon : '';
      this.data = o.data;
      this.silent = !!o.silent;
      this.onclick = null; this.onshow = null; this.onclose = null; this.onerror = null;
      this._id = ++seq;
      live.set(this._id, this);
      if (live.size > 200) live.delete(live.keys().next().value);
      bridge.notify({ id: this._id, title: this.title, body: this.body, silent: this.silent });
      setTimeout(() => this._fire('show'), 0);
    }
    _fire(type) {
      const ev = new Event(type, { cancelable: true });
      this.dispatchEvent(ev);
      const h = this['on' + type];
      if (typeof h === 'function') { try { h.call(this, ev); } catch (_) {} }
    }
    close() { live.delete(this._id); this._fire('close'); }
    static get permission() { return 'granted'; }
    static requestPermission(cb) { if (typeof cb === 'function') cb('granted'); return Promise.resolve('granted'); }
    static get maxActions() { return 0; }
  }

  bridge.onClick((id) => {
    const n = live.get(id);
    try { window.focus(); } catch (_) {}
    if (n) n._fire('click');
  });

  Object.defineProperty(window, 'Notification', { value: MBoxNotification, writable: true, configurable: true });

  if (window.ServiceWorkerRegistration && ServiceWorkerRegistration.prototype) {
    ServiceWorkerRegistration.prototype.showNotification = function (title, options) {
      new MBoxNotification(title, options);
      return Promise.resolve();
    };
  }

  if ('setAppBadge' in navigator) {
    navigator.setAppBadge = (n) => { bridge.badge(typeof n === 'number' ? n : -1); return Promise.resolve(); };
    navigator.clearAppBadge = () => { bridge.badge(0); return Promise.resolve(); };
  }
}

// Run the patch synchronously in the page's world, before any site script.
if (typeof contextBridge.executeInMainWorld === 'function') {
  contextBridge.executeInMainWorld({ func: patchPage });
} else {
  webFrame.executeJavaScript(`(${patchPage.toString()})();`).catch(() => {});
}
