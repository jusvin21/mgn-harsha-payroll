/* Browser test: node scripts/e2e-browser.js (needs: npm i -D puppeteer-core, and Chrome; set CHROME=path if not /usr/bin/google-chrome). Screenshots go to /tmp/shots. */
const puppeteer = require('puppeteer-core');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const APP = require('path').join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-e2e-'));
const shots = '/tmp/shots'; fs.mkdirSync(shots, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('node', [APP + '/server.js'], { env: Object.assign({}, process.env, { PORT: '8765', DATA_DIR: dir }), stdio: 'inherit' });
  await sleep(800);
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', d => { errors.push('native dialog: ' + d.message()); d.dismiss(); });
  const U = 'http://127.0.0.1:8765/';
  const step = async (name, fn) => { try { await fn(); console.log('ok   ', name); } catch (e) { console.log('FAIL ', name, '-', e.message); errors.push(name + ': ' + e.message); await page.screenshot({ path: `${shots}/FAIL-${name.replace(/\W+/g, '_')}.png` }); } };
  const text = () => page.$eval('body', b => b.innerText);
  const type = async (sel, v) => { await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); };
  const click = async sel => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); await page.click(sel); await sleep(250); };
  const shot = async n => { await sleep(1300); return page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }); };

  await page.goto(U, { waitUntil: 'networkidle0' });
  await step('first run creates owner', async () => {
    await page.waitForSelector('#aN');
    await shot('00-setup');
    await type('#aN', 'Harsha'); await type('#aU', 'owner'); await type('#aP', 'secret123'); await type('#aP2', 'secret123');
    await click('#af button'); await page.waitForSelector('#main', { timeout: 5000 });
  });
  await step('empty today view', async () => { await sleep(300); if (!/No people yet/.test(await text())) throw new Error('no empty state'); });
  await step('add monthly person', async () => {
    await page.goto(U + '#people'); await sleep(300);
    await click('[data-act=addEmp]');
    await type('#eN', 'Ravi Kumar'); await type('#eD', 'Machine operator'); await type('#eC', 'E01'); await type('#eP', '9876543210');
    await page.select('#rB', 'month'); await type('#rA', 26000); await type('#rH', 10); await type('#rW', 26); await type('#rF', '01-11-2026');
    await page.$eval('#rF', el => { el.value = '2026-11-01'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    const prev = await page.$eval('#rP', el => el.innerText); if (!/100/.test(prev)) throw new Error('preview: ' + prev);
    await shot('01-add-person');
    await click('#dlg button.pri'); await sleep(500);
    const t = await text(); if (!/Ravi Kumar/.test(t) || !/Rate and increments/.test(t)) throw new Error('not on person page');
  });
  await step('add part-timer by day rate', async () => {
    await page.goto(U + '#people'); await sleep(300);
    await click('[data-act=addEmp]');
    await type('#eN', 'Sita Devi'); await type('#eD', 'Packing helper (part time)');
    await page.select('#rB', 'day'); await type('#rA', 600); await type('#rH', 4);
    await page.$eval('#rF', el => { el.value = '2026-11-01'; });
    await click('#dlg button.pri'); await sleep(500);
  });
  await step('duplicate name refused in dialog', async () => {
    await page.goto(U + '#people'); await sleep(300);
    await click('[data-act=addEmp]');
    await type('#eN', 'ravi kumar'); await type('#rA', 100); await page.select('#rB', 'hour');
    await click('#dlg button.pri');
    const e = await page.$eval('#dlgE', el => el.textContent); if (!/already/.test(e)) throw new Error('got: ' + e);
    await click('[data-act=x]');
  });
  await step('people tiles + filter', async () => {
    await shot('02-people');
    const n = await page.$$eval('.ptile', x => x.length); if (n !== 2) throw new Error('tiles ' + n);
    await type('#pq', 'pack'); await sleep(200);
    const m = await page.$$eval('.ptile', x => x.length); if (m !== 1) throw new Error('filtered ' + m);
    await page.$eval('#pq', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(200);
  });
  await step('today: tap and keyboard marking', async () => {
    await page.goto(U + '#today'); await sleep(300);
    const rows = await page.$$eval('.trow', r => r.map(x => x.dataset.row));
    await page.click(`.trow[data-row="${rows[0]}"] [data-act=mark][data-v="10"]`); await sleep(300);
    await page.focus(`.trow[data-row="${rows[1]}"]`); await page.keyboard.press('KeyA'); await sleep(300);
    const t = await text(); if (!/Present\s*1/.test(t) || !/Absent\s*1/.test(t)) throw new Error('summary wrong');
    await page.focus(`.trow[data-row="${rows[1]}"]`); await page.keyboard.press('Digit8'); await sleep(300);
    const v = await page.$eval(`.trow[data-row="${rows[1]}"] .val`, el => el.textContent); if (v !== '8h') throw new Error('kbd 8 gave ' + v);
    await shot('03-today');
  });
  await step('today: previous day + mark all', async () => {
    await click('[data-act=dayPrev]');
    await click('[data-act=markAll][data-v="12"]'); await sleep(300);
    const t = await text(); if (!/Present\s*2/.test(t)) throw new Error('mark all failed');
  });
  await step('register: paint November', async () => {
    await page.goto(U + '#register'); await sleep(300);
    await click('.months [data-ym="2026-11"]');
    await click('[data-act=brush][data-v="12"]');
    const ids = await page.$$eval('.grid tbody tr [data-act=cell][data-d="1"]', b => b.map(x => x.dataset.id));
    for (const d of [1, 2, 3]) { await page.click(`[data-act=cell][data-id="${ids[0]}"][data-d="${d}"]`); await sleep(120); }
    await click('[data-act=brush][data-v="A"]'); await page.click(`[data-act=cell][data-id="${ids[0]}"][data-d="4"]`); await sleep(200);
    await click('[data-act=brush][data-v="12"]'); await page.click(`[data-act=cell][data-id="${ids[0]}"][data-d="3"]`); await sleep(200); // tap again clears
    const v = await page.$$eval(`[data-act=cell][data-id="${ids[0]}"]`, b => b.slice(0, 4).map(x => x.textContent));
    if (v.join(',') !== '12,12,,A') throw new Error('cells ' + v);
    await shot('04-register');
  });
  await step('pay: typed total, advances, bonus, salary', async () => {
    await page.goto(U + '#pay'); await sleep(300);
    await click('.months [data-ym="2026-11"]');
    const ids = await page.$$eval('[data-total]', b => b.map(x => x.dataset.total));
    // Ravi: type 240 hours -> 24000 at 100/hr
    await type(`[data-total="${ids[0]}"]`, 240); await page.keyboard.press('Tab'); await sleep(500);
    await page.click(`[data-act=month][data-id="${ids[0]}"]`); await sleep(300);
    await type('#aA', 8000); await page.$eval('#aD', el => { el.value = '2026-11-25'; }); await type('#aN', 'Cash');
    await click('#aF button'); await sleep(300);
    await page.select('#jK', 'add'); await type('#jA', 500); await type('#jL', 'Festival bonus'); await click('#jF button'); await sleep(300);
    const calc = await page.$eval('#dlg .calc', el => el.innerText);
    if (!/16,500/.test(calc)) throw new Error('net in dialog: ' + calc);
    await shot('05-month-dialog');
    await click('[data-act=x]');
    await page.click(`[data-act=sal][data-id="${ids[0]}"]`); await sleep(300);
    const amt = await page.$eval('#sA', el => el.value); if (+amt !== 16500) throw new Error('salary default ' + amt);
    await click('#dlg button.pri'); await sleep(500);
    await shot('06-pay');
    // locked: total input disabled
    const dis = await page.$eval(`[data-total="${ids[0]}"]`, el => el.disabled); if (!dis) throw new Error('not locked');
  });
  await step('locked month refuses register edits', async () => {
    await page.goto(U + '#register'); await sleep(300);
    const dis = await page.$$eval('.grid tbody tr:first-child .cell', b => b.every(x => x.disabled));
    if (!dis) throw new Error('cells not disabled');
  });
  await step('increment and ledger', async () => {
    await page.goto(U + '#people'); await sleep(300);
    await page.click('.ptile'); await sleep(400);
    await click('[data-act=inc]');
    await type('#rA', 28600); await page.$eval('#rF', el => { el.value = '2026-11-15'; }); await type('#iN', 'Yearly');
    await click('#dlg button.pri'); await sleep(300);
    const e = await page.$eval('#dlgE', el => el.textContent).catch(() => '');
    if (!/already recorded/.test(e)) throw new Error('should refuse increment into paid month, got: ' + e);
    await page.$eval('#rF', el => { el.value = '2026-12-01'; });
    await click('#dlg button.pri'); await sleep(500);
    const t = await text(); if (!/\+10\.0%/.test(t) || !/Increment/.test(t) || !/Salary paid/.test(t)) throw new Error('ledger missing');
    await shot('07-person');
  });
  await step('payslip dialog', async () => {
    await click('[data-act=slip][data-ym="2026-11"]');
    const t = await page.$eval('.slip', el => el.innerText);
    if (!/Festival bonus/.test(t) || !/16,500/.test(t)) throw new Error('slip: ' + t.slice(0, 200));
    await shot('08-slip'); await click('[data-act=x]');
  });
  await step('pending view', async () => {
    await page.goto(U + '#pending'); await sleep(300);
    const t = await text();
    if (!/Salaries still to pay/.test(t) || !/Advances taken/.test(t)) throw new Error('pending view missing salary or advance record sections');
    await shot('09-pending');
    if (/Advance for|Pay advance|Advances not given/.test(t)) throw new Error('advances should not be listed as pending');
  });
  await step('global search', async () => {
    await page.click('#q'); await page.type('#q', 'sita'); await sleep(200);
    await page.keyboard.press('Enter'); await sleep(400);
    if (!/#person-/.test(page.url())) throw new Error('search did not open person');
  });
  await step('settings + activity + accounts', async () => {
    await page.goto(U + '#settings'); await sleep(800);
    const t = await text(); if (!/Recent changes/.test(t) || !/owner/.test(t)) throw new Error('settings');
    await shot('10-settings');
  });
  await step('second user signup is pending until approved', async () => {
    const p2 = await (await browser.createBrowserContext()).newPage();
    await p2.goto(U, { waitUntil: 'networkidle0' });
    await p2.click('#toSignup'); await sleep(200);
    await p2.type('#aN', 'Meena'); await p2.type('#aU', 'meena'); await p2.type('#aP', 'password1'); await p2.type('#aP2', 'password1');
    await p2.click('#af button'); await sleep(500);
    if (!/owner approves/.test(await p2.$eval('body', b => b.innerText))) throw new Error('no pending message');
    await page.goto(U + '#today'); await sleep(200); await page.evaluate(() => { location.hash = '#settings'; }); await sleep(1000);
    const badge = await page.$eval('#wc', el => el.textContent).catch(() => ''); if (badge !== '1') throw new Error('badge ' + badge);
    const sel = await page.$$eval('select[data-role]', s => s.map(x => x.value)); if (!sel.includes('pending')) throw new Error('not listed');
    await page.select('select[data-role]:not([disabled])', 'viewer'); await sleep(500);
    await p2.type('#aU', 'meena'); await p2.type('#aP', 'password1'); await p2.click('#af button'); await sleep(800);
    const t2 = await p2.$eval('body', b => b.innerText); if (!/Meena · viewer/.test(t2)) throw new Error('viewer could not sign in');
    const dis = await p2.$$eval('[data-act=mark]', b => b.length && b.every(x => x.disabled)); if (!dis) throw new Error('viewer can edit');
  });
  await step('mobile layout', async () => {
    await page.setViewport({ width: 390, height: 844, isMobile: true });
    for (const v of ['today', 'pay', 'people']) { await page.goto(U + '#' + v); await sleep(400); await shot('m-' + v);
      const w = await page.evaluate(() => document.documentElement.scrollWidth); if (w > 392) throw new Error(v + ' page wider than phone: ' + w); }
  });
  await step('dark mode renders', async () => {
    await page.setViewport({ width: 1280, height: 900 });
    await page.goto(U + '#today'); await sleep(300);
    if (await page.evaluate(() => document.documentElement.dataset.theme) !== 'light') throw new Error('default should be light');
    await shot('10-light');
    await page.click('#theme'); await sleep(200);
    if (await page.evaluate(() => document.documentElement.dataset.theme) !== 'dark') throw new Error('toggle did not switch');
    await page.goto(U + '#register'); await page.reload(); await sleep(500);
    if (await page.evaluate(() => document.documentElement.dataset.theme) !== 'dark') throw new Error('dark not remembered');
    await shot('11-dark');
    for (const v of ['today', 'pay', 'people']) { await page.goto(U + '#' + v); await sleep(300); await shot('11-dark-' + v); }
    await page.click('#theme'); await sleep(150);
  });
  console.log('\nERRORS:', errors.length ? errors : 'none');
  await browser.close(); srv.kill();
  process.exit(errors.length ? 1 : 0);
})();
