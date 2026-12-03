/* MBox Pro shell UI: the left rail, the "All chats" page, Settings, and the Add-app dialog.
   All text is set with textContent — nothing from a website is ever inserted as HTML. */
'use strict';

const api = window.chathub;
let S = null;               // latest state from the main process
let homeFilter = 'all';
let dlg = null;             // { kind: 'add'|'rename', ... }

const $ = (sel) => document.querySelector(sel);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}

function logo(svc, cls) {
  const el = h('div', { class: cls || 'logo', style: `background:${svc.color}` });
  if (svc.favicon) {
    const img = h('img', { src: svc.favicon, alt: '' });
    img.addEventListener('error', () => { img.remove(); el.classList.remove('has-icon'); el.textContent = svc.short; });
    el.classList.add('has-icon');
    el.append(img);
  } else el.textContent = svc.short;
  return el;
}

function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  const d = new Date(t);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// ── Rail ─────────────────────────────────────────────────────────
function renderRail() {
  const box = $('#rail-services');
  box.replaceChildren(...S.services.map((s, i) => {
    const btn = h('button', {
      class: 'rail-btn' + (S.activeId === s.id ? ' active' : '') + (s.favicon ? ' has-icon' : ''),
      style: s.favicon ? '' : `background:${s.color}`,
      'aria-label': `${s.name}${s.unread > 0 ? `, ${s.unread} unread` : ''}`,
      title: `${s.name}${i < 9 ? `  ·  Ctrl+${i + 1}` : ''}`,
      onclick: () => api.activate(s.id),
      oncontextmenu: (e) => { e.preventDefault(); api.menu(s.id); },
    });
    if (s.favicon) {
      const img = h('img', { src: s.favicon, alt: '' });
      img.addEventListener('error', () => { btn.classList.remove('has-icon'); btn.style.background = s.color; img.replaceWith(s.short); });
      btn.append(img);
    } else btn.append(s.short);
    if (s.unread > 0) btn.append(h('span', { class: 'badge' + (s.notify === false ? ' muted' : ''), text: s.unread > 99 ? '99+' : String(s.unread) }));
    else if (s.dot) btn.append(h('span', { class: 'badge dot' }));
    if (s.notify === false) btn.append(h('span', { class: 'off', title: 'Notifications off' }));
    if (s.enabled === false) btn.classList.add('paused');
    const item = h('div', { class: 'rail-item' + (S.activeId === s.id ? ' active' : ''), draggable: 'true', 'data-id': s.id }, btn,
      S.settings.railLabels ? h('span', { class: 'rail-label', text: s.name }) : null);
    wireDrag(item, s.id);
    return item;
  }));
  $('#btn-home').classList.toggle('active', S.activeId === 'home');
  $('#item-home').classList.toggle('active', S.activeId === 'home');
  $('#btn-settings').classList.toggle('on', S.activeId === 'settings');
  const dnd = $('#btn-dnd');
  dnd.classList.toggle('on', !!S.settings.dnd);
  dnd.setAttribute('aria-pressed', String(!!S.settings.dnd));
  dnd.title = S.settings.dnd ? 'Do not disturb is ON — click to turn off' : 'Do not disturb';
}

// Drag an icon up or down the sidebar to reorder.
let dragId = null;
function wireDrag(item, id) {
  item.addEventListener('dragstart', (e) => { dragId = id; item.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); });
  item.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.rail-item').forEach((x) => x.classList.remove('dragging', 'drop-before', 'drop-after')); });
  item.addEventListener('dragover', (e) => {
    if (!dragId || dragId === id) return;
    e.preventDefault();
    const r = item.getBoundingClientRect();
    const before = e.clientY < r.top + r.height / 2;
    item.classList.toggle('drop-before', before);
    item.classList.toggle('drop-after', !before);
  });
  item.addEventListener('dragleave', () => item.classList.remove('drop-before', 'drop-after'));
  item.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!dragId || dragId === id) return;
    const before = item.classList.contains('drop-before');
    const ids = S.services.map((x) => x.id).filter((x) => x !== dragId);
    ids.splice(ids.indexOf(id) + (before ? 0 : 1), 0, dragId);
    api.reorder(ids);
  });
}

// ── All chats (home) ─────────────────────────────────────────────
function quickAdd(type) {
  return () => openAdd(type);
}

// First run: tick the apps you use, press Continue — that's it.
const picked = new Set();
function renderOnboarding(page) {
  const popular = S.catalog.filter((c) => c.popular);
  const go = async () => {
    const types = popular.filter((c) => picked.has(c.type)).map((c) => c.type);
    let first = null;
    for (const t of types) { const r = await api.add({ type: t }); if (r && r.ok && !first) first = r.id; }
    picked.clear();
    if (first) api.activate(first);
  };
  page.replaceChildren(h('div', { class: 'wrap', style: 'max-width:720px' },
    h('div', { class: 'card welcome' },
      h('img', { src: '../../assets/icon.png', alt: '', width: 72, height: 72 }),
      h('h1', { text: 'Which apps do you use?' }),
      h('p', { class: 'sub', text: 'Pick them once. You\u2019ll sign in to each one inside MBox Pro, just like on the web.' }),
      h('div', { class: 'pick-grid' }, popular.map((c) => h('button', {
        class: 'cat-item' + (picked.has(c.type) ? ' on' : ''), 'aria-pressed': String(picked.has(c.type)),
        onclick: () => { picked.has(c.type) ? picked.delete(c.type) : picked.add(c.type); renderHome(); },
      }, h('div', { class: 'logo', style: `background:${c.color}`, text: c.short }), c.name.replace(' (Skype)', ''),
        h('span', { class: 'tick', 'aria-hidden': 'true', text: picked.has(c.type) ? '✓' : '' })))),
      h('div', { class: 'quick' },
        h('button', { class: 'btn', onclick: () => openAdd() }, 'More apps…'),
        h('button', { class: 'btn primary', disabled: picked.size === 0, onclick: go }, picked.size ? `Continue with ${picked.size} app${picked.size === 1 ? '' : 's'}` : 'Continue')))));
}

function renderHome() {
  const page = $('#page-home');
  if (!S.services.length) {
    renderOnboarding(page);
    return;
  }

  const total = S.totalUnread;
  const appsWithUnread = S.services.filter((s) => s.unread > 0).length;
  const filters = [{ id: 'all', label: 'All' }, ...S.services.map((s) => ({ id: s.id, label: s.name }))];
  if (!filters.find((f) => f.id === homeFilter)) homeFilter = 'all';
  const feed = S.feed.filter((f) => homeFilter === 'all' || f.serviceId === homeFilter);
  const byId = Object.fromEntries(S.services.map((s) => [s.id, s]));

  page.replaceChildren(h('div', { class: 'wrap' },
    h('div', { class: 'row-between' },
      h('div', {},
        h('h1', { text: 'All chats' }),
        h('p', { class: 'sub', text: total ? `${total} unread across ${appsWithUnread} app${appsWithUnread === 1 ? '' : 's'}` : 'You are all caught up' })),
      h('button', { class: 'btn primary', onclick: () => openAdd() }, '+ Add app')),
    h('div', { class: 'apps-grid' }, S.services.map((s) => h('button', {
      class: 'app-card', onclick: () => api.activate(s.id), oncontextmenu: (e) => { e.preventDefault(); api.menu(s.id); },
    },
      logo(s),
      h('div', { style: 'min-width:0' },
        h('div', { class: 'name', text: s.name }),
        h('div', { class: 'meta', text: s.error ? (s.offline ? 'Offline — will retry' : 'Could not load') : s.loading ? 'Connecting…' : s.notify === false ? 'Notifications off' : s.unread > 0 ? `${s.unread} unread` : 'Up to date' })),
      s.unread > 0 ? h('span', { class: 'count', text: s.unread > 99 ? '99+' : String(s.unread) }) : null,
    ))),
    h('div', { class: 'row-between' },
      h('div', { style: 'display:flex;align-items:center;gap:12px' },
        h('h2', { text: 'Recent messages' }),
        feed.length ? h('button', {
          class: 'btn small', title: 'Remove these messages from this list (they stay in the app)',
          onclick: () => api.clearFeed(homeFilter === 'all' ? null : homeFilter),
        }, homeFilter === 'all' ? 'Clear all' : `Clear ${byId[homeFilter] ? byId[homeFilter].name : ''}`) : null),
      h('div', { class: 'chips' }, filters.map((f) => h('button', {
        class: 'chip' + (f.id === homeFilter ? ' on' : ''), 'aria-pressed': String(f.id === homeFilter),
        onclick: () => { homeFilter = f.id; renderHome(); },
      }, f.label)))),
    h('div', { class: 'card' },
      feed.length ? feed.map((f) => {
        const s = byId[f.serviceId];
        if (!s) return null;
        return h('div', { class: 'feed-row' },
          h('button', { class: 'feed-open', onclick: () => api.openFeed(f.key) },
            logo(s),
            h('div', { class: 'txt' },
              h('div', { class: 't' }, f.title || s.name, h('span', { text: s.name })),
              h('div', { class: 'b', text: S.settings.hidePreview ? 'New message' : (f.body || '') })),
            h('span', { class: 'time', text: timeAgo(f.at) })),
          h('button', { class: 'feed-x', 'aria-label': `Remove message from ${f.title || s.name}`, title: 'Remove from list', onclick: () => api.removeFeed(f.key) }, '✕'));
      }) : h('div', { class: 'empty', text: 'New messages will show up here as they arrive.' })),
    h('p', { class: 'note', text: 'This list is built from each app’s notifications while MBox Pro is running. Click a message to open it in its app. Clearing only empties this list — your chats are not touched.' }),
  ));
}

// ── Settings ─────────────────────────────────────────────────────
function zoomSelect(s) {
  const sel = h('select', { class: 'text-in', 'aria-label': `Zoom for ${s.name}`, style: 'width:84px;padding:0 6px' },
    S.zooms.map((z) => h('option', { value: String(z), selected: (s.zoom || 1) === z }, `${Math.round(z * 100)}%`)));
  sel.addEventListener('change', () => api.update(s.id, { zoom: Number(sel.value) }));
  return sel;
}

function toggle(label, sub, on, onchange) {
  return h('div', { class: 'set-row' },
    h('div', { class: 'txt' }, h('div', { class: 't', text: label }), sub ? h('div', { class: 's', text: sub }) : null),
    h('button', { class: 'switch', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: () => onchange(!on) }));
}

let showMore = false;
function renderSettings() {
  const page = $('#page-settings');
  // Don't rebuild while the user is typing in a field.
  if (page.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  const st = S.settings;
  const set = (k) => (v) => api.settings({ [k]: v });
  const seg = (label, value, options, onpick) => h('div', { class: 'seg', role: 'group', 'aria-label': label },
    options.map(([v, text]) => h('button', { 'aria-pressed': String(value === v), onclick: () => onpick(v) }, text)));
  const row = (title, sub, ...controls) => h('div', { class: 'set-row' },
    h('div', { class: 'txt' }, h('div', { class: 't', text: title }), sub ? h('div', { class: 's', text: sub }) : null), ...controls);

  // Apps: just name, alerts on/off, remove. Everything else is on the right-click menu.
  const appRows = S.services.length ? S.services.map((s) => {
    const name = h('input', { class: 'text-in', value: s.name, 'aria-label': `Name for ${s.catalogName}`, style: 'width:220px' });
    name.addEventListener('change', () => api.update(s.id, { name: name.value }));
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
    return h('div', { class: 'set-row' },
      logo(s),
      h('div', { class: 'txt' }, name),
      h('label', { class: 'mini-label' }, 'Notifications',
        h('button', { class: 'switch', role: 'switch', 'aria-checked': String(s.notify !== false), 'aria-label': `Notifications for ${s.name}`, onclick: () => api.update(s.id, { notify: s.notify === false }) })),
      h('button', { class: 'btn small danger', onclick: () => openConfirm({ kind: 'remove', id: s.id }) }, 'Remove'));
  }) : [h('div', { class: 'empty', text: 'No apps yet.' })];

  const basics = [
    h('h1', { text: 'Settings' }),
    h('div', { class: 'card' },
      row('Theme', null, seg('Theme', st.theme || 'system', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], (v) => api.settings({ theme: v }))),
      row('Sidebar size', null, seg('Sidebar size', st.railSize || 'normal', [['compact', 'Compact'], ['normal', 'Normal']], (v) => api.settings({ railSize: v }))),
      toggle('Notifications', 'Pop-ups when a new message arrives', st.notifications, set('notifications')),
      toggle('Do not disturb', 'Silence everything until you turn it off', st.dnd, set('dnd'))),
    h('h2', { text: 'Your apps' }),
    h('div', { class: 'card' }, appRows),
    h('p', { class: 'note', text: 'Drag icons in the sidebar to reorder. Right-click an icon for zoom, sound, pause and more.' }),
    h('button', { class: 'btn more-btn', 'aria-expanded': String(showMore), onclick: () => { showMore = !showMore; renderSettings(); } }, showMore ? 'Fewer settings ▴' : 'More settings ▾'),
  ];
  const footer = h('footer', { class: 'about' },
    h('img', { src: '../../assets/icon.png', alt: '', width: 28, height: 28 }),
    h('div', {},
      h('div', { class: 'about-name', text: `MBox Pro ${S.version}${S.portable ? ' (portable)' : ''}` }),
      S.portable === 'folder' ? h('div', { class: 'about-by', text: `Data: ${S.exeDir}\\Data` }) : null,
      h('div', { class: 'about-by', text: 'Developed by Md Mostakim Alam' })));
  if (!showMore) { page.replaceChildren(h('div', { class: 'wrap', style: 'max-width:820px' }, basics, footer)); return; }

  const from = h('input', { class: 'text-in', type: 'time', value: st.quiet.from, 'aria-label': 'Quiet hours start' });
  const to = h('input', { class: 'text-in', type: 'time', value: st.quiet.to, 'aria-label': 'Quiet hours end' });
  const saveQuiet = () => api.settings({ quiet: { enabled: st.quiet.enabled, from: from.value, to: to.value } });
  from.addEventListener('change', saveQuiet);
  to.addEventListener('change', saveQuiet);

  const more = [
    h('h2', { text: 'Notifications' }),
    h('div', { class: 'card' },
      toggle('Hide message preview', 'Pop-ups only say “New message”', st.hidePreview, set('hidePreview')),
      toggle('Unread count on taskbar icon', null, st.taskbarBadge, set('taskbarBadge')),
      row('Quiet hours', 'Every day — no pop-ups or sounds',
        h('label', { class: 'mini-label' }, 'From', from),
        h('label', { class: 'mini-label' }, 'To', to),
        h('button', { class: 'switch', role: 'switch', 'aria-checked': String(st.quiet.enabled), 'aria-label': 'Quiet hours', onclick: () => api.settings({ quiet: { ...st.quiet, enabled: !st.quiet.enabled, from: from.value, to: to.value } }) }))),
    h('h2', { text: 'Sidebar' }),
    h('div', { class: 'card' }, toggle('Show app names', 'Small name under each icon', st.railLabels, set('railLabels'))),
    h('h2', { text: 'PIN lock' }),
    h('div', { class: 'card' },
      row('Lock MBox Pro with a PIN', st.lock.enabled ? 'On — press Ctrl+L to lock' : 'Hide your chats when you step away',
        st.lock.enabled ? h('button', { class: 'btn small', onclick: () => openPin('change') }, 'Change PIN') : null,
        h('button', { class: 'switch', role: 'switch', 'aria-checked': String(st.lock.enabled), 'aria-label': 'Lock with a PIN', onclick: () => openPin(st.lock.enabled ? 'off' : 'set') })),
      st.lock.enabled ? row('Lock automatically', 'When the PC is idle, and when Windows locks',
        seg('Auto-lock', st.lock.autoLockMin || 0, [[0, 'Never'], [5, '5 min'], [15, '15 min'], [30, '30 min']], (v) => api.settings({ lockOptions: { autoLockMin: v } }))) : null,
      st.lock.enabled ? toggle('Lock when MBox Pro starts', null, st.lock.lockOnStart, (v) => api.settings({ lockOptions: { lockOnStart: v } })) : null),
    h('h2', { text: 'Startup' }),
    h('div', { class: 'card' },
      S.portable === 'file' ? null : toggle('Start with Windows',
        S.portable === 'folder' ? `Starts from ${S.exeDir} — keep that drive connected` : 'Opens quietly in the tray when you sign in',
        st.startAtLogin, set('startAtLogin')),
      S.portable === 'file' || !st.startAtLogin ? null : toggle('Start in background',
        'When Windows starts, MBox Pro opens quietly in the tray (notifications still come). Off: the window opens.',
        st.startInBackground !== false, set('startInBackground')),
      toggle('Keep running when closed', 'The X button hides MBox Pro to the tray', st.closeToTray, set('closeToTray')),
      toggle('Hardware acceleration', 'Turn off if the window flickers or goes black. Needs a restart.', st.hwAccel !== false, set('hwAccel'))),
    h('h2', { text: 'Shortcuts' }),
    h('div', { class: 'card keys' },
      h('kbd', { text: 'Ctrl + 1…9' }), 'Open app 1–9',
      h('kbd', { text: 'Ctrl + Tab' }), 'Next app',
      h('kbd', { text: 'Ctrl + = / −' }), 'Zoom in / out',
      h('kbd', { text: 'Ctrl + R' }), 'Reload the open app',
      h('kbd', { text: 'Ctrl + L' }), 'Lock (when a PIN is set)'),
  ];
  page.replaceChildren(h('div', { class: 'wrap', style: 'max-width:820px' }, basics, more, footer));
}

// ── Add-app dialog ───────────────────────────────────────────────
function openAdd(type) {
  dlg = { kind: 'add', type: type || 'whatsapp', q: '', name: '', url: '', error: '', all: false };
  api.overlay(true);
  renderDialog();
  setTimeout(() => { const s = $('#cat-search'); if (s && !type) s.focus(); else { const n = $('#svc-name'); if (n) n.focus(); } }, 0);
}

function openRename(id) {
  const s = S.services.find((x) => x.id === id);
  if (!s) return;
  dlg = { kind: 'rename', id, name: s.name };
  api.overlay(true);
  renderDialog();
  setTimeout(() => { const n = $('#svc-name'); if (n) { n.focus(); n.select(); } }, 0);
}

function closeDialog() {
  if (dlg && dlg.what === 'share') api.shareAnswer(dlg.reqId, null, false);
  dlg = null;
  $('#overlay').hidden = true;
  api.overlay(false);
}

function renderDialog() {
  const ov = $('#overlay');
  const box = $('#dialog');
  if (!dlg) { ov.hidden = true; return; }
  ov.hidden = false;

  if (dlg.kind === 'pin') { renderPinDialog(box); return; }
  if (dlg.kind === 'confirm') { renderConfirm(box); return; }
  if (dlg.kind === 'rename') {
    const input = h('input', { id: 'svc-name', value: dlg.name });
    const save = () => { api.update(dlg.id, { name: input.value }); closeDialog(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    box.style.width = 'min(420px, 100%)';
    box.replaceChildren(
      h('div', { class: 'dlg-head' }, h('h2', { id: 'dlg-title', text: 'Rename' }), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeDialog }, '✕')),
      h('div', { class: 'dlg-body', style: 'flex-direction:column' },
        h('div', { class: 'field' }, h('label', { for: 'svc-name', text: 'Name shown in the sidebar' }), input),
        h('div', { style: 'display:flex;gap:10px;justify-content:flex-end' },
          h('button', { class: 'btn', onclick: closeDialog }, 'Cancel'),
          h('button', { class: 'btn primary', onclick: save }, 'Save'))));
    return;
  }

  box.style.width = '';
  const q = dlg.q.trim().toLowerCase();
  const groups = ['Messaging', 'Social', 'Work', 'Other'];
  const sel = S.catalog.find((c) => c.type === dlg.type) || S.catalog[0];
  const already = S.services.filter((s) => s.type === sel.type).length;

  const search = h('input', { id: 'cat-search', class: 'text-in', placeholder: 'Search apps', value: dlg.q, 'aria-label': 'Search apps', style: 'height:40px;width:100%' });
  search.addEventListener('input', () => { dlg.q = search.value; renderDialog(); const s = $('#cat-search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); });

  const nameIn = h('input', { id: 'svc-name', value: dlg.name, placeholder: already ? `${sel.name} ${already + 1}` : sel.name });
  nameIn.addEventListener('input', () => { dlg.name = nameIn.value; });
  const urlIn = h('input', { id: 'svc-url', value: dlg.url, placeholder: 'https://example.com' });
  urlIn.addEventListener('input', () => { dlg.url = urlIn.value; });

  const catItem = (c) => h('button', {
    class: 'cat-item' + (c.type === sel.type ? ' on' : ''), 'aria-pressed': String(c.type === sel.type),
    onclick: () => { dlg.type = c.type; dlg.error = ''; renderDialog(); },
    ondblclick: () => { dlg.type = c.type; doAdd(); },
  }, h('div', { class: 'logo', style: `background:${c.color}`, text: c.short }), c.name);
  const doAdd = async () => {
    if (sel.type === 'custom' && !dlg.url.trim()) { dlg.error = 'Paste the web address first.'; renderDialog(); return; }
    const r = await api.add({ type: sel.type, name: dlg.name, url: dlg.url });
    if (r && r.ok) closeDialog();
    else { dlg.error = (r && r.error) || 'Could not add this app.'; renderDialog(); }
  };
  [nameIn, urlIn].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); }));

  box.replaceChildren(
    h('div', { class: 'dlg-head' },
      h('h2', { id: 'dlg-title', text: 'Add an app' }),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeDialog }, '✕')),
    h('div', { class: 'dlg-body' },
      h('div', { class: 'dlg-left' },
        search,
        !q && !dlg.all ? [
          h('div', { class: 'cat-grid' }, S.catalog.filter((c) => c.popular).map((c) => catItem(c))),
          h('button', { class: 'btn', style: 'align-self:flex-start', onclick: () => { dlg.all = true; renderDialog(); } }, `Show all ${S.catalog.length} apps`),
        ] : groups.map((g) => {
          const items = S.catalog.filter((c) => c.group === g && (!q || c.name.toLowerCase().includes(q)));
          if (!items.length) return null;
          return h('div', { class: 'cat-group' },
            h('h3', { text: g }),
            h('div', { class: 'cat-grid' }, items.map((c) => catItem(c))));
        })),
      h('div', { class: 'dlg-right' },
        h('div', { style: 'display:flex;gap:12px;align-items:center' },
          h('div', { class: 'logo', style: `background:${sel.color}`, text: sel.short }),
          h('div', {}, h('div', { style: 'font-weight:700', text: sel.name }), h('div', { class: 'note', text: sel.group }))),
        h('p', { class: 'hint', text: sel.login }),
        already ? h('p', { class: 'note', text: `You already have ${already}. Adding it again gives you a separate account with its own sign-in.` }) : null,
        sel.type === 'custom' ? h('div', { class: 'field' }, h('label', { for: 'svc-url', text: 'Web address' }), urlIn) : null,
        h('div', { class: 'field' }, h('label', { for: 'svc-name', text: 'Name in sidebar (optional)' }), nameIn),
        dlg.error ? h('p', { class: 'err', role: 'alert', text: dlg.error }) : null,
        h('button', { class: 'btn primary', style: 'height:44px', onclick: doAdd }, `Add ${sel.type === 'custom' ? 'app' : sel.name}`))));
}

// ── Confirm dialogs (themed, replace Windows' message boxes) ─────
function openConfirm(c) {
  if (c.kind === 'remove' && !S.services.find((x) => x.id === c.id)) return;
  if (dlg && dlg.what === 'share' && c.kind !== 'share') return; // don't drop a pending share request
  dlg = { ...c, what: c.kind, kind: 'confirm' };
  api.overlay(true);
  renderDialog();
  setTimeout(() => { const b = document.querySelector('#dialog .btn.cancel'); if (b) b.focus(); }, 0);
}

function renderShare(box) {
  const answer = (sourceId) => {
    const req = dlg.reqId, audio = !!dlg.audio;
    dlg = null; $('#overlay').hidden = true; api.overlay(false);
    api.shareAnswer(req, sourceId, audio);
  };
  if (!dlg.sel) dlg.sel = (dlg.sources.find((x) => x.screen) || dlg.sources[0]).id;
  const tile = (src) => h('button', {
    class: 'share-tile' + (dlg.sel === src.id ? ' on' : ''), 'aria-pressed': String(dlg.sel === src.id),
    onclick: () => { dlg.sel = src.id; renderDialog(); }, ondblclick: () => answer(src.id),
  },
    src.thumb ? h('img', { src: src.thumb, alt: '' }) : h('div', { class: 'share-blank' }),
    h('span', { text: src.screen ? (src.name || 'Screen') : src.name }));
  const screens = dlg.sources.filter((x) => x.screen);
  const windows = dlg.sources.filter((x) => !x.screen);
  const audio = h('input', { type: 'checkbox', id: 'share-audio' });
  audio.checked = !!dlg.audio;
  audio.addEventListener('change', () => { dlg.audio = audio.checked; });
  box.style.width = 'min(860px, 100%)';
  box.replaceChildren(
    h('div', { class: 'dlg-head' }, h('h2', { id: 'dlg-title', text: 'Choose what to share' })),
    h('div', { class: 'dlg-body', style: 'flex-direction:column;gap:14px' },
      screens.length ? h('div', { class: 'cat-group' }, h('h3', { text: 'Entire screen' }), h('div', { class: 'share-grid' }, screens.map(tile))) : null,
      windows.length ? h('div', { class: 'cat-group' }, h('h3', { text: 'A window' }), h('div', { class: 'share-grid' }, windows.map(tile))) : null,
      S.platform === 'win32' ? h('label', { class: 'mini-label', style: 'font-size:13px;color:var(--ink-2)' }, audio, 'Also share computer sound') : null,
      h('div', { style: 'display:flex;gap:10px;justify-content:flex-end' },
        h('button', { class: 'btn cancel', onclick: () => answer(null) }, 'Cancel'),
        h('button', { class: 'btn primary', onclick: () => answer(dlg.sel) }, 'Share'))));
}

function renderConfirm(box) {
  if (dlg.what === 'share') { renderShare(box); return; }
  let title, body, okLabel, ok, danger = false;
  if (dlg.what === 'remove') {
    const svc = S.services.find((x) => x.id === dlg.id);
    if (!svc) { closeDialog(); return; }
    const id = dlg.id;
    title = `Remove ${svc.name}?`;
    body = 'You will be signed out and its data on this PC will be deleted. Your chats stay safe on your phone and on the app\u2019s servers.';
    okLabel = 'Remove'; danger = true;
    ok = () => { closeDialog(); api.remove(id); };
  } else {
    title = 'Restart needed';
    body = 'MBox Pro needs to restart to apply this change.';
    okLabel = 'Restart now';
    ok = () => { closeDialog(); api.restart(); };
  }
  box.style.width = 'min(440px, 100%)';
  box.replaceChildren(
    h('div', { class: 'dlg-head' }, h('h2', { id: 'dlg-title', text: title })),
    h('div', { class: 'dlg-body', style: 'flex-direction:column;gap:18px' },
      h('p', { class: 'hint', text: body }),
      h('div', { style: 'display:flex;gap:10px;justify-content:flex-end' },
        h('button', { class: 'btn cancel', onclick: closeDialog }, dlg.what === 'restart' ? 'Later' : 'Cancel'),
        h('button', { class: 'btn ' + (danger ? 'danger-solid' : 'primary'), onclick: ok }, okLabel))));
}

// ── Lock screen ──────────────────────────────────────────────────
let lockError = '';
function renderLock() {
  const el = $('#lock');
  if (!S.locked) { el.hidden = true; lockError = ''; return; }
  if (!el.hidden && el.contains(document.activeElement) && !lockError) return;
  el.hidden = false;
  const pin = h('input', { id: 'lock-pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: '12', 'aria-label': 'PIN', placeholder: 'PIN' });
  const go = async () => {
    const r = await api.unlock(pin.value);
    if (!r || !r.ok) { lockError = (r && r.error) || 'Wrong PIN'; renderLock(); lockError = ''; }
  };
  pin.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  el.replaceChildren(h('div', { class: 'lock-box' },
    h('img', { src: '../../assets/icon.png', alt: '', width: 64, height: 64 }),
    h('h1', { text: 'MBox Pro is locked' }),
    h('p', { class: 'sub', text: 'Enter your PIN to see your chats' }),
    pin,
    lockError ? h('p', { class: 'err', role: 'alert', text: lockError }) : null,
    h('button', { class: 'btn primary', style: 'height:44px;width:100%', onclick: go }, 'Unlock')));
  setTimeout(() => pin.focus(), 0);
}

// PIN set / change / turn off
function openPin(mode) {
  dlg = { kind: 'pin', mode, error: '' };
  api.overlay(true);
  renderDialog();
  setTimeout(() => { const f = document.querySelector('#dialog input'); if (f) f.focus(); }, 0);
}

function renderPinDialog(box) {
  const mode = dlg.mode;
  const pinIn = (id, label) => {
    const i = h('input', { id, type: 'password', inputmode: 'numeric', maxlength: '12', autocomplete: 'off' });
    return [h('div', { class: 'field' }, h('label', { for: id, text: label }), i), i];
  };
  const [curF, cur] = pinIn('pin-cur', 'Current PIN');
  const [newF, nw] = pinIn('pin-new', 'New PIN (4–12 digits)');
  const [repF, rp] = pinIn('pin-rep', 'Type it again');
  const save = async () => {
    let r;
    if (mode === 'off') r = await api.disableLock(cur.value);
    else {
      if (nw.value !== rp.value) { dlg.error = 'The two PINs don\u2019t match'; renderDialog(); return; }
      r = await api.setPin(nw.value, cur.value);
    }
    if (r && r.ok) closeDialog();
    else { dlg.error = (r && r.error) || 'Something went wrong'; renderDialog(); }
  };
  [cur, nw, rp].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); }));
  box.style.width = 'min(420px, 100%)';
  box.replaceChildren(
    h('div', { class: 'dlg-head' },
      h('h2', { id: 'dlg-title', text: mode === 'off' ? 'Turn off app lock' : mode === 'change' ? 'Change PIN' : 'Set a PIN' }),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeDialog }, '✕')),
    h('div', { class: 'dlg-body', style: 'flex-direction:column;gap:14px' },
      mode !== 'set' ? curF : null,
      mode !== 'off' ? newF : null,
      mode !== 'off' ? repF : null,
      mode === 'set' ? h('p', { class: 'note', text: 'If you forget the PIN, remove %APPDATA%\\MBox Pro\\config.json — you will need to add your apps again.' }) : null,
      dlg.error ? h('p', { class: 'err', role: 'alert', text: dlg.error }) : null,
      h('div', { style: 'display:flex;gap:10px;justify-content:flex-end' },
        h('button', { class: 'btn', onclick: closeDialog }, 'Cancel'),
        h('button', { class: 'btn primary', onclick: save }, mode === 'off' ? 'Turn off' : 'Save PIN'))));
}

// ── Taskbar badge (drawn here, set by main on Windows) ──────────
let lastBadge = -1;
function updateBadge() {
  const n = S.settings.taskbarBadge ? S.totalUnread : 0;
  if (n === lastBadge) return;
  lastBadge = n;
  if (!n) { api.setBadge(null, 0); return; }
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#DC2626';
  g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff';
  const label = n > 99 ? '99+' : String(n);
  g.font = `bold ${label.length > 2 ? 12 : label.length > 1 ? 16 : 20}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label, 16, 17);
  api.setBadge(c.toDataURL('image/png'), n);
}

// Paused app: its icon (faded, with a pause badge), one short line, and Resume.
function pausedScreen(s) {
  const icon = logo(s, 'logo pz-logo');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '14'); svg.setAttribute('height', '14'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'currentColor'); svg.setAttribute('aria-hidden', 'true');
  for (const x of ['6', '14']) {
    const r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', x); r.setAttribute('y', '5'); r.setAttribute('width', '4'); r.setAttribute('height', '14'); r.setAttribute('rx', '1');
    svg.append(r);
  }
  const wrap = h('div', { class: 'pz-icon' }, icon, h('span', { class: 'pz-badge' }, svg));
  return h('div', { class: 'pz' },
    wrap,
    h('h2', { text: `${s.name} is paused` }),
    h('p', { text: 'Paused to save memory. Resume it to get new messages again.' }),
    h('button', { class: 'btn primary', onclick: () => api.update(s.id, { enabled: true }) }, `Resume ${s.name}`));
}

function svgIcon(paths) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ width: 40, height: 40, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, v);
  for (const d of paths) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
const offlineIcon = () => svgIcon(['M2 2l20 20', 'M8.5 16.4a5 5 0 0 1 7 0', 'M5 12.9a10 10 0 0 1 5.2-2.8', 'M19 12.9a10 10 0 0 0-2.3-1.6', 'M2 9a15 15 0 0 1 4.2-2.7', 'M22 9a15 15 0 0 0-11.4-3.9', 'M12 20h.01']);
const warnIcon = () => svgIcon(['M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 'M12 9v4', 'M12 17h.01']);

// ── Render loop ──────────────────────────────────────────────────
function render() {
  if (!S) return;
  document.body.classList.toggle('rail-compact', S.settings.railSize === 'compact');
  document.body.classList.toggle('rail-labels', !!S.settings.railLabels);
  renderLock();
  if (S.locked) return;
  renderRail();
  const a = S.activeId;
  $('#page-home').hidden = a !== 'home';
  $('#page-settings').hidden = a !== 'settings';
  $('#page-service').hidden = a === 'home' || a === 'settings';
  if (a === 'home') renderHome();
  if (a === 'settings') renderSettings();
  if (a !== 'home' && a !== 'settings') {
    const s = S.services.find((x) => x.id === a);
    $('#svc-status').replaceChildren(s && s.enabled === false
      ? pausedScreen(s)
      : s && s.error
      ? h('div', { class: 'err-screen' },
          h('div', { class: 'err-icon', 'aria-hidden': 'true' }, s.offline ? offlineIcon() : warnIcon()),
          h('h2', { text: s.offline ? 'You\u2019re offline' : `Can\u2019t open ${s.name}` }),
          h('p', { class: 'sub', text: s.error }),
          h('button', { class: 'btn primary', disabled: s.retrying, onclick: () => api.reload(s.id) }, s.retrying ? 'Trying…' : 'Try again'),
          h('p', { class: 'note', text: `${s.name} will reload by itself when the connection is back.` }))
      : h('p', { text: `Opening ${s ? s.name : ''}…` }));
  }
  if (dlg && dlg.kind === 'add') { /* keep dialog as is */ }
  updateBadge();
}

$('#btn-home').addEventListener('click', () => api.activate('home'));
$('#btn-settings').addEventListener('click', () => api.activate('settings'));
$('#btn-add').addEventListener('click', () => openAdd());
$('#btn-dnd').addEventListener('click', () => api.settings({ dnd: !S.settings.dnd }));
$('#overlay').addEventListener('mousedown', (e) => { if (e.target.id === 'overlay') closeDialog(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dlg) closeDialog(); });

api.onState((s) => { S = s; render(); });
api.onRename((id) => openRename(id));
api.onConfirm((c) => openConfirm(c));
api.getState().then((s) => { S = s; render(); });
// keep "x min" times fresh
setInterval(() => { if (S && S.activeId === 'home') renderHome(); }, 60000);
