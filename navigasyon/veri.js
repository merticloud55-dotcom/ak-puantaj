// İnternetten gelen her şey: arama, rota, radar, hız sınırı, trafik.
(function () {
'use strict';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const TT = 'https://api.tomtom.com';

async function al(url, opt, ms) {
  const c = new AbortController(), z = setTimeout(() => c.abort(), ms || 12000);
  try {
    const r = await fetch(url, { ...opt, signal: c.signal });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.kod = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(z); }
}
async function overpass(q) {
  let hata;
  for (const u of [...OVERPASS, null, ...OVERPASS]) try {
    if (!u) { await new Promise(r => setTimeout(r, 5000)); continue; } // sunucular meşgulse bir kez daha dene
    const j = await al(u, { method: 'POST', body: new URLSearchParams({ data: q }) }, 30000);
    if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(j.remark);
    return j;
  } catch (e) { hata = e; }
  throw hata;
}

/* Arama */
function photonYer(f) {
  const p = f.properties, sokak = [p.street, p.housenumber].filter(Boolean).join(' No:');
  const ad = p.name || sokak || p.district || p.city || 'Seçilen konum';
  const alt = [p.name ? sokak : '', p.district || p.locality, p.city || p.county, p.state].filter((x, i, a) => x && x !== ad && a.indexOf(x) === i);
  return { ad, alt: alt.join(', '), lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
}
async function ara(q, yakin, key) {
  if (key) try {
    const j = await al(`${TT}/search/2/search/${encodeURIComponent(q)}.json?key=${encodeURIComponent(key)}&language=tr-TR&typeahead=true&limit=12` + (yakin ? `&lat=${yakin[1].toFixed(4)}&lon=${yakin[0].toFixed(4)}` : '&countrySet=TR'), null, 8000);
    if (j.results && j.results.length) return j.results.map(r => ({ ad: (r.poi && r.poi.name) || r.address.freeformAddress, alt: r.poi ? r.address.freeformAddress : [r.address.countrySubdivision, r.address.country].filter(Boolean).join(', '), lng: r.position.lon, lat: r.position.lat }));
  } catch (e) { /* ücretsiz aramaya düş */ }
  const j = await al('https://photon.komoot.io/api/?limit=12&q=' + encodeURIComponent(q) + (yakin ? `&lat=${yakin[1].toFixed(3)}&lon=${yakin[0].toFixed(3)}&zoom=10` : '&lat=39&lon=35&zoom=5'), null, 8000);
  return j.features.map(photonYer);
}
// Asıl arama sunucusu cevap vermezse, kullanıcının isteğiyle tek seferlik arama
async function yedekAra(q) {
  const j = await al('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&accept-language=tr&countrycodes=tr&q=' + encodeURIComponent(q), null, 10000);
  return j.map(y => { const p = y.display_name.split(', '); return { ad: y.name || p[0], alt: p.slice(1, 5).join(', '), lng: +y.lon, lat: +y.lat }; });
}
async function adres(lng, lat) {
  const j = await al(`https://photon.komoot.io/reverse?lon=${lng}&lat=${lat}`, null, 7000);
  return j.features[0] ? photonYer(j.features[0]) : null;
}
const KATEGORI = {
  benzin: ['Benzinlik', '["amenity"="fuel"]'], sarj: ['Şarj istasyonu', '["amenity"="charging_station"]'], otopark: ['Otopark', '["amenity"="parking"]["access"!~"private|no|customers"]'],
  yemek: ['Yemek', '["amenity"~"^(restaurant|fast_food)$"]'], eczane: ['Eczane', '["amenity"="pharmacy"]'], hastane: ['Hastane', '["amenity"="hospital"]'], mola: ['Mola yeri', '["highway"~"^(services|rest_area)$"]']
};
// yol: verilirse o çizginin çevresinde, yoksa merkezin çevresinde arar
async function kategori(k, merkez, yol) {
  const [ad, f] = KATEGORI[k];
  const cevre = yol ? '600,' + Geo.seyrelt(yol, 700, 90).map(p => p[1].toFixed(4) + ',' + p[0].toFixed(4)).join(',')
    : (k === 'hastane' || k === 'mola' ? 25000 : k === 'benzin' || k === 'sarj' ? 10000 : 2500) + ',' + merkez[1].toFixed(4) + ',' + merkez[0].toFixed(4);
  const j = await overpass(`[out:json][timeout:20];nwr${f}(around:${cevre});out center tags 250;`);
  return j.elements.map(e => {
    const t = e.tags || {}, c = e.center || e;
    return { ad: t.name || t.brand || t.operator || ad, alt: [t.brand && t.name && t.brand !== t.name ? t.brand : '', [t['addr:street'], t['addr:district']].filter(Boolean).join(', '), t.opening_hours === '24/7' ? '24 saat açık' : ''].filter(Boolean).join(' · ') || ad, lng: c.lon, lat: c.lat };
  }).filter(y => y.lng != null);
}

/* Rota */
async function rota(noktalar, o) { // o: {key, ucretsiz, otoyolsuz, brg, tek}
  if (o.key) try { return await tomtomRota(noktalar, o); }
  catch (e) { if (e.kod === 401 || e.kod === 403 || e.kod === 429) o.uyari && o.uyari(e.kod === 429 ? 'Günlük trafik kotası doldu, trafiksiz rota gösteriliyor.' : 'Trafik anahtarı kabul edilmedi, trafiksiz rota gösteriliyor.'); }
  const sira = o.ucretsiz || o.otoyolsuz ? [valhallaRota] : [osrmRota, valhallaRota];
  let hata;
  for (const f of sira) try { return await f(noktalar, o); } catch (e) { hata = e; }
  throw hata;
}
async function tomtomRota(n, o) {
  const yol = n.map(p => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join(':');
  let q = `key=${encodeURIComponent(o.key)}&traffic=true&travelMode=car&routeType=fastest&instructionsType=text&language=tr-TR&sectionType=traffic&sectionType=tollRoad&maxAlternatives=${o.tek || n.length > 2 ? 0 : 2}`;
  if (o.ucretsiz) q += '&avoid=tollRoads'; if (o.otoyolsuz) q += '&avoid=motorways';
  if (o.brg != null) q += '&vehicleHeading=' + Math.round(o.brg) % 360;
  const u = `${TT}/routing/1/calculateRoute/${yol}/json?${q}`;
  // Hız sınırı bölümleri her anahtarda açık değil; reddedilirse onsuz iste
  if (!tomtomRota.sinirsiz) try { return Geo.tomtomCevir(await al(u + '&sectionType=speedLimit')); }
  catch (e) { if (e.kod !== 400 && e.kod !== 403) throw e; }
  const r = Geo.tomtomCevir(await al(u)); tomtomRota.sinirsiz = true; return r;
}
async function osrmRota(n, o) {
  const taban = 'https://router.project-osrm.org/route/v1/driving/' + n.map(p => p[0].toFixed(6) + ',' + p[1].toFixed(6)).join(';') + '?overview=full&geometries=geojson&steps=true&alternatives=' + (o.tek || n.length > 2 ? 'false' : '3');
  if (o.brg != null) try { return Geo.osrmCevir(await al(taban + '&bearings=' + Math.round(o.brg) % 360 + ',60' + ';'.repeat(n.length - 1))); } catch (e) { /* yönsüz dene */ }
  return Geo.osrmCevir(await al(taban));
}
async function valhallaRota(n, o) {
  const istek = { locations: n.map((p, i) => ({ lat: p[1], lon: p[0], type: 'break', ...(i === 0 && o.brg != null ? { heading: Math.round(o.brg) % 360, heading_tolerance: 60 } : {}) })),
    costing: 'auto', costing_options: { auto: { use_tolls: o.ucretsiz ? 0 : 0.5, use_highways: o.otoyolsuz ? 0 : 1 } }, units: 'kilometers', language: 'tr-TR', alternates: o.tek || n.length > 2 ? 0 : 2 };
  return Geo.valhallaCevir(await al('https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(JSON.stringify(istek)), null, 20000));
}

/* Radarlar: yarım derecelik kareler hâlinde indirilir, bir hafta telefonda saklanır */
const KARE = 0.5, HAFTA = 7 * 864e5;
let kareler = {};
try { kareler = JSON.parse(localStorage.getItem('aknav.radar')) || {}; } catch (e) { }
const suren = new Map();
const kareAdi = p => Math.floor(p[0] / KARE) + '_' + Math.floor(p[1] / KARE);
function kutuKareleri(b) { // [batı, güney, doğu, kuzey]
  const out = [];
  for (let x = Math.floor(b[0] / KARE); x <= Math.floor(b[2] / KARE); x++) for (let y = Math.floor(b[1] / KARE); y <= Math.floor(b[3] / KARE); y++) out.push(x + '_' + y);
  return out;
}
// Yayınla birlikte gelen Türkiye listesi; bir aydan yeniyse Türkiye için ayrıca istek yapılmaz
let hazir = null, hazirCizildi = false;
const hazirYukle = al('radarlar.json').then(j => { if (Array.isArray(j.c)) hazir = j; }).catch(() => { });
const hazirda = a => { if (!hazir || Date.now() - hazir.z > 30 * 864e5) return false; const [x, y] = a.split('_').map(Number); return x >= 51 && x < 90 && y >= 71 && y < 85; };
async function radarIndir(adlar) {
  await hazirYukle;
  const ilk = hazir && !hazirCizildi; hazirCizildi = true;
  const eksik = [...new Set(adlar)].filter(a => !hazirda(a) && !(kareler[a] && Date.now() - kareler[a].z < HAFTA));
  const bekle = eksik.filter(a => suren.has(a)).map(a => suren.get(a)), yeni = eksik.filter(a => !suren.has(a));
  for (let i = 0; i < yeni.length; i += 12) {
    const dilim = yeni.slice(i, i + 12);
    const is = (async () => {
      const q = dilim.map(a => { const [x, y] = a.split('_').map(Number), k = `(${y * KARE},${x * KARE},${(y + 1) * KARE},${(x + 1) * KARE})`; return `node["highway"="speed_camera"]${k};relation["type"="enforcement"]${k};`; }).join('');
      const c = Geo.radarCevir(await overpass(`[out:json][timeout:25];(${q});out geom;`));
      for (const a of dilim) kareler[a] = { z: Date.now(), c: [] };
      for (const r of c) { const k = kareler[kareAdi([r.lng, r.lat])]; if (k && !k.c.some(o => o.id === r.id)) k.c.push(r); }
      try { localStorage.setItem('aknav.radar', JSON.stringify(kareler)); }
      catch (e) { try { localStorage.removeItem('aknav.radar'); } catch (e2) { } }
    })().finally(() => dilim.forEach(a => suren.delete(a)));
    dilim.forEach(a => suren.set(a, is)); bekle.push(is);
  }
  await Promise.all(bekle);
  return ilk || eksik.length > 0;
}
const radarlar = () => { const g = new Map(hazir ? hazir.c.map(c => [c.id, c]) : []); for (const k in kareler) for (const c of kareler[k].c) g.set(c.id, c); return [...g.values()]; };
const rotaRadarIndir = r => radarIndir(Geo.seyrelt(r.coords, 4000).map(kareAdi));

/* Hız sınırları: yalnızca sürerken, çevredeki küçük kareler */
const HK = 0.04, yollar = new Map();
function sinirIndir(p) {
  const x = Math.floor(p[0] / HK), y = Math.floor(p[1] / HK), a = x + '_' + y, v = yollar.get(a);
  if (v && (v.bekliyor || v.w || Date.now() - v.z < 60000)) return;
  yollar.set(a, { bekliyor: true });
  const e = 0.004;
  overpass(`[out:json][timeout:20];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|motorway_link|trunk_link|primary_link)$"]["maxspeed"](${(y * HK - e).toFixed(4)},${(x * HK - e).toFixed(4)},${((y + 1) * HK + e).toFixed(4)},${((x + 1) * HK + e).toFixed(4)});out tags geom;`)
    .then(j => { yollar.set(a, { w: j.elements.filter(w => w.geometry).map(w => { const t = w.tags; return { tek: t.oneway === 'yes' || t.highway === 'motorway', v: Geo.hizCoz(t.maxspeed), f: Geo.hizCoz(t['maxspeed:forward']), b: Geo.hizCoz(t['maxspeed:backward']), g: w.geometry.map(q => [q.lon, q.lat]) }; }) });
      if (yollar.size > 12) yollar.delete(yollar.keys().next().value); })
    .catch(() => yollar.set(a, { z: Date.now() }));
}
function sinir(p, brg) {
  const k = yollar.get(Math.floor(p[0] / HK) + '_' + Math.floor(p[1] / HK));
  if (!k || !k.w) return null;
  let en = null, puan = 22;
  for (const w of k.w) for (let i = 0; i < w.g.length - 1; i++) {
    const a = w.g[i], b = w.g[i + 1];
    if (Math.min(a[1], b[1]) - p[1] > 3e-4 || p[1] - Math.max(a[1], b[1]) > 3e-4 || Math.min(a[0], b[0]) - p[0] > 4e-4 || p[0] - Math.max(a[0], b[0]) > 4e-4) continue;
    const f = Geo.aciFark(brg, Geo.yon(a, b)), ters = f > 90;
    if ((ters ? 180 - f : f) > 30 || (ters && w.tek)) continue;
    const d = Geo.izdusum(p, a, b).d;
    if (d < puan) { puan = d; en = (ters ? w.b : w.f) || w.v; }
  }
  return en;
}

/* Trafik (TomTom) */
// Çizgi (vektör) karolar; hesapta kapalıysa resim karolara düşülür
const uyduKaro = key => `${TT}/map/1/tile/sat/main/{z}/{x}/{y}.jpg?key=${encodeURIComponent(key)}`;
const trafikCizgi = key => `${TT}/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.pbf?key=${encodeURIComponent(key)}`;
const trafikResim = (key, koyu) => `${TT}/traffic/map/4/tile/flow/relative0${koyu ? '-dark' : ''}/{z}/{x}/{y}.png?tileSize=512&key=${encodeURIComponent(key)}`;
async function olaylar(b, key) {
  const f = '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description},from,to,length,delay}}}';
  const j = await al(`${TT}/traffic/services/5/incidentDetails?key=${encodeURIComponent(key)}&bbox=${b.map(x => x.toFixed(4)).join(',')}&fields=${encodeURIComponent(f)}&language=tr-TR&timeValidityFilter=present`);
  return (j.incidents || []).map(i => { const g = i.geometry, p = i.properties; return { id: p.id, c: p.iconCategory, sev: p.magnitudeOfDelay, ad: (p.events || []).map(e => e.description).filter(Boolean).join(', '), from: p.from, to: p.to, delay: p.delay, len: p.length, orta: g.type === 'Point' ? g.coordinates : g.coordinates[g.coordinates.length >> 1], cizgi: g.type === 'LineString' ? g.coordinates : null }; });
}
const anahtarDene = key => al(`${TT}/search/2/search/Ankara.json?limit=1&key=${encodeURIComponent(key)}`);

window.Veri = { ara, yedekAra, adres, KATEGORI, kategori, rota, radarIndir, radarlar, rotaRadarIndir, kutuKareleri, sinirIndir, sinir, uyduKaro, trafikCizgi, trafikResim, olaylar, anahtarDene };
})();
