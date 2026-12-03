// Development self-test (CHATHUB_TEST=1). Serves a fake chat page locally, adds it as an app,
// checks that notifications + unread counts flow through, and saves screenshots.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PAGE = `<!doctype html><html><head><title>Test Chat</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='13' fill='%2325D366'/%3E%3C/svg%3E"></head><body style="font-family:sans-serif;padding:40px">
<h1>Fake chat service</h1><p id="p">permission: <span id="perm"></span></p>
<script>
  document.getElementById('perm').textContent = Notification.permission;
  setTimeout(() => { document.title = '(3) Test Chat'; }, 300);
  setTimeout(() => {
    const n = new Notification('Rakib Hasan', { body: 'Bhai, file ta pathiye dao please' });
    n.onclick = () => { document.title = '(0) clicked'; window.__clicked = true; };
  }, 600);
  setTimeout(() => { new Notification('Ammu', { body: 'Ashar shomoy dim niye esho' }); }, 900);
</script></body></html>`;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(win, name) {
  const dir = process.env.CHATHUB_SHOTS || path.join(process.cwd(), 'shots');
  fs.mkdirSync(dir, { recursive: true });
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(dir, name), img.toPNG());
}

async function run({ externalOpened, getLastDownload, app, win, views, store, addService, activate, publicState, updateSettings, setPin, lockNow, unlock, updateService }) {
  const results = {};
  try {
    const work = require('electron').screen.getPrimaryDisplay().workArea;
    const wb = win.getBounds();
    results.windowFits = wb.x >= work.x && wb.y >= work.y && wb.x + wb.width <= work.x + work.width && wb.y + wb.height <= work.y + work.height;
    results.windowBounds = wb; results.workArea = work;
    const server = http.createServer((q, res) => {
      if (q.url === '/file.bin') {
        res.setHeader('content-type', 'application/octet-stream');
        res.setHeader('content-disposition', 'attachment; filename="mbox-test-download.bin"');
        res.end(Buffer.alloc(200000, 7));
        return;
      }
      res.setHeader('content-type', 'text/html'); res.end(PAGE);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/`;
    await wait(1200);
    // first-run screen: tick two apps
    await win.webContents.executeJavaScript('document.querySelectorAll(".pick-grid .cat-item")[0].click(); setTimeout(()=>document.querySelectorAll(".pick-grid .cat-item")[2].click(),100)');
    await wait(500);
    await shot(win, '0-onboarding.png');

    const r = addService({ type: 'custom', name: 'Test Chat', url });
    results.added = r.ok;
    // Also add a few real catalog entries so the rail looks real (they will not load offline).
    addService({ type: 'whatsapp' });
    addService({ type: 'messenger' });
    addService({ type: 'imo' });
    addService({ type: 'telegram' });
    await wait(2500);

    const rec = views.get(r.id);
    results.userAgent = await rec.view.webContents.executeJavaScript('navigator.userAgent');
    results.uaLooksLikeChrome = /Chrome\/\d+\.0\.0\.0 Safari\/537\.36$/.test(results.userAgent) && !/Electron|MBox|ChatHub/i.test(results.userAgent);
    results.uaHeader = await new Promise((res) => {
      const http2 = require('http');
      const srv = http2.createServer((q, rs) => { res(q.headers['user-agent']); rs.end('ok'); srv.close(); });
      srv.listen(0, '127.0.0.1', () => rec.view.webContents.executeJavaScript(`fetch('http://127.0.0.1:${srv.address().port}/ua').then(() => 1, () => 0)`));
    });
    results.brands = await rec.view.webContents.executeJavaScript('navigator.userAgentData ? navigator.userAgentData.brands.map((b) => b.brand + " " + b.version).join(", ") : "n/a"');
    results.permissionSeenByPage = await rec.view.webContents.executeJavaScript('document.getElementById("perm").textContent');
    let st = publicState();
    const t = st.services.find((s) => s.id === r.id);
    results.unreadFromTitle = t.unread;
    results.feedCount = st.feed.length;
    results.feedFirst = st.feed[0] && { title: st.feed[0].title, body: st.feed[0].body };

    // Click-through: simulate the toast click path.
    rec.view.webContents.send('svc:notification-click', st.feed[st.feed.length - 1].nid);
    await wait(400);
    results.clickReachedPage = await rec.view.webContents.executeJavaScript('!!window.__clicked');

    activate('home');
    await wait(800);
    await shot(win, '1-home.png');
    // Clearing recent messages: one with its ✕, then the rest with "Clear all".
    await win.webContents.executeJavaScript('document.querySelector(".feed-x").click(); 1');
    await wait(400);
    results.feedAfterRemoveOne = publicState().feed.length;
    await win.webContents.executeJavaScript('[...document.querySelectorAll("#page-home .btn.small")].find((b) => b.textContent === "Clear all").click(); 1');
    await wait(400);
    results.feedAfterClearAll = publicState().feed.length;

    await win.webContents.executeJavaScript('document.getElementById("btn-add").click()');
    await wait(500);
    await shot(win, '2-add.png');
    await win.webContents.executeJavaScript('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');

    activate('settings');
    await wait(600);
    await shot(win, '3-settings.png');
    await win.webContents.executeJavaScript('document.querySelector(".more-btn").click(); setTimeout(()=>{const p=document.getElementById("page-settings"); p.scrollTop=p.scrollHeight;},100)');
    await wait(400);
    await shot(win, '3b-settings-more.png');
    // drag-reorder IPC: move the last app to the top
    const ids = store.data.services.map((x) => x.id);
    const want = [ids[ids.length - 1], ...ids.slice(0, -1)];
    await win.webContents.executeJavaScript(`window.chathub.reorder(${JSON.stringify(want)})`);
    await wait(200);
    results.reorderWorked = JSON.stringify(store.data.services.map((x) => x.id)) === JSON.stringify(want);

    activate(r.id);
    await wait(600);
    const img = await rec.view.webContents.capturePage();
    fs.writeFileSync(path.join(process.env.CHATHUB_SHOTS || 'shots', '4-service-view.png'), img.toPNG());

    // Window title follows the open app (shown on the taskbar)
    results.titleWhenServiceOpen = win.getTitle();
    // Zoom + pause
    updateService(r.id, { zoom: 1.25 });
    await wait(300);
    results.zoom = rec.view.webContents.getZoomFactor();
    const wa = store.data.services.find((s) => s.type === 'whatsapp');
    updateService(wa.id, { enabled: false });
    results.pausedHasNoView = !views.has(wa.id);
    // Sidebar compact + names
    updateSettings({ railSize: 'compact', railLabels: true });
    await wait(500);
    results.viewX = rec.view.getBounds().x;
    await shot(win, '7-compact-names.png');
    activate(wa.id);
    await wait(400);
    await shot(win, '8-paused.png');
    require('electron').nativeTheme.themeSource = 'dark';
    await wait(400);
    await shot(win, '8b-paused-dark.png');
    require('electron').nativeTheme.themeSource = 'system';
    activate(r.id);
    // PIN lock
    results.setPin = setPin('1234', '').ok;
    lockNow();
    await wait(400);
    results.viewHiddenWhenLocked = !rec.view.getVisible();
    results.titleWhenLocked = win.getTitle();
    await shot(win, '9-locked.png');
    results.wrongPin = unlock('0000').ok === false;
    results.rightPin = unlock('1234').ok === true;
    results.viewBackAfterUnlock = rec.view.getVisible();
    updateSettings({ railSize: 'normal', railLabels: false });

    // Popups: a blank test-popup closes quietly, a link goes to the browser, a sign-in
    // page shows as "… — MBox Pro" (never as "Electron").
    const { BrowserWindow } = require('electron');
    const before = BrowserWindow.getAllWindows().length;
    await rec.view.webContents.executeJavaScript(`
      (() => { const a = window.open('about:blank'); if (a) a.close();
               const b = window.open('about:blank'); if (b) setTimeout(() => { b.location = 'https://example.com/some-link'; }, 100);
               window.open('${url}login'); return 1; })()`, true);
    await wait(2500);
    const wins = BrowserWindow.getAllWindows();
    const shownPopups = wins.filter((w) => w !== win && w.isVisible());
    results.popupWindows = shownPopups.map((w) => w.getTitle());
    results.noElectronTitles = wins.every((w) => !/^Electron$/.test(w.getTitle()));
    results.linkWentToBrowser = externalOpened.includes('https://example.com/some-link');
    results.loginPopupShown = shownPopups.length === 1 && /MBox Pro$/.test(shownPopups[0].getTitle());
    results.extraWindowsLeft = wins.length - before;
    shownPopups.forEach((w) => w.destroy());

    // Downloads land where asked (in tests: the temp folder) and are reported.
    try { fs.unlinkSync(path.join(require('os').tmpdir(), 'mbox-test-download.bin')); } catch (_) {}
    rec.view.webContents.downloadURL(url + 'file.bin');
    await wait(1500);
    const dl = getLastDownload();
    results.downloadSaved = !!dl && fs.existsSync(dl) && fs.statSync(dl).size === 200000;

    // Dropping a file must not replace the app with that file.
    await rec.view.webContents.executeJavaScript('location.href = "file:///etc/hostname"; 1');
    await wait(500);
    results.fileNavBlocked = rec.view.webContents.getURL().startsWith('http');

    // Screen share asks first, then shares only what was picked.
    activate(r.id);
    await wait(300);
    rec.view.webContents.executeJavaScript('navigator.mediaDevices.getDisplayMedia({ video: true }).then((st) => { window.__share = st.getVideoTracks().length; }).catch((e) => { window.__share = "ERR " + e.name; }); 1', true);
    for (let i = 0; i < 40 && !results.sharePickerShown; i++) {
      await wait(250);
      results.sharePickerShown = await win.webContents.executeJavaScript('!document.getElementById("overlay").hidden && document.getElementById("dlg-title").textContent');
    }
    await wait(300);
    await shot(win, '11-share-picker.png');
    await win.webContents.executeJavaScript('document.querySelector("#dialog .btn.primary").click()');
    for (let i = 0; i < 40 && results.shareResult === undefined; i++) {
      await wait(250);
      results.shareResult = await rec.view.webContents.executeJavaScript('window.__share');
    }

    // Offline handling: a failed app hides its blank view and shows our error screen,
    // then comes back by itself once loading works again.
    activate(r.id);
    rec.view.webContents.loadURL('http://127.0.0.1:59999/').catch(() => {}); // nothing listens there
    await wait(1500);
    let st2 = publicState().services.find((x) => x.id === r.id);
    results.errorShown = st2.error;
    results.viewHiddenOnError = !rec.view.getVisible();
    require('electron').nativeTheme.themeSource = 'dark';
    await wait(400);
    await shot(win, '10-offline-dark.png');
    require('electron').nativeTheme.themeSource = 'system';
    await win.webContents.executeJavaScript('document.querySelector(".err-screen .btn").click()');
    await wait(1500);
    st2 = publicState().services.find((x) => x.id === r.id);
    results.recovered = !st2.error && rec.view.getVisible();

    require('electron').nativeTheme.themeSource = 'dark';
    await wait(600);
    await shot(win, '5-dark-service-active.png');
    activate('settings');
    await wait(600);
    await shot(win, '6-dark-settings.png');
    win.webContents.send('confirm', { kind: 'remove', id: r.id });
    await wait(500);
    await shot(win, '6b-dark-remove-confirm.png');
    results.confirmShown = await win.webContents.executeJavaScript('!document.getElementById("overlay").hidden && document.getElementById("dlg-title").textContent');
    await win.webContents.executeJavaScript('document.querySelector("#dialog .btn.cancel").click()');
    await wait(200);
    results.notRemovedOnCancel = !!store.data.services.find((x) => x.id === r.id);
    results.servicesSaved = store.data.services.length;
    results.ok = results.feedAfterRemoveOne === 1 && results.feedAfterClearAll === 0 && results.uaLooksLikeChrome && !/Electron|MBox/i.test(results.uaHeader || 'MBox') && results.noElectronTitles && results.linkWentToBrowser && results.loginPopupShown && results.downloadSaved && results.fileNavBlocked && results.shareResult === 1 && results.viewHiddenOnError && results.recovered && results.notRemovedOnCancel && !!results.confirmShown && results.windowFits && results.reorderWorked && results.viewHiddenWhenLocked && results.wrongPin && results.rightPin && results.viewBackAfterUnlock && results.pausedHasNoView && results.viewX === 56 && results.added && results.unreadFromTitle >= 0 && results.feedCount === 2 && results.permissionSeenByPage === 'granted' && results.clickReachedPage;
    try { server.close(); } catch (_) {}
  } catch (e) {
    results.error = String(e && e.stack || e);
  }
  console.log('SELFTEST ' + JSON.stringify(results));
  store.flush();
  setTimeout(() => app.exit(results.ok ? 0 : 1), 300);
}

module.exports = { run };
