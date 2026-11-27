// AK Puantaj uçtan uca test — Firebase emülatörü üzerinde: firebase emulators:exec "node test/e2e.js"
const { chromium, devices } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ASSETS = path.join(__dirname, '..', 'app', 'src', 'assets');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const CONFIG = `window.AKP_CONFIG={firebase:{apiKey:'demo-key',authDomain:'demo-akp.firebaseapp.com',projectId:'demo-akp',appId:'1:1:web:1'},emulator:'127.0.0.1'};`;
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/config.js') { res.writeHead(200, { 'Content-Type': MIME['.js'] }); return res.end(CONFIG); }
  fs.readFile(path.join(ASSETS, p), (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); res.end(d); });
}).listen(5050);

let fails = 0;
function ok(cond, msg) { console.log((cond ? '  ✔ ' : '  ✘ ') + msg); if (!cond) fails++; }
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  async function newUser(name) {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    const p = await ctx.newPage();
    p.errors = [];
    p.on('pageerror', e => p.errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/permission|PERMISSION|insufficient|offline|Failed to load resource/i.test(m.text())) p.errors.push(m.text()); });
    await p.goto('http://127.0.0.1:5050/');
    p.shot = n => p.screenshot({ path: path.join(SHOTS, name + '-' + n + '.png') });
    return p;
  }
  const toastText = async p => (await p.textContent('#toast')) || '';
  // Firestore erişim denemesi: 'OK' veya hata kodu döner
  const tryFs = (p, code) => p.evaluate(async c => { const FB = window.FB, S = window.__AKP.S; try { await (new Function('FB', 'S', 'return (async()=>{' + c + '})()'))(FB, S); return 'OK'; } catch (e) { return e.code || String(e); } }, code);

  console.log('1) Yönetici kayıt olur');
  const A = await newUser('admin');
  await A.waitForSelector('[data-new]');
  await A.shot('01-login');
  await A.click('[data-login]'); ok((await toastText(A)).includes('telefon'), 'Boş telefonla giriş engellendi');
  await A.click('[data-new]');
  await A.fill('[name=firm]', 'Test İnşaat'); await A.fill('[name=name]', 'Murat Yönetici');
  await A.fill('[name=phone]', '0555 111 22 33'); await A.fill('[name=pw1]', 'gizli123'); await A.fill('[name=pw2]', 'gizli124');
  await A.click('[data-go]'); ok((await toastText(A)).includes('aynı değil'), 'Şifre tekrarı kontrol edildi');
  await A.fill('[name=pw2]', 'gizli123');
  await A.shot('02-register');
  await A.click('[data-go]');
  await A.waitForSelector('#tabbar button[data-tab=home]', { timeout: 20000 });
  ok(true, 'Yönetici firmayı oluşturdu ve ana ekrana geçti');
  await A.click('[data-act=demo]');
  await A.waitForFunction(() => window.__AKP.db().workers.length === 6, null, { timeout: 20000 });
  await sleep(800);
  ok(true, 'Örnek veri buluta yazıldı (6 personel)');
  await A.shot('03-home');
  await A.click('#topActions [data-go]'); await A.click('[data-a=users]');
  await A.waitForSelector('.code');
  const code = (await A.textContent('.code')).trim();
  ok(/^[A-Z0-9]{6}$/.test(code), 'Firma kodu üretildi: ' + code);
  await A.shot('04-users');

  console.log('2) Şef ve çalışan katılım isteği gönderir');
  const C = await newUser('chief'), W = await newUser('worker');
  for (const [p, nm, ph, want] of [[C, 'Kemal Şef', '0555 222 33 44', 'chief'], [W, 'Ahmet Yılmaz', '0555 000 00 10', 'worker']]) {
    await p.waitForSelector('[data-join]'); await p.click('[data-join]');
    await p.fill('[name=code]', 'XXXXXX'); await p.fill('[name=name]', nm); await p.fill('[name=phone]', ph);
    await p.fill('[name=pw1]', 'sifre123'); await p.fill('[name=pw2]', 'sifre123');
    await p.selectOption('[name=want]', want);
    await p.click('[data-go]'); await sleep(1200);
    ok((await toastText(p)).includes('Firma kodu bulunamadı'), nm + ': yanlış kod reddedildi');
    await p.fill('[name=code]', code.toLowerCase());
    await p.click('[data-go]');
    await p.waitForSelector('text=Onay bekleniyor', { timeout: 20000 });
    ok(true, nm + ': onay bekleme ekranında');
  }
  await W.shot('05-pending');
  // aynı numarayla ikinci kayıt
  const X = await newUser('dup');
  await X.waitForSelector('[data-join]'); await X.click('[data-join]');
  await X.fill('[name=code]', code); await X.fill('[name=name]', 'Sahte Kişi'); await X.fill('[name=phone]', '05552223344');
  await X.fill('[name=pw1]', 'abcdef'); await X.fill('[name=pw2]', 'abcdef'); await X.click('[data-go]'); await sleep(1500);
  ok((await toastText(X)).includes('zaten kayıtlı'), 'Aynı telefonla ikinci kayıt engellendi');
  ok(await tryFs(W, `await FB.getDocs(FB.collection(FB.db,'firms',S.firmId,'workers'))`) !== 'OK', 'Onay bekleyen kullanıcı personel listesini OKUYAMAZ');

  console.log('3) Yönetici onaylar');
  await A.waitForSelector('[data-uid] >> text=Kemal Şef');
  await A.shot('06-pending-list');
  await A.click('[data-uid]:has-text("Kemal Şef")');
  await A.selectOption('[name=role]', 'chief');
  const s1 = await A.evaluate(() => window.__AKP.db().sites.find(s => s.name.startsWith('Merkez')).id);
  await A.check(`[name=sites][value="${s1}"]`);
  await A.shot('07-approve-chief');
  await A.click('[data-save]');
  await sleep(500);
  await A.click('[data-uid]:has-text("Ahmet Yılmaz")');
  const sugg = await A.$eval('[name=worker]', s => s.options[s.selectedIndex].text);
  ok(sugg === 'Ahmet Yılmaz', 'Çalışan aynı telefonlu personel kaydıyla otomatik eşleştirildi');
  await A.shot('08-approve-worker');
  await A.click('[data-save]');

  console.log('4) Şantiye şefi');
  await C.waitForSelector('#tabbar button[data-tab=att]', { timeout: 20000 });
  ok((await C.$$('#tabbar button')).length === 4, 'Şefte 4 sekme var (Puantaj, Personel, Giderler, Hesabım)');
  await C.waitForFunction(() => document.querySelectorAll('[data-w]').length > 0, null, { timeout: 15000 });
  const chiefNames = await C.$$eval('.card[data-w]:not(.other) .bold', a => a.map(x => x.textContent));
  ok(chiefNames.length === 4 && !chiefNames.includes('Hasan Çelik'), 'Şefin ana listesinde kendi şantiyesindeki kişiler var: ' + chiefNames.join(', '));
  const otherNames = await C.$$eval('.card.other[data-w] .bold', a => a.map(x => x.textContent));
  ok(otherNames.includes('Hasan Çelik'), 'Diğer şantiyelerdeki personel ayrı bölümde listeleniyor: ' + otherNames.join(', '));
  await C.click('button[data-all=T]');
  await sleep(800);
  await C.shot('09-chief-att');
  const marked = await A.evaluate(() => { const d = window.__AKP.db(); const t = new Date(); const k = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); return Object.values(d.att[k] || {}).filter(e => e.s === 'T').length; });
  ok(marked >= 4, 'Şefin girdiği puantaj yöneticinin ekranına anında geldi (' + marked + ' tam)');
  await C.click('[data-tab=workers]'); await sleep(300);
  ok(!(await C.textContent('#view')).includes('₺'), 'Şef personel ücretlerini görmüyor');
  await C.click('[data-tab=money]'); await sleep(300);
  await C.click('.fab'); await C.fill('[name=amount]', '750'); await C.fill('[name=desc]', 'Su ve çay'); await C.click('[data-save]');
  await sleep(800);
  await C.shot('10-chief-exp');
  ok(await A.evaluate(() => window.__AKP.db().expenses.some(x => x.desc === 'Su ve çay' && x.byName === 'Kemal Şef')), 'Şefin gideri yöneticiye ulaştı');
  const s2 = await A.evaluate(() => window.__AKP.db().sites.find(s => s.name.startsWith('Sanayi')).id);
  const hasan = await A.evaluate(() => window.__AKP.db().workers.find(w => w.name === 'Hasan Çelik').id);
  const ahmet = await A.evaluate(() => window.__AKP.db().workers.find(w => w.name === 'Ahmet Yılmaz').id);
  ok(await tryFs(C, `await FB.getDoc(FB.doc(FB.db,'firms',S.firmId,'pay','${ahmet}'))`) !== 'OK', 'GÜVENLİK: şef ücret bilgisini okuyamaz');
  ok(await tryFs(C, `await FB.setDoc(FB.doc(FB.db,'firms',S.firmId,'att','${hasan}_2026-01_${s2}'),{worker:'${hasan}',ym:'2026-01',site:'${s2}',d:{'01':{s:'T'}}})`) !== 'OK', 'GÜVENLİK: şef başka şantiyeye puantaj yazamaz');
  ok(await tryFs(C, `await FB.getDocs(FB.collection(FB.db,'firms',S.firmId,'payments'))`) !== 'OK', 'GÜVENLİK: şef ödemeleri okuyamaz');
  ok(await tryFs(C, `await FB.getDocs(FB.collection(FB.db,'firms',S.firmId,'pay'))`) !== 'OK', 'GÜVENLİK: şef ücret listesini okuyamaz');
  ok(await tryFs(C, `await FB.updateDoc(FB.doc(FB.db,'firms',S.firmId,'members',S.user.uid),{role:'admin'})`) !== 'OK', 'GÜVENLİK: şef kendini yönetici yapamaz');

  console.log('5) Çalışan');
  await W.waitForSelector('#tabbar button[data-tab=me]', { timeout: 20000 });
  await W.waitForSelector('.cal-d.c', { timeout: 15000 });
  await sleep(500);
  const wv = await W.textContent('#view');
  ok(wv.includes('Ahmet Yılmaz') && wv.includes('Kalan alacağım'), 'Çalışan kendi puantaj ve hakediş ekranını görüyor');
  const meBal = await W.evaluate(() => { const d = window.__AKP.db(); return d.workers.length + '/' + d.payments.length; });
  ok(meBal === '1/1', 'Çalışanın elinde sadece kendi kaydı ve kendi ödemesi var (' + meBal + ')');
  await W.shot('11-worker-me');
  ok(await tryFs(W, `await FB.getDoc(FB.doc(FB.db,'firms',S.firmId,'pay','${hasan}'))`) !== 'OK', 'GÜVENLİK: çalışan başkasının ücretini okuyamaz');
  ok(await tryFs(W, `await FB.getDocs(FB.collection(FB.db,'firms',S.firmId,'att'))`) !== 'OK', 'GÜVENLİK: çalışan herkesin puantajını okuyamaz');
  ok(await tryFs(W, `await FB.getDocs(FB.collection(FB.db,'firms',S.firmId,'expenses'))`) !== 'OK', 'GÜVENLİK: çalışan giderleri okuyamaz');
  ok(await tryFs(W, `await FB.setDoc(FB.doc(FB.db,'firms',S.firmId,'att','${ahmet}_2026-01_${s1}'),{worker:'${ahmet}',ym:'2026-01',site:'${s1}',d:{'01':{s:'T'}}})`) !== 'OK', 'GÜVENLİK: çalışan kendi puantajını değiştiremez');
  ok(await tryFs(W, `await FB.getDocs(FB.query(FB.collection(FB.db,'firms',S.firmId,'att'),FB.where('worker','==','${ahmet}')))`) === 'OK', 'Çalışan kendi puantajını okuyabilir');
  // ödeme anlık yansıma
  await A.evaluate(id => { const FB = window.FB, S = window.__AKP.S; return FB.setDoc(FB.doc(FB.db, 'firms', S.firmId, 'payments', 'testpay'), { worker: id, type: 'avans', amount: 1234, date: new Date().toISOString().slice(0, 10), note: 'Test avans', method: 'Nakit', site: '' }); }, ahmet);
  await W.waitForSelector('text=Test avans', { timeout: 10000 });
  ok(true, 'Yöneticinin verdiği avans çalışanın ekranına anında düştü');

  console.log('6) Şifre değiştirme, çıkış, tekrar giriş');
  await W.click('[data-tab=account]');
  await W.fill('[name=old]', 'yanlis1'); await W.fill('[name=pw1]', 'yeni1234'); await W.fill('[name=pw2]', 'yeni1234'); await W.click('[data-pw]'); await sleep(1200);
  ok((await toastText(W)).includes('hatalı'), 'Yanlış mevcut şifre reddedildi');
  await W.fill('[name=old]', 'sifre123'); await W.click('[data-pw]'); await sleep(1500);
  ok((await toastText(W)).includes('değiştirildi'), 'Şifre değiştirildi');
  await W.click('[data-out]'); await W.click('[data-yes]');
  await W.waitForSelector('[data-login]');
  await W.fill('[name=phone]', '05550000010'); await W.fill('[name=pw]', 'sifre123'); await W.click('[data-login]'); await sleep(1500);
  ok((await toastText(W)).includes('hatalı'), 'Eski şifreyle giriş reddedildi');
  await W.fill('[name=pw]', 'yeni1234'); await W.click('[data-login]');
  await W.waitForSelector('#tabbar button[data-tab=me]', { timeout: 15000 });
  ok(true, 'Yeni şifreyle giriş yapıldı');

  console.log('7) Şifre sıfırlama (unutma senaryosu)');
  await A.click('[data-uid]:has-text("Ahmet Yılmaz")'); await A.click('[data-reset]'); await A.click('[data-yes]');
  await W.waitForSelector('text=firmadan çıkarıldı', { timeout: 15000 });
  ok(true, 'Sıfırlanan kullanıcının oturumu kapandı');
  await W.click('[data-out]'); await W.waitForSelector('[data-join]'); await W.click('[data-join]');
  await W.fill('[name=code]', code); await W.fill('[name=name]', 'Ahmet Yılmaz'); await W.fill('[name=phone]', '05550000010');
  await W.fill('[name=pw1]', 'tazesifre'); await W.fill('[name=pw2]', 'tazesifre'); await W.click('[data-go]');
  await W.waitForSelector('text=Onay bekleniyor', { timeout: 15000 });
  await A.waitForSelector('[data-uid]:has-text("Ahmet Yılmaz") >> text=İncele', { timeout: 10000 });
  await A.click('[data-uid]:has-text("Ahmet Yılmaz")'); await A.click('[data-save]');
  await W.waitForSelector('.cal-d.c', { timeout: 15000 });
  ok(true, 'Aynı numarayla yeni şifre alındı, onaydan sonra eski puantaj kayıtları geri geldi');

  console.log('8) Personel şantiyeler arası çalışabilir');
  await A.click('[data-tab=att]'); await A.click('[data-mode=day]');
  await A.selectOption('#attSite', s2); await sleep(400);
  ok(await A.$('.card.other[data-w="' + ahmet + '"]') !== null, 'Sanayi Deposu seçiliyken Merkez personeli "Diğer personel" bölümünde görünüyor');
  await A.click('.card.other[data-w="' + ahmet + '"] .st.T'); await sleep(800);
  const todayKey = await A.evaluate(() => { const t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); });
  const ent = await A.evaluate(([k, id]) => window.__AKP.db().att[k][id], [todayKey, ahmet]);
  ok(ent && ent.site === s2 && ent.s === 'T', 'Ahmet bugün Sanayi Deposu\'nda "Tam" olarak işlendi');
  ok(await A.$('.card[data-w="' + ahmet + '"]:not(.other)') !== null, 'Ahmet artık Sanayi Deposu listesinin üstünde');
  await A.shot('16-cross-site-day');
  await A.click('[data-mode=month]'); await A.selectOption('#attSite', s1); await sleep(400);
  const day = +todayKey.slice(8);
  ok(await A.$eval(`td[data-w="${ahmet}"][data-day="${day}"]`, td => td.classList.contains('oth')), 'Merkez çizelgesinde o gün "başka şantiyede" (·) görünüyor');
  await A.shot('17-cross-site-month');
  await A.click('[data-tab=reports]'); await A.click('[data-mode=sites]'); await A.selectOption('#rSite', ''); await sleep(300);
  const repSite2 = await A.evaluate(id => window.__AKP.db().workers.length, null);
  ok(repSite2 > 0, 'Şantiye raporu yüklendi');
  // şef (sadece Merkez) bu kaydı değiştiremez
  await C.click('[data-tab=att]'); await C.click('[data-mode=day]'); await sleep(800);
  ok(await C.$('.card.other[data-w="' + ahmet + '"]') !== null, 'Şefte Ahmet "diğer şantiyelerdeki personel" bölümüne geçti');
  await C.click('.card.other[data-w="' + ahmet + '"] .st.T'); await sleep(500);
  ok((await toastText(C)).includes('başka şantiyede') || (await toastText(C)).includes('yetkiniz'), 'Şef başka şantiyedeki kaydı değiştiremiyor');
  await C.shot('18-chief-cross');

  console.log('9) Yönetici ekranları');
  await A.click('[data-tab=att]'); await A.click('[data-mode=month]'); await sleep(400); await A.shot('12-admin-month');
  await A.click('[data-tab=reports]'); await sleep(400); await A.shot('13-admin-report');
  await A.click('[data-tab=home]'); await A.click('#topActions [data-go]'); await sleep(300); await A.shot('14-admin-settings');
  await A.click('[data-a=users]'); await sleep(300); await A.shot('15-admin-users');

  for (const [n, p] of [['admin', A], ['chief', C], ['worker', W]]) ok(!p.errors.length, n + ' sayfasında JS hatası yok ' + (p.errors.length ? JSON.stringify(p.errors.slice(0, 3)) : ''));
  await browser.close(); server.close();
  console.log(fails ? `\n${fails} TEST BAŞARISIZ` : '\nTÜM TESTLER GEÇTİ');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
