/* AK Navigasyon: ekranlar, harita ve sürüş. Hesap geo.js'te, ağ istekleri veri.js'te. */
(function () {
'use strict';
const $ = id => document.getElementById(id), G = Geo, V = Veri;
const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const ikon = n => `<svg class="i"><use href="#s-${n}"/></svg>`;
const oku = (k, v) => { try { const x = JSON.parse(localStorage.getItem('aknav.' + k)); return x == null ? v : x; } catch (e) { return v; } };
const yaz = (k, v) => { try { localStorage.setItem('aknav.' + k, JSON.stringify(v)); } catch (e) { bildir('Telefonun hafızası dolu, kaydedilemedi.'); } };

const ayar = Object.assign({ key: '', tema: 'oto', ses: true, uyari: 'oto', tolerans: 5, trafik: false, radar: true, ucretsiz: false, otoyolsuz: false, isik: true, gorunum: '3b' }, oku('ayar', {}));
const ayarYaz = () => yaz('ayar', ayar);
let yerler = oku('yerler', { ev: null, is: null, fav: [] }), gecmis = oku('gecmis', []), bildirimler = oku('bildirimler', []), gizli = oku('gizli', []);

const S = { mod: 'gez', konum: null, yer: null, rotalar: [], secili: 0, duraklar: [], along: 0, izle: true, radarlar: [] };
let map, stilHazir = false, koyu = false;

/* ---------- Küçük yardımcılar ---------- */
let bildirZ;
function bildir(m, ms) { const b = $('bildiri'); b.textContent = m; b.classList.add('var'); clearTimeout(bildirZ); bildirZ = setTimeout(() => b.classList.remove('var'), ms || 3500); }
function mod(m) { S.mod = m; document.body.dataset.mod = m; }
function panel(html) { $('panel').innerHTML = html; $('panel').scrollTop = 0; olc(); }
function olc() { document.documentElement.style.setProperty('--panelH', $('panel').offsetHeight + 'px'); }
new ResizeObserver(olc).observe($('panel'));
// iPhone'da ana ekrandan açılınca sayfa ekrandan kısa kalabiliyor; o zaman alt güvenli boşluk ikinci kez eklenmesin
function altBosluk() { const tam = navigator.standalone || matchMedia('(display-mode: standalone)').matches; document.documentElement.classList.toggle('kisa', !!tam && innerHeight > innerWidth && Math.max(screen.height, screen.width) - innerHeight > 20); }
altBosluk(); addEventListener('resize', altBosluk);

/* Ses: konuşma + uyarı sesi. iPhone ilk sesi yalnızca dokunuşla açtığı için sesAc() düğmelerden çağrılır. */
let ac, trSes = null;
const sesBul = () => { if (window.speechSynthesis) trSes = speechSynthesis.getVoices().find(v => /^tr/i.test(v.lang)) || null; };
if (window.speechSynthesis) { sesBul(); speechSynthesis.onvoiceschanged = sesBul; }
function sesAc() {
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume(); } catch (e) { }
  if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
}
function soyle(m, acil) {
  if (!ayar.ses || !window.speechSynthesis) return;
  if (acil) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(m); u.lang = 'tr-TR'; if (trSes) u.voice = trSes; u.rate = 1.03;
  speechSynthesis.speak(u);
}
function bip(n) {
  if (!ayar.ses || !ac || ac.state !== 'running') return;
  for (let i = 0; i < n; i++) { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.22; o.frequency.value = 980; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.17); }
}
let kilit;
async function ekranAcik(a) { try { if (a) { if (!kilit || kilit.released) kilit = await navigator.wakeLock.request('screen'); } else if (kilit) { kilit.release(); kilit = null; } } catch (e) { } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && suruste()) ekranAcik(true); });
const suruste = () => S.mod === 'nav' || S.mod === 'serbest';

/* ---------- Manevra okları ---------- */
const OK = {
  duz: 'M12 21V4M6 10l6-6 6 6', sag: 'M7 21v-8a4 4 0 0 1 4-4h9M15 4l5 5-5 5', 'hafif-sag': 'M8 21v-7l9-9M10 5h7v7', 'keskin-sag': 'M7 21V5l11 11M18 9v7h-7',
  'tut-sag': 'M9 21v-5c0-4 7-4 7-9V4M11 9l5-5 5 5M9 14V4', 'cikis-sag': 'M7 21V3M7 17c0-5 10-4 10-10M12 11l5-5 5 5', udonus: 'M17 21V9a5 5 0 0 0-10 0v9M3 14l4 4 4-4',
  katil: 'M12 21V4M6 10l6-6 6 6M20 21c0-5-8-4-8-9', kavsak: 'M12 22v-4M12 18a7 7 0 1 1 7-7M16 8.500l3 3 3-3', feribot: 'M4 14h16l-2.500 5h-11zM7 14V8h10v6M12 8V4', durak: 'M12 21s6-6 6-11a6 6 0 0 0-12 0c0 5 6 11 6 11zM12 10h.01', varis: 'M6 21V4M6 5h12l-3 4 3 4H6', basla: 'M12 21V4M6 10l6-6 6 6'
};
function okSvg(s) {
  const sol = /sol$/.test(s.k), k = sol ? s.k.replace('sol', 'sag') : s.k;
  return `<svg class="ok${sol ? ' ters' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${OK[k] || OK.duz}"/></svg>` + (s.k === 'kavsak' && s.exit ? `<span class="okn">${+s.exit}</span>` : '');
}

/* ---------- Radar ve bildirim türleri ---------- */
const SAAT = 36e5;
const TUR = {
  radar: { ad: 'Hız radarı', sim: 'radar', oku: 'hız radarı' }, isik: { ad: 'Kırmızı ışık kamerası', sim: 'isik', oku: 'kırmızı ışık kamerası' }, ortalama: { ad: 'Ortalama hız koridoru', sim: 'ort', oku: 'ortalama hız koridoru başlıyor' },
  mobil: { ad: 'Mobil radar', sim: 'radar', oku: 'mobil radar bildirimi', omur: 4 * SAAT }, kaza: { ad: 'Kaza', sim: 'uyari', oku: 'kaza bildirimi', omur: 2 * SAAT },
  calisma: { ad: 'Yol çalışması', sim: 'uyari', oku: 'yol çalışması', omur: 14 * 24 * SAAT }, kapali: { ad: 'Yol kapalı', sim: 'kapali', oku: 'yol kapalı' }, tehlike: { ad: 'Yolda tehlike', sim: 'uyari', oku: 'yolda tehlike', omur: 6 * SAAT }
};
const kameraMi = t => t === 'radar' || t === 'isik' || t === 'ortalama' || t === 'mobil';
function tumRadarlar() {
  const n = Date.now(), t = bildirimler.filter(b => TUR[b.t] && (!TUR[b.t].omur || n - b.z < TUR[b.t].omur));
  if (t.length !== bildirimler.length) { bildirimler = t; yaz('bildirimler', t); }
  return V.radarlar().filter(c => !gizli.includes(c.id) && (ayar.isik || c.t !== 'isik')).concat(t);
}
// Levha simgeleri tuvale çizilir; hem haritada hem listede kullanılır
function levhaCiz(t, v) {
  const c = document.createElement('canvas'); c.width = c.height = 92; const x = c.getContext('2d'); x.scale(2, 2); x.lineCap = x.lineJoin = 'round';
  const sim = TUR[t].sim;
  if (sim === 'kapali') { x.beginPath(); x.arc(23, 23, 19, 0, 7); x.fillStyle = '#fff'; x.fill(); x.beginPath(); x.arc(23, 23, 17, 0, 7); x.fillStyle = '#d0271d'; x.fill(); x.fillStyle = '#fff'; x.fillRect(12, 19.5, 22, 7); return c; }
  if (sim === 'uyari') {
    x.beginPath(); x.moveTo(23, 6); x.lineTo(42, 39); x.lineTo(4, 39); x.closePath(); x.lineWidth = 7; x.strokeStyle = '#d0271d'; x.stroke(); x.fillStyle = '#fff'; x.fill();
    x.strokeStyle = '#111'; x.fillStyle = '#111'; x.lineWidth = 3;
    if (t === 'kaza') { x.beginPath(); x.moveTo(17, 23); x.lineTo(29, 34); x.moveTo(29, 23); x.lineTo(17, 34); x.stroke(); }
    else if (t === 'calisma') { // kürekle çalışan işçi
      x.lineWidth = 2.4; x.beginPath(); x.arc(22.5, 17.5, 2, 0, 7); x.fill(); x.beginPath(); x.moveTo(22, 21); x.lineTo(19.5, 28); x.lineTo(16, 35); x.moveTo(19.5, 28); x.lineTo(23.5, 35); x.moveTo(21.5, 23); x.lineTo(26, 27); x.stroke();
      x.lineWidth = 1.6; x.beginPath(); x.moveTo(17, 24); x.lineTo(30, 33); x.stroke(); x.beginPath(); x.moveTo(27, 35.5); x.lineTo(31, 30.5); x.lineTo(35, 35.5); x.fill(); }
    else { x.beginPath(); x.moveTo(23, 19); x.lineTo(23, 27); x.moveTo(23, 33); x.lineTo(23, 33.1); x.stroke(); }
    return c;
  }
  x.beginPath(); x.arc(23, 23, 18, 0, 7); x.fillStyle = t === 'mobil' ? '#ffe28a' : '#fff'; x.fill(); x.lineWidth = 5.5; x.strokeStyle = '#d0271d'; x.stroke();
  x.fillStyle = x.strokeStyle = '#111';
  if (sim === 'isik') { ['#d0271d', '#f0a51b', '#2fa84f'].forEach((r, i) => { x.beginPath(); x.arc(23, 14 + i * 9, 3.6, 0, 7); x.fillStyle = r; x.fill(); }); }
  else if (v) { x.font = '800 ' + (v > 99 ? 15 : 18) + 'px Manrope,system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(v, 23, 24); }
  else { x.fillRect(12, 17, 15, 10); x.beginPath(); x.moveTo(27, 21); x.lineTo(34, 17); x.lineTo(34, 27); x.lineTo(27, 23); x.fill(); x.fillRect(17, 27, 3, 6); }
  if (sim === 'ort') { x.fillStyle = '#1f6feb'; x.beginPath(); x.arc(37, 37, 8, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = '800 13px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('Ø', 37, 37.5); }
  return c;
}
const levhaResim = (t, v) => levhaCiz(t, v).toDataURL();

/* ---------- Harita ---------- */
const YEDEK = { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' } }, layers: [{ id: 'z', type: 'background', paint: { 'background-color': '#dfe6e2' } }, { id: 'osm', type: 'raster', source: 'osm' }] };
const FC = f => ({ type: 'FeatureCollection', features: f });
const cizgi = (c, p) => ({ type: 'Feature', properties: p || {}, geometry: { type: 'LineString', coordinates: c } });
const nokta = (c, p) => ({ type: 'Feature', properties: p || {}, geometry: { type: 'Point', coordinates: c } });

function temaHesapla() {
  if (ayar.tema !== 'oto') return ayar.tema === 'koyu';
  const p = S.konum ? S.konum.p : [32.85, 39.93]; return !G.gunduzMu(Date.now(), p[0], p[1]);
}
async function stilYukle() {
  const k = koyu;
  let stil;
  try {
    const c = new AbortController(); setTimeout(() => c.abort(), 9000);
    const r = await fetch('https://tiles.openfreemap.org/styles/liberty', { signal: c.signal }); if (!r.ok) throw 0; stil = await r.json();
  } catch (e) { stil = YEDEK; }
  if (k !== koyu) return; // bu arada tema değişti
  if (stil !== YEDEK) for (const l of stil.layers) { // yer adlarını Türkçe göster
    const t = l.layout && l.layout['text-field'];
    if (t && /name/.test(JSON.stringify(t)) && !/"ref"/.test(JSON.stringify(t))) l.layout['text-field'] = ['coalesce', ['get', 'name:tr'], ['get', 'name']];
  }
  if (stil !== YEDEK) { const P = k ? PALET.koyu : PALET.acik; haritaBoya(stil, P, k); bina3b(stil, P, k); if (ayar.gorunum === 'uydu' && ayar.key) uyduKur(stil); }
  stilHazir = false; map.setStyle(stil, { diff: false });
}
/* Harita görünümü: yollar bilerek renksiz tutulur ki trafik renkleri ve rota öne çıksın */
const PALET = {
  acik: { zemin: '#f2f4f3', mahalle: '#e9edeb', yesil: '#cfe6cf', okul: '#ebe9df', saglik: '#f6e3e3', su: '#a5d0e8', bina: '#dde1e0', yol: ['#ffffff', '#ffffff', '#ffffff', '#a9bccd'], kenar: ['#d5dbd9', '#c3cbc9', '#aebabd', '#7f97ab'], ray: '#c3c9c8', sinir: '#9aa7a5',
    yazi: '#1f2b2a', yolYazi: '#4a5856', suYazi: '#33718f', hale: '#ffffff' },
  koyu: { zemin: '#1c2529', mahalle: '#202b2f', yesil: '#1d3530', okul: '#252f31', saglik: '#312b31', su: '#0e3048', bina: '#2b373c', yol: ['#3b484e', '#4b5a61', '#5d6e76', '#5c7f9d'], kenar: ['#182023', '#151d20', '#12191c', '#101c26'], ray: '#39464b', sinir: '#5f7178',
    yazi: '#f0f5f5', yolYazi: '#b7c6ca', suYazi: '#7fb4d1', hale: '#161e21' }
};
function haritaBoya(stil, P, koyuMu) {
  const sinif = id => /motorway/.test(id) ? 3 : /trunk|primary/.test(id) ? 2 : /secondary|tertiary|_link/.test(id) ? 1 : 0;
  for (const l of stil.layers) {
    const p = l.paint = l.paint || {}, y = l.layout = l.layout || {}, id = l.id; let c = null;
    if (l.type === 'raster' || p['fill-pattern']) { y.visibility = 'none'; continue; }
    if (l.type === 'background') c = P.zemin;
    else if (l.type === 'symbol') {
      if (/arrow/.test(id)) { p['icon-opacity'] = 0.45; continue; }
      if (/shield/.test(id)) continue; // yol numarası levhaları kendi renginde kalsın
      if (/^poi/.test(id)) p['icon-opacity'] = koyuMu ? 0.8 : 0.9;
      Object.assign(p, { 'text-color': /^water/.test(id) ? P.suYazi : /^(highway|poi)/.test(id) ? P.yolYazi : P.yazi, 'text-halo-color': P.hale, 'text-halo-width': 1.5, 'text-halo-blur': 0.3 });
      continue;
    }
    else if (/^building/.test(id)) { c = P.bina; if (l.type === 'fill-extrusion') p['fill-extrusion-opacity'] = koyuMu ? 0.75 : 0.65; else delete p['fill-outline-color']; }
    else if (/^water/.test(id)) c = P.su;
    else if (/residential/.test(id)) c = P.mahalle;
    else if (/park|wood|grass|pitch|track$|cemetery/.test(id) && !/service/.test(id)) c = P.yesil;
    else if (/school/.test(id)) c = P.okul; else if (/hospital/.test(id)) c = P.saglik;
    else if (/^aeroway|sand|ice/.test(id)) c = P.mahalle;
    else if (/rail/.test(id)) c = P.ray;
    else if (/^boundary/.test(id)) c = P.sinir;
    else if (/^(road|bridge|tunnel)_/.test(id)) { c = (/casing/.test(id) ? P.kenar : P.yol)[sinif(id)]; if (/path/.test(id) && !/casing/.test(id)) p['line-opacity'] = 0.5; }
    if (c) p[l.type + '-color'] = c;
  }
}
/* Gerçekçi 3B: pencereli cepheler, çatılar, gölge, ufuk. Yükseklikler OpenStreetMap'ten; bilinmeyenler (5 m) üç katlı sayılır. */
const CEPHE = { acik: [['#e9dfcf', '#d8cbb6'], ['#d9dcdd', '#c3c9cc'], ['#c9d3da', '#aebcc6']], koyu: [['#3a4247', '#2f373c'], ['#38434a', '#2c373e'], ['#31414d', '#263541']] };
const yukseklik = ['case', ['==', ['get', 'render_height'], 5], 9, ['get', 'render_height']];
const ucBoyut = () => ayar.gorunum !== '2b';
const gezEgim = () => ucBoyut() ? 55 : 0;
function bina3b(stil, P, koyuMu) {
  const i = stil.layers.findIndex(l => l.id === 'building-3d'); if (i < 0) return;
  const asil = stil.layers[i], duz = stil.layers.find(l => l.id === 'building');
  if (!ucBoyut()) { stil.layers.splice(i, 1); if (duz) delete duz.maxzoom; return; }
  const o = { source: asil.source, 'source-layer': asil['source-layer'], filter: asil.filter }, ad = koyuMu ? 'koyu' : 'acik', taban = ['get', 'render_min_height'];
  const kat = (a, b, c) => ['step', yukseklik, a, 16, b, 40, c], buyu = v => ['interpolate', ['linear'], ['zoom'], 14, 0, 14.8, v];
  const cati = koyuMu ? kat('#5a4640', '#434d52', '#3f4c56') : kat('#b98a78', '#c4c2bc', '#b4bec5');
  stil.layers.splice(i, 1,
    { ...o, id: 'bina-golge', type: 'fill', minzoom: 14.5, paint: { 'fill-color': koyuMu ? '#05090b' : '#4a5560', 'fill-opacity': koyuMu ? 0.4 : 0.22, 'fill-translate': ['interpolate', ['exponential', 2], ['zoom'], 14.5, ['literal', [1, 1]], 18, ['literal', [14, 12]]], 'fill-translate-anchor': 'map' } },
    { ...o, id: 'bina-uzak', type: 'fill-extrusion', minzoom: 14, maxzoom: 15.5, paint: { 'fill-extrusion-color': kat(...CEPHE[ad].map(c => c[0])), 'fill-extrusion-height': buyu(yukseklik), 'fill-extrusion-base': buyu(taban), 'fill-extrusion-vertical-gradient': true } },
    { ...o, id: 'bina-cephe', type: 'fill-extrusion', minzoom: 15.5, paint: { 'fill-extrusion-pattern': kat(...[0, 1, 2].map(n => 'cephe-' + ad + '-' + n)), 'fill-extrusion-height': yukseklik, 'fill-extrusion-base': taban, 'fill-extrusion-vertical-gradient': true } },
    { ...o, id: 'bina-cati', type: 'fill-extrusion', minzoom: 14.8, paint: { 'fill-extrusion-color': cati, 'fill-extrusion-height': ['+', yukseklik, 0.7], 'fill-extrusion-base': yukseklik } });
}
// Bir kat/bir pencere deseni: gündüz camda gök yansıması, gece bazı pencerelerde ışık
function cepheCiz(ad, n) {
  const c = document.createElement('canvas'), B = 64; c.width = c.height = B; const x = c.getContext('2d'), [duvar, cizgi] = CEPHE[ad][n], koyuMu = ad === 'koyu';
  x.fillStyle = duvar; x.fillRect(0, 0, B, B);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const isik = koyuMu && (i * 7 + j * 5 + n * 3) % 6 === 0, a = i * 16, b = j * 16;
    x.fillStyle = isik ? '#f3cf82' : koyuMu ? '#1a2530' : ['#7e93a3', '#6f8a9d', '#7fa3bb'][n];
    if (n === 2) x.fillRect(a + 1, b + 2, 14, 11); else { x.fillRect(a + 4, b + 4, 8, 8); if (!isik) { x.fillStyle = koyuMu ? '#24323e' : '#a9bcc8'; x.fillRect(a + 4, b + 4, 8, 2); } }
    x.fillStyle = cizgi; x.fillRect(a, b + 15, 16, 1);
  }
  return x.getImageData(0, 0, B, B);
}
function ufuk() {
  const u = ayar.gorunum === 'uydu';
  map.setSky(koyu ? { 'sky-color': '#0b1722', 'horizon-color': '#2c4255', 'fog-color': '#1c2529', 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75, 'atmosphere-blend': 0 }
    : { 'sky-color': '#6fb1e4', 'horizon-color': '#dcebf4', 'fog-color': u ? '#c9d6dc' : '#e8eef0', 'sky-horizon-blend': 0.8, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75, 'atmosphere-blend': 0 });
  map.setLight({ anchor: 'map', position: [1.3, 215, 40], color: koyu ? '#c9dcf0' : '#fff8ec', intensity: koyu ? 0.35 : 0.42 });
}
/* Uydu zemini TomTom anahtarıyla gelir; üstünde yollar ince, adlar okunur kalır */
function uyduKur(stil) {
  stil.sources.uydu = { type: 'raster', tiles: [V.uyduKaro(ayar.key)], tileSize: 256, maxzoom: 19, attribution: '© TomTom' };
  const kalan = stil.layers.filter(l => l.type === 'background' || l.type === 'symbol' || /^boundary|^bina/.test(l.id) || /^(road|bridge)_/.test(l.id) && !/casing|rail|path|pattern/.test(l.id));
  for (const l of kalan) {
    if (l.type === 'line' && /^(road|bridge)_/.test(l.id)) l.paint['line-opacity'] = 0.28;
    if (l.type === 'symbol' && l.paint['text-color']) Object.assign(l.paint, { 'text-color': '#ffffff', 'text-halo-color': '#0d1518' });
  }
  kalan.splice(1, 0, { id: 'uydu', type: 'raster', source: 'uydu', paint: koyu ? { 'raster-brightness-max': 0.6, 'raster-saturation': -0.2 } : {} });
  stil.layers = kalan;
}
function temaUygula() {
  const k = temaHesapla(); document.documentElement.dataset.tema = k ? 'koyu' : 'acik';
  if (k !== koyu || !map.style) { koyu = k; stilYukle(); }
}
const TR_KATMAN = ['trafik', 'trafik-kenar', 'trafik-kapali'];
let trafikResme = false, trafikHata = 0;
function trafikEkle(ustu) {
  const gor = { visibility: ayar.trafik ? 'visible' : 'none' };
  if (trafikResme) {
    map.addSource('trafik', { type: 'raster', tiles: [V.trafikResim(ayar.key, koyu)], tileSize: 512, minzoom: 6, maxzoom: 18, attribution: '© TomTom' });
    map.addLayer({ id: 'trafik', type: 'raster', source: 'trafik', layout: gor }, ustu); return;
  }
  map.addSource('trafik', { type: 'vector', tiles: [V.trafikCizgi(ayar.key)], minzoom: 6, maxzoom: 15, attribution: '© TomTom' });
  const kapali = ['any', ['==', ['get', 'road_closure'], true], ['==', ['get', 'road_closure'], 'true']], sv = ['to-number', ['get', 'traffic_level'], 1];
  const y = { 'line-cap': 'round', 'line-join': 'round', ...gor }, gen = (a, b, c) => ['interpolate', ['exponential', 1.4], ['zoom'], 7, a, 13, b, 18, c];
  // Tek çizgili yolda iki yön üst üste binmesin diye her yön kendi sağına kaydırılır
  const kay = ['interpolate', ['exponential', 1.4], ['zoom'], 11, 0, 13, 1.6, 18, 7], o = { source: 'trafik', 'source-layer': 'Traffic flow', type: 'line' };
  map.addLayer({ ...o, id: 'trafik-kenar', filter: ['!', kapali], layout: y, paint: { 'line-color': koyu ? '#10181b' : '#ffffff', 'line-width': gen(1.8, 4.6, 12), 'line-offset': kay, 'line-opacity': 0.8 } }, ustu);
  map.addLayer({ ...o, id: 'trafik', filter: ['!', kapali], layout: { ...y, 'line-sort-key': ['-', 1, sv] }, paint: { 'line-color': ['step', sv, '#8f1210', 0.15, '#e0362c', 0.35, '#f5a623', 0.75, koyu ? '#2fb566' : '#27a657'], 'line-width': gen(1.2, 3, 8), 'line-offset': kay } }, ustu);
  map.addLayer({ ...o, id: 'trafik-kapali', filter: kapali, minzoom: 11, layout: { ...y, 'line-cap': 'butt' }, paint: { 'line-color': '#8f1210', 'line-width': gen(1.2, 3, 7), 'line-dasharray': [1.5, 1] } }, ustu);
}
// Trafik karosu reddedilirse önce diğer biçim denenir, o da olmazsa kullanıcıya neden söylenir
function trafikHatasi(e) {
  const k = e.error && e.error.status; if (!stilHazir || !k || k === 404) return;
  if (e.sourceId === 'uydu') { if (ayar.gorunum === 'uydu') { ayar.gorunum = '3b'; ayarYaz(); stilYukle(); bildir(k === 429 ? 'Günlük kota doldu, uydu kapatıldı.' : 'Uydu görüntüsü alınamadı (TomTom kodu ' + k + '), 3B haritaya dönüldü.', 7000); } return; }
  if (e.sourceId !== 'trafik') return;
  if (!trafikResme && k !== 429 && k !== 401) { trafikResme = true; stilYukle(); return; }
  if (Date.now() - trafikHata > 12e4) { trafikHata = Date.now(); bildir(k === 429 ? 'Günlük trafik kotası doldu, renkler yarın geri gelir.' : 'Trafik renkleri alınamadı (TomTom kodu ' + k + ').', 7000); }
}
function katmanlar() {
  const L = map.getStyle().layers, son = L.reduce((n, l, i) => l.type === 'symbol' ? n : i, -1), ustu = (L.slice(son + 1).find(l => l.type === 'symbol') || {}).id; // yolların üstü, yazıların altı
  const yerde = (L.find(l => l.id === 'bina-golge') || { id: ustu }).id; // trafik yerde kalsın, binalar önünü kapatabilsin
  ufuk();
  const src = (id, d) => map.addSource(id, { type: 'geojson', data: d || FC([]) });
  if (ayar.key) {
    trafikEkle(yerde);
  }
  src('rota'); src('gecilen'); src('sikisik'); src('radar'); src('olay'); src('koridor');
  const yuv = { 'line-cap': 'round', 'line-join': 'round' }, gen = (a, b) => ['interpolate', ['linear'], ['zoom'], 8, a, 17, b];
  const R = koyu ? ['#4c93ff', '#0b2a57', '#51655c'] : ['#1f6feb', '#0c3f91', '#94a79e'];
  map.addLayer({ id: 'rota-kenar', type: 'line', source: 'rota', layout: yuv, paint: { 'line-color': ['case', ['get', 'on'], R[1], koyu ? '#2d3a34' : '#6d8077'], 'line-width': gen(6, 18) } }, ustu);
  map.addLayer({ id: 'rota', type: 'line', source: 'rota', layout: yuv, paint: { 'line-color': ['case', ['get', 'on'], R[0], R[2]], 'line-width': gen(4, 13) } }, ustu);
  map.addLayer({ id: 'sikisik', type: 'line', source: 'sikisik', layout: yuv, paint: { 'line-color': ['match', ['get', 'sev'], 1, '#f0a51b', 2, '#ef6c1a', '#d93025'], 'line-width': gen(4, 13) } }, ustu);
  map.addLayer({ id: 'gecilen', type: 'line', source: 'gecilen', layout: yuv, paint: { 'line-color': koyu ? '#51655c' : '#a9b8b0', 'line-width': gen(4, 13) } }, ustu);
  map.addLayer({ id: 'koridor', type: 'line', source: 'koridor', layout: yuv, paint: { 'line-color': '#d0271d', 'line-width': 3, 'line-dasharray': [1, 2] } }, ustu);
  map.addLayer({ id: 'olay-cizgi', type: 'line', source: 'olay', filter: ['==', ['geometry-type'], 'LineString'], layout: { ...yuv, visibility: ayar.trafik ? 'visible' : 'none' }, paint: { 'line-color': ['match', ['get', 'tur'], 'kapali', '#c21f16', '#e8871e'], 'line-width': gen(2, 6), 'line-dasharray': [1.6, 1.1] } }, ustu);
  map.addLayer({ id: 'olay', type: 'symbol', source: 'olay', minzoom: 9, filter: ['==', ['geometry-type'], 'Point'], layout: { 'icon-image': ['get', 'im'], 'icon-size': 0.7, 'icon-padding': 0, visibility: ayar.trafik ? 'visible' : 'none' } });
  map.addLayer({ id: 'radar', type: 'symbol', source: 'radar', minzoom: 7, layout: { 'icon-image': ['get', 'im'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.42, 13, 0.7, 16, 0.95], 'icon-allow-overlap': ['step', ['zoom'], false, 13, true], 'icon-padding': 0, visibility: ayar.radar ? 'visible' : 'none' } });
  stilHazir = true; rotaCiz(); radarCiz(); olayCiz();
}
const veriKoy = (id, d) => { if (stilHazir) map.getSource(id).setData(d); };
const gorunur = (id, a) => { if (stilHazir && map.getLayer(id)) map.setLayoutProperty(id, 'visibility', a ? 'visible' : 'none'); };

function haritaKur() {
  const son = oku('son', { c: [32.85, 39.2], z: 5 });
  map = new maplibregl.Map({ container: 'harita', center: son.c, zoom: son.z, pitch: gezEgim(), attributionControl: false, maxPitch: 72, antialias: true, fadeDuration: 150, pixelRatio: Math.min(devicePixelRatio, 2) });
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  map.touchZoomRotate.enableRotation();
  map.on('styleimagemissing', e => {
    const ce = /^cephe-(\w+)-(\d)$/.exec(e.id); if (ce) { if (!map.hasImage(e.id)) map.addImage(e.id, cepheCiz(ce[1], +ce[2]), { pixelRatio: 2 }); return; }
    const m = /^lv-(\w+)-(\d*)$/.exec(e.id); if (!m || !TUR[m[1]] || map.hasImage(e.id)) return;
    const c = levhaCiz(m[1], +m[2] || 0); map.addImage(e.id, c.getContext('2d').getImageData(0, 0, 92, 92), { pixelRatio: 2 });
  });
  map.on('style.load', katmanlar); map.on('error', trafikHatasi);
  map.on('moveend', () => { if (S.mod !== 'nav') { gorunumVerisi(); const c = map.getCenter(); yaz('son', { c: [c.lng, c.lat], z: map.getZoom() }); } });
  map.on('rotate', () => { const b = map.getBearing(); $('pusula').classList.toggle('var', !suruste() && Math.abs(b) > 2); $('pusula').firstChild.style.transform = `rotate(${-b}deg)`; });
  const el = map.getCanvasContainer();
  el.addEventListener('pointerdown', () => { dokunuyor = true; }); ['pointerup', 'pointercancel'].forEach(e => addEventListener(e, () => { dokunuyor = false; }));
  el.addEventListener('wheel', birak, { passive: true }); ['dragstart', 'rotatestart', 'zoomstart', 'pitchstart'].forEach(e => map.on(e, x => { if (x.originalEvent) birak(); }));
  map.on('click', tikla);
  let bas; // uzun basınca yer seç
  map.on('touchstart', e => { clearTimeout(bas); if (e.points.length === 1) bas = setTimeout(() => { if (S.mod === 'gez' || S.mod === 'yer') yerSec({ lng: e.lngLat.lng, lat: e.lngLat.lat }); }, 600); });
  ['touchend', 'touchcancel', 'move'].forEach(e => map.on(e, () => clearTimeout(bas)));
  map.on('contextmenu', e => { if (S.mod === 'gez' || S.mod === 'yer') yerSec({ lng: e.lngLat.lng, lat: e.lngLat.lat }); });
  temaUygula();
}
let dokunuyor = false;
function birak() { if (S.izle) { S.izle = false; $('ortala').classList.toggle('var', suruste()); $('konumDg').classList.remove('acik'); } }
function tikla(e) {
  if (!stilHazir) return;
  const k = 14, f = map.queryRenderedFeatures([[e.point.x - k, e.point.y - k], [e.point.x + k, e.point.y + k]], { layers: ['radar', 'olay', 'olay-cizgi'] })[0];
  if (f) return f.layer.id === 'radar' ? radarKart(f.properties.id) : olayKart(f.properties.id);
  if (S.mod === 'rota') {
    const p = [e.lngLat.lng, e.lngLat.lat], esik = 25 * 156543 * Math.cos(p[1] * Math.PI / 180) / 2 ** map.getZoom() / 2;
    let en = -1, d = esik; S.rotalar.forEach((r, i) => { const s = G.yakala(r, p); if (s && s.off < d) { d = s.off; en = i; } });
    if (en >= 0 && en !== S.secili) rotaSec(en); return;
  }
  if (S.mod === 'gez' || S.mod === 'yer') { // haritadaki adlı yerler
    const y = map.queryRenderedFeatures(e.point).find(q => q.sourceLayer === 'poi' && q.properties.name);
    if (y) yerSec({ ad: y.properties['name:tr'] || y.properties.name, lng: y.geometry.coordinates[0], lat: y.geometry.coordinates[1] });
  }
}

/* Görünen alandaki radar ve trafik olayları */
let gvZ, olaylar = [], olayKutu = null, olayZ = 0;
function gorunumVerisi() {
  clearTimeout(gvZ); gvZ = setTimeout(async () => {
    const b = map.getBounds(), k = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    if (ayar.radar && map.getZoom() >= 8.5) { const a = V.kutuKareleri(k); if (a.length <= 24) V.radarIndir(a).then(y => y && radarCiz()).catch(() => radarHata()); }
    olayAl(k);
  }, 500);
}
let radarUyarildi = 0;
function radarHata() { if (Date.now() - radarUyarildi > 12e4) { radarUyarildi = Date.now(); bildir('Radar noktaları şu an indirilemedi, tekrar denenecek.'); } }
async function olayAl(k) {
  if (!ayar.key || !ayar.trafik || map.getZoom() < 9.5 || suruste()) return;
  const ic = olayKutu && k[0] >= olayKutu[0] && k[1] >= olayKutu[1] && k[2] <= olayKutu[2] && k[3] <= olayKutu[3];
  if (ic && Date.now() - olayZ < 18e4) return;
  const gx = (k[2] - k[0]) * 0.25, gy = (k[3] - k[1]) * 0.25, g = [k[0] - gx, k[1] - gy, k[2] + gx, k[3] + gy];
  if (G.mesafe([g[0], g[1]], [g[2], g[1]]) * G.mesafe([g[0], g[1]], [g[0], g[3]]) > 9.5e9) return;
  olayKutu = g; olayZ = Date.now();
  try { olaylar = await V.olaylar(g, ayar.key); olayCiz(); } catch (e) { olayKutu = null; if (e.kod === 429) bildir('Günlük trafik kotası doldu.'); }
}
const olayTur = c => c === 1 ? 'kaza' : c === 8 ? 'kapali' : c === 7 || c === 9 ? 'calisma' : 'tehlike';
function olayCiz() {
  // Sıkışıklık (6) zaten yol renginden görünür; burada yalnızca kaza, çalışma, kapalı yol vb. gösterilir
  veriKoy('olay', FC(olaylar.flatMap(o => [...(o.c === 6 ? [] : [nokta(o.orta, { id: o.id, im: 'lv-' + olayTur(o.c) + '-' })]), ...(o.cizgi && o.c !== 6 ? [cizgi(o.cizgi, { id: o.id, tur: olayTur(o.c) })] : [])])));
}
function radarCiz() {
  const a = tumRadarlar();
  veriKoy('radar', FC(a.map(c => nokta([c.lng, c.lat], { id: c.id, im: `lv-${c.t}-${c.v || ''}` }))));
  veriKoy('koridor', FC(ayar.radar ? a.filter(c => c.t === 'ortalama').map(c => cizgi([c.from, c.to])) : []));
}
const once = z => { const d = Math.round((Date.now() - z) / 6e4); return d < 60 ? d + ' dk önce' : d < 1440 ? Math.round(d / 60) + ' sa önce' : Math.round(d / 1440) + ' gün önce'; };
function radarKart(id) {
  const c = tumRadarlar().find(x => x.id === id); if (!c) return;
  const benim = String(id)[0] === 'b';
  ortu(`<div class="sr"><img src="${levhaResim(c.t, c.v)}" width="46" height="46" alt=""><span class="ty"><h2>${TUR[c.t].ad}</h2><span class="mut">${[c.v ? 'Sınır ' + c.v + ' km/sa' : '', benim ? 'Senin bildirimin, ' + once(c.z) : 'Kaynak: OpenStreetMap'].filter(Boolean).join(' · ')}</span></span></div>
  <div class="dgs"><button class="dg ana" data-e="ortuKapat">Tamam</button><button class="dg" data-e="radarSil" data-v="${h(id)}">${ikon('sil')}${benim ? 'Sil' : 'Burada radar yok'}</button></div>`);
}
function olayKart(id) {
  const o = olaylar.find(x => x.id === id); if (!o) return;
  const t = olayTur(o.c);
  ortu(`<div class="sr"><img src="${levhaResim(t)}" width="46" height="46" alt=""><h2>${o.c === 1 || o.c > 6 && o.c < 10 ? TUR[t].ad : h(o.ad || 'Trafik olayı')}</h2></div><p class="mut">${h([o.from, o.to].filter(Boolean).join(' – '))}</p>${o.delay ? `<p class="gec">${G.sureYaz(o.delay)} gecikme</p>` : ''}<div class="dgs"><button class="dg ana" data-e="ortuKapat">Tamam</button></div>`);
}

/* ---------- Konum ---------- */
let benM, hedefM, durakM = [], izlemeNo = null, konumBekle = [];
function benIsaret() {
  if (benM) return;
  const el = document.createElement('div'); el.className = 'ben';
  el.innerHTML = '<svg class="bn" viewBox="0 0 44 44"><circle cx="22" cy="22" r="21" fill="#1f6feb" opacity=".2"/><circle cx="22" cy="22" r="10" fill="#fff"/><circle cx="22" cy="22" r="7" fill="#1f6feb"/></svg><svg class="bo" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" fill="#fff"/><circle cx="22" cy="22" r="17" fill="#1f6feb"/><path d="M22 9l9 22-9-5-9 5z" fill="#fff"/></svg>';
  benM = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' });
}
function konumBasla() {
  if (!navigator.geolocation) { bildir('Bu tarayıcı konumu desteklemiyor.'); return; }
  if (izlemeNo != null) return;
  izlemeNo = navigator.geolocation.watchPosition(g => { if (!sim) onKonum({ p: [g.coords.longitude, g.coords.latitude], hiz: g.coords.speed, brg: g.coords.heading, acc: g.coords.accuracy, z: Date.now() }); },
    e => {
      if (e.code === 1) { navigator.geolocation.clearWatch(izlemeNo); izlemeNo = null; bildir('Konum izni kapalı. Telefon ayarlarından tarayıcıya konum izni ver.', 6000); }
      else if (!S.konum) bildir('GPS aranıyor. Açık alanda daha hızlı bulunur.');
      if (!S.konum) { konumBekle.forEach(f => f(null)); konumBekle = []; }
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
}
const konumAl = () => S.konum ? Promise.resolve(S.konum.p) : new Promise(r => { konumBekle.push(r); konumBasla(); if (izlemeNo == null) { konumBekle = []; r(null); } });

function onKonum(k) {
  const o = S.konum;
  if (o) {
    const d = G.mesafe(o.p, k.p), dt = (k.z - o.z) / 1000;
    if (k.hiz == null) k.hiz = dt > 0.4 && d > k.acc * 0.3 ? 0.5 * (o.hiz || 0) + 0.5 * Math.min(70, d / dt) : dt > 0.4 ? (o.hiz || 0) * 0.5 : o.hiz;
    if (k.brg == null || isNaN(k.brg) || k.hiz < 1) k.brg = k.hiz > 1.5 && d > 4 ? G.yon(o.p, k.p) : o.brg;
  } else { k.hiz = k.hiz || 0; if (isNaN(k.brg)) k.brg = null; }
  const ilk = !o; S.konum = k; benIsaret();
  if (ilk) {
    G0.p = k.p.slice(); G0.b = k.brg || 0; benM.setLngLat(k.p).addTo(map);
    konumBekle.forEach(f => f(k.p)); konumBekle = [];
    if (S.mod === 'gez' && S.izle && !linkVar) map.jumpTo({ center: k.p, zoom: Math.max(map.getZoom(), ucBoyut() ? 16 : 14.5), pitch: gezEgim() });
    temaUygula();
  }
  S.hedefK = k.p; S.hedefB = k.brg;
  if (S.mod === 'nav') navKonum(k); else if (S.mod === 'serbest') serbestKonum(k);
  canlandir();
}
/* İki konum arasında işareti ve kamerayı yumuşak yürütür */
const G0 = { p: null, b: 0, z: 16.5 }; let kare = 0, sonKare = 0;
function canlandir() { if (!kare) { sonKare = performance.now(); kare = requestAnimationFrame(adim); } }
function adim(t) {
  kare = 0; const dt = Math.min(0.25, (t - sonKare) / 1000); if (dt < 0.028) { kare = requestAnimationFrame(adim); return; } sonKare = t;
  if (!S.hedefK) return;
  const uzak = G.mesafe(G0.p, S.hedefK) > 400, a = uzak ? 1 : 1 - Math.exp(-dt * 2.6), ab = 1 - Math.exp(-dt * 3.5);
  G0.p = [G0.p[0] + (S.hedefK[0] - G0.p[0]) * a, G0.p[1] + (S.hedefK[1] - G0.p[1]) * a];
  const f = S.hedefB == null ? 0 : ((S.hedefB - G0.b) % 360 + 540) % 360 - 180; G0.b += f * ab;
  benM.setLngLat(G0.p).setRotation(G0.b);
  let zf = 0;
  if (S.izle && !dokunuyor) {
    if (suruste()) {
      const v = (S.konum.hiz || 0) * 3.6, hz = Math.max(14.8, 17.4 - v / 48); zf = hz - G0.z; G0.z += zf * (1 - Math.exp(-dt * 0.8));
      const H = innerHeight, gen = innerWidth >= 760;
      map.jumpTo({ center: G0.p, bearing: G0.b, zoom: G0.z, pitch: ucBoyut() ? 60 : 0, padding: { top: H * 0.34, bottom: gen ? 20 : $('panel').offsetHeight, left: gen ? 430 : 0, right: 0 } });
    } else if (S.mod === 'gez' && S.konumIzle) map.jumpTo({ center: G0.p });
  }
  if (suruste() || G.mesafe(G0.p, S.hedefK) > 0.5 || Math.abs(f) > 0.5) kare = requestAnimationFrame(adim);
}
const duzHarita = () => map.easeTo({ pitch: gezEgim(), bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 500 });

/* ---------- Gezinme ekranı ---------- */
function gez() {
  mod('gez'); S.yer = null; S.rotalar = []; S.duraklar = []; isaretSil(); rotaCiz();
  $('cipler').innerHTML = cipHtml(true);
  panel(`<div class="sr"><button class="dg ana" data-e="serbest">${ikon('ok')}Hedefsiz sürüş</button><button class="dg" data-e="kayitli" aria-label="Kayıtlı yerler">${ikon('yildiz')}Yerlerim</button></div>`);
  dugmeDurum();
}
const cipHtml = evis => (evis ? [['ev', 'Ev', 'ev'], ['is', 'İş', 'is']].map(([k, a, i]) => `<button class="cip" data-e="evis" data-v="${k}">${ikon(i)}${a}</button>`).join('') : '') + Object.entries(V.KATEGORI).map(([k, a]) => `<button class="cip" data-e="kat" data-v="${k}">${ikon(k)}${a[0]}</button>`).join('');
function dugmeDurum() {
  $('trafikDg').classList.toggle('acik', !!(ayar.trafik && ayar.key)); $('radarDg').classList.toggle('acik', ayar.radar);
  $('lejant').classList.toggle('var', !!(ayar.trafik && ayar.key));
  $('sesDg').innerHTML = ikon(ayar.ses ? 'ses' : 'sessiz'); $('sesDg').setAttribute('aria-pressed', ayar.ses);
}
function isaretSil() { if (hedefM) { hedefM.remove(); hedefM = null; } durakM.forEach(m => m.remove()); durakM = []; }
function pin(y, renk) {
  const el = document.createElement('div'); el.className = 'hedefPin'; el.innerHTML = `<svg viewBox="0 0 36 46"><path d="M18 45S34 29 34 17a16 16 0 0 0-32 0c0 12 16 28 16 28z" fill="${renk}" stroke="#fff" stroke-width="2.500"/><circle cx="18" cy="17" r="6" fill="#fff"/></svg>`;
  return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([y.lng, y.lat]).addTo(map);
}

/* ---------- Yer kartı ---------- */
const ayni = (a, b) => a && b && G.mesafe([a.lng, a.lat], [b.lng, b.lat]) < 25;
async function yerSec(y) {
  tamKapat(); mod('yer'); S.yer = y; S.izle = false; isaretSil(); hedefM = pin(y, '#d0271d'); yerKart();
  map.easeTo({ center: [y.lng, y.lat], zoom: Math.max(map.getZoom(), ucBoyut() ? 16 : 15), pitch: gezEgim(), padding: { top: 0, bottom: innerWidth < 760 ? 200 : 0, left: innerWidth < 760 ? 0 : 430, right: 0 } });
  if (!y.ad || !y.alt) {
    try { const a = await V.adres(y.lng, y.lat); if (S.yer !== y) return; if (a) { if (!y.ad) { y.ad = a.ad; y.alt = a.alt; } else y.alt = [a.ad !== y.ad ? a.ad : '', a.alt].filter(Boolean).join(', '); } } catch (e) { }
    if (S.yer === y) { y.ad = y.ad || 'Seçilen konum'; if (S.mod === 'yer') yerKart(); }
  }
}
function yerKart() {
  const y = S.yer, u = S.konum ? G.mesafeYaz(G.mesafe(S.konum.p, [y.lng, y.lat])) + ' uzakta (kuş uçuşu)' : '', fav = yerler.fav.some(f => ayni(f, y));
  panel(`<div class="sr"><span class="ty"><h2>${h(y.ad || 'Adres aranıyor…')}</h2><span class="mut">${h([y.alt, u].filter(Boolean).join(' · ') || y.lat.toFixed(5) + ', ' + y.lng.toFixed(5))}</span></span><button class="dy" data-e="gez" aria-label="Kapat">${ikon('kapat')}</button></div>
  <div class="dgs"><button class="dg ana" data-e="yolTarifi">${ikon('genel')}Yol tarifi</button><button class="dg" data-e="kaydet" aria-label="Kaydet">${ikon('yildiz')}${fav ? 'Kayıtlı' : 'Kaydet'}</button><button class="dg" data-e="paylas" aria-label="Paylaş">${ikon('paylas')}</button></div>`);
}
function kaydetSor() {
  const y = S.yer, fav = yerler.fav.some(f => ayni(f, y));
  ortu(`<h2>${h(y.ad)}</h2><div class="bg"><button data-e="kaydetTur" data-v="ev">${ikon('ev')}Ev yap</button><button data-e="kaydetTur" data-v="is">${ikon('is')}İş yap</button><button data-e="kaydetTur" data-v="fav">${ikon(fav ? 'sil' : 'yildiz')}${fav ? 'Yerlerimden çıkar' : 'Yerlerime ekle'}</button></div>`);
}

/* ---------- Tam ekran: arama, yerlerim, adımlar, ayarlar ---------- */
function tam(baslik, ic) { const t = $('tam'); t.hidden = false; t.innerHTML = `<div class="bas"><button class="dy" data-e="tamKapat" aria-label="Geri">${ikon('geri')}</button>${baslik}</div><div class="kay">${ic}</div>`; }
function tamKapat() { $('tam').hidden = true; $('tam').innerHTML = ''; S.atama = null; }
function ortu(ic) { $('ortu').hidden = false; $('ortu').innerHTML = `<div role="dialog" aria-modal="true">${ic}</div>`; }
function ortuKapat() { $('ortu').hidden = true; $('ortu').innerHTML = ''; }
$('ortu').addEventListener('click', e => { if (e.target === $('ortu')) ortuKapat(); });

let liste = [];
function satir(y, i, ik) {
  const u = y.sapma != null ? G.mesafeYaz(y.sapma) + ' sonra' : S.konum ? G.mesafeYaz(G.mesafe(S.konum.p, [y.lng, y.lat])) : '';
  return `<div class="st"><button class="sat" data-e="listeSec" data-v="${i}">${ikon(ik || 'pin')}<span class="ty"><b>${h(y.ad)}</b><span class="mut">${h(y.alt)}</span></span><span class="sag">${u}</span></button></div>`;
}
const listeHtml = (a, ik) => { liste = a; return a.map((y, i) => satir(y, i, typeof ik === 'function' ? ik(i) : ik)).join(''); };
function aramaAc(atama) {
  tam(`<input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="${atama === 'ev' ? 'Ev adresini ara' : atama === 'is' ? 'İş adresini ara' : atama === 'durak' ? 'Durak ara' : 'Yer, adres ya da koordinat'}">`, '<div id="sn"></div>');
  S.atama = atama || null; aramaBos();
  const q = $('q'); q.focus(); let z, no = 0;
  q.addEventListener('input', () => {
    clearTimeout(z); const s = q.value.trim(), n = ++no;
    const k = /(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/.exec(s); // koordinat ya da harita bağlantısı
    if (k) { $('sn').innerHTML = listeHtml([{ ad: 'Koordinat', alt: k[1] + ', ' + k[2], lat: +k[1], lng: +k[2] }]); return; }
    if (s.length < 2) return aramaBos();
    z = setTimeout(async () => {
      const c = map.getCenter();
      try { const r = await V.ara(s, S.konum ? S.konum.p : map.getZoom() > 8 ? [c.lng, c.lat] : null, ayar.key); if (n === no && $('sn')) $('sn').innerHTML = r.length ? listeHtml(r) : `<p class="mut">“${h(s)}” için sonuç yok. İlçe ya da il ekleyip dene.</p>`; }
      catch (e) { if (n === no && $('sn')) $('sn').innerHTML = '<p class="mut">Arama sunucusu cevap vermedi.</p><button class="dg" data-e="yedekAra">Diğer sunucuda ara</button>'; }
    }, 320);
  });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { q.blur(); } });
}
function aramaBos() {
  const e = S.atama === 'ev' || S.atama === 'is' ? '' : `<div class="cipler">${cipHtml(!S.atama)}</div>`;
  const kay = S.atama === 'durak' ? [] : yerler.fav, tum = kay.concat(gecmis.slice(0, 12));
  $('sn').innerHTML = e + (tum.length ? '<h3>Yerlerim ve son aramalar</h3>' + listeHtml(tum, i => i < kay.length ? 'yildiz' : 'saat') : '<p class="mut">Aradığın yerler burada listelenir.</p>');
}
async function kategoriAra(k) {
  const ad = V.KATEGORI[k][0], rotada = S.mod === 'nav' || S.atama === 'durak', atama = rotada ? 'durak' : null;
  tam(`<h2>${rotada ? 'Yol üstünde: ' : 'Yakında: '}${ad}</h2>`, '<div id="sn"><div class="yk"></div><div class="yk"></div><div class="yk"></div></div>'); S.atama = atama;
  try {
    let a;
    if (rotada && S.rotalar[S.secili]) {
      const r = S.rotalar[S.secili], b = S.mod === 'nav' ? S.along : 0;
      const yol = r.coords.filter((_, i) => r.cum[i] >= b && r.cum[i] <= b + 60000);
      a = await V.kategori(k, null, yol.length > 1 ? yol : r.coords.slice(-2));
      a.forEach(y => { const s = G.yakala(r, [y.lng, y.lat]); y.sapma = s ? s.along - b : -1; }); a = a.filter(y => y.sapma > 100).sort((x, y) => x.sapma - y.sapma);
    } else {
      const c = map.getCenter(), m = await Promise.race([konumAl(), new Promise(r => setTimeout(r, 6000))]) || [c.lng, c.lat];
      a = (await V.kategori(k, m)).sort((x, y) => G.mesafe(m, [x.lng, x.lat]) - G.mesafe(m, [y.lng, y.lat]));
    }
    if ($('sn')) $('sn').innerHTML = a.length ? listeHtml(a.slice(0, 40), k) : `<p class="mut">${rotada ? 'Önündeki 60 km içinde' : 'Yakında'} kayıtlı ${h(ad.toLocaleLowerCase('tr'))} bulunamadı.</p>`;
  } catch (e) { if ($('sn')) $('sn').innerHTML = `<p class="mut">Liste alınamadı.</p><button class="dg" data-e="kat" data-v="${k}">Tekrar dene</button>`; }
}
function kayitli() {
  const s = (y, k, ad, i) => `<div class="st"><button class="sat" data-e="${y ? 'kayitliAc' : 'ata'}" data-v="${k}">${ikon(i)}<span class="ty"><b>${ad}</b><span class="mut">${y ? h(y.ad) : 'Adres ekle'}</span></span></button>${y ? `<button class="dy" data-e="kayitliSil" data-v="${k}" aria-label="Sil">${ikon('sil')}</button>` : ''}</div>`;
  tam('<h2>Yerlerim</h2>', s(yerler.ev, 'ev', 'Ev', 'ev') + s(yerler.is, 'is', 'İş', 'is') + yerler.fav.map((y, i) => s(y, i, h(y.ad), 'yildiz').replace(/<span class="mut">.*?<\/span>/, `<span class="mut">${h(y.alt)}</span>`)).join('') + (yerler.fav.length ? '' : '<p class="mut">Şantiye, tedarikçi gibi sık gittiğin yerleri haritada seçip Kaydet’e basarak buraya ekleyebilirsin.</p>'));
}
const kayitliYer = v => v === 'ev' || v === 'is' ? yerler[v] : yerler.fav[+v];

/* ---------- Rota ---------- */
let istekNo = 0;
async function rotaIste() {
  const n = ++istekNo, y = S.yer;
  tamKapat(); mod('rota'); S.rotalar = []; rotaCiz(); S.izle = false; S.konumIzle = false;
  isaretSil(); hedefM = pin(y, '#d0271d'); durakM = S.duraklar.map(d => pin(d, '#1f6feb'));
  rotaPanel(S.konum ? 'yukle' : 'gps');
  const p = await konumAl(); if (n !== istekNo) return;
  if (!p) return rotaPanel('konumyok');
  rotaPanel('yukle');
  try {
    const r = await V.rota([p, ...S.duraklar.map(d => [d.lng, d.lat]), [y.lng, y.lat]], { key: ayar.key, ucretsiz: ayar.ucretsiz, otoyolsuz: ayar.otoyolsuz, uyari: m => bildir(m, 5000) });
    if (n !== istekNo) return;
    S.rotalar = r.sort((a, b) => a.time - b.time); rotaSec(0, true);
    Promise.all(r.map(x => V.rotaRadarIndir(x))).catch(() => { S.rotalar.forEach(x => x.radarHata = true); }).then(() => { if (n === istekNo) { radarCiz(); radarEsle(); if (S.mod === 'rota') rotaPanel(); } });
  } catch (e) { if (n === istekNo) rotaPanel('hata'); }
}
function radarEsle() { const a = tumRadarlar(); S.rotalar.forEach(r => { r.radar = G.rotadakiRadarlar(r, a); }); }
function rotaPanel(d) {
  if (S.mod !== 'rota') return;
  const y = S.yer, bas = `<div class="sr"><span class="ty"><h2>${h(y.ad || 'Seçilen konum')}</h2>${S.duraklar.length ? `<span class="mut">Durak: ${h(S.duraklar.map(x => x.ad).join(', '))}</span>` : ''}</span><button class="dy" data-e="gez" aria-label="Kapat">${ikon('kapat')}</button></div>`;
  const sec = `<div class="cipler" style="margin:10px -16px 0;padding:0 16px 4px"><button class="sw ${ayar.ucretsiz ? 'on' : ''}" aria-pressed="${ayar.ucretsiz}" data-e="tercih" data-v="ucretsiz">Ücretli yol yok</button><button class="sw ${ayar.otoyolsuz ? 'on' : ''}" aria-pressed="${ayar.otoyolsuz}" data-e="tercih" data-v="otoyolsuz">Otoyol yok</button><button class="sw" data-e="durakEkle">Durak ekle</button>${S.duraklar.length ? '<button class="sw" data-e="durakSil">Durağı kaldır</button>' : ''}</div>`;
  if (d === 'gps' || d === 'yukle') return panel(bas + `<p class="mut">${d === 'gps' ? 'Konumun bulunuyor…' : 'Rotalar hesaplanıyor…'}</p><div class="yk"></div>`);
  if (d) return panel(bas + sec + `<p>${d === 'konumyok' ? 'Konumun alınamadı. Konum iznini açıp tekrar dene.' : 'Rota hesaplanamadı. İnternetini kontrol et; yer yola uzaksa yakın bir nokta seç.'}</p><button class="dg ana" style="width:100%" data-e="yolTarifi">Tekrar dene</button>`);
  const enHizli = S.rotalar[0].time;
  panel(bas + sec + S.rotalar.map((r, i) => {
    const kam = r.radar && r.radar.filter(c => kameraMi(c.t)).length;
    const alt = [r.delay == null ? 'Trafik hesaba katılmadı' : r.delay > 90 ? `<span class="gec">${G.sureYaz(r.delay)} trafik</span>` : '<span class="iyi">Yol açık</span>', r.radarHata ? 'radar bilgisi alınamadı' : r.radar ? (kam ? kam + ' radar' : 'kayıtlı radar yok') : 'radarlar aranıyor', r.toll ? 'ücretli yol var' : ''].filter(Boolean).join(' · ');
    return `<button class="sec ${i === S.secili ? 'on' : ''}" aria-pressed="${i === S.secili}" data-e="rotaSec" data-v="${i}"><span class="bu"><b>${G.sureYaz(r.time)}</b><small class="mut">${i ? '+' + G.sureYaz(Math.max(60, r.time - enHizli)) : S.rotalar.length > 1 ? 'En hızlı' : ''}</small><span>${G.mesafeYaz(r.uzunluk)}</span></span><span class="mut">${alt}</span></button>`;
  }).join('') + `<div class="dgs"><button class="dg ana" data-e="basla">${ikon('ok')}Başlat</button><button class="dg" data-e="adimlar" aria-label="Adımlar">${ikon('liste')}</button><button class="dg" data-e="izle">Önizle</button></div>`);
}
function rotaSec(i, sigdir) { S.secili = i; rotaCiz(); rotaPanel(); if (sigdir) requestAnimationFrame(rotaSigdir); }
function kutu(rs) { const b = new maplibregl.LngLatBounds(); rs.forEach(r => r.coords.forEach(c => b.extend(c))); return b; }
function rotaSigdir() {
  const gen = innerWidth >= 760, nav = S.mod === 'nav', ust = (nav ? $('tabela').offsetHeight : 0) + 50;
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  map.fitBounds(kutu(nav ? [S.rotalar[S.secili]] : S.rotalar), { padding: { top: ust, bottom: gen ? 40 : Math.min($('panel').offsetHeight + 30, innerHeight - ust - 80), left: gen ? 460 : 40, right: 75 }, pitch: 0, bearing: 0, duration: 700 });
}
function dilim(r, a, b) { // rotanın a-b metreleri arası
  const x = G.noktada(r, a), y = G.noktada(r, b); return [x.pt, ...r.coords.slice(x.i + 1, y.i + 1), y.pt];
}
function rotaCiz() {
  const n = S.mod === 'nav', r = S.rotalar[S.secili];
  veriKoy('rota', FC(!r ? [] : [...(n ? [] : S.rotalar.filter(x => x !== r).map(x => cizgi(x.coords, { on: false }))), cizgi(r.coords, { on: true })]));
  veriKoy('sikisik', FC(!r ? [] : r.traffic.filter(t => t.b > t.a && (t.sev || t.delay > 30)).map(t => cizgi(dilim(r, t.a, t.b), { sev: t.sev }))));
  veriKoy('gecilen', FC([]));
}
function adimlar() {
  const r = S.rotalar[S.secili], b = S.mod === 'nav' ? S.along : 0;
  const a = r.steps.filter(s => s.d >= b).map(s => ({ d: s.d, x: `<div class="st"><div class="sat"><span style="position:relative;width:36px;flex:none">${okSvg(s)}</span><span class="ty"><b>${G.tarif(s)}</b><span class="mut">${h(s.street)}</span></span><span class="sag">${G.mesafeYaz(s.d - b)}</span></div></div>` }))
    .concat((r.radar || []).filter(c => c.along >= b).map(c => ({ d: c.along, x: `<div class="st"><div class="sat"><img src="${levhaResim(c.t, c.v)}" width="36" height="36" alt=""><span class="ty"><b>${TUR[c.t].ad}</b><span class="mut">${c.v ? 'Sınır ' + c.v + ' km/sa' : ''}</span></span><span class="sag">${G.mesafeYaz(c.along - b)}</span></div></div>` }))).sort((x, y) => x.d - y.d);
  tam('<h2>Adımlar ve radarlar</h2>', a.map(x => x.x).join(''));
}

/* ---------- Navigasyon ---------- */
let sim = null, uyariBu = null, sonBip = 0, tekrarNo = 0;
function basla(onizleme) {
  const r = S.rotalar[S.secili]; if (!r) return;
  sesAc(); mod('nav'); ekranAcik(true); yeniRota(r);
  S.izle = true; S.konumIzle = false; $('ortala').classList.remove('var'); G0.z = map.getZoom(); S.son = null; S.oneri = null; S.varildi = false; S.disi = 0; S.trafikZ = Date.now();
  gecmis = [S.yer, ...gecmis.filter(g => !ayni(g, S.yer))].slice(0, 20); yaz('gecmis', gecmis);
  soyle(onizleme ? 'Rota önizlemesi başlıyor.' : 'Yola çıkıyoruz. ' + G.sureYaz(r.time).replace('sa', 'saat').replace('dk', 'dakika') + ' sürecek.');
  if (onizleme) simBasla(r); else if (S.konum) navKonum(S.konum);
  canlandir();
}
function yeniRota(r) {
  S.rotalar = [r]; S.secili = 0; S.along = 0; S.son = null; r.steps.forEach(s => { s.soylendi = 0; }); S.radarSoy = new Map(); uyariKapat();
  r.radar = G.rotadakiRadarlar(r, tumRadarlar()); rotaCiz();
  V.rotaRadarIndir(r).then(() => { radarCiz(); r.radar = G.rotadakiRadarlar(r, tumRadarlar()); }).catch(radarHata);
}
function navKonum(k) {
  const r = S.rotalar[S.secili]; if (!r || S.varildi) return;
  const v = k.hiz || 0, s = G.takip(r, k.p, S.son, v > 2 ? k.brg : null);
  const esik = Math.max(35, Math.min(80, 25 + (k.acc || 10)));
  if (s.off < esik) { S.disi = 0; S.son = s; S.along = s.along; S.hedefK = s.pt; if (v > 1 || G0.b === 0) S.hedefB = s.brg; }
  else if (!sim && (k.acc || 0) < 60) { S.disi++; if (S.disi >= 3) yenidenRota(); }
  const d = S.along;
  if (S.son) veriKoy('gecilen', FC(d > 5 ? [cizgi(dilim(r, 0, d))] : []));
  // Sıradaki manevra
  const i = r.steps.findIndex(x => x.d > d + 2 && x.k !== 'basla'), a = i < 0 ? r.steps[r.steps.length - 1] : r.steps[i], b = r.steps[i + 1], u = Math.max(0, a.d - d);
  $('tabelaOk').innerHTML = okSvg(a); $('tabelaM').textContent = S.disi >= 3 ? 'Yeni rota…' : G.mesafeYaz(u);
  $('tabelaS').textContent = a.k === 'varis' ? S.yer.ad || 'Hedef' : a.street || G.tarif(a);
  $('tabelaSonra').innerHTML = b && b.d - a.d < 250 && u < 1000 ? 'Ardından ' + okSvg(b) : '';
  manevraSoyle(a, b, u, v);
  // Varış
  const kalan = r.uzunluk - d;
  if (kalan < 25 || (kalan < 60 && v < 1.5)) return varis();
  const sn = G.kalanSure(r, d);
  // Düğmeler yerinde kalsın diye çubuk bir kez kurulur, sonra yalnızca yazılar değişir
  const pn = S.oneri ? 'oneri' + Math.round(S.oneri.kazanc) : 'duz';
  if (pn !== S.pn || !$('nvS')) {
    S.pn = pn;
    $('panel').innerHTML = (S.oneri ? `<div class="oneri"><span class="ty">Daha hızlı yol var: ${G.sureYaz(S.oneri.kazanc)} kazanç</span><button class="dg" data-e="oneriYok">Geç</button><button class="dg ana" style="flex:none" data-e="oneriAl">Bu yola geç</button></div>` : '')
      + `<div class="sr"><button class="dg kir" data-e="bitir">Bitir</button><div class="vr"><b id="nvV"></b><span>varış</span></div><div class="vr"><b id="nvS"></b><span id="nvK"></span></div><button class="dy" data-e="adimlar" aria-label="Adımlar">${ikon('liste')}</button></div>`;
  }
  $('nvV').textContent = new Date(Date.now() + sn * 1000).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); $('nvS').textContent = G.sureYaz(sn); $('nvK').textContent = G.mesafeYaz(kalan);
  // Radar + hız
  const sn2 = r.limits.find(l => d >= l.a && d < l.b); let lim = sn2 ? sn2.v : null;
  if (!lim) { V.sinirIndir(k.p); if (v > 2) S.lim = sinirYumusat(V.sinir(k.p, s.brg)); lim = S.lim; }
  hizGoster(v, lim); radarIzle(r.radar || [], d, v, k, r);
  if (!sim && ayar.key && Date.now() - S.trafikZ > 3e5) trafikTazele();
}
// Eşleşme bir iki kare kaçarsa levha yanıp sönmesin
let limBos = 0;
const sinirYumusat = x => { if (x) { limBos = 0; return x; } return ++limBos > 6 ? null : S.lim; };
function manevraSoyle(a, b, u, v) {
  const yakin = Math.max(45, v * 4.5), es = v > 19 ? [2000, 800] : [700, 250]; // m; hızlı yolda daha erken
  const kat = u <= yakin ? 3 : u <= es[1] ? 2 : u <= es[0] ? 1 : 0;
  if (!kat || kat <= (a.soylendi || 0)) return;
  a.soylendi = kat;
  const t = G.tarif(a), yol = a.street && a.k !== 'varis' && a.k !== 'durak' ? ', ' + a.street : '';
  const son = b && b.d - a.d < 200 ? '. Ardından ' + kucuk(G.tarif(b)) : '';
  if (kat === 3) { if (a.k !== 'varis') soyle(t + son); }
  else if (a.k === 'varis' || a.k === 'durak') soyle(G.mesafeOku(u) + ' sonra ' + (a.k === 'durak' ? 'durağınıza' : 'hedefinize') + ' varacaksınız');
  else soyle(G.mesafeOku(u) + ' sonra ' + kucuk(t) + yol);
}
const kucuk = t => t[0].toLocaleLowerCase('tr') + t.slice(1);
function varis() {
  if (S.varildi) return; S.varildi = true; const y = S.yer; soyle('Hedefinize vardınız.'); surusBitir();
  mod('yer'); duzHarita(); S.yer = y; S.rotalar = []; rotaCiz();
  panel(`<h2>Vardın: ${h(y.ad || 'hedef')}</h2><p class="mut">${h(y.alt || '')}</p><div class="dgs"><button class="dg ana" data-e="gez">Tamam</button><button class="dg" data-e="kaydet">${ikon('yildiz')}Kaydet</button></div>`);
}
function surusBitir() { simDur(); ekranAcik(false); uyariKapat(); S.oneri = null; S.pn = null; S.izle = false; tekrarNo++; istekNo++; $('ortala').classList.remove('var'); }
const kalanDurak = () => { const r = S.rotalar[S.secili], gec = r.steps.filter(s => s.k === 'durak' && s.d <= S.along + 30).length; r.steps = r.steps.filter(s => !(s.k === 'durak' && s.d <= S.along + 30)); S.duraklar = S.duraklar.slice(gec); return S.duraklar.map(d => [d.lng, d.lat]); };
const navIstek = () => { const k = S.konum; return V.rota([k.p, ...kalanDurak(), [S.yer.lng, S.yer.lat]], { key: ayar.key, ucretsiz: ayar.ucretsiz, otoyolsuz: ayar.otoyolsuz, brg: k.hiz > 3 ? k.brg : null, tek: true }); };
let sonTekrar = 0;
async function yenidenRota(zorla) {
  if (S.araniyor || (!zorla && Date.now() - sonTekrar < 6000)) return;
  S.araniyor = true; sonTekrar = Date.now(); const n = ++tekrarNo; if (!zorla) soyle('Rota yeniden hesaplanıyor.');
  try { const r = await navIstek(); if (n === tekrarNo && S.mod === 'nav') { yeniRota(r[0]); S.disi = 0; S.oneri = null; S.trafikZ = Date.now(); navKonum(S.konum); } }
  catch (e) { bildir('Yeni rota alınamadı, tekrar denenecek.'); }
  finally { S.araniyor = false; }
}
async function trafikTazele() {
  S.trafikZ = Date.now(); if (S.araniyor) return; const n = tekrarNo, r = S.rotalar[S.secili], kalan = r.uzunluk - S.along;
  try {
    const y = (await navIstek())[0]; if (n !== tekrarNo || S.mod !== 'nav' || y.delay == null) return;
    // Aynı yolsa sessizce tazele; başka yolsa ve belirgin hızlıysa sor
    const orta = G.noktada(y, y.uzunluk / 2).pt, e = G.yakala(r, orta), kazanc = G.kalanSure(r, S.along) - y.time;
    if (Math.abs(y.uzunluk - kalan) < kalan * 0.03 + 150 && e && e.off < 40) { yeniRota(y); navKonum(S.konum); }
    else if (kazanc > 120) { S.oneri = { r: y, kazanc }; soyle('Daha hızlı bir yol bulundu.'); }
  } catch (e) { }
}

/* Hız göstergesi ve radar uyarısı */
function hizGoster(v, lim) {
  const k = Math.round(v * 3.6), as = lim && k > lim + ayar.tolerans;
  $('hizD').textContent = k; $('hizKt').classList.toggle('asim', !!as);
  if ($('sinirLv').dataset.v !== String(lim || '')) { $('sinirLv').dataset.v = lim || ''; $('sinirLv').innerHTML = lim ? `<div class="levha" aria-label="Hız sınırı">${lim}</div>` : ''; }
  S.asim = as; return as;
}
function uyariMesafe(v) { return ayar.uyari === 'oto' ? Math.max(400, Math.min(1500, v * 36)) : +ayar.uyari; }
function radarIzle(a, d, v, k, r) {
  if (!ayar.radar) return uyariKapat();
  const u = uyariMesafe(v);
  const kor = a.find(c => c.t === 'ortalama' && d >= c.along && d < c.bitis);
  if (kor && S.koridor?.id !== kor.id) S.koridor = { id: kor.id, d0: d, z0: k.z };
  if (!kor && S.koridor) S.koridor = null;
  const c = a.find(x => x.along > d - 5 && x.along - d <= u);
  if (c) return uyariGoster(c, c.along - d, u, v);
  if (kor) {
    const dt = (k.z - S.koridor.z0) / 1000, ort = dt > 5 ? (d - S.koridor.d0) / dt * 3.6 : v * 3.6, hz = kor.v && ort > kor.v;
    uyariYaz(kor, 'Ortalaman ' + Math.round(ort) + ' km/sa', (kor.v ? 'Sınır ' + kor.v + ' · ' : '') + 'Koridor bitişine', kor.bitis - d, (kor.bitis - d) / (kor.bitis - kor.along), hz);
    if (hz && Date.now() - sonBip > 15000) { sonBip = Date.now(); bip(2); }
    return;
  }
  uyariKapat();
}
function uyariGoster(c, m, u, v) {
  const hizli = kameraMi(c.t) && c.v && v * 3.6 > c.v + ayar.tolerans;
  uyariYaz(c, TUR[c.t].ad, c.v ? 'Sınır ' + c.v + ' km/sa' : c.t === 'mobil' || TUR[c.t].omur ? 'Senin bildirimin' : 'Hızına dikkat et', m, m / u, hizli);
  const s = S.radarSoy.get(c.id) || 0;
  if (!s) { S.radarSoy.set(c.id, 1); bip(2); soyle(G.mesafeOku(m) + ' sonra ' + TUR[c.t].oku + (c.v ? ', sınır ' + c.v : '')); if (navigator.vibrate) navigator.vibrate(200); }
  if (hizli && m < u * 0.6 && Date.now() - sonBip > 3500) { sonBip = Date.now(); bip(3); if (s < 2) { S.radarSoy.set(c.id, 2); soyle('Hızını düşür', true); } }
}
function uyariYaz(c, b, alt, m, oran, hizli) {
  const e = $('radarUyari');
  if (uyariBu !== c.id) { uyariBu = c.id; $('ruLevha').innerHTML = `<img src="${levhaResim(c.t, c.v)}" width="52" height="52" alt="" style="display:block">`; }
  $('ruBaslik').textContent = b; $('ruAlt').textContent = alt; $('ruM').textContent = G.mesafeYaz(m); $('ruCubuk').style.transform = `scaleX(${Math.max(0, Math.min(1, oran))})`;
  e.style.top = S.mod === 'nav' ? $('tabela').offsetTop + $('tabela').offsetHeight + 8 + 'px' : ''; e.classList.toggle('hizli', !!hizli); e.classList.add('var');
}
function uyariKapat() { uyariBu = null; $('radarUyari').classList.remove('var'); }

/* ---------- Hedefsiz sürüş ---------- */
function serbest() {
  sesAc(); mod('serbest'); ekranAcik(true); S.izle = true; S.lim = null; S.radarSoy = new Map(); G0.z = map.getZoom(); konumBasla();
  panel(`<div class="sr"><button class="dg kir" data-e="bitir">Bitir</button><span class="ty"><b>Radarları izliyorum</b><span class="mut" style="display:block">Hedef yok, önündeki radarlar için uyarırım.</span></span></div>`);
  soyle('Hedefsiz sürüş açıldı. Radarları izliyorum.'); dugmeDurum(); if (S.konum) onKonum(S.konum);
}
let sKare = '';
function serbestKonum(k) {
  const v = k.hiz || 0, p = k.p;
  const kr = V.kutuKareleri([p[0] - 0.05, p[1] - 0.05, p[0] + 0.05, p[1] + 0.05]);
  if (kr.join() !== sKare) { sKare = kr.join(); V.radarIndir(kr).then(() => { S.yakin = null; radarCiz(); }).catch(() => { sKare = ''; radarHata(); }); }
  V.sinirIndir(p); if (v > 2 && k.brg != null) S.lim = sinirYumusat(V.sinir(p, k.brg)); hizGoster(v, S.lim);
  if (!ayar.radar || v < 3 || k.brg == null) { if (v < 3) uyariKapat(); return; }
  // Gidiş yönünde, yolun çizgisine yakın en yakın radar
  if (!S.yakin || G.mesafe(S.yakin.p, p) > 1500) S.yakin = { p, a: tumRadarlar().filter(c => G.mesafe(p, [c.lng, c.lat]) < 4000) };
  const u = Math.min(1200, uyariMesafe(v)); let en = null, em = u;
  for (const c of S.yakin.a) {
    const q = [c.lng, c.lat], m = G.mesafe(p, q); if (m >= em) continue;
    const f = G.aciFark(G.yon(p, q), k.brg); if (f > 60) continue;
    if (m * Math.sin(f * Math.PI / 180) < 30 + m * 0.12) { en = c; em = m; }
  }
  if (en) uyariGoster(en, em, u, v); else uyariKapat();
}

/* Önizleme: rotayı hızlandırılmış olarak sürer */
function simBasla(r) {
  simDur(); let d = 0, z = Date.now(); const eski = S.konum;
  const no = setInterval(() => {
    const y = S.rotalar[S.secili]; if (!y || S.mod !== 'nav') return;
    const kam = (y.radar || []).some(c => c.along > d && c.along - d < 500), don = y.steps.some(s => s.k !== 'basla' && Math.abs(s.d - d) < 60);
    const hedef = don ? 9 : kam ? 20 : Math.max(12, Math.min(33, y.uzunluk / y.time * 1.15)); S.simV = (S.simV || 5) + (hedef - (S.simV || 5)) * 0.35;
    d += S.simV; z += 1000; const n = G.noktada(y, d); onKonum({ p: n.pt, hiz: S.simV, brg: n.brg, acc: 5, z });
  }, window.__simMs || 500);
  sim = { no, eski };
}
function simDur() { if (!sim) return; clearInterval(sim.no); const e = sim.eski; sim = null; if (e) { S.konum = e; S.hedefK = e.p; S.hedefB = e.brg; canlandir(); } }

/* ---------- Bildir ---------- */
function bildirAc() {
  S.bildirYer = suruste() || S.konumIzle || !S.yer ? (S.konum ? S.konum.p.slice() : null) : [S.yer.lng, S.yer.lat];
  if (!S.bildirYer) { const c = map.getCenter(); S.bildirYer = [c.lng, c.lat]; if (map.getZoom() < 12) return bildir('Önce konumunu aç ya da haritada yeri yakınlaştır.'); }
  ortu(`<h2>Ne gördün?</h2><span class="mut">${S.yer && !suruste() ? 'Seçtiğin yere' : 'Bulunduğun yere'} eklenir ve bu telefonda uyarı verir.</span><div class="bg">${['mobil', 'radar', 'isik', 'kaza', 'calisma', 'tehlike'].map(t => `<button data-e="bildir" data-v="${t}"><img src="${levhaResim(t)}" alt="">${TUR[t].ad}</button>`).join('')}</div>`);
}

/* ---------- Ayarlar ---------- */
function ayarAc() {
  const s = (k, ad, alt, sec) => `<div class="ay"><label for="a-${k}">${ad}${alt ? `<span class="mut">${alt}</span>` : ''}</label><select id="a-${k}" data-a="${k}">${sec.map(([v, a]) => `<option value="${v}"${String(ayar[k]) === String(v) ? ' selected' : ''}>${a}</option>`).join('')}</select></div>`;
  const c = (k, ad, alt) => `<div class="ay"><label for="a-${k}">${ad}${alt ? `<span class="mut">${alt}</span>` : ''}</label><input type="checkbox" role="switch" id="a-${k}" data-a="${k}"${ayar[k] ? ' checked' : ''}></div>`;
  tam('<h2>Ayarlar</h2>', trafikAyar() + '<h3>Uyarılar</h3>' + c('ses', 'Sesli yönlendirme ve uyarı') + c('radar', 'Radar uyarıları') + c('isik', 'Kırmızı ışık kameraları') + s('uyari', 'Radarı ne kadar önce söylesin', '', [['oto', 'Hıza göre'], [300, '300 m'], [500, '500 m'], [1000, '1 km'], [2000, '2 km']]) + s('tolerans', 'Hız aşımı uyarısı', 'Sınırın ne kadar üstünde', [[0, 'Hemen'], [5, '+5 km/sa'], [10, '+10 km/sa']])
    + '<h3>Rota ve görünüm</h3>' + c('ucretsiz', 'Ücretli yollardan kaçın') + c('otoyolsuz', 'Otoyoldan kaçın') + s('tema', 'Harita rengi', '', [['oto', 'Gece otomatik koyu'], ['acik', 'Hep açık'], ['koyu', 'Hep koyu']])
    + (gizli.length ? `<div class="ay"><span class="ty">Gizlediğin radarlar: ${gizli.length}</span><button class="dg" data-e="gizliGeri">Geri getir</button></div>` : '')
    + '<h3>Bilmen gerekenler</h3><p class="mut">Radar noktaları gönüllülerin OpenStreetMap’e eklediği kayıtlardır; eksik ya da eski olabilir. Hız sınırında her zaman yoldaki levha geçerlidir. Ekran kapanırsa yönlendirme durur, telefonu şarja tak.</p><p class="mut">Harita: OpenFreeMap, OpenStreetMap katkıcıları. Arama: Photon. Rota: OSRM, Valhalla (FOSSGIS). Canlı trafik: TomTom.</p>');
}
const trafikAyar = () => `<h3>Canlı trafik</h3>${ayar.key ? '<p class="iyi">Açık. Rotalar anlık trafiğe göre hesaplanıyor.</p>' : '<p style="margin:4px 0">Trafik için TomTom’un ücretsiz anahtarı gerekir. Kart istemez, bir kez girilir.</p><ol><li><a href="https://my.tomtom.com/" target="_blank" rel="noopener">my.tomtom.com</a> adresinde ücretsiz hesap aç ve giriş yap.</li><li>Menüden Keys → API &amp; SDK Keys’e gir, Create Key’e bas.</li><li>Bir ad yaz; Routing, Search ve Traffic ürünlerini seç.</li><li>Anahtarı kopyala, aşağıya yapıştırıp Kaydet’e bas.</li></ol>'}<input class="anah" id="anahtar" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="TomTom anahtarı" placeholder="TomTom anahtarı" value="${h(ayar.key)}"><div class="dgs"><button class="dg ana" data-e="anahtar">Kaydet</button>${ayar.key ? '<button class="dg" data-e="anahtarSil">Kaldır</button>' : ''}</div>`;
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.a; if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value; ayar[k] = k === 'tolerans' ? +v : v; ayarYaz(); dugmeDurum();
  if (k === 'tema') temaUygula(); if (k === 'radar') gorunur('radar', v); if (k === 'radar' || k === 'isik') { radarCiz(); radarEsle(); gorunumVerisi(); }
});
async function anahtarKaydet() {
  const k = $('anahtar').value.trim(); if (!k) return bildir('Önce anahtarı yapıştır.');
  try { await V.anahtarDene(k); } catch (e) { return bildir(e.kod === 401 || e.kod === 403 || e.kod === 400 ? 'TomTom bu anahtarı kabul etmedi. Eksiksiz kopyaladığını kontrol et.' : 'Anahtar denenemedi. İnternetini kontrol et.', 5000); }
  ayar.key = k; ayar.trafik = true; trafikResme = false; trafikHata = 0; ayarYaz(); dugmeDurum(); tamKapat(); stilYukle(); gorunumVerisi(); bildir('Canlı trafik açıldı.');
}

/* ---------- Olaylar ---------- */
const EYLEM = {
  gez: () => { istekNo++; gez(); duzHarita(); }, serbest, kayitli, tamKapat, ortuKapat, adimlar, yolTarifi: () => rotaIste(), basla: () => basla(false), izle: () => basla(true), durakEkle: () => aramaAc('durak'),
  durakSil: () => { S.duraklar = []; rotaIste(); },
  bitir: () => { surusBitir(); gez(); duzHarita(); },
  evis: v => yerler[v] ? (S.duraklar = [], S.yer = { ...yerler[v] }, rotaIste()) : aramaAc(v), ata: v => aramaAc(v), kat: v => kategoriAra(v),
  kayitliAc: v => yerSec({ ...kayitliYer(v) }), kayitliSil: v => { if (v === 'ev' || v === 'is') yerler[v] = null; else yerler.fav.splice(+v, 1); yaz('yerler', yerler); kayitli(); },
  listeSec: v => {
    const y = { ...liste[+v] }, a = S.atama; delete y.sapma;
    if (a === 'ev' || a === 'is') { yerler[a] = y; yaz('yerler', yerler); tamKapat(); bildir((a === 'ev' ? 'Ev' : 'İş') + ' adresi kaydedildi.'); return; }
    if (a === 'durak') { tamKapat(); if (S.mod === 'nav') { kalanDurak(); S.duraklar.unshift(y); bildir('Durak ekleniyor: ' + y.ad); if (sim) { simDur(); } yenidenRota(true); } else { S.duraklar.push(y); rotaIste(); } return; }
    gecmis = [y, ...gecmis.filter(g => !ayni(g, y))].slice(0, 20); yaz('gecmis', gecmis); yerSec(y);
  },
  rotaSec: v => rotaSec(+v), tercih: v => { ayar[v] = !ayar[v]; ayarYaz(); rotaIste(); },
  yedekAra: async () => {
    const s = $('q').value.trim(); $('sn').innerHTML = '<div class="yk"></div>';
    let ic; try { const r = await V.yedekAra(s); ic = r.length ? listeHtml(r) : `<p class="mut">“${h(s)}” için sonuç yok. İlçe ya da il ekleyip dene.</p>`; } catch (e) { ic = '<p class="mut">Arama yapılamadı. İnternet bağlantını kontrol et ya da yeri haritada uzun basarak seç.</p>'; }
    if ($('sn')) $('sn').innerHTML = ic;
  },
  oneriAl: () => { yeniRota(S.oneri.r); S.oneri = null; navKonum(S.konum); }, oneriYok: () => { S.oneri = null; if (S.konum) navKonum(S.konum); },
  kaydet: kaydetSor, kaydetTur: v => { const y = S.yer; if (v === 'fav') { const i = yerler.fav.findIndex(f => ayni(f, y)); if (i >= 0) yerler.fav.splice(i, 1); else yerler.fav.push({ ...y }); } else yerler[v] = { ...y }; yaz('yerler', yerler); ortuKapat(); bildir('Kaydedildi.'); if (S.mod === 'yer' && $('panel').querySelector('[data-e=yolTarifi]')) yerKart(); },
  paylas: async () => { const y = S.yer, url = location.origin + location.pathname + '?hedef=' + y.lat.toFixed(6) + ',' + y.lng.toFixed(6) + '&ad=' + encodeURIComponent(y.ad || ''); try { if (navigator.share) await navigator.share({ title: y.ad, url }); else { await navigator.clipboard.writeText(url); bildir('Bağlantı kopyalandı.'); } } catch (e) { if (e.name !== 'AbortError') bildir('Paylaşılamadı.'); } },
  bildir: t => { const p = S.bildirYer; bildirimler.push({ id: 'b' + Date.now(), t, lng: p[0], lat: p[1], z: Date.now(), v: null }); yaz('bildirimler', bildirimler); if (S.radarSoy) S.radarSoy.set('b' + bildirimler[bildirimler.length - 1].z, 9); S.yakin = null; ortuKapat(); radarCiz(); bildir(TUR[t].ad + ' eklendi.'); },
  radarSil: id => { if (id[0] === 'b') { bildirimler = bildirimler.filter(b => b.id !== id); yaz('bildirimler', bildirimler); } else { gizli.push(id); yaz('gizli', gizli); } S.yakin = null; ortuKapat(); radarCiz(); radarEsle(); if (S.mod === 'rota' && S.rotalar.length) rotaPanel(); },
  gorunum: v => { ortuKapat(); if (v === 'uydu' && !ayar.key) return tam('<h2>Uydu görüntüsü</h2>', trafikAyar()); ayar.gorunum = v; ayarYaz(); stilYukle(); if (!suruste()) map.easeTo({ pitch: gezEgim(), zoom: ucBoyut() && S.mod !== 'rota' ? Math.max(map.getZoom(), 16) : map.getZoom() }); },
  gizliGeri: () => { gizli = []; yaz('gizli', gizli); radarCiz(); ayarAc(); }, anahtar: anahtarKaydet, anahtarSil: () => { ayar.key = ''; ayar.trafik = false; ayarYaz(); olaylar = []; dugmeDurum(); stilYukle(); ayarAc(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-e]'); if (b && EYLEM[b.dataset.e]) EYLEM[b.dataset.e](b.dataset.v); });
$('araAc').onclick = () => aramaAc(); $('ayarAc').onclick = ayarAc; $('bildirDg').onclick = bildirAc; $('genelDg').onclick = () => { birak(); if (S.rotalar.length) rotaSigdir(); if (suruste()) $('ortala').classList.add('var'); };
$('durakDg').onclick = () => aramaAc('durak'); $('tabelaAna').onclick = adimlar;
$('pusula').onclick = () => map.easeTo({ bearing: 0, pitch: gezEgim() });
$('sesDg').onclick = () => { ayar.ses = !ayar.ses; ayarYaz(); if (!ayar.ses && window.speechSynthesis) speechSynthesis.cancel(); else sesAc(); dugmeDurum(); bildir(ayar.ses ? 'Ses açık' : 'Ses kapalı'); };
$('ortala').onclick = () => { S.izle = true; $('ortala').classList.remove('var'); G0.z = map.getZoom(); canlandir(); };
$('konumDg').onclick = async () => { const p = await konumAl(); if (!p) return; S.izle = S.konumIzle = true; $('konumDg').classList.add('acik'); map.easeTo({ center: p, zoom: Math.max(map.getZoom(), 16), pitch: gezEgim(), padding: { top: 0, bottom: 0, left: 0, right: 0 } }); };
$('radarDg').onclick = () => { ayar.radar = !ayar.radar; ayarYaz(); gorunur('radar', ayar.radar); radarCiz(); dugmeDurum(); gorunumVerisi(); bildir(ayar.radar ? 'Radarlar açık' : 'Radarlar kapalı'); };
$('trafikDg').onclick = () => { if (!ayar.key) return tam('<h2>Trafik durumu</h2>', trafikAyar()); ayar.trafik = !ayar.trafik; ayarYaz(); [...TR_KATMAN, 'olay', 'olay-cizgi'].forEach(i => gorunur(i, ayar.trafik)); dugmeDurum(); gorunumVerisi(); };
$('gorDg').onclick = () => ortu(`<h2>Harita görünümü</h2><div class="bg">${[['3b', '3B harita', 'bina'], ['uydu', 'Uydu 3B', 'uydu'], ['2b', 'Düz harita', 'harita']].map(([v, a, i]) => `<button class="${ayar.gorunum === v ? 'on' : ''}" aria-pressed="${ayar.gorunum === v}" data-e="gorunum" data-v="${v}">${ikon(i)}${a}</button>`).join('')}</div>${ayar.key ? '' : '<p class="mut">Uydu için Ayarlar’dan TomTom anahtarı girilmeli.</p>'}`);
addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('ortu').hidden) ortuKapat(); else if (!$('tam').hidden) tamKapat(); } });
// Trafik renklerini ve gece/gündüzü tazele
setInterval(() => { if (document.hidden) return; temaUygula(); if (stilHazir && ayar.key && ayar.trafik && map.getSource('trafik')) map.getSource('trafik').setTiles([trafikResme ? V.trafikResim(ayar.key, koyu) : V.trafikCizgi(ayar.key)]); }, 18e4);

/* ---------- Açılış ---------- */
const prm = new URLSearchParams(location.search), hd = /^(-?[\d.]+),(-?[\d.]+)$/.exec(prm.get('hedef') || ''), linkVar = !!hd;
if (window.maplibregl) {
  try { haritaKur(); } catch (e) { $('harita').innerHTML = '<p style="padding:120px 24px">Bu cihaz haritayı çizemiyor (WebGL kapalı). Tarayıcını güncelleyip tekrar dene.</p>'; throw e; }
  gez(); konumBasla();
  if (hd) { yerSec({ lat: +hd[1], lng: +hd[2], ad: prm.get('ad') || '' }); history.replaceState(null, '', location.pathname); }
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
window.__nav = { S, map: () => map, onKonum, ayar };
})();
