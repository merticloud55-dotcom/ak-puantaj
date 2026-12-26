// Harita matematiği, rota biçimi ve Türkçe yönlendirme metinleri. Ağ ya da ekran kullanmaz (test/navigasyon.js ile denenir).
(function (kok) {
'use strict';
const RAD = Math.PI / 180, M = 111320;

function mesafe(a, b) {
  const dy = (b[1] - a[1]) * M, dx = (b[0] - a[0]) * M * Math.cos((a[1] + b[1]) / 2 * RAD);
  return Math.hypot(dx, dy);
}
function yon(a, b) {
  const dx = (b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * RAD), dy = b[1] - a[1];
  return (Math.atan2(dx, dy) / RAD + 360) % 360;
}
const aciFark = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// p noktasını a-b parçasına izdüşürür
function izdusum(p, a, b) {
  const k = Math.cos(p[1] * RAD) * M;
  const ax = (a[0] - p[0]) * k, ay = (a[1] - p[1]) * M, bx = (b[0] - p[0]) * k, by = (b[1] - p[1]) * M;
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
  return { t, d: Math.hypot(ax + t * dx, ay + t * dy) };
}

const HUCRE = 0.01;
// Rotayı kullanıma hazırlar: birikimli mesafe ve hızlı arama için ızgara
function hazirla(r) {
  const c = r.coords = r.coords.filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1] || i === a.length - 1);
  const cum = [0], grid = new Map();
  for (let i = 1; i < c.length; i++) {
    const d = mesafe(c[i - 1], c[i]);
    cum.push(cum[i - 1] + d);
    const n = Math.max(1, Math.ceil(d / 500));
    for (let k = 0; k <= n; k++) {
      const key = Math.floor((c[i - 1][0] + (c[i][0] - c[i - 1][0]) * k / n) / HUCRE) + '_' + Math.floor((c[i - 1][1] + (c[i][1] - c[i - 1][1]) * k / n) / HUCRE);
      let g = grid.get(key); if (!g) grid.set(key, g = []);
      if (g[g.length - 1] !== i - 1) g.push(i - 1);
    }
  }
  r.cum = cum; r.grid = grid; r.uzunluk = cum[cum.length - 1];
  return r;
}
function sonuc(r, p, i, z) {
  const a = r.coords[i], b = r.coords[i + 1];
  return { i, off: z.d, along: r.cum[i] + (r.cum[i + 1] - r.cum[i]) * z.t,
    pt: [a[0] + (b[0] - a[0]) * z.t, a[1] + (b[1] - a[1]) * z.t], brg: yon(a, b) };
}
// Rotanın tamamında en yakın yer. brg verilirse ters yöndeki yol parçaları cezalandırılır.
function yakala(r, p, brg) {
  const gx = Math.floor(p[0] / HUCRE), gy = Math.floor(p[1] / HUCRE);
  let en = null, puan = Infinity;
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (const i of r.grid.get((gx + x) + '_' + (gy + y)) || []) {
    const z = izdusum(p, r.coords[i], r.coords[i + 1]);
    const s = z.d + (brg != null && aciFark(brg, yon(r.coords[i], r.coords[i + 1])) > 100 ? 40 : 0);
    if (s < puan) { puan = s; en = [i, z]; }
  }
  return en && sonuc(r, p, en[0], en[1]);
}
// Sürüş sırasında: son yerin çevresine bakar, tutmazsa tüm rotada arar
function takip(r, p, once, brg) {
  if (once) {
    let en = null, puan = Infinity;
    let i = once.i; while (i > 0 && r.cum[i] > once.along - 80) i--;
    for (; i < r.coords.length - 1 && r.cum[i] < once.along + 800; i++) {
      const z = izdusum(p, r.coords[i], r.coords[i + 1]);
      const s = z.d + (brg != null && aciFark(brg, yon(r.coords[i], r.coords[i + 1])) > 100 ? 40 : 0);
      if (s < puan - 0.01) { puan = s; en = [i, z]; }
    }
    if (en && en[1].d < 40) return sonuc(r, p, en[0], en[1]);
  }
  return yakala(r, p, brg) || { i: 0, off: Infinity, along: 0, pt: r.coords[0], brg: 0 };
}
function noktada(r, d) {
  d = Math.max(0, Math.min(r.uzunluk, d));
  let a = 0, b = r.cum.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (r.cum[m] <= d) a = m; else b = m; }
  const l = r.cum[b] - r.cum[a], t = l ? (d - r.cum[a]) / l : 0, p = r.coords[a], q = r.coords[b];
  return { i: a, pt: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], brg: yon(p, q) };
}
// Verilen mesafeden sonra kalan süre (sn); adımların süreleri arasında orantı kurar
function kalanSure(r, along) {
  const s = r.steps;
  if (!s.length) return r.time * (1 - along / r.uzunluk);
  for (let i = s.length - 1; i >= 0; i--) if (along >= s[i].d || i === 0) {
    const n = s[i + 1] || { d: r.uzunluk, t: r.time }, l = n.d - s[i].d;
    const t = s[i].t + (n.t - s[i].t) * (l > 0 ? Math.max(0, Math.min(1, (along - s[i].d) / l)) : 0);
    return Math.max(0, r.time - t);
  }
}
// Rota üzerindeki radarları sırayla bulur
function rotadakiRadarlar(r, radarlar, esik) {
  const out = [];
  for (const c of radarlar) {
    if (c.t === 'ortalama') {
      const a = yakala(r, c.from), b = yakala(r, c.to);
      if (a && b && a.off < 40 && b.off < 40 && b.along - a.along > 300) out.push({ ...c, along: a.along, bitis: b.along });
      continue;
    }
    const s = yakala(r, [c.lng, c.lat]);
    if (s && s.off <= (esik || 30)) out.push({ ...c, along: s.along });
  }
  out.sort((x, y) => x.along - y.along);
  // Aynı yerdeki kopyaları at (şerit başına ayrı işaretlenmiş kameralar)
  return out.filter((c, i) => !out.slice(0, i).some(o => o.t === c.t && c.along - o.along < 60));
}
function coz(str, hassas) { // polyline çözücü
  const out = [], f = Math.pow(10, hassas); let i = 0, lat = 0, lng = 0;
  const oku = () => { let b, s = 0, r = 0; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { lat += oku(); lng += oku(); out.push([lng / f, lat / f]); }
  return out;
}
function seyrelt(coords, adim, enCok) {
  const out = [coords[0]]; let d = 0;
  for (let i = 1; i < coords.length; i++) { d += mesafe(coords[i - 1], coords[i]); if (d >= adim) { out.push(coords[i]); d = 0; } }
  if (out[out.length - 1] !== coords[coords.length - 1]) out.push(coords[coords.length - 1]);
  return enCok && out.length > enCok ? seyrelt(coords, adim * 1.6, enCok) : out;
}

/* ---------- Metinler ---------- */
const TARIF = {
  duz: 'Düz devam edin', sag: 'Sağa dönün', sol: 'Sola dönün', 'hafif-sag': 'Hafif sağa dönün', 'hafif-sol': 'Hafif sola dönün',
  'keskin-sag': 'Keskin sağa dönün', 'keskin-sol': 'Keskin sola dönün', 'tut-sag': 'Sağ şeritten devam edin', 'tut-sol': 'Sol şeritten devam edin',
  udonus: 'U dönüşü yapın', 'cikis-sag': 'Sağdaki çıkıştan çıkın', 'cikis-sol': 'Soldaki çıkıştan çıkın', katil: 'Yola katılın',
  feribot: 'Feribota binin', durak: 'Durağınıza vardınız', varis: 'Hedefinize vardınız', basla: 'Yola çıkın'
};
const tarif = s => s.k === 'kavsak' ? (s.exit ? `Dönel kavşakta ${s.exit}. çıkıştan çıkın` : 'Dönel kavşağa girin') : TARIF[s.k] || TARIF.duz;
const sayi = (n, b) => n.toLocaleString('tr-TR', { maximumFractionDigits: b });
function mesafeYaz(m) {
  if (m < 1000) return (m < 100 ? Math.max(0, Math.round(m / 10) * 10) : Math.min(950, Math.round(m / 50) * 50)) + ' m';
  return sayi(m / 1000, m < 10000 ? 1 : 0) + ' km';
}
const mesafeOku = m => mesafeYaz(m).replace(/ m$/, ' metre').replace(/ km$/, ' kilometre');
function sureYaz(s) {
  const d = Math.max(1, Math.round(s / 60));
  return d < 60 ? d + ' dk' : Math.floor(d / 60) + ' sa' + (d % 60 ? ' ' + d % 60 + ' dk' : '');
}
function hizCoz(v) { // OSM maxspeed değeri -> km/sa
  if (!v) return null;
  const tr = { 'TR:urban': 50, 'TR:rural': 90 }[v];
  if (tr) return tr;
  const m = /^(\d+)( mph)?$/.exec(v.split(';')[0].trim());
  return m ? Math.round(m[1] * (m[2] ? 1.609 : 1)) : null;
}
function gunduzMu(t, lng, lat) { // yaklaşık güneş yüksekliği
  const g = t / 864e5 - 10957.5, q = (280.459 + 0.98564736 * g) % 360, a = (357.529 + 0.98560028 * g) * RAD;
  const L = (q + 1.915 * Math.sin(a) + 0.02 * Math.sin(2 * a)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const h = ((18.697374558 + 24.06570982441908 * g) % 24) * 15 * RAD + lng * RAD - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(h)) / RAD > -2;
}

/* ---------- Rota sağlayıcılarının cevaplarını ortak biçime çevirme ----------
   { coords, steps:[{d,t,k,street,exit}], time, delay, traffic:[{a,b,sev}], limits:[{a,b,v}], toll }  (d,a,b: başlangıçtan metre, t: sn) */
function osrmCevir(j) {
  const EK = { right: 'sag', left: 'sol', 'slight right': 'hafif-sag', 'slight left': 'hafif-sol', 'sharp right': 'keskin-sag', 'sharp left': 'keskin-sol', uturn: 'udonus' };
  return j.routes.map(r => {
    const steps = []; let d = 0, t = 0;
    r.legs.forEach((leg, li) => leg.steps.forEach(s => {
      const m = s.maneuver, ek = m.modifier || '', yan = /right/.test(ek) ? 'sag' : /left/.test(ek) ? 'sol' : '';
      let k = null;
      switch (m.type) {
        case 'depart': k = li ? null : 'basla'; break;
        case 'arrive': k = li === r.legs.length - 1 ? 'varis' : 'durak'; break;
        case 'roundabout': case 'rotary': k = 'kavsak'; break;
        case 'roundabout turn': k = EK[ek] || 'kavsak'; break;
        case 'exit roundabout': case 'exit rotary': case 'new name': case 'notification': break;
        case 'merge': k = 'katil'; break;
        case 'on ramp': k = yan ? 'tut-' + yan : 'katil'; break;
        case 'off ramp': k = 'cikis-' + (yan || 'sag'); break;
        case 'fork': k = yan ? 'tut-' + yan : null; break;
        case 'continue': k = ek === 'uturn' ? 'udonus' : /^slight|straight|^$/.test(ek) ? null : EK[ek]; break;
        default: k = EK[ek] || null;
      }
      if (k) steps.push({ d, t, k, exit: m.exit, street: s.name || s.destinations || s.ref || '' });
      d += s.distance; t += s.duration;
    }));
    return bitir({ coords: r.geometry.coordinates, steps, time: r.duration, delay: null, traffic: [], limits: [], toll: null, kaynak: 'osrm' }, d);
  });
}
function valhallaCevir(j) {
  const K = { 9: 'hafif-sag', 10: 'sag', 11: 'keskin-sag', 12: 'udonus', 13: 'udonus', 14: 'keskin-sol', 15: 'sol', 16: 'hafif-sol', 17: 'katil', 18: 'tut-sag', 19: 'tut-sol',
    20: 'cikis-sag', 21: 'cikis-sol', 23: 'tut-sag', 24: 'tut-sol', 25: 'katil', 26: 'kavsak', 28: 'feribot', 37: 'katil', 38: 'katil' };
  return [j.trip, ...(j.alternates || []).map(a => a.trip)].map(tr => {
    const coords = [], steps = []; let d = 0, t = 0;
    tr.legs.forEach((leg, li) => {
      coords.push(...coz(leg.shape, 6));
      for (const m of leg.maneuvers) {
        const k = m.type <= 3 ? (li ? null : 'basla') : m.type <= 6 ? (li === tr.legs.length - 1 ? 'varis' : 'durak') : K[m.type];
        if (k) steps.push({ d, t, k, exit: m.roundabout_exit_count, street: (m.street_names || m.begin_street_names || [])[0] || '' });
        d += m.length * 1000; t += m.time;
      }
    });
    return bitir({ coords, steps, time: tr.summary.time, delay: null, traffic: [], limits: [], toll: !!tr.summary.has_toll, kaynak: 'valhalla' }, d);
  });
}
function tomtomCevir(j) {
  const tur = m => {
    const yan = /RIGHT/.test(m) ? 'sag' : /LEFT/.test(m) ? 'sol' : '';
    if (/^ARRIVE/.test(m)) return 'varis';
    if (/^WAYPOINT/.test(m)) return 'durak';
    if (m === 'DEPART') return 'basla';
    if (/^ROUNDABOUT/.test(m)) return 'kavsak';
    if (/UTURN/.test(m)) return 'udonus';
    if (/^TURN_/.test(m)) return yan;
    if (/^BEAR_/.test(m)) return 'hafif-' + yan;
    if (/^SHARP_/.test(m)) return 'keskin-' + yan;
    if (/^KEEP_/.test(m)) return 'tut-' + yan;
    if (/EXIT/.test(m)) return 'cikis-' + (yan || 'sag');
    if (/^ENTER_|RAMP/.test(m)) return 'katil';
    if (m === 'TAKE_FERRY') return 'feribot';
    return null;
  };
  return j.routes.map(r => {
    const coords = []; for (const l of r.legs) for (const p of l.points) coords.push([p.longitude, p.latitude]);
    // Bölümler ham nokta sırasına göre verilir; hazirla() yinelenen noktaları atmadan önce metreye çevir
    const ham = [0]; for (let i = 1; i < coords.length; i++) ham.push(ham[i - 1] + mesafe(coords[i - 1], coords[i]));
    const oran = ham[ham.length - 1] / (r.summary.lengthInMeters || 1);
    const yer = i => ham[Math.min(i, ham.length - 1)];
    const steps = ((r.guidance && r.guidance.instructions) || []).map(s => ({ d: s.routeOffsetInMeters * oran, t: s.travelTimeInSeconds, k: tur(s.maneuver || ''), exit: s.roundaboutExitNumber,
      street: s.street || (s.roadNumbers || [])[0] || s.signpostText || '' })).filter(s => s.k);
    const sec = t => (r.sections || []).filter(s => s.sectionType === t);
    return bitir({ coords, steps, time: r.summary.travelTimeInSeconds, delay: r.summary.trafficDelayInSeconds || 0,
      traffic: sec('TRAFFIC').map(s => ({ a: yer(s.startPointIndex), b: yer(s.endPointIndex), sev: s.magnitudeOfDelay || 0, cat: s.simpleCategory, delay: s.delayInSeconds || 0 })),
      limits: sec('SPEED_LIMIT').map(s => ({ a: yer(s.startPointIndex), b: yer(s.endPointIndex), v: s.maxSpeedLimitInKmh })).filter(l => l.v),
      toll: sec('TOLL_ROAD').length > 0, kaynak: 'tomtom' });
  });
}
function bitir(r, adimToplam) {
  hazirla(r);
  if (adimToplam) { const o = r.uzunluk / adimToplam; for (const s of r.steps) s.d *= o; } // sağlayıcının metresini çizgininkine oturt
  if (!r.steps.length || r.steps[r.steps.length - 1].k !== 'varis') r.steps.push({ d: r.uzunluk, t: r.time, k: 'varis', street: '' });
  return r;
}
// Overpass cevabı -> radar listesi
function radarCevir(j) {
  const cams = [], rel = [];
  const tur = t => /average/.test(t.enforcement || '') || t['speed_camera'] === 'average' ? 'ortalama' : /traffic_signals|red_light/.test((t.enforcement || '') + (t.red_light_camera || '')) ? 'isik' : 'radar';
  for (const e of j.elements || []) {
    const t = e.tags || {};
    if (e.type === 'node') cams.push({ id: 'n' + e.id, lng: e.lon, lat: e.lat, t: tur(t) === 'isik' ? 'isik' : 'radar', v: hizCoz(t.maxspeed) });
    else if (e.type === 'relation') rel.push(e);
  }
  for (const e of rel) {
    const t = e.tags || {}, tip = tur(t), uy = rol => (e.members || []).filter(m => m.role === rol && m.lat != null);
    if (!/maxspeed|average|traffic_signals|red_light/.test(t.enforcement || '')) continue;
    const from = uy('from')[0], to = uy('to')[0];
    if (tip === 'ortalama' && from && to) {
      cams.push({ id: 'r' + e.id, t: 'ortalama', lng: from.lon, lat: from.lat, from: [from.lon, from.lat], to: [to.lon, to.lat], v: hizCoz(t.maxspeed) });
      continue;
    }
    for (const dv of uy('device')) {
      const v = hizCoz(t.maxspeed), o = cams.find(c => c.id === 'n' + dv.ref);
      if (o) { o.v = o.v || v; if (tip === 'isik') o.t = 'isik'; }
      else cams.push({ id: 'n' + dv.ref, lng: dv.lon, lat: dv.lat, t: tip === 'isik' ? 'isik' : 'radar', v });
    }
  }
  return cams;
}

const G = { mesafe, yon, aciFark, izdusum, hazirla, yakala, takip, noktada, kalanSure, rotadakiRadarlar, coz, seyrelt, tarif, sayi, mesafeYaz, mesafeOku, sureYaz, hizCoz, gunduzMu, osrmCevir, valhallaCevir, tomtomCevir, radarCevir };
if (typeof module !== 'undefined') module.exports = G; else kok.Geo = G;
})(this);
