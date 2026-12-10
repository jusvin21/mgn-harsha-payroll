/* MGN Harsha payroll: browser app. Uses window.Calc (calc.js) for every pay rule. */
(function () {
  'use strict';
  const C = window.Calc;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = C.pad, r2 = C.r2;

  /* ---------- app state ---------- */
  let ME = null;            // signed-in user
  let S = null;             // payroll data (server copy + my unsent changes)
  let VERSION = 0;
  let view = 'today', ym = C.localToday().slice(0, 7), day = C.localToday();
  let brush = 8;            // register paint value
  let peopleFilter = 'active', peopleQ = '', todayQ = '';
  const queue = [];         // changes waiting for the server
  let sending = false, offline = false, needRender = false, WAITING = 0;

  const today = () => C.localToday();
  const curYM = () => today().slice(0, 7);
  const canEdit = () => ME && (ME.role === 'owner' || ME.role === 'manager');
  const money = v => { try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: (S && S.settings.cur) || 'INR', maximumFractionDigits: 2 }).format(+v || 0); } catch (e) { return ((S && S.settings.cur) || '') + ' ' + (+v || 0).toFixed(2); } };
  const hrs = v => (+v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const mname = (m, sh) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: sh ? 'short' : 'long', year: 'numeric' }); };
  const fmtD = d => { if (!d) return ''; const [y, m, x] = d.split('-').map(Number); return new Date(y, m - 1, x).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const dayLong = d => { const [y, m, x] = d.split('-').map(Number); return new Date(y, m - 1, x).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
  const addDays = (d, n) => { const [y, m, x] = d.split('-').map(Number); return C.localToday(new Date(y, m - 1, x + n)); };
  const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const avatar = (e, lg) => `<span class="av${lg ? ' lg' : ''} t${hue(e.name) % 3}" aria-hidden="true">${esc(String(e.name || '?').trim().charAt(0).toUpperCase())}</span>`;
  const who = (e, link) => {
    const inner = `${avatar(e)}<span><b>${esc(e.name)}</b>${e.code ? ` <span class="tag">${esc(e.code)}</span>` : ''}${e.active === false ? ' <span class="tag">Left</span>' : ''}<small>${esc(e.desc || '')}</small></span>`;
    return link === false ? `<span class="who">${inner}</span>` : `<a class="who" href="#person-${esc(e.id)}">${inner}</a>`;
  };
  const termsOf = x => C.terms(x, money);
  const currentRate = e => C.rateOn(e, today());
  const valClass = v => v === 'A' ? 'bA' : v === 'L' ? 'bL' : !v ? '' : v == 8 ? 'b8' : v == 10 ? 'b10' : v == 12 ? 'b12' : 'bo';
  const isLocked = (id, m) => !!C.rec(S, id, m).sal;
  const empsSorted = () => Object.values(S.emps).sort((a, b) => a.name.localeCompare(b.name));
  const match = (e, q) => !q || [e.name, e.code, e.desc, e.phone].some(v => String(v || '').toLowerCase().includes(q.toLowerCase()));
  const ICON = {
    today: '<path d="M7 2v3M17 2v3M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm4 9 2 2 4-4"/>',
    register: '<path d="M3 4h18v16H3zM3 9h18M3 14h18M9 4v16M15 4v16"/>',
    pay: '<path d="M3 7h18v12H3zM3 11h18M7 15h3"/>',
    pending: '<path d="M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z"/>',
    people: '<path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8"/>',
    settings: '<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    search: '<path d="m21 21-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z"/>'
  };
  const svg = (k, s) => `<svg width="${s || 18}" height="${s || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

  /* ---------- light / dark ---------- */
  ICON.sun = '<path d="M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/>';
  ICON.moon = '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>';
  const getTheme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('payroll-theme', t); } catch (e) { /* private mode */ }
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0a0a0c' : '#f7f7f9';
    const b = $('#theme'); if (b) { b.innerHTML = svg(t === 'dark' ? 'sun' : 'moon', 18); b.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); b.title = b.getAttribute('aria-label'); }
  }
  function wireTheme() { const b = $('#theme'); if (!b) return; b.onclick = () => setTheme(getTheme() === 'dark' ? 'light' : 'dark'); setTheme(getTheme()); }
  (function initTheme() { let t = null; try { t = localStorage.getItem('payroll-theme'); } catch (e) { /* ignore */ } setTheme(t === 'dark' ? 'dark' : 'light'); })();

  /* ---------- server ---------- */
  async function call(method, url, data) {
    const opt = { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'payroll' } };
    if (data !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(data); }
    let res;
    try { res = await fetch(url, opt); } catch (e) { const x = new Error('Cannot reach the server. Check the internet connection.'); x.net = true; throw x; }
    let j = {};
    try { j = await res.json(); } catch (e) { /* empty */ }
    if (!res.ok) { const x = new Error(j.error || ('Server error ' + res.status)); x.status = res.status; x.data = j; throw x; }
    return j;
  }

  /* Make a change: check and apply it here at once (so the screen is instant), then send it. */
  function change(op, okMsg) {
    if (!canEdit()) { toast('You have view-only access.', true); return false; }
    try { C.apply(S, op); } catch (e) { if (e.bad) { toast(e.message, true); return false; } throw e; }
    queue.push(op); render(); if (okMsg) toast(okMsg);
    flush();
    return true;
  }
  async function flush() {
    if (sending || !queue.length) return;
    sending = true;
    const batch = queue.slice(0, 50);
    try {
      const j = await call('POST', '/api/ops', { ops: batch });
      queue.splice(0, batch.length);
      offline = false;
      VERSION = j.version;
      if (!queue.length) { S = j.data; softRender(); }
    } catch (e) {
      if (e.net || e.status >= 500) {
        offline = true; setNet(); sending = false;
        setTimeout(flush, 4000); return;
      }
      queue.length = 0;
      if (e.status === 401) { toast('Your session ended. Please sign in again.', true); return boot(); }
      toast(e.message + ' Your screen has been refreshed from the server.', true);
      await reload();
    }
    sending = false; setNet();
    if (queue.length) flush();
  }
  async function reload() {
    try { const j = await call('GET', '/api/state'); S = j.data; VERSION = j.version; offline = false; softRender(); }
    catch (e) { if (e.status === 401) return boot(); offline = true; setNet(); }
  }
  async function poll() {
    if (!ME || queue.length || sending || document.hidden) return;
    try {
      const j = await call('GET', '/api/version'); offline = false;
      if (j.waiting !== WAITING) { WAITING = j.waiting; setWaiting(); if (view === 'settings') loadAdmin(); }
      if (j.version !== VERSION) await reload(); else setNet();
    }
    catch (e) { if (e.status === 401) return boot(); offline = true; setNet(); }
  }
  setInterval(poll, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  window.addEventListener('beforeunload', e => { if (queue.length) { e.preventDefault(); e.returnValue = ''; } });
  function setWaiting() { const w = $('#wc'); if (w) { w.textContent = WAITING; w.classList.toggle('hide', !WAITING); w.title = WAITING + ' sign-up(s) waiting for approval'; } }
  function setNet() {
    const n = $('#net'); if (!n) return;
    n.classList.toggle('hide', !offline && !queue.length);
    n.textContent = offline ? `Offline · ${queue.length} change${queue.length === 1 ? '' : 's'} waiting` : 'Saving…';
  }

  /* ---------- boot and sign-in ---------- */
  async function boot() {
    ME = null; S = null; queue.length = 0;
    let me;
    try { me = await call('GET', '/api/me'); }
    catch (e) { $('#app').innerHTML = `<div class="boot"><p>${esc(e.message)}</p><button id="retry">Try again</button></div>`; $('#retry').onclick = boot; return; }
    if (!me.user || !['owner', 'manager', 'viewer'].includes(me.user.role)) return authScreen(me);
    ME = me.user;
    try { const j = await call('GET', '/api/state'); S = j.data; VERSION = j.version; }
    catch (e) { $('#app').innerHTML = `<div class="boot"><p>${esc(e.message)}</p><button id="retry">Try again</button></div>`; $('#retry').onclick = boot; return; }
    shell(); route(); poll();
  }
  function authScreen(me, mode, msg) {
    mode = mode || (me.firstRun ? 'first' : 'login');
    const title = { first: 'Set up payroll', login: 'Sign in', signup: 'Create an account' }[mode];
    const intro = { first: 'Nobody has an account yet. The first account you create here is the owner, who approves everyone else.', login: 'Sign in to log duties and pay staff.', signup: 'After you sign up, the owner has to approve your account before you can see any data.' }[mode];
    $('#app').innerHTML = `<div class="auth"><div class="card">
      <button class="tmode" id="theme" type="button"></button><div class="logo"><span class="brand big"><img class="lg-l" src="logo.png" alt="MGN Harsha" width="144" height="56"><img class="lg-d" src="logo-dark.png" alt="" width="144" height="56"></span></div>
      <h1>${title}</h1><p class="note">${intro}</p>
      ${msg ? `<p class="${msg.ok ? 'tag ok' : 'err'}" style="padding:8px 10px">${esc(msg.text)}</p>` : ''}
      <form id="af" class="form" style="grid-template-columns:1fr">
        ${mode !== 'login' ? '<label>Your name<input id="aN" required maxlength="60" autocomplete="name"></label>' : ''}
        <label>Username<input id="aU" required maxlength="30" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
        <label>Password<input id="aP" type="password" required minlength="${mode === 'login' ? 1 : 8}" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>
        ${mode !== 'login' ? '<label>Repeat password<input id="aP2" type="password" required minlength="8" autocomplete="new-password"></label>' : ''}
        <p class="err" id="aE" role="alert"></p>
        <button class="pri">${mode === 'login' ? 'Sign in' : mode === 'first' ? 'Create owner account' : 'Sign up'}</button>
      </form>
      ${mode === 'login' && me.signupOpen ? '<p class="note">New here? <a href="#" id="toSignup">Create an account</a></p>' : ''}
      ${mode === 'signup' ? '<p class="note">Already have an account? <a href="#" id="toLogin">Sign in</a></p>' : ''}
    </div></div>`;
    wireTheme();
    const ts = $('#toSignup'); if (ts) ts.onclick = e => { e.preventDefault(); authScreen(me, 'signup'); };
    const tl = $('#toLogin'); if (tl) tl.onclick = e => { e.preventDefault(); authScreen(me, 'login'); };
    $('#aU').focus();
    $('#af').onsubmit = async e => {
      e.preventDefault();
      const err = $('#aE'); err.textContent = '';
      const u = $('#aU').value.trim(), p = $('#aP').value;
      if (mode !== 'login' && p !== $('#aP2').value) { err.textContent = 'The two passwords do not match.'; return; }
      const btn = $('#af button'); btn.disabled = true;
      try {
        if (mode === 'login') { await call('POST', '/api/login', { username: u, password: p }); return boot(); }
        const j = await call('POST', '/api/signup', { username: u, password: p, name: $('#aN').value.trim() });
        if (j.pending) return authScreen(me, 'login', { ok: true, text: 'Account created. You can sign in once the owner approves it.' });
        return boot();
      } catch (x) { err.textContent = x.message; btn.disabled = false; }
    };
  }
  async function logout() { try { await call('POST', '/api/logout', {}); } catch (e) { /* ignore */ } location.hash = ''; boot(); }

  /* ---------- layout ---------- */
  const VIEWS = [['today', 'Today'], ['register', 'Register'], ['pay', 'Pay'], ['pending', 'Pending'], ['people', 'People'], ['settings', 'Settings']];
  function shell() {
    $('#app').innerHTML = `<header class="top"><div class="wrap">
      <div class="hrow">
        <a class="logo" href="#today" aria-label="MGN Harsha payroll, go to Today"><span class="brand"><img class="lg-l" src="logo.png" alt="MGN Harsha" width="90" height="35"><img class="lg-d" src="logo-dark.png" alt="" width="90" height="35"></span><span class="lt"><b>Payroll</b><small id="coName"></small></span></a>
        <span id="net" class="hide"></span>
        <div class="search">${svg('search')}<input id="q" type="search" placeholder="Search people by name, code, work, phone" aria-label="Search people" autocomplete="off"><div class="results hide" id="qr" role="listbox"></div></div>
        <div class="me"><span class="nm"><b>${esc(ME.name)}</b> <span class="role">· ${esc(ME.role)}</span></span><button id="theme" type="button"></button><button class="sm" id="out">Sign out</button></div>
      </div>
      <nav class="tabs" id="tabs">${VIEWS.map(([k, l]) => `<a href="#${k}" data-v="${k}">${svg(k === 'people' ? 'people' : k)}${l}${k === 'pending' ? ' <span class="pill hide" id="pc"></span>' : ''}${k === 'settings' ? ' <span class="pill hide" id="wc"></span>' : ''}</a>`).join('')}</nav>
    </div></header>
    <main class="wrap" id="main"></main>`;
    $('#out').onclick = logout;
    wireTheme();
    wireSearch();
  }
  function route() {
    const h = decodeURIComponent(location.hash.slice(1)) || 'today';
    if (h.startsWith('person-')) { view = 'person'; personId = h.slice(7); }
    else view = VIEWS.some(v => v[0] === h) ? h : 'today';
    closeDlg(true);
    lastMarked = null;
    render();
    const mn = $('#main'); if (mn) intro(mn);
    window.scrollTo(0, 0);
    poll();
  }
  /* entrance motion: runs once per page visit, never on the re-renders that follow a tap */
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let introT = 0;
  function intro(mn) {
    mn.classList.remove('enter'); void mn.offsetWidth;
    $$('.hero,.tile,.trow,.ptile,.card,.scroll.glass,.months', mn).forEach((el, i) => el.style.setProperty('--i', Math.min(i, 16)));
    mn.classList.add('enter');
    clearTimeout(introT); introT = setTimeout(() => mn.classList.remove('enter'), 1100);
    if (!calm()) $$('.tile b', mn).forEach(countUp);
  }
  function countUp(el) {
    const txt = el.textContent, m = txt.match(/\d[\d,]*(\.\d+)?/); if (!m) return;
    const end = parseFloat(m[0].replace(/,/g, '')); if (!end) return;
    const dec = m[1] ? m[1].length - 1 : 0, t0 = performance.now(), dur = 700;
    const fmt = v => txt.replace(m[0], v.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
    const step = now => { if (!el.isConnected) return; const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = k < 1 ? fmt(end * e) : txt; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  /* cursor spotlight on glass panels */
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest && e.target.closest('.ptile,.tile,.hero,.card,.trow'); if (!el) return;
    const r = el.getBoundingClientRect(); el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }, { passive: true });
  let personId = null;
  window.addEventListener('hashchange', () => { if (ME) route(); });

  function render() {
    if (!ME || !S || !$('#main')) return;
    needRender = false;
    $('#coName').textContent = S.settings.company || 'Payroll';
    const pend = C.pending(S, today());
    const pc = $('#pc'); pc.textContent = pend.length; pc.classList.toggle('hide', !pend.length);
    $$('#tabs a').forEach(a => a.toggleAttribute('aria-current', a.dataset.v === view || (view === 'person' && a.dataset.v === 'people')));
    // keep scroll positions and focus across re-render
    const keep = {}; $$('[data-keep]').forEach(el => { keep[el.dataset.keep] = el.scrollLeft; });
    const fk = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null;
    const main = $('#main');
    if (view === 'today') main.innerHTML = vToday();
    else if (view === 'register') main.innerHTML = vRegister();
    else if (view === 'pay') main.innerHTML = vPay();
    else if (view === 'pending') main.innerHTML = vPending(pend);
    else if (view === 'people') main.innerHTML = vPeople();
    else if (view === 'person') main.innerHTML = vPerson();
    else if (view === 'settings') { main.innerHTML = vSettings(); loadAdmin(); }
    labelStacks(main);
    $$('[data-keep]').forEach(el => { if (keep[el.dataset.keep] !== undefined) el.scrollLeft = keep[el.dataset.keep]; });
    if (fk) { const el = $(`[data-fk="${CSS.escape(fk)}"]`); if (el) el.focus({ preventScroll: true }); }
    const cm = $('.months [aria-current]'); if (cm && !keep.months) cm.scrollIntoView({ block: 'nearest', inline: 'center' });
    setNet(); setWaiting();
  }
  /* phone layout: each table cell shows its column name */
  function labelStacks(root) {
    for (const t of $$('table.stack', root)) {
      const heads = t.tHead ? Array.from(t.tHead.rows[0].cells).map(c => c.textContent.trim()) : [];
      for (const row of [...(t.tBodies[0] ? t.tBodies[0].rows : []), ...(t.tFoot ? t.tFoot.rows : [])]) Array.from(row.cells).forEach((c, i) => { c.dataset.l = heads[i] || ''; });
    }
  }
  /* re-render unless the person is typing or a dialog is open */
  function softRender() {
    const a = document.activeElement;
    if ($('#ov').classList.contains('on') || (a && a.matches && a.matches('input:not([type=checkbox]),textarea,select') && $('#main').contains(a))) { needRender = true; return; }
    render();
  }
  document.addEventListener('focusout', () => setTimeout(() => { if (needRender && !$('#ov').classList.contains('on')) { const a = document.activeElement; if (!a || !a.matches || !a.matches('input,textarea,select')) render(); } }, 50));

  function monthStrip() {
    const set = new Set();
    for (let i = -11; i <= 1; i++) set.add(C.ymAdd(curYM(), i));
    Object.keys(S.months).forEach(m => set.add(m)); set.add(ym);
    const late = new Set(C.pending(S, today()).filter(x => x.t === 'sal').map(x => x.ym));
    return `<div class="months" data-keep="months" role="tablist" aria-label="Month">${[...set].sort().map(m => `<button role="tab" data-ym="${m}" ${m === ym ? 'aria-current="true" aria-selected="true"' : 'aria-selected="false"'}>${esc(mname(m, 1))}${late.has(m) ? '<span class="dot" title="Salary pending"></span>' : ''}</button>`).join('')}</div>`;
  }
  function monthRows(m) {
    return empsSorted().filter(e => {
      if (S.months[m] && S.months[m][e.id]) return true;
      if (e.active === false) return e.left && e.left.slice(0, 7) >= m;
      return !(e.joined && e.joined.slice(0, 7) > m);
    });
  }
  function tiles(list) { return `<div class="figs">${list.map(([c, l, v]) => `<div class="tile ${c}"><span>${l}</span><b>${esc(v)}</b></div>`).join('')}</div>`; }

  /* ---------- TODAY: fastest daily logging ---------- */
  let lastMarked = null;
  const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
  const buzz = () => { try { if (navigator.vibrate && matchMedia('(pointer:coarse)').matches) navigator.vibrate(12); } catch (e) { /* no haptics */ } };
  /* phones: swipe left/right on Today to change the day */
  (function swipeDays() {
    let x0 = null, y0 = 0, t0 = 0;
    document.addEventListener('touchstart', e => { if (view !== 'today' || e.touches.length !== 1 || e.target.closest('input,.seg,#ov')) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); }, { passive: true });
    document.addEventListener('touchend', e => {
      if (x0 === null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
      if (Date.now() - t0 > 600 || Math.abs(dx) < 70 || Math.abs(dy) > 45) return;
      day = addDays(day, dx < 0 ? 1 : -1); buzz(); render();
      const m = $('#main'); m.classList.remove('slideL', 'slideR'); void m.offsetWidth; m.classList.add(dx < 0 ? 'slideL' : 'slideR');
    }, { passive: true });
  })();
  function vToday() {
    const m = day.slice(0, 7), d = +day.slice(8);
    const list = monthRows(m).filter(e => match(e, todayQ));
    const all = monthRows(m);
    let pres = 0, abs = 0, lv = 0, none = 0, H = 0;
    for (const e of all) { const v = C.rec(S, e.id, m).days[d]; if (v === 'A') abs++; else if (v === 'L') lv++; else if (v) { pres++; H += +v; } else none++; }
    const ro = !canEdit();
    let h = `<div class="daybar"><button class="icon" data-act="dayPrev" aria-label="Previous day">‹</button>
      <input type="date" id="dayPick" value="${day}" aria-label="Date"><button class="icon" data-act="dayNext" aria-label="Next day">›</button>
      ${day !== today() ? '<button class="sm" data-act="dayToday">Back to today</button>' : ''}<span class="sp"></span>
      <input type="search" id="tq" placeholder="Filter this list" value="${esc(todayQ)}" style="max-width:240px" aria-label="Filter people"></div>
      <section class="hero"><div class="htxt"><span class="greet">${esc(greet())}, ${esc(String(ME.name || '').split(' ')[0])}</span>
        <div class="dayname">${esc(dayLong(day))}</div>
        <span class="note">${all.length ? (none ? `${none} of ${all.length} still to mark` : 'Everyone is marked for this day') : 'Add staff to start marking'}</span></div>
        ${all.length ? `<div class="ring" style="--p:${Math.round((all.length - none) / all.length * 100)}" aria-hidden="true"><b>${all.length - none}<small>/${all.length}</small></b></div>` : ''}</section>
      ${tiles([['f1', 'Present', pres], ['f4', 'Absent', abs], ['f2', 'On leave', lv], ['f3', 'Not marked yet', none], ['f5', 'Hours today', hrs(H)]])}
      ${all.length ? `<div class="prog" role="progressbar" aria-label="Marked today" aria-valuemin="0" aria-valuemax="${all.length}" aria-valuenow="${all.length - none}"><i style="width:${Math.round((all.length - none) / all.length * 100)}%"></i></div>` : ''}`;
    if (!all.length) return h + `<div class="empty">No people yet. <a href="#people">Add your staff</a> and they will appear here for daily marking.</div>`;
    if (!ro && none) h += `<div class="bar" style="margin-bottom:12px"><span class="note">Mark the ${none} not marked yet as:</span>${[8, 10, 12].map(v => `<button class="sm b${v}" data-act="markAll" data-v="${v}">${v} hr</button>`).join('')}<button class="sm bA" data-act="markAll" data-v="A">Absent</button></div>`;
    h += `<p class="note kbhint" style="margin:0 0 10px">Tap a duty for each person. Keyboard: <span class="kbd">↑</span><span class="kbd">↓</span> move, <span class="kbd">8</span> 8 hr, <span class="kbd">0</span> 10 hr, <span class="kbd">2</span> 12 hr, <span class="kbd">A</span> absent, <span class="kbd">L</span> leave, <span class="kbd">O</span> other, <span class="kbd">Del</span> clear.</p>`;
    h += list.map(e => {
      const v = C.rec(S, e.id, m).days[d], lock = isLocked(e.id, m);
      const btn = (val, lab, cls) => `<button class="${cls}" data-act="mark" data-id="${esc(e.id)}" data-v="${val}" aria-pressed="${String(v) === String(val)}" ${ro || lock ? 'disabled' : ''}>${lab}</button>`;
      const other = v && !['A', 'L', 8, 10, 12].includes(v);
      return `<div class="trow${e.id === lastMarked ? ' just' : ''}" tabindex="0" data-fk="t-${esc(e.id)}" data-row="${esc(e.id)}">${who(e)}
        <span class="val ${valClass(v)}" aria-label="Marked">${v === 'A' ? 'Absent' : v === 'L' ? 'Leave' : v ? hrs(v) + 'h' : '–'}</span>
        <span class="seg">${btn(8, '8h', 'b8')}${btn(10, '10h', 'b10')}${btn(12, '12h', 'b12')}<button class="bo" data-act="other" data-id="${esc(e.id)}" aria-pressed="${!!other}" ${ro || lock ? 'disabled' : ''}>${other ? hrs(v) + 'h' : 'Other'}</button>${btn('A', 'A', 'bA')}${btn('L', 'L', 'bL')}<button class="ghost" data-act="mark" data-id="${esc(e.id)}" data-v="" aria-label="Clear" ${ro || lock || !v ? 'disabled' : ''}>✕</button></span>
        ${lock ? '<span class="tag lock">Salary paid, month locked</span>' : ''}</div>`;
    }).join('') || '<div class="empty">Nobody matches that filter.</div>';
    return h;
  }
  function markDay(id, v) {
    const m = day.slice(0, 7), d = +day.slice(8);
    const cur = C.rec(S, id, m).days[d];
    if (String(cur ?? '') === String(v)) return;
    lastMarked = id; buzz();
    change({ t: 'day', id, ym: m, d, v: v === '' ? null : v });
  }

  /* ---------- REGISTER: month grid ---------- */
  function vRegister() {
    const N = C.daysIn(ym), rows = monthRows(ym), ro = !canEdit();
    let H = 0, P = 0, A = 0;
    for (const e of rows) { const c = C.monthCalc(e, C.rec(S, e.id, ym), ym); H += c.hours; P += c.worked; A += c.absent; }
    const isO = typeof brush === 'number' && ![0, 8, 10, 12].includes(brush);
    let h = monthStrip() + tiles([['f1', 'People', rows.length], ['f2', 'Duty days marked', P], ['f5', 'Hours this month', hrs(H)], ['f4', 'Absences', A]]);
    if (!rows.length) return h + `<div class="empty">No people for ${esc(mname(ym))}. <a href="#people">Add your staff</a> first.</div>`;
    h += `<div class="bar" style="margin-bottom:12px"><span class="note">Paint with:</span><span class="seg">
      ${[8, 10, 12].map(v => `<button class="b${v}" data-act="brush" data-v="${v}" aria-pressed="${brush === v}">${v} hr</button>`).join('')}
      <button class="bo" data-act="brush" data-v="o" aria-pressed="${isO}">${isO ? hrs(brush) + ' hr' : 'Other'}</button>
      <button class="bA" data-act="brush" data-v="A" aria-pressed="${brush === 'A'}">Absent</button>
      <button class="bL" data-act="brush" data-v="L" aria-pressed="${brush === 'L'}">Leave</button>
      <button data-act="brush" data-v="0" aria-pressed="${brush === 0}">Erase</button></span>
      ${ro ? '<span class="tag">View only</span>' : '<span class="note">Tap a day to mark it. Tap again to clear.</span>'}</div>`;
    h += `<div class="scroll glass" data-keep="grid"><table class="grid"><thead><tr><th class="nm">${esc(mname(ym))}</th>`;
    for (let d = 1; d <= N; d++) {
      const ds = `${ym}-${pad(d)}`, wd = new Date(+ym.slice(0, 4), +ym.slice(5) - 1, d).getDay();
      h += `<th class="${ds === today() ? 'td' : wd === 0 ? 'we' : ''}" title="${wd === 0 ? 'Sunday' : ''}">${d}<br><small>${'SMTWTFS'[wd]}</small></th>`;
    }
    h += `<th>Days</th><th>Hrs</th></tr></thead><tbody>`;
    for (const e of rows) {
      const r = C.rec(S, e.id, ym), c = C.monthCalc(e, r, ym), lock = !!r.sal;
      h += `<tr><td class="nm">${who(e)}${lock ? '<span class="tag lock">Paid</span>' : ''}</td>`;
      for (let d = 1; d <= N; d++) {
        const v = r.days[d];
        h += `<td><button class="cell ${valClass(v)}" data-act="cell" data-id="${esc(e.id)}" data-d="${d}" ${ro || lock ? 'disabled' : ''} aria-label="${esc(e.name)} ${d} ${esc(mname(ym, 1))}: ${v === 'A' ? 'absent' : v === 'L' ? 'leave' : v ? v + ' hours' : 'blank'}">${v === undefined ? '' : esc(v)}</button></td>`;
      }
      h += `<td class="tot num">${c.worked}</td><td class="tot num">${hrs(c.sum)}${c.typed ? `<br><small class="tag info" title="A typed total is used for pay">${hrs(c.hours)} typed</small>` : ''}</td></tr>`;
    }
    h += `</tbody></table></div><div class="legend"><span><i class="b8"></i>8 hr</span><span><i class="b10"></i>10 hr</span><span><i class="b12"></i>12 hr</span><span><i class="bo"></i>Other hours</span><span><i class="bA"></i>Absent</span><span><i class="bL"></i>Leave</span><span>Black header = today, green = Sunday.</span></div>`;
    return h;
  }
  function paintCell(id, d) {
    const cur = C.rec(S, id, ym).days[d];
    let v = brush === 0 ? null : brush;
    if (cur !== undefined && String(cur) === String(brush)) v = null; // same paint again clears
    if (cur === undefined && v === null) return;
    change({ t: 'day', id, ym, d, v });
  }

  /* ---------- PAY: month payroll ---------- */
  function vPay() {
    const rows = monthRows(ym), ro = !canEdit();
    let G = 0, A = 0, N = 0, P = 0, B = 0, D = 0, Hs = 0;
    const cs = rows.map(e => { const c = C.monthCalc(e, C.rec(S, e.id, ym), ym); G += c.gross; A += c.adv; N += c.net; B += c.bonus; D += c.ded; Hs += c.hours; if (c.r.sal) P += c.r.sal.amt; return [e, c]; });
    let h = monthStrip() + tiles([['f5', 'Hours', hrs(Hs)], ['f1', 'Gross earned', money(G)], ['f2', 'Advances taken', money(A)], ['f3', `Net salary (due ${fmtD(C.salDue(ym))})`, money(N)], ['f4', 'Salary paid so far', money(P)]]);
    if (!rows.length) return h + `<div class="empty">No people for ${esc(mname(ym))}.</div>`;
    h += `<div class="bar" style="margin-bottom:10px"><p class="note" style="margin:0;flex:1 1 300px">Net = hours × hourly rate + bonus − deductions − advances. Hours come from the register; type a total to override it.</p>
      <button class="sm" data-act="csv">Export CSV</button><button class="sm" data-act="printReg">Print wage register</button><button class="sm" data-act="printSlips">Print all payslips</button></div>`;
    h += `<div class="scroll glass" data-keep="pay"><table class="stack"><thead><tr><th>Employee</th><th class="num">Hourly rate</th><th class="num">Hours</th><th class="num">Gross</th><th class="num">Advances</th><th class="num">Bonus / deduction</th><th class="num">Net salary</th><th>Salary</th><th></th></tr></thead><tbody>`;
    for (const [e, c] of cs) {
      const lock = !!c.r.sal, late = !lock && c.hours && today() > C.salDue(ym);
      const rateTxt = c.lines.length > 1 ? `${c.lines.map(l => money(l.rate)).join(' → ')}<br><small class="tag info">increment this month</small>` : money(c.rate);
      h += `<tr><td>${who(e)}</td><td class="num">${rateTxt}</td>
        <td class="num"><input class="hin" type="number" min="0" max="744" step="0.5" inputmode="decimal" data-total="${esc(e.id)}" value="${c.hours || ''}" placeholder="0" aria-label="Total hours for ${esc(e.name)}" ${ro || lock ? 'disabled' : ''}>
          <br><small class="note">${c.typed ? `typed · register ${hrs(c.sum)} <button class="sm ghost" data-act="useReg" data-id="${esc(e.id)}" style="min-height:0;padding:0 4px" ${ro || lock ? 'disabled' : ''}>use register</button>` : `${c.worked} days`}</small></td>
        <td class="num"><b>${money(c.gross)}</b></td>
        <td class="num">${c.adv ? money(c.adv) : '–'}<br><button class="sm ghost" data-act="month" data-id="${esc(e.id)}">${c.r.adv.length ? `${c.r.adv.length} entr${c.r.adv.length > 1 ? 'ies' : 'y'}` : 'Add'}</button></td>
        <td class="num">${c.bonus ? '+' + money(c.bonus) + '<br>' : ''}${c.ded ? '−' + money(c.ded) : ''}${!c.bonus && !c.ded ? '–' : ''}<br><button class="sm ghost" data-act="month" data-id="${esc(e.id)}">Edit</button></td>
        <td class="num"><b>${money(c.net)}</b></td>
        <td>${lock ? `<span class="tag ok">Paid</span> <span class="paid"><b>${money(c.r.sal.amt)}</b><br>${esc(fmtD(c.r.sal.date))}</span>` : `<button class="sm ${late ? 'due' : 'pri'}" data-act="sal" data-id="${esc(e.id)}" ${ro ? 'disabled' : ''}>${late ? 'Overdue · Pay' : 'Pay salary'}</button>`}</td>
        <td><button class="sm" data-act="slip" data-id="${esc(e.id)}">Payslip</button>${lock && !ro ? ` <button class="sm ghost" data-act="sal" data-id="${esc(e.id)}">Edit</button>` : ''}</td></tr>`;
    }
    h += `</tbody><tfoot><tr><td>Total · ${rows.length} people</td><td></td><td class="num">${hrs(Hs)}</td><td class="num">${money(G)}</td><td class="num">${money(A)}</td><td class="num">${B ? '+' + money(B) : ''} ${D ? '−' + money(D) : ''}</td><td class="num">${money(N)}</td><td class="num">${money(P)}</td><td></td></tr></tfoot></table></div>`;
    return h;
  }

  /* ---------- PENDING ---------- */
  function vPending(list) {
    const sal = list.filter(x => x.t === 'sal'), ro = !canEdit();
    const m = curYM(), took = [];
    for (const e of empsSorted()) for (const a of C.rec(S, e.id, m).adv) took.push({ e, a });
    took.sort((x, y) => y.a.date.localeCompare(x.a.date));
    const tookT = r2(took.reduce((t, x) => t + x.a.amt, 0));
    const item = x => {
      const e = S.emps[x.id], late = today() > x.due;
      return `<div class="row"><div>${who(e)}<span class="note">Salary for ${esc(mname(x.ym))} · due ${esc(fmtD(x.due))}</span> ${late ? '<span class="tag late">Overdue</span>' : ''}</div>
        <div class="bar">${x.t === 'sal' ? `<b class="num">${money(x.amt)}</b>` : ''}
        ${ro ? '' : `<button class="sm ${late ? 'due' : 'pri'}" data-act="sal" data-id="${esc(x.id)}" data-ym="${x.ym}">Pay salary</button>`}</div></div>`;
    };
    const totS = r2(sal.reduce((t, x) => t + x.amt, 0));
    return `<h2>Salaries still to pay</h2><p class="note">As of ${esc(fmtD(today()))}. Salary for a month is paid on the 10th of the next month. Advances are optional: whoever asks takes one, and it is taken off that month's salary.</p>
      ${tiles([['f4', 'Salaries not paid', sal.length], ['f5', 'Salary owed', money(totS)], ['f2', `Advances taken in ${mname(m, 1)}`, money(tookT)]])}
      <div class="cards"><div class="card s"><h3>Salary</h3>${sal.length ? sal.map(item).join('') : '<p class="note">No salary is outstanding.</p>'}</div>
      <div class="card a"><h3>Advances taken · ${esc(mname(m))}</h3>${took.length ? took.map(({ e, a }) => `<div class="row"><div>${who(e)}<span class="note">Took an advance on ${esc(fmtD(a.date))}${a.note ? ' · ' + esc(a.note) : ''}</span></div><b class="num">${money(a.amt)}</b></div>`).join('') : '<p class="note">Nobody has taken an advance this month.</p>'}</div></div>`;
  }

  /* ---------- PEOPLE tiles ---------- */
  function vPeople() {
    const all = empsSorted();
    const list = all.filter(e => (peopleFilter === 'all' || (peopleFilter === 'active') === (e.active !== false)) && match(e, peopleQ));
    const m = curYM();
    let h = `<h2>People</h2><div class="bar" style="margin-bottom:14px">
      <input type="search" id="pq" placeholder="Search name, code, work, phone" value="${esc(peopleQ)}" style="max-width:320px" aria-label="Search people">
      <span class="seg">${[['active', 'Working'], ['left', 'Left'], ['all', 'All']].map(([k, l]) => `<button data-act="pf" data-v="${k}" aria-pressed="${peopleFilter === k}">${l} (${all.filter(e => k === 'all' || (k === 'active') === (e.active !== false)).length})</button>`).join('')}</span>
      <span class="sp"></span>${canEdit() ? '<button class="pri" data-act="addEmp">+ Add person</button>' : ''}</div>`;
    if (!all.length) return h + `<div class="empty">No people yet. ${canEdit() ? 'Use <b>Add person</b> to add your first employee.' : ''}</div>`;
    if (!list.length) return h + '<div class="empty">Nobody matches.</div>';
    h += `<div class="ptiles">${list.map(e => {
      const c = C.monthCalc(e, C.rec(S, e.id, m), m), x = currentRate(e);
      return `<a class="ptile" href="#person-${esc(e.id)}">${who(e, false)}
        <div class="note" style="margin-top:8px">${esc(termsOf(x))} · ${money(C.hourly(x))}/hr</div>
        <div class="meta"><span><span class="note">Hours ${esc(mname(m, 1))}</span><b>${hrs(c.hours)}</b></span><span><span class="note">Earned</span><b>${money(c.gross)}</b></span><span><span class="note">Advance</span><b>${money(c.adv)}</b></span></div></a>`;
    }).join('')}</div>`;
    return h;
  }

  /* ---------- PERSON ledger ---------- */
  function vPerson() {
    const e = S.emps[personId];
    if (!e) return `<div class="empty" style="margin-top:30px">This person is not on the list any more. <a href="#people">Back to people</a></div>`;
    const L = C.ledger(S, e.id), ro = !canEdit(), x = currentRate(e);
    const ev = k => ({ join: 'Joined', inc: 'Increment', adv: 'Advance paid', sal: 'Salary paid', add: 'Bonus', ded: 'Deduction', left: 'Left the company' }[k]);
    let h = `<p style="margin:16px 0 0"><a href="#people" class="note">‹ All people</a></p>
      <div class="phead">${avatar(e, true)}<div style="flex:1"><h1>${esc(e.name)}</h1>
      <div class="facts">${e.desc ? `<span>${esc(e.desc)}</span>` : ''}${e.code ? `<span>Code ${esc(e.code)}</span>` : ''}${e.phone ? `<span>Phone ${esc(e.phone)}</span>` : ''}${e.joined ? `<span>Joined ${esc(fmtD(e.joined))}</span>` : ''}${e.bank ? `<span>Bank/UPI ${esc(e.bank)}</span>` : ''}${e.active === false ? `<span class="tag">Left${e.left ? ' ' + esc(fmtD(e.left)) : ''}</span>` : '<span class="tag ok">Working</span>'}</div>
      ${e.addr ? `<div class="note">${esc(e.addr)}</div>` : ''}</div>
      ${ro ? '' : `<div class="bar"><button class="sm" data-act="editEmp" data-id="${esc(e.id)}">Edit details</button><button class="sm pri" data-act="inc" data-id="${esc(e.id)}">+ Increment</button>
        ${e.active === false ? `<button class="sm" data-act="rejoin" data-id="${esc(e.id)}">Re-activate</button>` : `<button class="sm" data-act="leave" data-id="${esc(e.id)}">Mark as left</button>`}
        <button class="sm ghost" data-act="delEmp" data-id="${esc(e.id)}">Delete…</button></div>`}</div>
      ${tiles([['f1', 'Current rate', money(C.hourly(x)) + '/hr'], ['f5', 'Hours on record', hrs(L.tot.hours)], ['f2', 'Total earned', money(L.tot.gross)], ['f3', 'Advances taken', money(L.tot.adv)], ['f4', 'Salary paid', money(L.tot.paid)]])}
      <h2>Rate and increments</h2>
      <div class="scroll glass"><table class="stack"><thead><tr><th>From</th><th>Hired at</th><th class="num">Hourly</th><th class="num">Change</th><th>Note</th><th></th></tr></thead><tbody>
      ${e.rates.map((r, i) => { const prev = i ? C.hourly(e.rates[i - 1]) : 0, cur = C.hourly(r); return `<tr><td>${esc(fmtD(r.from))}${i ? '' : ' <span class="tag">start</span>'}</td><td>${esc(termsOf(r))}</td><td class="num">${money(cur)}</td><td class="num">${i && prev ? `${cur >= prev ? '+' : ''}${(((cur - prev) / prev) * 100).toFixed(1)}%` : ''}</td><td>${esc(r.note || '')}</td><td>${ro ? '' : `<button class="sm ghost" data-act="inc" data-id="${esc(e.id)}" data-k="${esc(r.k)}">Edit</button>${e.rates.length > 1 ? ` <button class="sm ghost" data-act="rateDel" data-id="${esc(e.id)}" data-k="${esc(r.k)}">Remove</button>` : ''}`}</td></tr>`; }).reverse().join('')}
      </tbody></table></div>
      <h2>Month by month</h2>
      ${L.months.length ? `<div class="scroll glass"><table class="stack"><thead><tr><th>Month</th><th class="num">Days</th><th class="num">Hours</th><th class="num">Gross</th><th class="num">Advances</th><th class="num">Bonus − ded.</th><th class="num">Net</th><th>Salary</th><th></th></tr></thead><tbody>
      ${L.months.map(mo => `<tr><td><b>${esc(mname(mo.ym))}</b></td><td class="num">${mo.worked}${mo.absent ? ` <small class="note">(${mo.absent} A)</small>` : ''}</td><td class="num">${hrs(mo.hours)}</td><td class="num">${money(mo.gross)}</td><td class="num">${money(mo.adv)}</td><td class="num">${money(r2(mo.bonus - mo.ded))}</td><td class="num"><b>${money(mo.net)}</b></td>
        <td>${mo.r.sal ? `<span class="tag ok">Paid</span> ${esc(fmtD(mo.r.sal.date))}` : mo.ym < curYM() && mo.hours ? '<span class="tag late">Pending</span>' : '<span class="tag">Open</span>'}</td>
        <td><button class="sm" data-act="slip" data-id="${esc(e.id)}" data-ym="${mo.ym}">Payslip</button> <button class="sm ghost" data-act="goMonth" data-ym="${mo.ym}">Open</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="note">No duties or payments recorded yet.</p>'}
      <h2>Ledger</h2>
      <ul class="tl">${L.events.map(x => `<li><span class="d">${esc(fmtD(x.date))}</span><span class="k k-${x.kind}"></span>
        <span><b>${ev(x.kind)}</b>${x.ym ? ` · ${esc(mname(x.ym))}` : ''}${x.x ? ` · ${esc(termsOf(x.x))} (${money(C.hourly(x.x))}/hr)` : ''}${x.note ? `<br><span class="note">${esc(x.note)}</span>` : ''}</span>
        <span class="num">${x.amt !== undefined ? (x.kind === 'ded' || x.kind === 'adv' ? '' : '') + money(x.amt) : ''}</span></li>`).join('')}</ul>`;
    return h;
  }

  /* ---------- SETTINGS ---------- */
  function vSettings() {
    const ro = !canEdit(), s = S.settings, owner = ME.role === 'owner';
    return `<h2>Company</h2>
      <form id="setF" class="form" style="max-width:820px"><label>Company name<input id="sC" value="${esc(s.company)}" maxlength="80" ${ro ? 'disabled' : ''}></label>
      <label>Currency code<input id="sK" value="${esc(s.cur)}" maxlength="3" ${ro ? 'disabled' : ''}></label>
      <label class="full">Address (printed on payslips)<input id="sA" value="${esc(s.addr || '')}" maxlength="160" ${ro ? 'disabled' : ''}></label>
      ${ro ? '' : '<div><button class="pri">Save</button></div>'}</form>
      <h2>How pay is worked out</h2>
      <div class="card" style="max-width:820px">
      <p style="margin-top:0"><b>Hourly rate.</b> From what the person was hired at. Per day: amount ÷ hours per day. Per month: amount ÷ (working days × hours per day). Per hour: used as it is. Part-timers simply have fewer hours per day.</p>
      <p><b>Hours.</b> Each marked day counts its hours (8, 10, 12 or any other). Extra hours pay the same rate. Absent and leave days pay nothing. You can type a month total instead of marking days.</p>
      <p><b>Increments.</b> A new rate starts on its own date. Days before it keep the old rate; a month with a typed total is shared between the rates by calendar days.</p>
      <p><b>Advance</b> is optional: whoever asks takes one, usually around the 25th, any number of times. <b>Salary</b> on the 10th of the next month = gross + bonus − deductions − advances.</p>
      <p style="margin-bottom:0"><b>Locking.</b> Once a salary is recorded, that month's hours, advances, bonuses and the rate are locked so the payslip can't change by accident. Remove the salary record to unlock it.</p></div>
      <h2>My account</h2>
      <form id="pwF" class="form" style="max-width:820px"><label>Current password<input id="p0" type="password" required autocomplete="current-password"></label><label>New password<input id="p1" type="password" required minlength="8" autocomplete="new-password"></label><label>Repeat new password<input id="p2" type="password" required minlength="8" autocomplete="new-password"></label><div><button>Change password</button></div></form>
      ${canEdit() ? `<h2>Data</h2><div class="bar"><button type="button" data-act="backup">Download backup</button>
        ${owner ? '<button type="button" data-act="restorePick">Restore from backup…</button><input type="file" id="restoreFile" accept=".json,application/json" class="hide">' : ''}
        <span class="note">The server also keeps a copy of the data every day for 90 days.</span></div>` : ''}
      ${owner ? '<h2>Accounts</h2><div id="users"><p class="note">Loading accounts…</p></div>' : ''}
      ${canEdit() ? '<h2>Recent changes</h2><div id="activity"><p class="note">Loading…</p></div>' : ''}`;
  }
  async function loadAdmin() {
    if (ME.role === 'owner') {
      try {
        const j = await call('GET', '/api/users');
        const el = $('#users'); if (!el) return;
        const roles = [['owner', 'Owner (everything)'], ['manager', 'Manager (log and pay)'], ['viewer', 'Viewer (read only)'], ['pending', 'Waiting approval'], ['disabled', 'Switched off']];
        el.innerHTML = `<div class="bar" style="margin-bottom:10px"><label class="bar" style="color:var(--ink)"><input type="checkbox" id="suOpen" style="width:22px;min-height:22px" ${j.signupOpen ? 'checked' : ''}> Allow new sign-ups (they still need your approval)</label></div>
          <div class="scroll glass"><table class="stack"><thead><tr><th>Name</th><th>Username</th><th>Access</th><th>Since</th><th></th></tr></thead><tbody>
          ${j.users.sort((a, b) => (a.role === 'pending' ? -1 : 0) - (b.role === 'pending' ? -1 : 0)).map(u => `<tr><td><b>${esc(u.name)}</b>${u.role === 'pending' ? ' <span class="tag late">Needs approval</span>' : ''}${u.id === ME.id ? ' <span class="tag">You</span>' : ''}</td><td>${esc(u.username)}</td>
            <td><select data-role="${esc(u.id)}" aria-label="Access for ${esc(u.username)}" ${u.id === ME.id ? 'disabled' : ''}>${roles.map(([k, l]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
            <td>${esc(fmtD((u.created || '').slice(0, 10)))}</td>
            <td>${u.id === ME.id ? '' : `<button class="sm" data-act="resetPw" data-id="${esc(u.id)}" data-n="${esc(u.username)}">Reset password</button> <button class="sm ghost" data-act="delUser" data-id="${esc(u.id)}" data-n="${esc(u.username)}">Delete</button>`}</td></tr>`).join('')}
          </tbody></table></div>`; labelStacks(el);
      } catch (e) { const el = $('#users'); if (el) el.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    }
    if (canEdit()) {
      try {
        const j = await call('GET', '/api/activity');
        const el = $('#activity'); if (!el) return;
        el.innerHTML = j.items.length ? `<div class="scroll" style="max-height:420px;overflow:auto"><table><tbody>${j.items.map(x => `<tr><td class="note" style="white-space:nowrap">${esc(new Date(x.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}</td><td><b>${esc(x.user)}</b></td><td>${esc(x.what)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">Nothing yet.</p>';
      } catch (e) { const el = $('#activity'); if (el) el.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    }
  }

  /* ---------- dialogs ---------- */
  let dlgReturn = null;
  function openDlg(html, wide) {
    dlgReturn = document.activeElement;
    const d = $('#dlg'); d.className = wide ? 'wide' : ''; d.innerHTML = html;
    $('#ov').classList.add('on');
    const f = $('#dlg input:not([type=hidden]):not([disabled]),#dlg select,#dlg button.pri'); if (f) f.focus();
  }
  function closeDlg(silent) {
    if (!$('#ov').classList.contains('on')) return;
    $('#ov').classList.remove('on'); $('#dlg').innerHTML = '';
    if (!silent && dlgReturn && document.contains(dlgReturn)) dlgReturn.focus({ preventScroll: true });
    if (needRender) render();
  }
  const dlgErr = m => { const el = $('#dlgE'); if (el) el.textContent = m; else toast(m, true); };
  /* run a change from a dialog: keep the dialog open and show the problem if it is refused */
  function tryChange(op, msg) {
    if (!canEdit()) { dlgErr('You have view-only access.'); return false; }
    const test = JSON.parse(JSON.stringify(S));
    try { C.apply(test, op); } catch (e) { if (e.bad) { dlgErr(e.message); return false; } throw e; }
    return change(op, msg);
  }
  function confirmDlg(title, text, okLabel, onOk, danger) {
    openDlg(`<h3 id="dlgT">${esc(title)}</h3><p>${text}</p><div class="bar end"><button data-act="x">Cancel</button><button class="${danger ? 'warn' : 'pri'}" id="cOk">${esc(okLabel)}</button></div>`);
    $('#cOk').onclick = () => { closeDlg(); onOk(); };
  }
  function askNumber(title, label, val, onOk) {
    openDlg(`<h3 id="dlgT">${esc(title)}</h3><form id="nF" class="form" style="margin-top:12px"><label>${esc(label)}<input id="nV" type="number" min="0.5" max="24" step="0.5" inputmode="decimal" required value="${esc(val ?? '')}"></label></form><p class="err" id="dlgE"></p><div class="bar end"><button data-act="x">Cancel</button><button class="pri" form="nF">OK</button></div>`);
    $('#nF').onsubmit = e => { e.preventDefault(); const v = +$('#nV').value; if (!(v >= 0.5 && v <= 24)) return dlgErr('Enter hours between 0.5 and 24.'); closeDlg(); onOk(r2(v)); };
  }

  /* add / edit person */
  function rateFields(x, from) {
    x = x || { basis: 'month' };
    return `<label>Rate amount<input id="rA" type="number" min="0.01" step="0.01" inputmode="decimal" required value="${esc(x.amt ?? '')}"></label>
      <label>Rate is<select id="rB">${[['hour', 'per hour'], ['day', 'per day'], ['month', 'per month']].map(([k, l]) => `<option value="${k}" ${x.basis === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label id="rHl">Hours per day<input id="rH" type="number" min="0.5" max="24" step="0.5" inputmode="decimal" value="${esc(x.hpd ?? '')}"></label>
      <label id="rWl">Working days a month<input id="rW" type="number" min="1" max="31" step="1" inputmode="numeric" value="${esc(x.wdays ?? '')}"></label>
      <label>Starts from<input id="rF" type="date" required value="${esc(from)}"></label>
      <div class="full calc" id="rP" style="margin:0"></div>`;
  }
  function wireRate(compare) {
    const sync = () => {
      const b = $('#rB').value;
      $('#rHl').classList.toggle('hide', b === 'hour'); $('#rWl').classList.toggle('hide', b !== 'month');
      $('#rH').required = b !== 'hour'; $('#rW').required = b === 'month';
      const hr = C.hourly(readRate());
      let t = hr ? `<div><span>Hourly rate</span><b>${money(hr)}</b></div><div><span>8 hr duty pays</span><span>${money(hr * 8)}</span></div><div><span>10 hr duty pays</span><span>${money(hr * 10)}</span></div><div><span>12 hr duty pays</span><span>${money(hr * 12)}</span></div>` : '<div><span>Fill in the rate to see the hourly rate.</span></div>';
      if (compare && hr) { const old = C.hourly(compare); if (old) t += `<div class="t"><span>Change from ${money(old)}/hr</span><span>${hr >= old ? '+' : ''}${(((hr - old) / old) * 100).toFixed(1)}%</span></div>`; }
      $('#rP').innerHTML = t;
    };
    ['#rA', '#rB', '#rH', '#rW'].forEach(s => $(s).addEventListener('input', sync)); sync();
  }
  const readRate = () => ({ amt: $('#rA').value, basis: $('#rB').value, hpd: $('#rB').value === 'hour' ? ($('#rH').value || null) : $('#rH').value, wdays: $('#rB').value === 'month' ? $('#rW').value : null, from: $('#rF') ? $('#rF').value : '' });
  function profileFields(e) {
    e = e || {};
    return `<label>Name *<input id="eN" required maxlength="60" value="${esc(e.name || '')}" autocomplete="off"></label>
      <label>Work / duty<input id="eD" maxlength="80" value="${esc(e.desc || '')}" placeholder="Machine operator, helper, guard…"></label>
      <label>Employee code<input id="eC" maxlength="20" value="${esc(e.code || '')}"></label>
      <label>Phone<input id="eP" maxlength="20" inputmode="tel" value="${esc(e.phone || '')}"></label>
      <label>Joining date<input id="eJ" type="date" value="${esc(e.joined || '')}"></label>
      <label>Bank account or UPI<input id="eB" maxlength="80" value="${esc(e.bank || '')}"></label>
      <label class="full">Address<input id="eA" maxlength="160" value="${esc(e.addr || '')}"></label>`;
  }
  const readProfile = () => ({ name: $('#eN').value, desc: $('#eD').value, code: $('#eC').value, phone: $('#eP').value, joined: $('#eJ').value, bank: $('#eB').value, addr: $('#eA').value });
  function addEmpDlg() {
    openDlg(`<h3 id="dlgT">Add a person</h3><form id="eF" class="form" style="margin-top:14px">${profileFields()}
      <h3 class="full" style="margin-top:8px">Pay</h3><p class="note full" style="margin:0">What were they hired at, and for how many hours a day? The hourly rate is worked out for you.</p>${rateFields(null, today())}</form>
      <p class="err" id="dlgE" role="alert"></p><div class="bar end"><button data-act="x">Cancel</button><button class="pri" form="eF">Add person</button></div>`, true);
    wireRate();
    $('#eJ').addEventListener('change', () => { if ($('#eJ').value) $('#rF').value = $('#eJ').value; });
    $('#eF').onsubmit = ev => {
      ev.preventDefault();
      const id = C.newId(), rate = Object.assign(readRate(), { k: C.newId(), note: 'Joining rate' });
      if (tryChange({ t: 'emp', id, f: Object.assign(readProfile(), { rate }) }, 'Person added')) { closeDlg(); location.hash = '#person-' + id; }
    };
  }
  function editEmpDlg(id) {
    const e = S.emps[id];
    openDlg(`<h3 id="dlgT">Edit ${esc(e.name)}</h3><form id="eF" class="form" style="margin-top:14px">${profileFields(e)}</form><p class="note">To change pay, use <b>Increment</b> so the old rate stays on record.</p>
      <p class="err" id="dlgE" role="alert"></p><div class="bar end"><button data-act="x">Cancel</button><button class="pri" form="eF">Save</button></div>`, true);
    $('#eF').onsubmit = ev => { ev.preventDefault(); if (tryChange({ t: 'emp', id, f: readProfile() }, 'Saved')) closeDlg(); };
  }
  function incDlg(id, k) {
    const e = S.emps[id], old = k ? e.rates.find(r => r.k === k) : null, base = old || currentRate(e);
    const from = old ? old.from : C.localToday();
    openDlg(`<h3 id="dlgT">${old ? 'Edit rate' : 'Increment for ' + esc(e.name)}</h3><p class="note">Now: ${esc(termsOf(currentRate(e)))} = ${money(C.hourly(currentRate(e)))}/hr. The new rate applies from its start date; earlier days keep the old rate.</p>
      <form id="iF" class="form">${rateFields(base, from)}<label class="full">Note<input id="iN" maxlength="80" value="${esc(old ? old.note || '' : '')}" placeholder="Yearly increment, promotion…"></label></form>
      <p class="err" id="dlgE" role="alert"></p><div class="bar end"><button data-act="x">Cancel</button><button class="pri" form="iF">Save rate</button></div>`, true);
    wireRate(old ? null : base);
    $('#iF').onsubmit = ev => { ev.preventDefault(); if (tryChange({ t: 'rate', id, e: Object.assign(readRate(), { k: old ? old.k : C.newId(), note: $('#iN').value }) }, 'Rate saved')) closeDlg(); };
  }
  function leaveDlg(id) {
    const e = S.emps[id];
    openDlg(`<h3 id="dlgT">${esc(e.name)} is leaving</h3><p class="note">They stay in the records and ledger, but drop off daily marking and the pending list from the month after they leave.</p>
      <form id="lF" class="form"><label>Last working day<input id="lD" type="date" required value="${today()}"></label></form><p class="err" id="dlgE"></p>
      <div class="bar end"><button data-act="x">Cancel</button><button class="pri" form="lF">Mark as left</button></div>`);
    $('#lF').onsubmit = ev => { ev.preventDefault(); if (tryChange({ t: 'emp', id, f: { active: false, left: $('#lD').value } }, `${e.name} marked as left`)) closeDlg(); };
  }
  function delEmpDlg(id) {
    const e = S.emps[id];
    openDlg(`<h3 id="dlgT">Delete ${esc(e.name)} for good?</h3><p>This removes the person <b>and all their duties, advances and salary records</b>. It can't be undone except by restoring a backup. If they have just left, use <b>Mark as left</b> instead.</p>
      <form id="dF" class="form"><label>Type the name to confirm<input id="dN" autocomplete="off"></label></form><p class="err" id="dlgE"></p>
      <div class="bar end"><button data-act="x">Cancel</button><button class="warn" form="dF">Delete permanently</button></div>`);
    $('#dF').onsubmit = ev => { ev.preventDefault(); if ($('#dN').value.trim().toLowerCase() !== e.name.toLowerCase()) return dlgErr('The name does not match.'); if (tryChange({ t: 'empDel', id }, 'Deleted')) { closeDlg(); location.hash = '#people'; } };
  }

  /* advances, bonuses and deductions for one person-month */
  function monthDlg(id, m) {
    const e = S.emps[id], r = C.rec(S, id, m), c = C.monthCalc(e, r, m), lock = !!r.sal, ro = !canEdit() || lock;
    const defDate = m === curYM() ? today() : (m < curYM() ? `${m}-25` : `${m}-01`);
    openDlg(`<h3 id="dlgT">${esc(e.name)} · ${esc(mname(m))}</h3>
      ${lock ? '<p class="tag lock" style="padding:6px 10px">Salary is recorded for this month, so it is locked. Remove the salary record to change anything.</p>' : ''}
      <div class="calc"><div><span>Gross (${hrs(c.hours)} hrs)</span><span>${money(c.gross)}</span></div><div><span>+ Bonus</span><span>${money(c.bonus)}</span></div><div><span>− Deductions</span><span>${money(c.ded)}</span></div><div><span>− Advances</span><span>${money(c.adv)}</span></div><div class="t"><span>Net salary</span><span>${money(c.net)}</span></div></div>
      <h3>Advances</h3>
      ${r.adv.length ? `<table><tbody>${r.adv.map(a => `<tr><td>${esc(fmtD(a.date))}</td><td>${esc(a.note || '')}</td><td class="num"><b>${money(a.amt)}</b></td><td>${ro ? '' : `<button class="sm ghost" data-act="advDel" data-id="${esc(id)}" data-ym="${m}" data-k="${esc(a.k)}">Remove</button>`}</td></tr>`).join('')}</tbody></table>` : '<p class="note">No advance taken this month.</p>'}
      ${ro ? '' : `<form id="aF" class="form" style="margin-top:8px"><label>Amount<input id="aA" type="number" min="0.01" step="0.01" inputmode="decimal" required></label><label>Date<input id="aD" type="date" required value="${defDate}"></label><label>Note<input id="aN" maxlength="120" placeholder="Cash, UPI, medical…"></label><div><button class="pri">Add advance</button></div></form>`}
      <h3 style="margin-top:20px">Bonus and deductions</h3>
      ${r.adj.length ? `<table><tbody>${r.adj.map(a => `<tr><td><span class="tag ${a.kind === 'add' ? 'ok' : 'late'}">${a.kind === 'add' ? 'Bonus' : 'Deduction'}</span></td><td>${esc(a.label)}</td><td class="num"><b>${a.kind === 'add' ? '+' : '−'}${money(a.amt)}</b></td><td>${ro ? '' : `<button class="sm ghost" data-act="adjDel" data-id="${esc(id)}" data-ym="${m}" data-k="${esc(a.k)}">Remove</button>`}</td></tr>`).join('')}</tbody></table>` : '<p class="note">None.</p>'}
      ${ro ? '' : `<form id="jF" class="form" style="margin-top:8px"><label>Type<select id="jK"><option value="ded">Deduction</option><option value="add">Bonus</option></select></label><label>Amount<input id="jA" type="number" min="0.01" step="0.01" inputmode="decimal" required></label><label>Reason<input id="jL" maxlength="60" required placeholder="Canteen, damage, festival bonus…"></label><div><button class="pri">Add</button></div></form>`}
      <p class="err" id="dlgE" role="alert"></p><div class="bar end"><button data-act="x">Done</button></div>`, true);
    if (ro) return;
    $('#aF').onsubmit = ev => { ev.preventDefault(); const amt = $('#aA').value; if (tryChange({ t: 'adv', id, ym: m, e: { k: C.newId(), amt, date: $('#aD').value, note: $('#aN').value } }, advMsg(id, m, amt))) monthDlg(id, m); };
    $('#jF').onsubmit = ev => { ev.preventDefault(); if (tryChange({ t: 'adj', id, ym: m, e: { k: C.newId(), kind: $('#jK').value, amt: $('#jA').value, label: $('#jL').value } }, 'Saved')) monthDlg(id, m); };
  }
  function advQuickDlg(id, m) {
    const e = S.emps[id], c = C.monthCalc(e, C.rec(S, id, m), m);
    openDlg(`<h3 id="dlgT">Advance for ${esc(e.name)}</h3><p class="note">${esc(mname(m))}. Earned so far this month: <b>${money(c.gross)}</b> for ${hrs(c.hours)} hrs${c.adv ? `, advances already taken: <b>${money(c.adv)}</b>` : ''}. It will be taken off this month's salary.</p>
      <form id="aF" class="form"><label>Amount<input id="aA" type="number" min="0.01" step="0.01" inputmode="decimal" required></label><label>Date<input id="aD" type="date" required value="${today()}"></label><label class="full">Note<input id="aN" maxlength="120" placeholder="Cash, UPI…"></label></form>
      <p class="err" id="dlgE" role="alert"></p><div class="bar end"><button data-act="x">Cancel</button><button class="pri" form="aF">Save advance</button></div>`);
    $('#aF').onsubmit = ev => { ev.preventDefault(); const amt = $('#aA').value; if (tryChange({ t: 'adv', id, ym: m, e: { k: C.newId(), amt, date: $('#aD').value, note: $('#aN').value } }, advMsg(id, m, amt))) closeDlg(); };
  }
  /* gentle check only: the advance is still saved, the owner keeps it within salary */
  function advMsg(id, m, amt) {
    const c = C.monthCalc(S.emps[id], C.rec(S, id, m), m), after = r2(c.adv + (+amt || 0));
    return after > c.gross ? `Advance saved. Heads up: advances this month (${money(after)}) are more than earned so far (${money(c.gross)}).` : 'Advance saved';
  }
  function salDlg(id, m) {
    const e = S.emps[id], r = C.rec(S, id, m), c = C.monthCalc(e, r, m), ex = r.sal;
    const lines = c.lines.map(l => `<div><span>${hrs(l.hours)} hrs × ${money(l.rate)}${c.lines.length > 1 ? ` <small class="note">(from ${esc(fmtD(l.entry.from))})</small>` : ''}</span><span>${money(l.amt)}</span></div>`).join('') || '<div><span>No hours recorded</span><span>' + money(0) + '</span></div>';
    openDlg(`<h3 id="dlgT">Salary for ${esc(e.name)}</h3><p class="note">${esc(mname(m))} · due ${esc(fmtD(C.salDue(m)))}</p>
      <div class="calc">${lines}<div class="t"><span>Gross</span><span>${money(c.gross)}</span></div>${c.bonus ? `<div><span>+ Bonus</span><span>${money(c.bonus)}</span></div>` : ''}${c.ded ? `<div><span>− Deductions</span><span>${money(c.ded)}</span></div>` : ''}<div><span>− Advances (${r.adv.length})</span><span>${money(c.adv)}</span></div><div class="t"><span>Net salary</span><span>${money(c.net)}</span></div></div>
      ${c.net < 0 ? '<p class="err">Advances are more than earnings this month. Record 0 and carry the difference as a deduction next month if needed.</p>' : ''}
      <form id="sF" class="form"><label>Amount paid<input id="sA" type="number" min="0" step="0.01" inputmode="decimal" required value="${esc(ex ? ex.amt : Math.max(0, c.net))}"></label>
      <label>Date paid<input id="sD" type="date" required value="${esc(ex ? ex.date : today())}"></label>
      <label class="full">Note<input id="sN" maxlength="120" value="${esc(ex ? ex.note : '')}" placeholder="Cash, bank transfer, UPI…"></label></form>
      <p class="note">Saving locks this month's hours, advances and rate so the payslip stays as paid.</p>
      <p class="err" id="dlgE" role="alert"></p><div class="bar end">${ex ? '<button class="ghost" id="sDel">Remove salary record</button>' : ''}<span class="sp"></span><button data-act="x">Cancel</button><button class="pri" form="sF">${ex ? 'Save changes' : 'Record salary'}</button></div>`);
    $('#sF').onsubmit = ev => {
      ev.preventDefault();
      const v = { amt: $('#sA').value, date: $('#sD').value, note: $('#sN').value, hours: c.hours, gross: c.gross, bonus: c.bonus, ded: c.ded, adv: c.adv, net: c.net, terms: c.lines.map(l => `${hrs(l.hours)}h × ${r2(l.rate)}`).join(' + ') };
      if (tryChange({ t: 'sal', id, ym: m, v }, 'Salary recorded')) closeDlg();
    };
    const del = $('#sDel'); if (del) del.onclick = () => confirmDlg('Remove salary record?', `This unlocks ${esc(mname(m))} for ${esc(e.name)} so you can change hours or advances.`, 'Remove', () => change({ t: 'sal', id, ym: m, v: null }, 'Salary record removed'), true);
  }

  /* ---------- payslips, register, CSV ---------- */
  function slipHTML(id, m) {
    const e = S.emps[id], r = C.rec(S, id, m), c = C.monthCalc(e, r, m), s = r.sal, co = S.settings;
    const L = (l, v, b) => `<tr${b ? ' style="font-weight:700;border-top:2px solid #111"' : ''}><td style="padding:5px 8px">${l}</td><td style="padding:5px 8px;text-align:right;white-space:nowrap">${v}</td></tr>`;
    return `<div style="font:14px/1.5 Inter,Arial,sans-serif;max-width:680px;margin:0 auto;color:#111">
      <div style="display:flex;justify-content:space-between;gap:16px;border-bottom:3px solid #111;padding-bottom:10px">
        <div><img src="logo.png" alt="" style="height:38px;display:block;margin-bottom:4px"><div style="font:700 20px Arial;color:#111">${esc(co.company)}</div>${co.addr ? `<div style="font-size:12px">${esc(co.addr)}</div>` : ''}<div><b>Payslip · ${esc(mname(m))}</b></div></div>
        <div style="text-align:right"><b>${esc(e.name)}</b>${e.code ? ` (${esc(e.code)})` : ''}${e.desc ? '<br>' + esc(e.desc) : ''}<br><span style="font-size:12px">${esc(termsOf(C.rateOn(e, m + '-' + pad(C.daysIn(m)))))}</span></div></div>
      <p>Days worked: <b>${c.worked}</b> (8 hr: ${c.cnt[8]}, 10 hr: ${c.cnt[10]}, 12 hr: ${c.cnt[12]}, other: ${c.cnt.o}) · Absent: ${c.absent} · Leave: ${c.leave} · Hours paid: <b>${hrs(c.hours)}</b>${c.typed ? ' (typed total)' : ''}</p>
      <table style="width:100%;border-collapse:collapse">
      ${c.lines.map(l => L(`${hrs(l.hours)} hours × ${money(l.rate)}${c.lines.length > 1 ? ` (rate from ${esc(fmtD(l.entry.from))})` : ''}`, money(l.amt))).join('')}
      ${L('Gross pay', money(c.gross), 1)}
      ${r.adj.map(a => L(`${a.kind === 'add' ? 'Bonus' : 'Deduction'}: ${esc(a.label)}`, (a.kind === 'add' ? '+ ' : '− ') + money(a.amt))).join('')}
      ${r.adv.map(a => L(`Advance paid ${esc(fmtD(a.date))}${a.note ? ' · ' + esc(a.note) : ''}`, '− ' + money(a.amt))).join('') || L('Advance', '− ' + money(0))}
      ${L('Net salary', money(c.net), 1)}
      ${s ? L(`Paid on ${esc(fmtD(s.date))}${s.note ? ' · ' + esc(s.note) : ''}`, money(s.amt)) : L('Salary', 'Not yet paid (due ' + esc(fmtD(C.salDue(m))) + ')')}
      </table>
      <div style="display:flex;justify-content:space-between;margin-top:56px;gap:24px"><div style="border-top:1px solid #111;padding-top:4px;flex:1">Employer signature</div><div style="border-top:1px solid #111;padding-top:4px;flex:1">Employee signature</div></div></div>`;
  }
  function slipDlg(id, m) {
    openDlg(`<h3 id="dlgT">Payslip</h3><div class="slip" style="margin-top:12px">${slipHTML(id, m)}</div><div class="bar end"><button data-act="x">Close</button><button class="pri" id="pr">Print</button></div>`, true);
    $('#pr').onclick = () => doPrint(slipHTML(id, m));
  }
  function doPrint(html) { $('#printArea').innerHTML = html; window.print(); }
  function printSlips() {
    const rows = monthRows(ym).filter(e => { const c = C.monthCalc(e, C.rec(S, e.id, ym), ym); return c.hours || c.adv || c.r.sal; });
    if (!rows.length) return toast('Nobody has hours or payments this month.', true);
    doPrint(rows.map(e => `<div class="pb" style="padding:10px 0">${slipHTML(e.id, ym)}</div>`).join(''));
  }
  function printRegister() {
    const rows = monthRows(ym), N = C.daysIn(ym), co = S.settings;
    let t = `<h2 style="margin:0">${esc(co.company)} · Wage register · ${esc(mname(ym))}</h2>${co.addr ? `<p style="margin:2px 0">${esc(co.addr)}</p>` : ''}<table style="width:100%;border-collapse:collapse;margin-top:8px"><thead><tr><th>Name</th>`;
    for (let d = 1; d <= N; d++) t += `<th>${d}</th>`;
    t += `<th>Hrs</th><th>Rate/hr</th><th>Gross</th><th>Bonus</th><th>Ded.</th><th>Advance</th><th>Net</th><th>Paid</th><th>Sign</th></tr></thead><tbody>`;
    for (const e of rows) {
      const r = C.rec(S, e.id, ym), c = C.monthCalc(e, r, ym);
      t += `<tr><td>${esc(e.name)}</td>`;
      for (let d = 1; d <= N; d++) t += `<td>${esc(r.days[d] ?? '')}</td>`;
      t += `<td>${hrs(c.hours)}</td><td>${r2(c.rate)}</td><td>${r2(c.gross)}</td><td>${r2(c.bonus)}</td><td>${r2(c.ded)}</td><td>${r2(c.adv)}</td><td><b>${r2(c.net)}</b></td><td>${r.sal ? r2(r.sal.amt) : ''}</td><td style="min-width:60px"></td></tr>`;
    }
    doPrint(t + '</tbody></table>');
  }
  function exportCSV() {
    const q = v => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const head = ['Name', 'Code', 'Work', 'Month', 'Days worked', 'Absent', 'Leave', 'Hours', 'Hourly rate (month end)', 'Gross', 'Bonus', 'Deductions', 'Advances', 'Net salary', 'Salary paid', 'Paid on'];
    const rows = monthRows(ym).map(e => { const r = C.rec(S, e.id, ym), c = C.monthCalc(e, r, ym); return [e.name, e.code, e.desc, ym, c.worked, c.absent, c.leave, c.hours, r2(c.rate), c.gross, c.bonus, c.ded, c.adv, c.net, r.sal ? r.sal.amt : '', r.sal ? r.sal.date : '']; });
    const text = '﻿' + [head, ...rows].map(r => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = `payroll-${ym}.csv`; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------- search ---------- */
  function wireSearch() {
    const q = $('#q'), box = $('#qr');
    let sel = 0, hits = [];
    const show = () => {
      const t = q.value.trim();
      if (!t) { box.classList.add('hide'); return; }
      hits = empsSorted().filter(e => match(e, t)).slice(0, 12);
      sel = Math.min(sel, Math.max(0, hits.length - 1));
      box.innerHTML = hits.length ? hits.map((e, i) => `<button type="button" role="option" data-pid="${esc(e.id)}" class="${i === sel ? 'on' : ''}">${who(e, false)}</button>`).join('') : '<div class="note" style="padding:10px 12px">Nobody matches.</div>';
      box.classList.remove('hide');
    };
    const go = id => { q.value = ''; box.classList.add('hide'); location.hash = '#person-' + id; };
    q.addEventListener('input', () => { sel = 0; show(); });
    q.addEventListener('focus', show);
    q.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, hits.length - 1); show(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); show(); e.preventDefault(); }
      else if (e.key === 'Enter' && hits[sel]) { go(hits[sel].id); e.preventDefault(); }
      else if (e.key === 'Escape') { q.value = ''; box.classList.add('hide'); q.blur(); }
    });
    box.addEventListener('mousedown', e => { const b = e.target.closest('[data-pid]'); if (b) { e.preventDefault(); go(b.dataset.pid); } });
    q.addEventListener('blur', () => setTimeout(() => box.classList.add('hide'), 150));
  }

  /* ---------- events ---------- */
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act],[data-ym]');
    if (!b || !ME) return;
    const a = b.dataset.act, id = b.dataset.id;
    if (!a && b.dataset.ym) { ym = b.dataset.ym; render(); return; }
    switch (a) {
      case 'x': closeDlg(); break;
      case 'dayPrev': day = addDays(day, -1); render(); break;
      case 'dayNext': day = addDays(day, 1); render(); break;
      case 'dayToday': day = today(); render(); break;
      case 'mark': markDay(id, b.dataset.v === '' ? '' : (b.dataset.v === 'A' || b.dataset.v === 'L' ? b.dataset.v : +b.dataset.v)); break;
      case 'other': { const v = C.rec(S, id, day.slice(0, 7)).days[+day.slice(8)]; askNumber(`Hours for ${S.emps[id].name}`, 'Hours worked', typeof v === 'number' ? v : '', n => markDay(id, n)); break; }
      case 'markAll': {
        const m = day.slice(0, 7), d = +day.slice(8), v = b.dataset.v === 'A' ? 'A' : +b.dataset.v;
        const list = monthRows(m).filter(e => C.rec(S, e.id, m).days[d] === undefined && !isLocked(e.id, m)).map(e => [e.id, v]);
        if (list.length) change({ t: 'days', ym: m, d, list }, `Marked ${list.length} people`);
        break;
      }
      case 'brush': {
        const v = b.dataset.v;
        if (v === 'o') askNumber('Paint with other hours', 'Hours per day', typeof brush === 'number' && ![0, 8, 10, 12].includes(brush) ? brush : '', n => { brush = n; render(); });
        else { brush = v === 'A' || v === 'L' ? v : +v; render(); }
        break;
      }
      case 'cell': paintCell(id, +b.dataset.d); break;
      case 'useReg': change({ t: 'total', id, ym, v: null }); break;
      case 'month': monthDlg(id, b.dataset.ym || ym); break;
      case 'sal': salDlg(id, b.dataset.ym || ym); break;
      case 'slip': slipDlg(id, b.dataset.ym || ym); break;
      case 'advQuick': advQuickDlg(id, b.dataset.ym); break;
      case 'noAdv': change({ t: 'noAdv', id, ym: b.dataset.ym, v: true }, 'Marked as no advance'); break;
      case 'advDel': if (tryChange({ t: 'advDel', id, ym: b.dataset.ym, k: b.dataset.k }, 'Advance removed')) monthDlg(id, b.dataset.ym); break;
      case 'adjDel': if (tryChange({ t: 'adjDel', id, ym: b.dataset.ym, k: b.dataset.k }, 'Removed')) monthDlg(id, b.dataset.ym); break;
      case 'csv': exportCSV(); break;
      case 'printReg': printRegister(); break;
      case 'printSlips': printSlips(); break;
      case 'pf': peopleFilter = b.dataset.v; render(); break;
      case 'addEmp': addEmpDlg(); break;
      case 'editEmp': editEmpDlg(id); break;
      case 'inc': incDlg(id, b.dataset.k); break;
      case 'rateDel': confirmDlg('Remove this rate?', 'Days in its period will use the rate before it.', 'Remove', () => change({ t: 'rateDel', id, k: b.dataset.k }, 'Rate removed'), true); break;
      case 'leave': leaveDlg(id); break;
      case 'rejoin': change({ t: 'emp', id, f: { active: true, left: '' } }, 'Re-activated'); break;
      case 'delEmp': delEmpDlg(id); break;
      case 'goMonth': ym = b.dataset.ym; location.hash = '#pay'; break;
      case 'backup': ev.preventDefault(); location.href = '/api/backup'; break;
      case 'restorePick': $('#restoreFile').click(); break;
      case 'resetPw': resetPwDlg(id, b.dataset.n); break;
      case 'delUser': confirmDlg(`Delete account ${b.dataset.n}?`, 'They will be signed out and cannot sign in again. Payroll data is not affected.', 'Delete account', async () => { try { await call('POST', '/api/users/delete', { id }); toast('Account deleted'); loadAdmin(); } catch (e) { toast(e.message, true); } }, true); break;
    }
  });
  $('#ov').addEventListener('mousedown', e => { if (e.target.id === 'ov') closeDlg(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#ov').classList.contains('on')) { closeDlg(); return; }
    // Today view keyboard marking
    const row = e.target.closest && e.target.closest('.trow');
    if (!row || view !== 'today' || $('#ov').classList.contains('on') || e.ctrlKey || e.metaKey || e.altKey) return;
    const id = row.dataset.row, k = e.key.toLowerCase();
    const rows = $$('.trow'), i = rows.indexOf(row);
    const nid = rows[i + 1] ? rows[i + 1].dataset.row : null;
    const next = () => { const n = nid ? $(`.trow[data-row="${CSS.escape(nid)}"]`) : null; if (n) n.focus(); };
    if (k === 'arrowdown') { e.preventDefault(); next(); }
    else if (k === 'arrowup') { e.preventDefault(); if (rows[i - 1]) rows[i - 1].focus(); }
    else if (e.target !== row) return; // let buttons handle their own keys
    else if (!canEdit() || isLocked(id, day.slice(0, 7))) return;
    else if (k === '8') { markDay(id, 8); next(); }
    else if (k === '0' || k === '1') { markDay(id, 10); next(); }
    else if (k === '2') { markDay(id, 12); next(); }
    else if (k === 'a') { markDay(id, 'A'); next(); }
    else if (k === 'l') { markDay(id, 'L'); next(); }
    else if (k === 'o') { e.preventDefault(); const b = $('[data-act=other]', row); if (b) b.click(); }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); markDay(id, ''); }
  });
  document.addEventListener('change', async ev => {
    const t = ev.target;
    if (t.id === 'dayPick') { if (C.realDate(t.value)) { day = t.value; render(); } }
    else if (t.dataset.total) {
      const id = t.dataset.total, c = C.monthCalc(S.emps[id], C.rec(S, id, ym), ym), raw = t.value.trim();
      const v = raw === '' ? null : r2(raw);
      if (!c.typed && (v === null || v === c.sum)) { t.value = c.hours || ''; return; } // same as the register: nothing to change
      if (c.typed && v === c.hours) return;
      if (!change({ t: 'total', id, ym, v })) t.value = c.hours || '';
    }
    else if (t.id === 'suOpen') { try { await call('POST', '/api/signup-open', { open: t.checked }); toast(t.checked ? 'Sign-up is open' : 'Sign-up is closed'); } catch (e) { toast(e.message, true); t.checked = !t.checked; } }
    else if (t.dataset.role) { try { await call('POST', '/api/users/role', { id: t.dataset.role, role: t.value }); toast('Access updated'); } catch (e) { toast(e.message, true); } loadAdmin(); }
    else if (t.id === 'restoreFile' && t.files[0]) {
      const f = t.files[0]; t.value = '';
      let data; try { data = JSON.parse(await f.text()); } catch (e) { return toast('That file is not a backup file.', true); }
      confirmDlg('Replace all data with this backup?', `Everything now in the app will be replaced by <b>${esc(f.name)}</b>. The server keeps a copy of the current data first.`, 'Restore', async () => {
        try { const j = await call('POST', '/api/restore', { data }); S = j.data; VERSION = j.version; render(); toast('Backup restored'); } catch (e) { toast(e.message, true); }
      }, true);
    }
  });
  document.addEventListener('input', ev => {
    const t = ev.target;
    if (t.id === 'pq') { peopleQ = t.value; const pos = t.selectionStart; render(); const n = $('#pq'); n.focus(); n.setSelectionRange(pos, pos); }
    if (t.id === 'tq') { todayQ = t.value; const pos = t.selectionStart; render(); const n = $('#tq'); n.focus(); n.setSelectionRange(pos, pos); }
  });
  document.addEventListener('submit', async ev => {
    const f = ev.target;
    if (f.id === 'setF') { ev.preventDefault(); change({ t: 'set', f: { company: $('#sC').value, cur: $('#sK').value, addr: $('#sA').value } }, 'Settings saved'); }
    if (f.id === 'pwF') {
      ev.preventDefault();
      if ($('#p1').value !== $('#p2').value) return toast('The new passwords do not match.', true);
      try { await call('POST', '/api/password', { old: $('#p0').value, password: $('#p1').value }); f.reset(); toast('Password changed'); } catch (e) { toast(e.message, true); }
    }
  });
  function resetPwDlg(id, n) {
    openDlg(`<h3 id="dlgT">New password for ${esc(n)}</h3><p class="note">Tell them the new password; they can change it under Settings.</p><form id="rF" class="form"><label>New password<input id="rP1" type="text" minlength="8" required autocomplete="off"></label></form><p class="err" id="dlgE"></p><div class="bar end"><button data-act="x">Cancel</button><button class="pri" form="rF">Set password</button></div>`);
    $('#rF').onsubmit = async e => { e.preventDefault(); try { await call('POST', '/api/users/reset', { id, password: $('#rP1').value }); closeDlg(); toast('Password reset'); } catch (x) { dlgErr(x.message); } };
  }

  let tt;
  function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = (bad ? 'bad ' : '') + 'show'; t.style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => { t.classList.remove('show'); tt = setTimeout(() => { t.style.display = 'none'; }, 220); }, bad ? 6000 : Math.max(2600, String(m).length * 55)); }

  boot();
})();
