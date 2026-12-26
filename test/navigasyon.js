// AK Navigasyon testi: internete çıkmaz, bütün servisler taklit edilir.  Çalıştırma: node test/navigasyon.js [ekran görüntüsü klasörü]
const http = require('http'), fs = require('fs'), path = require('path'), G = require('../navigasyon/geo.js');
const KOK = path.join(__dirname, '../navigasyon'), RESIM = process.argv[2];
let hata = 0; const ok = (a, b) => { console.log((a ? '  ✓ ' : '  ✗ ') + b); if (!a) hata++; };

// Kadıköy yakınında basamaklı sahte yol: 1,5 km doğu, 1,2 km kuzey, 2 km doğu
const A = [29.03, 40.98], kx = 1 / (111320 * Math.cos(40.98 * Math.PI / 180)), ky = 1 / 111320;
const yol = []; for (let i = 0; i <= 30; i++) yol.push([A[0] + i * 50 * kx, A[1]]);
for (let i = 1; i <= 24; i++) yol.push([A[0] + 1500 * kx, A[1] + i * 50 * ky]);
for (let i = 1; i <= 40; i++) yol.push([A[0] + (1500 + i * 50) * kx, A[1] + 1200 * ky]);
const HEDEF = yol[yol.length - 1];
const adim = (type, modifier, name, distance, duration, x) => ({ name, distance, duration, maneuver: { type, modifier, ...x } });
const osrm = { code: 'Ok', routes: [{ duration: 420, distance: 4700, geometry: { coordinates: yol }, legs: [{ steps: [adim('depart', '', 'Bahariye Caddesi', 1500, 130), adim('turn', 'left', 'Söğütlü Çeşme Caddesi', 1200, 110), adim('roundabout', 'right', 'Fahrettin Kerim Gökay Caddesi', 2000, 180, { exit: 2 }), adim('arrive', '', '', 0, 0)] }] },
  { duration: 560, distance: 4700, geometry: { coordinates: [yol[0], [A[0], A[1] + 1200 * ky], [A[0] + 1500 * kx, A[1] + 1200 * ky], HEDEF] }, legs: [{ steps: [adim('depart', '', 'Rıhtım', 4700, 560), adim('arrive', '', '', 0, 0)] }] }] };
const kam = (id, m, y, tags) => ({ type: 'node', id, lon: A[0] + m * kx, lat: A[1] + y * ky, tags: { highway: 'speed_camera', ...tags } });
const radarlar = { elements: [kam(1, 900, 8, { maxspeed: '50' }), kam(2, 2600, 1206, { maxspeed: '70' }), kam(3, 700, 400, {}), { type: 'relation', id: 9, tags: { type: 'enforcement', enforcement: 'traffic_signals' }, members: [{ type: 'node', ref: 77, role: 'device', lon: A[0] + 1500 * kx, lat: A[1] + 600 * ky }] }] };
const tomtom = () => ({ routes: [{ summary: { lengthInMeters: 4700, travelTimeInSeconds: 900, trafficDelayInSeconds: 400 }, legs: [{ points: yol.map(p => ({ longitude: p[0], latitude: p[1] })) }],
  sections: [{ sectionType: 'TRAFFIC', startPointIndex: 10, endPointIndex: 20, magnitudeOfDelay: 3, simpleCategory: 'JAM', delayInSeconds: 400 }, { sectionType: 'SPEED_LIMIT', startPointIndex: 0, endPointIndex: 30, maxSpeedLimitInKmh: 50 }, { sectionType: 'TOLL_ROAD', startPointIndex: 60, endPointIndex: 70 }],
  guidance: { instructions: [{ routeOffsetInMeters: 0, travelTimeInSeconds: 0, maneuver: 'DEPART' }, { routeOffsetInMeters: 1500, travelTimeInSeconds: 500, maneuver: 'TURN_LEFT', street: 'Söğütlü Çeşme Caddesi' }, { routeOffsetInMeters: 2700, travelTimeInSeconds: 650, maneuver: 'ROUNDABOUT_CROSS', roundaboutExitNumber: 2 }, { routeOffsetInMeters: 4700, travelTimeInSeconds: 900, maneuver: 'ARRIVE' }] } }] });

// Küçük vektör karo (MVT) yazıcı: trafik çizgilerini TomTom biçiminde üretir
function karo(z, x, y, cizgiler) {
  const v = n => { const o = []; n = Math.floor(n); while (n > 127) { o.push(n % 128 + 128); n = Math.floor(n / 128); } o.push(n); return Buffer.from(o); };
  const b = (no, d) => Buffer.concat([v(no * 8 + 2), v(d.length), d]), u = (no, n) => Buffer.concat([v(no * 8), v(n)]), zz = n => n < 0 ? -n * 2 - 1 : n * 2, dz = a => Buffer.concat(a.map(v));
  const px = p => { const N = 2 ** z, f = p[1] * Math.PI / 180; return [Math.round(((p[0] + 180) / 360 * N - x) * 4096), Math.round(((1 - Math.asinh(Math.tan(f)) / Math.PI) / 2 * N - y) * 4096)]; };
  const deger = [], ozellik = cizgiler.map(c => { const g = c.c.map(px), k = [9, zz(g[0][0]), zz(g[0][1]), (g.length - 1) * 8 + 2]; for (let i = 1; i < g.length; i++) k.push(zz(g[i][0] - g[i - 1][0]), zz(g[i][1] - g[i - 1][1]));
    const d = Buffer.alloc(9); d[0] = 25; d.writeDoubleLE(c.v, 1); deger.push(d); const t = [0, deger.length - 1]; if (c.kapali) { deger.push(u(7, 1)); t.push(1, deger.length - 1); } return b(2, Buffer.concat([b(2, dz(t)), u(3, 2), b(4, dz(k))])); });
  return b(3, Buffer.concat([u(15, 2), b(1, Buffer.from('Traffic flow')), ...ozellik, b(3, Buffer.from('traffic_level')), b(3, Buffer.from('road_closure')), ...deger.map(d => b(4, d)), u(5, 4096)]));
}
module.exports = { karo };
function hesap() {
  console.log('Hesaplar');
  const [r] = G.osrmCevir(JSON.parse(JSON.stringify(osrm))), c = G.radarCevir(radarlar), rr = G.rotadakiRadarlar(r, c);
  ok(Math.abs(r.uzunluk - 4700) < 15, 'rota uzunluğu ' + Math.round(r.uzunluk));
  ok(r.steps.map(s => s.k).join() === 'basla,sol,kavsak,varis', 'manevralar');
  ok(rr.map(x => x.id).join() === 'n1,n77,n2', 'yalnızca rota üzerindeki radarlar, sırayla: ' + rr.map(x => x.id));
  ok(rr[1].t === 'isik' && rr[0].v === 50, 'radar türü ve sınırı');
  ok(Math.abs(G.kalanSure(r, 0) - 420) < 1 && Math.abs(G.kalanSure(r, r.uzunluk)) < 1, 'kalan süre');
  const s = G.takip(r, [A[0] + 1500 * kx + 10 * kx, A[1] + 300 * ky], { i: 30, along: 1500 }, 0); ok(Math.abs(s.along - 1800) < 10 && Math.abs(s.off - 10) < 1, 'konumu rotaya oturtma');
  ok(G.mesafeYaz(1240) === '1,2 km' && G.mesafeYaz(312) === '300 m' && G.mesafeYaz(990) === '950 m' && G.sureYaz(3900) === '1 sa 5 dk', 'Türkçe mesafe ve süre');
  ok(G.hizCoz('TR:urban') === 50 && G.hizCoz('none') === null && G.hizCoz('82') === 82, 'hız sınırı çözme');
  ok(G.gunduzMu(Date.UTC(2026, 5, 21, 10), 29, 41) && !G.gunduzMu(Date.UTC(2026, 11, 21, 18), 29, 41), 'gece/gündüz');
  const t = G.tomtomCevir(tomtom())[0]; ok(t.toll && t.delay === 400 && Math.abs(t.traffic[0].a - 500) < 5 && t.limits[0].v === 50 && t.steps[2].exit === 2, 'TomTom cevabı');
  const v = G.valhallaCevir({ trip: { summary: { time: 60, has_toll: true }, legs: [{ shape: '_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI', maneuvers: [{ type: 1, length: 1, time: 30 }, { type: 26, roundabout_exit_count: 3, length: 1, time: 30 }, { type: 4, length: 0, time: 0 }] }] } })[0];
  ok(Math.abs(v.coords[0][1] - 38.5) < 1e-6 && v.steps[1].exit === 3 && v.toll, 'Valhalla cevabı');
  const k = G.radarCevir({ elements: [{ type: 'relation', id: 5, tags: { type: 'enforcement', enforcement: 'average_speed', maxspeed: '90' }, members: [{ role: 'from', lon: yol[2][0], lat: yol[2][1] }, { role: 'to', lon: yol[25][0], lat: yol[25][1] }] }] });
  const kr = G.rotadakiRadarlar(r, k)[0]; ok(kr && Math.round(kr.along) === 100 && Math.round(kr.bitis) === 1250, 'ortalama hız koridoru');
  ok(!G.rotadakiRadarlar(G.hazirla({ coords: r.coords.slice().reverse() }), k).length, 'ters yönde koridor sayılmaz');
}

const RED = { pbf: false };
async function ortam(senaryo, ev) {
  const { chromium } = require('playwright'), TIP = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png' };
  const srv = http.createServer((q, c) => { let f = decodeURIComponent(q.url.split('?')[0]); if (f === '/') f = '/index.html'; if (f === '/radarlar.json' && ev) { c.writeHead(200, { 'content-type': 'application/json' }); return c.end(JSON.stringify({ z: Date.now(), c: G.radarCevir(radarlar) })); } fs.readFile(path.join(KOK, f), (e, d) => { c.writeHead(e ? 404 : 200, { 'content-type': TIP[path.extname(f)] || 'text/plain' }); c.end(e ? '' : d); }); }).listen(0);
  await new Promise(r => srv.once('listening', r)); const url = 'http://localhost:' + srv.address().port + '/';
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const cx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', permissions: ['geolocation'], geolocation: { longitude: A[0], latitude: A[1], accuracy: 8 } });
  const istek = [], J = o => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
  const kotu = '<img src=x onerror=window.__xss=1>';
  await cx.route(u => !u.href.startsWith(url) && /^http/.test(u.protocol), r => {
    const u = r.request().url(), g = decodeURIComponent((r.request().postData() || '').replace(/\+/g, ' ')); istek.push(u + ' ' + g);
    if (/openfreemap/.test(u)) { const f = yol.map((p, i) => i ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [yol[i - 1], p] } } : null).filter(Boolean); return r.fulfill(J({ version: 8, sources: { y: { type: 'geojson', data: { type: 'FeatureCollection', features: f } } }, layers: [{ id: 'z', type: 'background', paint: { 'background-color': /dark/.test(u) ? '#1b2420' : '#e6ebe4' } }, { id: 'y', type: 'line', source: 'y', paint: { 'line-color': '#fff', 'line-width': 20 } }] })); }
    if (/photon.*reverse/.test(u)) return r.fulfill(J({ features: [{ properties: { street: 'Test Sokak', housenumber: '5', city: 'İstanbul' }, geometry: { coordinates: HEDEF } }] }));
    if (/bozuk/.test(u) && /photon/.test(u)) return r.abort();
    if (/nominatim/.test(u)) return r.fulfill(J([{ name: 'Yedek Yer', display_name: 'Yedek Yer, Kadıköy, İstanbul', lat: '40.99', lon: '29.05' }]));
    if (/photon/.test(u)) return r.fulfill(J({ features: [{ properties: { name: 'Göztepe Parkı', district: 'Kadıköy', city: 'İstanbul' }, geometry: { coordinates: HEDEF } }, { properties: { name: kotu, city: kotu }, geometry: { coordinates: HEDEF } }] }));
    if (/project-osrm/.test(u)) return r.fulfill(J(osrm));
    if (/calculateRoute/.test(u)) return r.fulfill(J(tomtom()));
    if (/incidentDetails/.test(u)) return r.fulfill(J({ incidents: [] }));
    if (/api.tomtom.com\/search/.test(u)) return /YANLIS/.test(u) ? r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, body: '{}' }) : r.fulfill(J({ results: [] }));
    if (/overpass/.test(u)) return r.fulfill(J(/speed_camera/.test(g) ? radarlar : /"maxspeed"/.test(g) ? { elements: [{ tags: { highway: 'primary', maxspeed: '50' }, geometry: yol.map(p => ({ lon: p[0], lat: p[1] })) }] } : /fuel/.test(g) ? { elements: [{ type: 'node', id: 4, lon: yol[60][0], lat: yol[60][1], tags: { amenity: 'fuel', name: 'Örnek Petrol' } }] } : { elements: [] }));
    const kr = /flow\/relative\/(\d+)\/(\d+)\/(\d+)\.pbf/.exec(u);
    if (kr) return RED.pbf ? r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, body: '' }) : r.fulfill({ status: 200, contentType: 'application/x-protobuf', headers: { 'access-control-allow-origin': '*' }, body: karo(+kr[1], +kr[2], +kr[3], [{ c: yol.slice(0, 31), v: 1 }, { c: yol.slice(30, 55), v: 0.5 }, { c: yol.slice(54, 75), v: 0.2 }, { c: yol.slice(74), v: 0, kapali: true }]) });
    if (/tile\/sat/.test(u)) return r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (/tile\/flow/.test(u)) return r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
    return r.abort();
  });
  const p = await cx.newPage(); p.setDefaultTimeout(8000); const js = []; p.on('pageerror', e => js.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|status of 40[34]|AJAXError: +\(?403/.test(m.text())) js.push(m.text()); });
  if (ev) await p.addInitScript(y => { if (!localStorage['aknav.yerler']) localStorage['aknav.yerler'] = JSON.stringify({ ev: y, is: null, fav: [] }); }, { ad: 'Göztepe Parkı', alt: 'Kadıköy', lng: HEDEF[0], lat: HEDEF[1] });
  await p.addInitScript(() => { window.__simMs = 70; window.__soz = []; const s = SpeechSynthesis.prototype.speak; SpeechSynthesis.prototype.speak = function (u) { window.__soz.push(u.text); }; });
  const cek = async ad => { if (RESIM) await p.screenshot({ path: path.join(RESIM, ad + '.png') }); };
  const metin = s => p.locator(s).innerText();

  await p.goto(url + '?'); await p.waitForFunction(() => window.__nav && window.__nav.S.konum); await p.waitForTimeout(1800);
  await senaryo({ p, istek, cek, metin });
  ok(!js.length, 'JavaScript hatası yok ' + [...new Set(js)].join(' | '));
  await b.close(); srv.close();
}
async function ekranlar({ p, istek, cek, metin }) {
  await p.tap('#ayarAc'); await p.selectOption('#a-tema', 'acik'); await p.tap('[data-e=tamKapat]'); await p.waitForTimeout(900);
  ok(istek.some(x => /speed_camera/.test(x)), 'görünen alanın radarları istendi');
  await cek('gez');
  await p.tap('#araAc'); await p.fill('#q', 'bozuk sunucu'); await p.tap('[data-e=yedekAra]'); await p.waitForSelector('text=Yedek Yer'); ok(true, 'arama sunucusu düşünce yedek arama');
  await p.fill('#q', 'göztepe'); await p.waitForSelector('text=Göztepe Parkı'); await cek('ara');
  ok(!(await p.evaluate(() => window.__xss)), 'dışarıdan gelen metin HTML olarak çalışmıyor');
  await p.fill('#q', '40.9900, 29.0500'); await p.waitForSelector('text=Koordinat'); await p.fill('#q', 'göztepe'); await p.tap('text=Göztepe Parkı');
  await p.waitForTimeout(500); await cek('yer');
  await p.tap('[data-e=kaydet]'); await p.tap('#ortu [data-v=ev]'); ok(await p.evaluate(() => JSON.parse(localStorage['aknav.yerler']).ev.ad === 'Göztepe Parkı'), 'ev adresi kaydı');
  await p.tap('[data-e=yolTarifi]'); await p.waitForSelector('text=3 radar'); await p.waitForTimeout(1000); await cek('rota');
  ok(/7 dk/.test(await metin('#panel')) && /Trafik hesaba katılmadı/.test(await metin('#panel')), 'rota seçenekleri; trafik yoksa açıkça yazıyor');
  ok(await p.locator('.sec').count() === 2, 'iki seçenek');
  await p.tap('[data-e=adimlar]'); await cek('adimlar'); ok(await p.locator('.sat').count() === 7, 'adımlar ve radarlar listesi'); await p.tap('[data-e=tamKapat]');

  console.log('Sürüş (önizleme)');
  await p.tap('[data-e=izle]'); await p.waitForSelector('#radarUyari.var'); await p.waitForTimeout(700); await cek('nav-radar');
  ok(/Hız radarı/.test(await metin('#radarUyari')) && /50/.test(await metin('#radarUyari')), 'radar uyarısı');
  ok(/Söğütlü/.test(await metin('#tabelaS')), 'tabela sıradaki sokağı gösteriyor');
  ok(await metin('#sinirLv') === '50', 'hız sınırı levhası');
  await p.tap('#durakDg'); await p.tap('.kay [data-v=benzin]'); await p.waitForSelector('text=Örnek Petrol'); ok(true, 'yol üstünde benzinlik'); await p.tap('[data-e=tamKapat]');
  await p.waitForSelector('text=Vardın', { timeout: 60000 });
  const soz = await p.evaluate(() => window.__soz); console.log('    ' + soz.filter(x => x.trim()).join(' | '));
  ok(soz.some(x => /sola dönün, Söğütlü/.test(x)) && soz.some(x => /2\. çıkıştan/.test(x)) && soz.some(x => /kırmızı ışık/.test(x)) && soz.includes('Hedefinize vardınız.'), 'sesli yönlendirme');
  await p.tap('[data-e=gez]');
}
async function surus({ p, istek, cek, metin }) {
  ok(!istek.some(x => /speed_camera/.test(x)), 'yayınla gelen liste varken radar sunucusuna gidilmiyor');
  console.log('Trafik anahtarı');
  await p.tap('#trafikDg'); await cek('trafik-anahtar'); await p.fill('#anahtar', 'YANLIS'); await p.tap('[data-e=anahtar]'); await p.waitForSelector('text=kabul etmedi'); ok(true, 'yanlış anahtar reddediliyor');
  await p.fill('#anahtar', 'DOGRU'); await p.tap('[data-e=anahtar]'); await p.waitForSelector('text=Canlı trafik açıldı'); await p.waitForTimeout(800);
  const renk = () => p.evaluate(() => { const m = window.__nav.map(); return m.queryRenderedFeatures(undefined, { layers: ['trafik', 'trafik-kapali'].filter(l => m.getLayer(l)) }).map(f => f.properties.traffic_level); });
  await p.waitForFunction(() => window.__nav.map().isStyleLoaded()); ok((await renk()).includes(1), 'trafik çizgileri haritada'); await cek('trafik');
  ok(!istek.some(x => /tile\/flow/.test(x) && /thickness/.test(x)), 'geçersiz trafik ayarı gönderilmiyor');
  await p.tap('#cipler [data-v=ev]'); await p.waitForSelector('text=7 dk trafik'); await p.waitForTimeout(1000); await cek('rota-trafik'); ok(/ücretli yol var/.test(await metin('#panel')), 'trafik gecikmesi ve ücretli yol');

  console.log('Gerçek sürüş');
  await p.tap('[data-e=basla]');
  const git = (x, y, h, v) => p.evaluate(([x, y, h, v]) => window.__nav.onKonum({ p: [x, y], brg: h, hiz: v, acc: 8, z: Date.now() }), [x, y, h, v]);
  await git(A[0] + 200 * kx, A[1], 90, 20); await git(A[0] + 400 * kx, A[1], 90, 25);
  ok(await p.locator('#hizKt.asim').count() === 1, 'hız aşımı gösteriliyor (90/50)');
  await p.waitForTimeout(600); await cek('nav-hizli');
  const once = istek.filter(x => /calculateRoute/.test(x)).length;
  for (let i = 0; i < 4; i++) await git(A[0] + (500 + i * 20) * kx, A[1] - 300 * ky, 180, 14);
  await p.waitForTimeout(500); ok(istek.filter(x => /calculateRoute/.test(x)).length === once + 1, 'yoldan çıkınca yeniden hesaplıyor (tek istek)');
  ok(istek.some(x => /vehicleHeading=180/.test(x)), 'gidiş yönü gönderiliyor');
  await p.tap('[data-e=bitir]'); await p.waitForTimeout(700);

  console.log('Hedefsiz sürüş ve bildirim');
  await p.tap('[data-e=serbest]'); await git(A[0] + 500 * kx, A[1], 90, 16); await git(A[0] + 516 * kx, A[1], 90, 16); await p.waitForTimeout(400);
  ok(await p.locator('#radarUyari.var').count() === 1, 'hedefsiz radar uyarısı'); await cek('serbest');
  await git(A[0] + 1000 * kx, A[1], 90, 16); await git(A[0] + 1016 * kx, A[1], 90, 16); ok(await p.locator('#radarUyari.var').count() === 0, 'geçince uyarı kapanıyor');
  await p.tap('#bildirDg'); await cek('bildir'); await p.tap('[data-e=bildir][data-v=mobil]'); ok(await p.evaluate(() => JSON.parse(localStorage['aknav.bildirimler']).length === 1), 'bildirim kaydı');
  await p.tap('[data-e=bitir]'); await p.waitForTimeout(3600);
  await p.tap('#ayarAc'); await p.selectOption('#a-tema', 'koyu'); await cek('ayarlar'); await p.tap('[data-e=tamKapat]'); await p.tap('#cipler [data-v=ev]'); await p.waitForSelector('.sec'); await p.waitForTimeout(1200); await cek('koyu');
  await p.tap('[data-e=izle]'); await p.waitForTimeout(2500); await cek('koyu-nav');
  await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(700); await cek('yatay');
  await p.setViewportSize({ width: 390, height: 844 }); await p.tap('[data-e=bitir]'); await p.waitForTimeout(600);
  await p.tap('#gorDg'); await p.tap('[data-e=gorunum][data-v="2b"]'); await p.waitForTimeout(1200); ok(await p.evaluate(() => window.__nav.map().getPitch() < 1), 'düz harita');
  await p.tap('#gorDg'); await cek('gorunum'); await p.tap('[data-e=gorunum][data-v="3b"]'); await p.waitForTimeout(1200); ok(await p.evaluate(() => window.__nav.map().getPitch() > 50), '3B harita');
  await p.tap('#gorDg'); await p.tap('[data-e=gorunum][data-v="uydu"]'); await p.waitForSelector('text=Uydu görüntüsü alınamadı'); ok(await p.evaluate(() => window.__nav.ayar.gorunum === '3b'), 'uydu reddedilirse 3B haritaya dönüyor');
  RED.pbf = true; await p.evaluate(() => { const a = JSON.parse(localStorage['aknav.ayar']); a.trafik = true; localStorage['aknav.ayar'] = JSON.stringify(a); }); await p.reload(); await p.waitForTimeout(3000);
  ok(istek.some(x => /flow\/relative0-dark\/.*\.png/.test(x)), 'çizgi karolar reddedilirse resim karolara geçiyor');
}
if (require.main === module) { hesap();
Promise.all([ortam(ekranlar), ortam(surus, true)]).catch(e => { console.error(e); hata++; }).finally(() => { console.log(hata ? hata + ' HATA' : 'Hepsi geçti'); process.exit(hata ? 1 : 0); });
}
