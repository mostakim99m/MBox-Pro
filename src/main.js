// MBox Pro — main process.
// One window: a left rail (the "shell", our own UI) + one WebContentsView per service.
// Each service runs in its own persistent session partition, so logins never mix and
// the same app can be added twice for two accounts.

const {
  app, BrowserWindow, WebContentsView, ipcMain, session, Menu, Tray, Notification,
  nativeImage, shell, desktopCapturer, dialog, nativeTheme, powerMonitor, screen, net,
} = require('electron');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./store');
const { CATALOG, AUTH_HOSTS, byType } = require('./services');

const IS_WIN = process.platform === 'win32';
const TEST = process.env.CHATHUB_TEST === '1';
if (TEST) process.on('unhandledRejection', (e) => { console.error('UNHANDLED', e); process.exit(2); });
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

app.setAppUserModelId('com.mboxpro.desktop'); // needed for Windows toast notifications (keep equal to APP_ID)
if (process.env.CHATHUB_USERDATA) app.setPath('userData', process.env.CHATHUB_USERDATA);

// Portable modes
//  • 'folder': a "portable.txt" file sits next to MBoxPro.exe (e.g. E:\MBoxPro\). All data goes
//    to E:\MBoxPro\Data, and "Start with Windows" points at E:\MBoxPro\MBoxPro.exe.
//  • 'file': the single-file portable .exe (electron-builder sets PORTABLE_EXECUTABLE_DIR).
const EXE_DIR = path.dirname(process.execPath);
const PORTABLE_KIND = (() => {
  if (process.env.CHATHUB_USERDATA) return null;
  const fs = require('fs');
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    app.setPath('userData', path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'MBox Pro Data'));
    return 'file';
  }
  if (fs.existsSync(path.join(EXE_DIR, 'portable.txt')) || fs.existsSync(path.join(EXE_DIR, 'portable'))) {
    app.setPath('userData', path.join(EXE_DIR, 'Data'));
    return 'folder';
  }
  return null;
})();
const PORTABLE = !!PORTABLE_KIND;

// Window / taskbar icon. In the built app the .ico is shipped *outside* app.asar
// (resources\icon.ico) so Windows can always read it.
const APP_ID = 'com.mboxpro.desktop';
const ICON_ICO = app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : path.join(__dirname, '..', 'assets', 'icon.ico');
const WINDOW_ICON = IS_WIN ? ICON_ICO : path.join(__dirname, '..', 'assets', 'icon.png');

// Tell the Windows taskbar exactly which icon and exe belong to our app ID. Without this the
// taskbar can show a blank page icon (no shortcut to take it from — e.g. the portable version)
// and "Pin to taskbar" would not know how to start the app again.
function setTaskbarIdentity(w) {
  if (!IS_WIN || !w || w.isDestroyed()) return;
  try {
    w.setAppDetails({
      appId: APP_ID,
      appIconPath: app.isPackaged ? process.execPath : ICON_ICO,
      appIconIndex: 0,
      relaunchCommand: `"${process.execPath}"${app.isPackaged ? '' : ` "${path.join(__dirname, '..')}"`}`,
      relaunchDisplayName: 'MBox Pro',
    });
  } catch (e) { console.error('setAppDetails failed', e); }
}
const LOGIN_NAME = PORTABLE_KIND === 'folder' ? 'MBox Pro (Portable)' : 'MBox Pro';

// Register/unregister "Start with Windows" for the exe that is running right now.
function applyLoginItem(on) {
  if (!IS_WIN || !app.isPackaged || PORTABLE_KIND === 'file') return;
  app.setLoginItemSettings({ openAtLogin: !!on, name: LOGIN_NAME, path: process.execPath, args: ['--autostart'] });
}

// Renamed from ChatHub → MBox Pro: move the old data folder so every app stays signed in.
(function migrateFromChatHub() {
  if (process.env.CHATHUB_USERDATA || PORTABLE) return;
  const fs = require('fs');
  try {
    const now = app.getPath('userData');
    const old = path.join(app.getPath('appData'), 'ChatHub');
    if (!fs.existsSync(old) || fs.existsSync(path.join(now, 'config.json'))) return;
    // Electron may already have made an empty folder for the new name — clear it out first.
    if (fs.existsSync(now)) { try { fs.rmSync(now, { recursive: true, force: true }); } catch (_) { fs.renameSync(now, `${now}.unused-${Date.now()}`); } }
    try { fs.renameSync(old, now); } catch (_) { fs.cpSync(old, now, { recursive: true }); }
  } catch (e) { console.error('Migration from ChatHub failed', e); }
})();

// Keep chat apps fully alive while MBox Pro is hidden in the tray or covered by other windows:
// otherwise Windows/Chromium stop painting (and slow down) background windows, so opening the
// window later showed "Opening WhatsApp…" until everything was drawn again.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');

// Config is read before the app is ready: hardware acceleration can only be switched off now.
const store = new Store(app.getPath('userData'));
if (store.data.settings.hwAccel === false) app.disableHardwareAcceleration();

function railWidth() {
  return store.data.settings.railSize === 'compact' ? 56 : 72;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}

let win = null;
let tray = null;
let quitting = false;
let locked = false;                // app lock (PIN) is showing
let overlayOpen = false;           // a shell dialog is open → hide service views
const views = new Map();           // id → { view, unreadTitle, unreadBadge, favicon, loading, error }
const notifications = new Map();   // key → Electron Notification (keep reference so clicks work)
const feed = [];                   // recent captured notifications (for the "All chats" page)

// The user agent of a normal, current Google Chrome — built from scratch, so it never contains
// "Electron" or the app's own name (whatever it is renamed to). Sites such as WhatsApp refuse
// browsers they don't recognise ("WhatsApp works with Google Chrome 100+").
function chromeUA() {
  const major = String(process.versions.chrome || '140').split('.')[0];
  const platform = IS_WIN ? 'Windows NT 10.0; Win64; x64'
    : process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7'
      : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

// ── State sent to the shell UI ────────────────────────────────────
function unreadOf(id) {
  const v = views.get(id);
  if (!v) return 0;
  return Math.max(v.unreadTitle || 0, v.unreadBadge || 0);
}

function publicState() {
  const services = store.data.services.map((s) => {
    const v = views.get(s.id) || {};
    const cat = byType(s.type);
    return {
      ...s,
      enabled: s.enabled !== false,
      zoom: s.zoom || 1,
      short: cat.short, color: cat.color, catalogName: cat.name,
      unread: unreadOf(s.id),
      dot: (v.unreadBadge === -1 || v.unreadTitle === -1) && unreadOf(s.id) <= 0,
      favicon: v.favicon || null, loading: !!v.loading, error: v.error || null,
      retrying: !!v.retrying, offline: [-106, -105, -137, -21, -109, -118].includes(v.errorCode),
    };
  });
  const { lock, ...settings } = store.data.settings;
  return {
    services,
    activeId: store.data.activeId,
    settings: { ...settings, lock: { enabled: !!lock.enabled, autoLockMin: lock.autoLockMin || 0, lockOnStart: lock.lockOnStart !== false } },
    locked,
    catalog: CATALOG,
    zooms: ZOOMS,
    feed: locked ? [] : feed.slice(0, 60),
    totalUnread: services.reduce((n, s) => n + (s.notify === false ? 0 : Math.max(0, s.unread)), 0),
    platform: process.platform,
    portable: PORTABLE_KIND,
    exeDir: EXE_DIR,
    version: app.getVersion().replace(/\.0$/, ''),   // shown as two parts: 0.7
  };
}

let pushTimer = null;
function pushState() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    if (win && !win.isDestroyed()) win.webContents.send('state', publicState());
    updateTray();
  }, 50);
}

// ── Window ────────────────────────────────────────────────────────
function createWindow() {
  const b = initialBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 720, minHeight: 480,
    title: 'MBox Pro',
    icon: WINDOW_ICON,
    backgroundColor: bg(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-shell.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  setTaskbarIdentity(win);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));

  // Started by Windows at sign-in (--autostart; older versions used --hidden):
  // stay in the tray if "Start in background" is on. Opening it yourself always shows the window.
  const byWindows = process.argv.includes('--autostart') || process.argv.includes('--hidden');
  const startHidden = byWindows && store.data.settings.startInBackground !== false;
  // Maximizing a hidden window would show it — do that when it is first opened instead.
  if (store.data.window.maximized) { if (startHidden) pendingMaximize = true; else win.maximize(); }
  if (process.env.CHATHUB_CHECK_HIDDEN) {
    setTimeout(async () => {
      const frames = await win.webContents.executeJavaScript('new Promise((r) => { let n = 0; const t0 = performance.now(); (function f() { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); })(); setTimeout(() => r(n), 1500); })');
      const b = win.getBounds();
      console.log(`VISIBLE=${win.isVisible()} FRAMES_PER_S=${frames} OPACITY=${win.getOpacity()} POS=${b.x},${b.y}`);
      app.exit(0);
    }, 4000);
  }
  win.once('ready-to-show', () => { if (!startHidden) win.show(); else warmUpHidden(); });
  win.on('show', () => {
    layout();
    const v = activeView();
    if (v && !v.webContents.isDestroyed()) v.webContents.invalidate();
  });

  win.on('resize', layout);
  win.on('maximize', layout);
  win.on('unmaximize', layout);
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);

  const remember = () => {
    if (!win || win.isDestroyed() || warming) return;
    const b = win.getNormalBounds();
    store.data.window = { width: b.width, height: b.height, x: b.x, y: b.y, maximized: win.isMaximized() };
    store.save();
  };
  win.on('resized', remember);
  win.on('moved', remember);

  win.on('close', (e) => {
    remember();
    if (!quitting && store.data.settings.closeToTray && tray) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('focus', () => {
    const v = activeView();
    if (v) v.webContents.focus();
  });

  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('before-input-event', (e, input) => handleShortcut(e, input));
}

// Window size that always fits inside the screen's work area (i.e. above the taskbar).
// First start: 1280×800, or ~90% of the work area on smaller screens, centred.
// Later starts: the last size/position, pulled back on-screen if it no longer fits
// (e.g. a different monitor or a bigger taskbar).
function initialBounds() {
  const saved = store.data.window || {};
  const hasPos = Number.isFinite(saved.x) && Number.isFinite(saved.y);
  const display = hasPos
    ? screen.getDisplayMatching({ x: saved.x, y: saved.y, width: saved.width || 1, height: saved.height || 1 })
    : screen.getPrimaryDisplay();
  const wa = display.workArea;
  const maxW = Math.max(720, Math.floor(wa.width * (hasPos ? 1 : 0.9)));
  const maxH = Math.max(480, Math.floor(wa.height * (hasPos ? 1 : 0.9)));
  const width = Math.min(saved.width || 1280, maxW, wa.width);
  const height = Math.min(saved.height || 800, maxH, wa.height);
  let x = hasPos ? saved.x : wa.x + Math.round((wa.width - width) / 2);
  let y = hasPos ? saved.y : wa.y + Math.round((wa.height - height) / 2);
  x = Math.min(Math.max(x, wa.x), wa.x + wa.width - width);
  y = Math.min(Math.max(y, wa.y), wa.y + wa.height - height);
  return { x, y, width, height };
}

let pendingMaximize = false;
let warming = null; // { bounds, timer } while the hidden start-up warm-up runs

// A window that has never been shown is never painted, not even its chat views. So when we
// start hidden, show it once — invisible, off-screen and off the taskbar — and hide it again.
// From then on everything is drawn in the background and opens instantly from the tray.
function warmUpHidden() {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getBounds();
  warming = { bounds };
  win.setSkipTaskbar(true);
  win.setOpacity(0);
  win.setPosition(-32000, -32000);
  win.showInactive();
  warming.timer = setTimeout(() => endWarmUp(false), 2000);
}

function endWarmUp(showIt) {
  if (!warming || !win || win.isDestroyed()) return;
  clearTimeout(warming.timer);
  const { bounds } = warming;
  warming = null;
  if (!showIt) win.hide();
  win.setBounds(bounds);
  win.setOpacity(1);
  win.setSkipTaskbar(false);
  layout();
}

function showWindow() {
  if (!win) return;
  if (warming) endWarmUp(true);
  if (win.isMinimized()) win.restore();
  win.show();
  if (pendingMaximize) { pendingMaximize = false; win.maximize(); }
  win.focus();
}

function activeView() {
  const v = views.get(store.data.activeId);
  return v ? v.view : null;
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const rail = railWidth();
  for (const [id, v] of views) {
    const visible = id === store.data.activeId && !overlayOpen && !locked && !v.error;
    v.view.setVisible(visible);
    if (visible) v.view.setBounds({ x: rail, y: 0, width: Math.max(0, w - rail), height: h });
  }
  updateTitle();
}

// ── Services ──────────────────────────────────────────────────────
function newId() {
  return crypto.randomBytes(6).toString('hex');
}

function partitionFor(id) {
  return `persist:svc-${id}`;
}

function prepareSession(ses) {
  if (ses.__chathubReady) return;
  ses.__chathubReady = true;
  ses.setUserAgent(chromeUA());

  const allowed = new Set([
    'notifications', 'media', 'mediaKeySystem', 'fullscreen', 'clipboard-read',
    'clipboard-sanitized-write', 'display-capture', 'speaker-selection', 'idle-detection',
  ]);
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

  // Screen sharing in calls: ask which screen or window to share (never share silently).
  ses.setDisplayMediaRequestHandler((_req, cb) => askScreenShare(cb));

  ses.on('will-download', (_e, item) => trackDownload(item));
}

// ── Screen-share picker ──────────────────────────────────────────
const shareRequests = new Map(); // reqId → { cb, sources, timer }
let shareSeq = 0;

async function askScreenShare(cb) {
  let sources = [];
  try {
    sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false });
  } catch (_) { /* fall through: nothing to share */ }
  sources = sources.filter((src) => !(win && src.id === win.getMediaSourceId()));
  if (!sources.length || !win || win.isDestroyed()) { cb({}); return; }
  const id = ++shareSeq;
  const timer = setTimeout(() => answerScreenShare(id, null, false), 120000);
  shareRequests.set(id, { cb, sources, timer });
  showWindow();
  win.webContents.send('confirm', {
    kind: 'share', reqId: id,
    sources: sources.map((src) => ({
      id: src.id, name: src.name, screen: src.id.startsWith('screen:'),
      thumb: src.thumbnail && !src.thumbnail.isEmpty() ? src.thumbnail.toDataURL() : null,
    })),
  });
}

function answerScreenShare(reqId, sourceId, withAudio) {
  const req = shareRequests.get(reqId);
  if (!req) return;
  shareRequests.delete(reqId);
  clearTimeout(req.timer);
  const src = sourceId && req.sources.find((x) => x.id === sourceId);
  if (!src) { req.cb({}); return; }
  req.cb({ video: src, audio: withAudio && IS_WIN ? 'loopback' : undefined });
}

// ── Downloads: Save-as dialog, progress on the taskbar icon, toast when done ──
const downloads = new Set();
function updateDownloadProgress() {
  if (!win || win.isDestroyed()) return;
  let got = 0, total = 0;
  for (const it of downloads) { got += it.getReceivedBytes(); total += it.getTotalBytes(); }
  if (!downloads.size) win.setProgressBar(-1);
  else win.setProgressBar(total > 0 ? got / total : 2); // 2 = indeterminate
}

function toast(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: path.join(__dirname, '..', 'assets', 'icon.png') });
  const key = `toast:${Date.now()}:${Math.random()}`;
  notifications.set(key, n); // keep a reference so the click still works later
  if (onClick) n.on('click', onClick);
  n.on('close', () => notifications.delete(key));
  n.show();
  setTimeout(() => notifications.delete(key), 10 * 60 * 1000);
}

function trackDownload(item) {
  if (TEST) item.setSavePath(path.join(require('os').tmpdir(), item.getFilename()));
  downloads.add(item);
  updateDownloadProgress();
  item.on('updated', updateDownloadProgress);
  item.once('done', (_ev, state) => {
    downloads.delete(item);
    updateDownloadProgress();
    const name = path.basename(item.getSavePath() || item.getFilename());
    if (state === 'completed') {
      lastDownload = item.getSavePath();
      toast('Download complete', `${name} — click to show in folder`, () => shell.showItemInFolder(item.getSavePath()));
    } else if (state === 'interrupted') {
      toast('Download failed', `${name} could not be downloaded. Check your connection and try again.`);
    }
  });
}
let lastDownload = null;

function hostOf(url) {
  try { return new URL(url).hostname; } catch (_) { return ''; }
}

function sameSite(a, b) {
  const root = (h) => h.split('.').slice(-2).join('.');
  return root(hostOf(a)) === root(hostOf(b));
}

const externalOpened = []; // for the self-test
function openExternal(url) {
  if (!/^(https?|mailto|tel):/i.test(url)) return;
  if (TEST) { externalOpened.push(url); return; }
  shell.openExternal(url);
}

function createView(svc) {
  const ses = session.fromPartition(partitionFor(svc.id));
  prepareSession(ses);

  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, 'preload-service.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      spellcheck: true, backgroundThrottling: false,
    },
  });
  view.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#0F141C' : '#FFFFFF');
  const rec = { view, unreadTitle: 0, unreadBadge: 0, favicon: null, loading: true, error: null };
  views.set(svc.id, rec);
  win.contentView.addChildView(view);
  view.setVisible(false);

  const wc = view.webContents;
  wc.setAudioMuted(!!svc.muted);
  wc.on('did-finish-load', () => wc.setZoomFactor(svc.zoom || 1));
  // Ctrl + mouse wheel zoom
  wc.on('zoom-changed', (_e, dir) => stepZoom(svc.id, dir === 'in' ? 1 : -1));

  wc.on('page-title-updated', (_e, title) => {
    const m = title.match(/\((\d+)\+?\)/) || title.match(/^(\d+)\s/) || title.match(/\[(\d+)\]/);
    rec.unreadTitle = m ? parseInt(m[1], 10) : (/^[•●*]\s|\(•\)/.test(title) ? -1 : 0);
    pushState();
  });
  wc.on('page-favicon-updated', (_e, icons) => {
    if (icons && icons[0] && /^https:|^data:image\//.test(icons[0])) { rec.favicon = icons[0]; pushState(); }
  });
  // While a tab has an error, its (blank) web view is hidden so our own error screen
  // with "Try again" shows instead. It comes back as soon as a load succeeds.
  // A failed load still "finishes" (Chromium shows a blank error page), so remember
  // whether the current main-frame navigation failed.
  wc.on('did-start-navigation', (d) => {
    if (d.isMainFrame && !d.isSameDocument) rec.navFailed = false;
  });
  wc.on('did-start-loading', () => { rec.loading = true; pushState(); });
  wc.on('did-stop-loading', () => { rec.loading = false; rec.retrying = false; pushState(); });
  wc.on('did-finish-load', () => {
    if (rec.error && !rec.navFailed) { rec.error = null; rec.errorCode = 0; layout(); }
    pushState();
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return; // -3 = aborted (normal redirects)
    rec.navFailed = true;
    rec.loading = false;
    rec.retrying = false;
    rec.errorCode = code;
    rec.error = friendlyError(code, desc);
    rec.lastTry = Date.now();
    layout();
    pushState();
  });
  wc.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return;
    rec.errorCode = -1;
    rec.error = 'This app stopped working. Press Try again to reload it.';
    rec.lastTry = Date.now();
    layout();
    pushState();
  });

  // Links: sign-in and call popups stay in the app (same session); everything else opens in
  // the browser. See wirePopups().
  wirePopups(wc, ses, (url) => AUTH_HOSTS.includes(hostOf(url))
    || (sameSite(url, svc.url || wc.getURL()) && /login|auth|oauth|signin|account|call|meet/i.test(url)));

  // Dropping a file outside a chat's drop zone would make Chromium open the file *instead of*
  // the app. Keep the app; only real web addresses may navigate.
  wc.on('will-navigate', (e, url) => { if (!/^https?:/i.test(url)) e.preventDefault(); });
  wc.on('context-menu', (_e, p) => buildContextMenu(wc, p).popup({ window: win }));
  wc.on('before-input-event', (e, input) => handleShortcut(e, input));

  wc.loadURL(svc.url || byType(svc.type).url, { userAgent: chromeUA() }).catch(() => {});
  return rec;
}

function friendlyError(code, desc) {
  const offline = [-106, -105, -137, -21, -109, -102, -118, -7, -100, -101, -104, -111, -130, -15];
  if (code === -106) return 'No internet connection.';
  if (offline.includes(code)) return 'Can\u2019t reach the server. Check your internet connection.';
  if (code <= -200 && code > -300) return 'The connection isn\u2019t secure (certificate problem). Check your PC\u2019s date and time.';
  return `${desc || 'Could not load'} (${code})`;
}

// Retry failed tabs on their own: every 15 s while online, and right after the PC wakes up.
function retryFailed(force) {
  const now = Date.now();
  for (const [id, rec] of views) {
    if (!rec.error || rec.retrying) continue;
    if (!force && now - (rec.lastTry || 0) < 15000) continue;
    if (!force && !net.isOnline()) continue;
    reloadService(id);
  }
}
setInterval(() => { if (app.isReady()) retryFailed(false); }, 5000);

// ── Popup windows opened by a web app ───────────────────────────
// Web apps often open a *blank* window first — to test for popup blockers, or to point it at
// a link a moment later. Shown right away, such a window flashed on the taskbar as "Electron"
// with no icon. Now every popup starts hidden and is only shown once it reaches a sign-in or
// call page; a plain link is sent to the browser instead, and a blank window that goes
// nowhere is closed quietly.
function popupOptions(ses) {
  return {
    show: false, title: 'MBox Pro',
    width: 900, height: 680, minWidth: 360, minHeight: 400, autoHideMenuBar: true,
    icon: WINDOW_ICON,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0F141C' : '#FFFFFF',
    webPreferences: { session: ses, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  };
}

function wirePopups(wc, ses, keepInApp) {
  wc.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || (/^https?:/i.test(url) && keepInApp(url))) {
      return { action: 'allow', overrideBrowserWindowOptions: popupOptions(ses) };
    }
    openExternal(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', (child, details) => adoptPopup(child, details && details.url, ses, keepInApp));
}

function adoptPopup(child, firstUrl, ses, keepInApp) {
  setTaskbarIdentity(child);
  child.setMenuBarVisibility(false);
  const cwc = child.webContents;
  let shown = false;
  const show = () => {
    if (shown || child.isDestroyed()) return;
    shown = true;
    child.show();
  };
  const decide = (url) => {
    if (!url || url === 'about:blank' || child.isDestroyed()) return;
    if (/^https?:/i.test(url) && keepInApp(url)) { show(); return; }
    if (!shown) { openExternal(url); child.destroy(); }
  };
  // Title is always "<page> — MBox Pro", never Electron's default.
  cwc.on('page-title-updated', (e, t) => {
    e.preventDefault();
    if (!child.isDestroyed()) child.setTitle(t && t !== 'about:blank' ? `${t} — MBox Pro` : 'MBox Pro');
  });
  cwc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) decide(d.url); });
  cwc.on('will-navigate', (e, url) => { if (!/^https?:/i.test(url) && url !== 'about:blank') e.preventDefault(); });
  wirePopups(cwc, ses, keepInApp); // popups opened from a popup follow the same rules
  decide(firstUrl);
  setTimeout(() => { if (!shown && !child.isDestroyed()) child.destroy(); }, 15000);
}

function destroyView(id) {
  const rec = views.get(id);
  if (!rec) return;
  try { win.contentView.removeChildView(rec.view); } catch (_) {}
  try { rec.view.webContents.close(); } catch (_) {}
  views.delete(id);
}

function buildContextMenu(wc, p) {
  const items = [];
  if (p.misspelledWord) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
    items.push({ label: 'Add to dictionary', click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
    items.push({ type: 'separator' });
  }
  if (p.linkURL) {
    items.push({ label: 'Open link in browser', click: () => openExternal(p.linkURL) });
    items.push({ label: 'Copy link', click: () => require('electron').clipboard.writeText(p.linkURL) });
    items.push({ type: 'separator' });
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push({ label: 'Save image as…', click: () => wc.downloadURL(p.srcURL) });
    items.push({ label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) });
    items.push({ type: 'separator' });
  }
  items.push(
    { role: 'cut', enabled: p.editFlags.canCut },
    { role: 'copy', enabled: p.editFlags.canCopy },
    { role: 'paste', enabled: p.editFlags.canPaste },
    { role: 'selectAll' },
    { type: 'separator' },
    { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
    { label: 'Reload', click: () => wc.reload() },
  );
  return Menu.buildFromTemplate(items);
}

function activate(id) {
  if (id !== 'home' && id !== 'settings' && !store.data.services.find((s) => s.id === id)) id = 'home';
  store.data.activeId = id;
  store.save();
  const rec = views.get(id);
  if (rec && !rec.view.webContents.isDestroyed()) {
    layout();
    rec.view.webContents.focus();
  } else {
    layout();
  }
  pushState();
}

function addService({ type, name, url }) {
  const cat = byType(type);
  let finalUrl = cat.url;
  if (type === 'custom') {
    finalUrl = String(url || '').trim();
    if (!/^https?:\/\//i.test(finalUrl)) finalUrl = 'https://' + finalUrl;
    try { new URL(finalUrl); } catch (_) { return { ok: false, error: 'That address does not look right.' }; }
  }
  const sameType = store.data.services.filter((s) => s.type === type).length;
  const svc = {
    id: newId(), type,
    name: (name || '').trim() || (sameType ? `${cat.name} ${sameType + 1}` : cat.name),
    url: finalUrl, notify: true, sound: true, muted: false, enabled: true, zoom: 1,
  };
  store.data.services.push(svc);
  store.save();
  createView(svc);
  activate(svc.id);
  return { ok: true, id: svc.id };
}

// The confirmation is our own themed dialog in the UI (Windows' message box is never dark).
function askRemove(id) {
  if (win && !win.isDestroyed()) win.webContents.send('confirm', { kind: 'remove', id });
}

async function removeService(id) {
  const svc = store.data.services.find((s) => s.id === id);
  if (!svc) return;
  destroyView(id);
  store.data.services = store.data.services.filter((s) => s.id !== id);
  for (let i = feed.length - 1; i >= 0; i--) if (feed[i].serviceId === id) feed.splice(i, 1);
  if (store.data.activeId === id) store.data.activeId = 'home';
  store.save();
  session.fromPartition(partitionFor(id)).clearStorageData().catch(() => {});
  layout();
  pushState();
}

function updateService(id, patch) {
  const svc = store.data.services.find((s) => s.id === id);
  if (!svc) return;
  const allowed = ['name', 'notify', 'sound', 'muted', 'enabled', 'zoom'];
  for (const k of allowed) if (k in patch) svc[k] = patch[k];
  if (typeof svc.name === 'string') svc.name = svc.name.slice(0, 40) || byType(svc.type).name;
  if ('zoom' in patch) svc.zoom = ZOOMS.includes(Number(patch.zoom)) ? Number(patch.zoom) : 1;
  const rec = views.get(id);
  if (rec && 'muted' in patch) rec.view.webContents.setAudioMuted(!!svc.muted);
  if (rec && 'zoom' in patch) rec.view.webContents.setZoomFactor(svc.zoom);
  if ('enabled' in patch) {
    svc.enabled = !!patch.enabled;
    if (!svc.enabled) destroyView(id);
    else if (!views.has(id)) createView(svc);
    layout();
  }
  store.save();
  pushState();
}

function moveService(id, dir) {
  const list = store.data.services;
  const i = list.findIndex((s) => s.id === id);
  const j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  store.save();
  pushState();
}

function reloadService(id) {
  const rec = views.get(id);
  if (!rec) return;
  const wc = rec.view.webContents;
  if (rec.error) {
    // After a failed first load there is nothing to "reload" — load the app's address again.
    const svc = store.data.services.find((s) => s.id === id);
    rec.retrying = true;
    rec.lastTry = Date.now();
    pushState();
    wc.loadURL((svc && svc.url) || byType(svc.type).url, { userAgent: chromeUA() }).catch(() => {});
  } else {
    wc.reload();
  }
}

function serviceMenu(id) {
  const svc = store.data.services.find((s) => s.id === id);
  if (!svc) return;
  const rec = views.get(id);
  Menu.buildFromTemplate([
    { label: svc.name, enabled: false },
    { type: 'separator' },
    { label: 'Reload', click: () => reloadService(id) },
    { label: 'Notifications', type: 'checkbox', checked: svc.notify !== false, click: (m) => updateService(id, { notify: m.checked }) },
    { label: 'Notification sound', type: 'checkbox', checked: svc.sound !== false, click: (m) => updateService(id, { sound: m.checked }) },
    { label: 'Mute audio', type: 'checkbox', checked: !!svc.muted, click: (m) => updateService(id, { muted: m.checked }) },
    { label: 'Zoom', submenu: ZOOMS.map((z) => ({ label: `${Math.round(z * 100)}%`, type: 'radio', checked: (svc.zoom || 1) === z, click: () => updateService(id, { zoom: z }) })) },
    { type: 'separator' },
    { label: svc.enabled === false ? 'Resume app' : 'Pause app (saves memory)', click: () => updateService(id, { enabled: svc.enabled === false }) },
    { label: 'Clear cache', enabled: svc.enabled !== false, click: () => clearCache(id) },
    { label: 'Rename…', click: () => win.webContents.send('rename', id) },
    { label: 'Developer tools', visible: !app.isPackaged || TEST, click: () => rec && rec.view.webContents.openDevTools({ mode: 'detach' }) },
    { type: 'separator' },
    { label: 'Remove…', click: () => askRemove(id) },
  ]).popup({ window: win });
}

function stepZoom(id, dir) {
  const svc = store.data.services.find((s) => s.id === id);
  if (!svc) return;
  const i = ZOOMS.indexOf(svc.zoom || 1);
  const j = Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.indexOf(1) : i) + dir));
  updateService(id, { zoom: dir === 0 ? 1 : ZOOMS[j] });
}

async function clearCache(id) {
  const ses = session.fromPartition(partitionFor(id));
  await ses.clearCache().catch(() => {});
  await ses.clearStorageData({ storages: ['shadercache', 'cachestorage'] }).catch(() => {});
  reloadService(id);
}

// Window title = the app that is open, so the taskbar shows it ("(3) WhatsApp — MBox Pro").
function updateTitle() {
  if (!win || win.isDestroyed()) return;
  const id = store.data.activeId;
  const svc = store.data.services.find((s) => s.id === id);
  const page = locked ? 'Locked' : svc ? svc.name : id === 'settings' ? 'Settings' : 'All chats';
  const n = svc ? Math.max(0, unreadOf(svc.id)) : 0;
  const t = `${n > 0 ? `(${n}) ` : ''}${page} — MBox Pro`;
  if (win.getTitle() !== t) win.setTitle(t);
}

// ── App lock (PIN) ───────────────────────────────────────────────
function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), Buffer.from(salt, 'hex'), 32).toString('hex');
}

function pinOk(pin) {
  const l = store.data.settings.lock;
  if (!l.enabled || !l.hash) return true;
  const a = Buffer.from(hashPin(pin, l.salt), 'hex');
  const b = Buffer.from(l.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function lockNow() {
  if (!store.data.settings.lock.enabled || locked) return;
  locked = true;
  layout();
  pushState();
}

let failedTries = 0;
let lockoutUntil = 0;
function unlock(pin) {
  if (Date.now() < lockoutUntil) return { ok: false, error: `Too many tries. Wait ${Math.ceil((lockoutUntil - Date.now()) / 1000)} s.` };
  if (!pinOk(pin)) {
    failedTries += 1;
    if (failedTries >= 5) { lockoutUntil = Date.now() + 30000; failedTries = 0; }
    return { ok: false, error: 'Wrong PIN' };
  }
  failedTries = 0;
  locked = false;
  layout();
  const v = activeView();
  if (v) v.webContents.focus();
  pushState();
  return { ok: true };
}

function setPin(pin, currentPin) {
  const l = store.data.settings.lock;
  if (l.enabled && !pinOk(currentPin)) return { ok: false, error: 'Current PIN is wrong' };
  if (!/^\d{4,12}$/.test(String(pin))) return { ok: false, error: 'Use 4 to 12 digits' };
  const salt = crypto.randomBytes(16).toString('hex');
  store.data.settings.lock = { ...l, enabled: true, salt, hash: hashPin(pin, salt) };
  store.save();
  pushState();
  return { ok: true };
}

function disableLock(currentPin) {
  if (!pinOk(currentPin)) return { ok: false, error: 'Wrong PIN' };
  store.data.settings.lock = { ...store.data.settings.lock, enabled: false, salt: '', hash: '' };
  locked = false;
  store.save();
  layout();
  pushState();
  return { ok: true };
}

// Auto-lock after the PC has been idle for N minutes, and when Windows locks.
setInterval(() => {
  const l = store.data.settings.lock;
  if (!l.enabled || locked || !l.autoLockMin || !app.isReady()) return;
  if (powerMonitor.getSystemIdleTime() >= l.autoLockMin * 60) lockNow();
}, 15000);

// ── Notifications ────────────────────────────────────────────────
function inQuietHours() {
  const q = store.data.settings.quiet;
  if (!q || !q.enabled) return false;
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  const a = toMin(q.from), b = toMin(q.to);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}

function serviceIdFor(wc) {
  for (const [id, rec] of views) if (rec.view.webContents === wc) return id;
  return null;
}

function onServiceNotification(wc, n) {
  const id = serviceIdFor(wc);
  const svc = id && store.data.services.find((s) => s.id === id);
  if (!svc) return;
  const title = String(n.title || '').slice(0, 200);
  const body = String(n.body || '').slice(0, 500);

  feed.unshift({ key: `${id}:${n.id}`, serviceId: id, nid: n.id, title, body, at: Date.now() });
  if (feed.length > 100) feed.length = 100;
  pushState();

  const s = store.data.settings;
  if (!s.notifications || s.dnd || inQuietHours() || svc.notify === false) return;
  // Don't pop a toast for the chat the user is looking at right now.
  if (win.isFocused() && store.data.activeId === id) return;
  if (!Notification.isSupported()) return;

  const hide = s.hidePreview || locked;
  const toast = new Notification({
    title: hide ? svc.name : `${title} · ${svc.name}`,
    body: hide ? 'New message' : body,
    silent: svc.sound === false || !!n.silent,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
  });
  const key = `${id}:${n.id}`;
  notifications.set(key, toast);
  toast.on('click', () => openFromNotification(id, n.id));
  toast.on('close', () => notifications.delete(key));
  toast.show();
  setTimeout(() => notifications.delete(key), 10 * 60 * 1000);
}

function openFromNotification(id, nid) {
  showWindow();
  activate(id);
  const rec = views.get(id);
  if (rec) rec.view.webContents.send('svc:notification-click', nid);
}

// ── Tray + taskbar badge ─────────────────────────────────────────
const trayIcon = () => nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray.png'));
const trayUnreadIcon = () => nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray-unread.png'));

function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('MBox Pro');
  tray.on('click', () => (win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
  updateTray();
}

function updateTray() {
  if (!tray || tray.isDestroyed()) return;
  const st = publicState();
  const total = st.totalUnread;
  tray.setImage(total > 0 ? trayUnreadIcon() : trayIcon());
  tray.setToolTip(total > 0 ? `MBox Pro — ${total} unread` : 'MBox Pro');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open MBox Pro', click: showWindow },
    { type: 'separator' },
    ...st.services.slice(0, 12).map((s) => ({
      label: s.unread > 0 ? `${s.name}  (${s.unread})` : s.name,
      click: () => { showWindow(); activate(s.id); },
    })),
    { type: 'separator' },
    { label: 'Do not disturb', type: 'checkbox', checked: !!store.data.settings.dnd, click: (m) => updateSettings({ dnd: m.checked }) },
    { label: 'Lock now', visible: !!store.data.settings.lock.enabled, click: () => lockNow() },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  if (!store.data.settings.taskbarBadge) {
    if (IS_WIN && win) win.setOverlayIcon(null, '');
    app.setBadgeCount(0);
  } else if (!IS_WIN) {
    app.setBadgeCount(total);
  }
  updateTitle();
}

// ── Theme ────────────────────────────────────────────────────────
// themeSource drives prefers-color-scheme for our UI *and* every service tab,
// plus the Windows title bar colour.
function bg() { return nativeTheme.shouldUseDarkColors ? '#0F141C' : '#F3F4F6'; }
function applyTheme() {
  nativeTheme.themeSource = store.data.settings.theme || 'system';
  paintBackgrounds();
}
function paintBackgrounds() {
  if (win && !win.isDestroyed()) win.setBackgroundColor(bg());
  for (const rec of views.values()) rec.view.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#0F141C' : '#FFFFFF');
}

// ── Settings ─────────────────────────────────────────────────────
function updateSettings(patch) {
  const s = store.data.settings;
  for (const k of ['notifications', 'hidePreview', 'taskbarBadge', 'closeToTray', 'startAtLogin', 'startMinimized', 'startInBackground', 'dnd', 'railLabels']) {
    if (k in patch) s[k] = !!patch[k];
  }
  if (['compact', 'normal'].includes(patch.railSize)) { s.railSize = patch.railSize; layout(); }
  if (patch.lockOptions) {
    const o = patch.lockOptions;
    if ([0, 1, 5, 15, 30, 60].includes(Number(o.autoLockMin))) s.lock.autoLockMin = Number(o.autoLockMin);
    if ('lockOnStart' in o) s.lock.lockOnStart = !!o.lockOnStart;
  }
  if ('hwAccel' in patch && !!patch.hwAccel !== (s.hwAccel !== false)) {
    s.hwAccel = !!patch.hwAccel;
    store.flush();
    if (win && !win.isDestroyed()) win.webContents.send('confirm', { kind: 'restart' });
  }
  if (['system', 'light', 'dark'].includes(patch.theme)) {
    s.theme = patch.theme;
    applyTheme();
  }
  if (patch.quiet) {
    const t = (v, d) => (/^\d{2}:\d{2}$/.test(v) ? v : d);
    s.quiet = { enabled: !!patch.quiet.enabled, from: t(patch.quiet.from, s.quiet.from), to: t(patch.quiet.to, s.quiet.to) };
  }
  if ('startAtLogin' in patch) applyLoginItem(s.startAtLogin);
  store.save();
  pushState();
}

// ── Keyboard shortcuts (work in every tab) ───────────────────────
function handleShortcut(e, input) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const list = store.data.services;
  if (locked) return;
  if (ctrl && !input.shift && input.key.toLowerCase() === 'l' && store.data.settings.lock.enabled) {
    lockNow(); e.preventDefault();
  } else if (ctrl && (input.key === '=' || input.key === '+') && views.has(store.data.activeId)) {
    stepZoom(store.data.activeId, 1); e.preventDefault();
  } else if (ctrl && input.key === '-' && views.has(store.data.activeId)) {
    stepZoom(store.data.activeId, -1); e.preventDefault();
  } else if (ctrl && input.shift && (input.key === ')' || input.key === '0') && views.has(store.data.activeId)) {
    stepZoom(store.data.activeId, 0); e.preventDefault();
  } else if (ctrl && !input.shift && /^[1-9]$/.test(input.key)) {
    const svc = list[parseInt(input.key, 10) - 1];
    if (svc) { activate(svc.id); e.preventDefault(); }
  } else if (ctrl && input.key === 'Tab') {
    const ids = ['home', ...list.map((s) => s.id)];
    const i = ids.indexOf(store.data.activeId);
    activate(ids[(i + (input.shift ? ids.length - 1 : 1)) % ids.length]);
    e.preventDefault();
  } else if (ctrl && input.key === '0') {
    activate('home'); e.preventDefault();
  } else if (ctrl && input.key === ',') {
    activate('settings'); e.preventDefault();
  } else if ((ctrl && input.key.toLowerCase() === 'r') || input.key === 'F5') {
    if (views.has(store.data.activeId)) { reloadService(store.data.activeId); e.preventDefault(); }
  } else if (ctrl && input.shift && input.key.toLowerCase() === 'i' && (!app.isPackaged || TEST)) {
    const v = activeView(); if (v) v.webContents.openDevTools({ mode: 'detach' });
  }
}

// ── IPC ──────────────────────────────────────────────────────────
function fromShell(e) {
  return win && e.sender === win.webContents;
}

function registerIpc() {
  const shellOnly = (channel, fn) => ipcMain.handle(channel, (e, ...args) => (fromShell(e) ? fn(...args) : null));
  shellOnly('state', () => publicState());
  shellOnly('activate', (id) => activate(String(id)));
  shellOnly('overlay', (open) => { overlayOpen = !!open; layout(); });
  shellOnly('add', (o) => addService(o || {}));
  shellOnly('remove', (id) => removeService(String(id)));
  shellOnly('share-answer', (reqId, sourceId, withAudio) => answerScreenShare(Number(reqId), sourceId ? String(sourceId) : null, !!withAudio));
  shellOnly('restart', () => {
    quitting = true;
    // portable exe: relaunch the outer portable file, not the unpacked temp copy
    if (process.env.PORTABLE_EXECUTABLE_FILE) app.relaunch({ execPath: process.env.PORTABLE_EXECUTABLE_FILE });
    else app.relaunch();
    app.exit(0);
  });
  shellOnly('update', (id, patch) => updateService(String(id), patch || {}));
  shellOnly('move', (id, dir) => moveService(String(id), Number(dir)));
  shellOnly('reorder', (ids) => {
    if (!Array.isArray(ids)) return;
    const byId = new Map(store.data.services.map((x) => [x.id, x]));
    const next = ids.map((id) => byId.get(String(id))).filter(Boolean);
    if (next.length !== store.data.services.length || new Set(next).size !== next.length) return;
    store.data.services = next;
    store.save();
    pushState();
  });
  shellOnly('reload', (id) => reloadService(String(id)));
  shellOnly('menu', (id) => serviceMenu(String(id)));
  shellOnly('settings', (patch) => updateSettings(patch || {}));
  shellOnly('feed-open', (key) => {
    if (locked) return;
    const f = feed.find((x) => x.key === key);
    if (f) openFromNotification(f.serviceId, f.nid);
  });
  // Clear recent messages: all, or only one app's (serviceId), or a single one (key).
  shellOnly('clear-feed', (serviceId) => {
    const keep = serviceId ? feed.filter((f) => f.serviceId !== String(serviceId)) : [];
    feed.length = 0; feed.push(...keep);
    pushState();
  });
  shellOnly('remove-feed', (key) => {
    const i = feed.findIndex((f) => f.key === String(key));
    if (i >= 0) { feed.splice(i, 1); pushState(); }
  });
  shellOnly('unlock', (pin) => unlock(String(pin || '')));
  shellOnly('lock-now', () => lockNow());
  shellOnly('set-pin', (pin, current) => setPin(String(pin || ''), String(current || '')));
  shellOnly('disable-lock', (current) => disableLock(String(current || '')));
  shellOnly('clear-cache', (id) => clearCache(String(id)));
  shellOnly('badge', (dataUrl, count) => {
    if (!IS_WIN || !win || !store.data.settings.taskbarBadge) return;
    if (!dataUrl || !count) win.setOverlayIcon(null, '');
    else win.setOverlayIcon(nativeImage.createFromDataURL(String(dataUrl)), `${count} unread messages`);
  });

  // From service tabs (preload-service.js)
  ipcMain.on('svc:notify', (e, n) => { if (n && typeof n === 'object') onServiceNotification(e.sender, n); });
  ipcMain.on('svc:badge', (e, count) => {
    const id = serviceIdFor(e.sender);
    const rec = id && views.get(id);
    if (!rec) return;
    rec.unreadBadge = Number.isFinite(count) ? Math.max(-1, Math.floor(count)) : 0;
    pushState();
  });
}

// ── App lifecycle ────────────────────────────────────────────────
app.whenReady().then(() => {
  if (store.data.settings.lock.enabled && store.data.settings.lock.lockOnStart !== false && !TEST) locked = true;
  powerMonitor.on('lock-screen', () => lockNow());
  powerMonitor.on('resume', () => setTimeout(() => retryFailed(true), 3000));
  // Fresh install / fresh portable folder: start with Windows (quietly, in the tray).
  if (store.isNew && IS_WIN && app.isPackaged && PORTABLE_KIND !== 'file') {
    store.data.settings.startAtLogin = true;
    store.save();
  }
  // Re-register on every start, so the entry follows the exe if the folder was moved
  // or the drive letter changed (e.g. E:\MBoxPro → F:\MBoxPro).
  if (store.data.settings.startAtLogin) applyLoginItem(true);
  app.userAgentFallback = chromeUA();
  Menu.setApplicationMenu(null);
  nativeTheme.themeSource = store.data.settings.theme || 'system';
  nativeTheme.on('updated', () => { paintBackgrounds(); pushState(); });
  registerIpc();
  createWindow();
  createTray();

  // Load every service in the background so notifications and unread counts arrive
  // even for tabs that are not open. Stagger them to keep start-up smooth.
  const order = [...store.data.services].sort((a, b) => (b.id === store.data.activeId) - (a.id === store.data.activeId));
  order.forEach((svc, i) => setTimeout(() => {
    if (svc.enabled === false) return;
    if (!views.has(svc.id) && win && !win.isDestroyed()) { createView(svc); layout(); pushState(); }
  }, i === 0 ? 0 : 400 * i));
  activate(store.data.activeId);

  if (TEST) require('./selftest').run({ externalOpened, getLastDownload: () => lastDownload, app, win, views, store, addService, activate, publicState, feed, updateSettings, setPin, lockNow, unlock, updateService });
});

app.on('before-quit', () => { quitting = true; if (store) store.flush(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => showWindow());

// Never let any web page navigate the shell window or open new windows from it.
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
});
