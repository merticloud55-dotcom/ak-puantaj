{
const T = window.TARIF || [];
const BY = Object.fromEntries(T.map(r => [r.i, r]));
const K = ['c', 'a', 'y', 't'];
const KAD = {c: 'ÇORBA', a: 'ANA YEMEK', y: 'YANINDA', t: 'TATLI'};
const KADS = {c: 'Çorbalar', a: 'Ana yemekler', y: 'Yanında', t: 'Tatlılar'};
const ZOR = ['', 'Kolay', 'Orta', 'Emek ister'];
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const low = s => String(s).toLocaleLowerCase('tr');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- kayıt ---------- */
const KEY = 'evlokantasi_v1';
const blank = () => ({menu: null, used: {c: [], a: [], y: [], t: []}, combos: [], hist: [], ex: ['brokoli'], rate: 0.95, voice: '', checks: {}});
let S = blank();
try { const x = JSON.parse(localStorage.getItem(KEY)); if (x) S = Object.assign(blank(), x); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const fmtDay = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('tr-TR', {weekday: 'long', day: 'numeric', month: 'long'}); };

const toastEl = $('#toast'); let tt;
function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('on'), 2600); }

/* ---------- seçim mantığı ---------- */
const allowed = r => !S.ex.some(w => w && (low(r.n).includes(w) || r.m.some(x => low(x).includes(w))));
const pool = k => T.filter(r => r.k === k && allowed(r));
function pick(k, avoid) {
  const p = pool(k); if (!p.length) return null;
  let free = p.filter(r => !S.used[k].includes(r.i) && r.i !== avoid);
  if (!free.length) { S.used[k] = []; free = p.filter(r => r.i !== avoid); if (!free.length) free = p; toast(KADS[k] + ' listesi bitti, tur baştan başladı'); }
  const r = free[Math.floor(Math.random() * free.length)];
  S.used[k].push(r.i); return r.i;
}
const comboKey = ids => K.map(k => ids[k]).join('|');
function newMenu() {
  const old = S.menu && S.menu.ids || {};
  let ids, n = 0;
  do { ids = {}; K.forEach(k => ids[k] = pick(k, old[k])); n++; } while (S.combos.includes(comboKey(ids)) && n < 25);
  S.combos.push(comboKey(ids));
  S.menu = {d: dayKey(), ids, p: false};
  logHist(); save();
}
function swapOne(k) {
  const ids = Object.assign({}, S.menu.ids); let n = 0;
  do { ids[k] = pick(k, S.menu.ids[k]); n++; } while (S.combos.includes(comboKey(ids)) && n < 25);
  S.combos.push(comboKey(ids)); S.menu.ids = ids; logHist(); save();
}
function logHist() {
  const e = {d: S.menu.d, ids: Object.assign({}, S.menu.ids), p: S.menu.p};
  if (S.hist.length && S.hist[0].d === e.d) S.hist[0] = e; else S.hist.unshift(e);
  S.hist = S.hist.slice(0, 120);
}
function ensureMenu() {
  if (!S.menu || S.menu.d !== dayKey() || K.some(k => S.menu.ids[k] && !BY[S.menu.ids[k]])) newMenu();
  K.forEach(k => { const id = S.menu.ids[k]; if (id && !allowed(BY[id])) swapOne(k); });
}

/* ---------- çizimler ---------- */
function rnd(seed) { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }
const CH = '#f4f1e8';
const plate = () => `<ellipse cx="100" cy="80" rx="90" ry="52" fill="#d9d2c3" stroke="${CH}" stroke-width="2"/><ellipse cx="100" cy="78" rx="72" ry="40" fill="#efe9dc"/>`;
const steam = () => `<g fill="none" stroke="${CH}" stroke-width="2" stroke-linecap="round" opacity=".7"><path d="M80 22c-6-6 6-10 0-16"/><path d="M100 18c-6-6 6-10 0-16"/><path d="M120 22c-6-6 6-10 0-16"/></g>`;
const greens = (R, n, cx = 100, cy = 78, rx = 52, ry = 26) => { let s = ''; for (let i = 0; i < n; i++) { const a = R() * 6.28, d = Math.sqrt(R()); s += `<ellipse cx="${(cx + Math.cos(a) * rx * d).toFixed(1)}" cy="${(cy + Math.sin(a) * ry * d).toFixed(1)}" rx="2.6" ry="1.4" fill="#5f9e3a" transform="rotate(${(R() * 180) | 0} ${(cx + Math.cos(a) * rx * d).toFixed(1)} ${(cy + Math.sin(a) * ry * d).toFixed(1)})"/>`; } return s; };
function art(r) {
  const [t, c1, c2] = r.g, R = rnd(r.i); let s = '';
  const scatter = (n, fn, rx = 50, ry = 24, cx = 100, cy = 78) => { for (let i = 0; i < n; i++) { const a = R() * 6.28, d = Math.sqrt(R()) * .95; s += fn(cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, i); } };
  if (t === 'kase') {
    s += steam() + `<ellipse cx="100" cy="82" rx="78" ry="48" fill="#cfc6b6" stroke="${CH}" stroke-width="2"/><ellipse cx="100" cy="80" rx="66" ry="38" fill="${c1}"/><ellipse cx="88" cy="70" rx="30" ry="10" fill="#fff" opacity=".12"/>`;
    s += `<path d="M70 82c10-8 20 8 30 0s20 8 30 0" fill="none" stroke="${c2}" stroke-width="4" stroke-linecap="round"/>`;
    scatter(9, (x, y) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.5 + R() * 2).toFixed(1)}" fill="${c2}"/>`, 44, 22, 100, 82);
    s += greens(R, 5, 100, 80, 40, 20);
  } else if (t === 'yahni') {
    s += steam() + plate() + `<ellipse cx="100" cy="78" rx="58" ry="30" fill="${c1}"/>`;
    scatter(10, (x, y) => `<rect x="${(x - 7).toFixed(1)}" y="${(y - 5).toFixed(1)}" width="${(10 + R() * 6).toFixed(1)}" height="${(8 + R() * 4).toFixed(1)}" rx="4" fill="${c2}" stroke="rgba(0,0,0,.25)" transform="rotate(${(R() * 60 - 30) | 0} ${x.toFixed(1)} ${y.toFixed(1)})"/>`, 46, 20);
    s += greens(R, 8);
  } else if (t === 'tava') {
    s += steam() + `<rect x="168" y="72" width="34" height="10" rx="5" fill="#2b2b2b" stroke="${CH}" stroke-width="1.5"/><circle cx="100" cy="78" r="66" fill="#2f2f2f" stroke="${CH}" stroke-width="2"/><circle cx="100" cy="78" r="56" fill="${c1}"/>`;
    scatter(12, (x, y) => `<rect x="${(x - 8).toFixed(1)}" y="${(y - 3).toFixed(1)}" width="${(12 + R() * 8).toFixed(1)}" height="6" rx="3" fill="${c2}" transform="rotate(${(R() * 180) | 0} ${x.toFixed(1)} ${y.toFixed(1)})"/>`, 46, 44);
    s += greens(R, 7, 100, 78, 44, 42);
  } else if (t === 'kofte') {
    s += plate();
    for (let i = 0; i < 5; i++) { const x = 58 + i * 21, y = 72 + (i % 2) * 12; s += `<ellipse cx="${x}" cy="${y}" rx="15" ry="10" fill="${c1}" stroke="rgba(0,0,0,.3)" stroke-width="1.5"/><path d="M${x - 8} ${y - 3}l14 0M${x - 7} ${y + 3}l13 0" stroke="rgba(0,0,0,.25)" stroke-width="2"/>`; }
    s += `<circle cx="150" cy="96" r="10" fill="${c2}" stroke="${CH}" stroke-width="1"/><circle cx="55" cy="98" r="8" fill="${c2}"/>` + greens(R, 6);
  } else if (t === 'tavuk') {
    s += plate();
    scatter(6, (x, y) => `<rect x="${(x - 6).toFixed(1)}" y="${(y - 6).toFixed(1)}" width="12" height="11" rx="3" fill="${c2}"/>`, 55, 24);
    [[70, 70, -20], [102, 84, 10], [132, 68, 35]].forEach(([x, y, a]) => { s += `<g transform="rotate(${a} ${x} ${y})"><rect x="${x + 12}" y="${y - 3}" width="16" height="6" rx="3" fill="#f6efe0"/><circle cx="${x + 29}" cy="${y - 3}" r="4" fill="#f6efe0"/><circle cx="${x + 29}" cy="${y + 3}" r="4" fill="#f6efe0"/><ellipse cx="${x}" cy="${y}" rx="18" ry="12" fill="${c1}" stroke="rgba(0,0,0,.3)" stroke-width="1.5"/><ellipse cx="${x - 4}" cy="${y - 4}" rx="7" ry="3" fill="#fff" opacity=".2"/></g>`; });
    s += greens(R, 6);
  } else if (t === 'balik') {
    s += plate() + `<path d="M48 78c18-26 70-26 92 0-22 26-74 26-92 0z" fill="${c1}" stroke="rgba(0,0,0,.3)" stroke-width="1.5"/><path d="M138 78l22-16v32z" fill="${c1}" stroke="rgba(0,0,0,.3)" stroke-width="1.5"/><circle cx="62" cy="74" r="3" fill="#1f2b25"/><path d="M80 70c6 6 6 10 0 16M96 68c6 6 6 14 0 20M112 70c6 6 6 10 0 16" fill="none" stroke="rgba(0,0,0,.22)" stroke-width="2"/>`;
    [[150, 104], [56, 104]].forEach(([x, y]) => { s += `<circle cx="${x}" cy="${y}" r="10" fill="${c2}" stroke="#fff" stroke-width="1.5"/><path d="M${x - 9} ${y}h18M${x} ${y - 9}v18" stroke="#fff" stroke-width="1" opacity=".7"/>`; });
    s += greens(R, 5, 100, 100, 30, 6);
  } else if (t === 'dolma') {
    s += plate();
    [64, 100, 136].forEach((x, i) => { const y = 78 + (i === 1 ? 4 : -2); s += `<ellipse cx="${x}" cy="${y}" rx="15" ry="32" fill="${c1}" stroke="rgba(0,0,0,.3)" stroke-width="1.5" transform="rotate(${-12 + i * 12} ${x} ${y})"/><ellipse cx="${x}" cy="${y}" rx="6" ry="22" fill="${c2}" transform="rotate(${-12 + i * 12} ${x} ${y})"/><rect x="${x - 3}" y="${y - 40}" width="6" height="10" rx="2" fill="#5f8a3a" transform="rotate(${-12 + i * 12} ${x} ${y})"/>`; });
    s += greens(R, 7);
  } else if (t === 'tepsi') {
    s += steam() + `<rect x="18" y="30" width="164" height="98" rx="12" fill="#6b6b6b" stroke="${CH}" stroke-width="2"/><rect x="28" y="40" width="144" height="78" rx="6" fill="${c1}"/>`;
    for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) { const x = 44 + col * 28 + (R() * 6 - 3), y = 54 + row * 24 + (R() * 4 - 2); s += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(9 + R() * 3).toFixed(1)}" ry="${(7 + R() * 2).toFixed(1)}" fill="${c2}" stroke="rgba(0,0,0,.25)" stroke-width="1"/>`; }
    s += greens(R, 8, 100, 79, 66, 34);
  } else if (t === 'pilav') {
    s += plate() + `<ellipse cx="100" cy="80" rx="54" ry="30" fill="${c1}" stroke="rgba(0,0,0,.12)"/><ellipse cx="100" cy="72" rx="40" ry="20" fill="${c1}"/>`;
    scatter(70, (x, y) => `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="2.6" ry="1.2" fill="${R() > .5 ? '#fffaf0' : 'rgba(0,0,0,.14)'}" transform="rotate(${(R() * 180) | 0} ${x.toFixed(1)} ${y.toFixed(1)})"/>`, 52, 28, 100, 78);
    scatter(8, (x, y) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="${c2}"/>`, 44, 22);
  } else if (t === 'makarna') {
    s += steam() + plate();
    for (let i = 0; i < 14; i++) { const x = 52 + R() * 86, y = 56 + R() * 40; s += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}q10 -12 20 0t20 0" fill="none" stroke="${c1}" stroke-width="5" stroke-linecap="round"/>`; }
    s += `<ellipse cx="102" cy="74" rx="24" ry="13" fill="${c2}" opacity="${c2 === '#ffffff' ? 0 : .9}"/>` + greens(R, 6, 102, 74, 22, 10);
  } else if (t === 'salata') {
    s += `<ellipse cx="100" cy="82" rx="80" ry="48" fill="#cfc6b6" stroke="${CH}" stroke-width="2"/><ellipse cx="100" cy="80" rx="68" ry="38" fill="#eae3d3"/>`;
    scatter(26, (x, y, i) => i % 2 ? `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(7 + R() * 6).toFixed(1)}" ry="${(4 + R() * 3).toFixed(1)}" fill="${c2}" opacity=".95" transform="rotate(${(R() * 180) | 0} ${x.toFixed(1)} ${y.toFixed(1)})"/>` : `<rect x="${(x - 5).toFixed(1)}" y="${(y - 5).toFixed(1)}" width="10" height="9" rx="2" fill="${c1}"/>`, 58, 30, 100, 80);
    s += greens(R, 10, 100, 80, 56, 28);
  } else if (t === 'kare') {
    s += plate();
    for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) { const x = 56 + col * 30, y = 58 + row * 26; s += `<rect x="${x}" y="${y}" width="26" height="22" rx="3" fill="${c1}" stroke="rgba(0,0,0,.3)" stroke-width="1.2"/><rect x="${x + 2}" y="${y + 2}" width="22" height="5" rx="2" fill="#fff" opacity=".18"/><circle cx="${x + 13}" cy="${y + 11}" r="3" fill="${c2}"/>`; }
  } else if (t === 'dilim') {
    s += plate() + `<path d="M62 98L100 46l40 52z" fill="${c1}" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/><path d="M71 86h60M82 72h38" stroke="${c2}" stroke-width="5"/><path d="M62 98h78" stroke="${c2}" stroke-width="3"/>`;
    s += `<circle cx="150" cy="70" r="7" fill="#d9442b"/><circle cx="52" cy="72" r="5" fill="${c2}"/>`;
  } else if (t === 'kup') {
    s += `<ellipse cx="100" cy="126" rx="56" ry="9" fill="rgba(0,0,0,.3)"/><path d="M62 28h76l-8 94H70z" fill="rgba(255,255,255,.12)" stroke="${CH}" stroke-width="2"/>`;
    [[38, c1], [62, c2], [82, c1], [104, c2]].forEach(([y, c], i) => { s += `<path d="M${64 + y * .02} ${y}h${72 - y * .04}l-${(i === 3 ? 6 : 2)} ${i === 3 ? 16 : 22}H${66 + (i === 3 ? 4 : 0)}z" fill="${c}"/>`; });
    s += `<ellipse cx="100" cy="30" rx="30" ry="8" fill="#fbf6ea"/><circle cx="100" cy="24" r="7" fill="#d9442b"/>`;
  }
  return `<svg viewBox="0 0 200 140" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(r.n)} çizimi">${s}</svg>`;
}

/* ---------- adım ikonları ---------- */
const IC = {
  firin: '<rect x="8" y="10" width="32" height="28" rx="3"/><rect x="13" y="19" width="22" height="14" rx="2"/><circle cx="14" cy="14.5" r="1.3"/><circle cx="20" cy="14.5" r="1.3"/><path d="M15 30c3-3 6 3 9 0s6 3 9 0"/>',
  bicak: '<path d="M10 36L34 12c3 3 3 7 0 10L20 36"/><path d="M8 38l4-4 4 4-4 4z"/>',
  tava: '<ellipse cx="20" cy="26" rx="14" ry="8"/><path d="M34 26h10"/><path d="M14 16c-2-3 2-4 0-7M21 15c-2-3 2-4 0-7"/>',
  tencere: '<path d="M10 20h28v14a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z"/><path d="M6 22h4M38 22h4M14 20v-3h20v3"/><path d="M18 13c-2-3 2-4 0-7M26 13c-2-3 2-4 0-7"/>',
  cirp: '<path d="M24 40V26"/><path d="M24 26c-8-2-10-14-6-18 4 2 6 10 6 18zM24 26c8-2 10-14 6-18-4 2-6 10-6 18z"/>',
  su: '<path d="M24 8c6 9 11 15 11 21a11 11 0 0 1-22 0c0-6 5-12 11-21z"/><path d="M19 30a5 5 0 0 0 5 5"/>',
  saat: '<circle cx="24" cy="24" r="15"/><path d="M24 15v9l6 4"/>',
  tabak: '<ellipse cx="24" cy="28" rx="18" ry="8"/><ellipse cx="24" cy="27" rx="11" ry="4.5"/><path d="M18 18c-2-3 2-4 0-7M24 17c-2-3 2-4 0-7M30 18c-2-3 2-4 0-7"/>'
};
const RULES = [['firin', /fırın/], ['tabak', /servis|süsle|tabağa|kaselere|kupalara/], ['saat', /bekle|dinlen|demlen|soğut|buzdolab|terlet/], ['su', /yıka|ıslat|suda/], ['cirp', /çırp|karıştır|yoğur|ez(in|ip)|blender/], ['tava', /kavur|sote|kızar|tava|mühürle|çevir/], ['tencere', /haşla|kaynat|pişir|tencere/], ['bicak', /doğra|kes|kıy|soy|dilimle|rende|oy/]];
function stepIcon(txt) { const t = low(txt); const k = (RULES.find(([, re]) => re.test(t)) || ['tencere'])[0]; return `<svg width="40" height="40" viewBox="0 0 48 48" fill="none" stroke="${CH}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`; }
function stepMin(txt) { const m = low(txt).match(/(\d+)\s*(dakika|saat)/); if (!m) return 0; return +m[1] * (m[2] === 'saat' ? 60 : 1); }

/* ---------- ses ---------- */
const SY = window.speechSynthesis;
let voices = [], speakState = null;
function loadVoices() {
  if (!SY) return; voices = SY.getVoices();
  const tr = voices.filter(v => low(v.lang).startsWith('tr'));
  const sel = $('#voicesel'); const list = tr.length ? tr : voices;
  sel.innerHTML = list.map(v => `<option value="${esc(v.name)}"${v.name === S.voice ? ' selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('') || '<option>Ses bulunamadı</option>';
  $('#voicewarn').textContent = tr.length ? '' : 'Bu cihazda Türkçe ses bulunamadı. Telefon ayarlarından Türkçe ses indirilebilir.';
}
function pickVoice() { return voices.find(v => v.name === S.voice) || voices.find(v => low(v.lang).startsWith('tr')); }
function stopSpeak() { if (SY) SY.cancel(); if (speakState) { speakState.alive = false; speakState = null; } markSpeaking(-1); updVoiceUI(); }
function speakList(items, start, onIdx) {
  if (!SY) { toast('Bu tarayıcı sesli okumayı desteklemiyor'); return; }
  SY.cancel(); const st = {items, i: start, alive: true, onIdx}; speakState = st;
  const next = () => {
    if (!st.alive) return;
    if (st.i >= items.length) { st.alive = false; speakState = null; onIdx(-1); updVoiceUI(); return; }
    onIdx(st.i); updVoiceUI();
    const u = new SpeechSynthesisUtterance(items[st.i].t); u.lang = 'tr-TR'; u.rate = S.rate; const v = pickVoice(); if (v) u.voice = v;
    u.onend = () => { if (!st.alive) return; st.i++; next(); };
    u.onerror = () => { if (st.alive) { st.alive = false; speakState = null; onIdx(-1); updVoiceUI(); } };
    SY.speak(u);
  };
  next();
}

/* ---------- sayaç ---------- */
let tInt = null, tEnd = 0, actx = null;
function beep() { try { if (!actx) return; for (let i = 0; i < 3; i++) { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(actx.destination); const t0 = actx.currentTime + i * .4; g.gain.setValueAtTime(.3, t0); g.gain.exponentialRampToValueAtTime(.001, t0 + .3); o.start(t0); o.stop(t0 + .32); } } catch (e) {} }
function startTimer(min, label) {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {}
  clearInterval(tInt); tEnd = Date.now() + min * 60000; $('#tlabel').textContent = label; $('#timer').classList.add('on'); $('#timer').classList.remove('ring');
  const tick = () => { const left = Math.max(0, tEnd - Date.now()); const m = Math.floor(left / 60000), s = Math.floor(left % 60000 / 1000); $('#tleft').textContent = `${m}:${String(s).padStart(2, '0')}`; if (!left) { clearInterval(tInt); $('#timer').classList.add('ring'); $('#tleft').textContent = 'Süre doldu!'; beep(); if (navigator.vibrate) navigator.vibrate([300, 150, 300]); if (SY && !speakState) { const u = new SpeechSynthesisUtterance(label + ', süre doldu'); u.lang = 'tr-TR'; const v = pickVoice(); if (v) u.voice = v; SY.speak(u); } } };
  tick(); tInt = setInterval(tick, 500); toast(min + ' dakikalık sayaç kuruldu');
}
$('#tstop').onclick = () => { clearInterval(tInt); $('#timer').classList.remove('on', 'ring'); };

/* ---------- tabela ---------- */
function renderTabela(anim) {
  const ids = S.menu.ids; $('#today').textContent = fmtDay(S.menu.d);
  $('#rows').innerHTML = K.map(k => { const r = BY[ids[k]]; if (!r) return ''; return `<div class="row" data-k="${k}"><button class="go" data-go="${r.i}"><span class="thumb">${art(r)}</span><span><span class="lbl">${KAD[k]}</span><span class="nm">${esc(r.n)}</span><span class="meta">${r.s} dk · ${ZOR[r.z]}</span></span></button><button class="iconbtn" data-swap="${k}" aria-label="${KAD[k].toLocaleLowerCase('tr')} değiştir"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg></button></div>`; }).join('');
  const tot = K.reduce((a, k) => a + (BY[ids[k]] ? BY[ids[k]].s : 0), 0);
  $('#total').textContent = `2 kişilik · Afiyet olsun! (toplam ~${tot} dk)`;
  const cb = $('#cooked'); cb.classList.toggle('done', !!S.menu.p); cb.textContent = S.menu.p ? 'Pişirdik, deftere yazıldı' : 'Bugün bunu pişirdik';
  $('#left').textContent = 'Bu turda daha gelmemiş: ' + K.map(k => `${pool(k).filter(r => !S.used[k].includes(r.i)).length} ${KADS[k].toLocaleLowerCase('tr')}`).join(', ');
  if (anim) document.querySelectorAll(anim === true ? '#rows .row' : `#rows .row[data-k="${anim}"]`).forEach(el => el.classList.add('fade'));
}
function shuffleAnim(keys, done) {
  if (reduce) { done(); return; }
  const rows = keys.map(k => document.querySelector(`#rows .row[data-k="${k}"]`)).filter(Boolean);
  rows.forEach(r => r.classList.add('flick')); let n = 0;
  const iv = setInterval(() => { rows.forEach(row => { const p = pool(row.dataset.k); row.querySelector('.nm').textContent = p[Math.floor(Math.random() * p.length)].n; }); if (++n > 11) { clearInterval(iv); done(); } }, 70);
}
$('#change').onclick = () => { stopSpeak(); shuffleAnim(K, () => { newMenu(); renderTabela(true); }); };
$('#rows').onclick = e => {
  const sw = e.target.closest('[data-swap]'); if (sw) { const k = sw.dataset.swap; stopSpeak(); shuffleAnim([k], () => { swapOne(k); renderTabela(k); }); return; }
  const go = e.target.closest('[data-go]'); if (go) location.hash = 'tarif-' + go.dataset.go;
};
$('#cooked').onclick = () => { S.menu.p = !S.menu.p; logHist(); save(); renderTabela(); if (S.menu.p) toast('Ellerine sağlık!'); };
$('#listen').onclick = () => {
  if (speakState) { stopSpeak(); return; }
  const ids = S.menu.ids;
  const t = 'Bugünün menüsü. ' + K.filter(k => BY[ids[k]]).map(k => `${KAD[k].toLocaleLowerCase('tr')}: ${BY[ids[k]].n}`).join('. ') + '. Tarifi dinlemek için yemeğin üstüne dokunun. Afiyet olsun.';
  speakList([{t}], 0, () => {});
};

/* ---------- tarif sayfası ---------- */
let cur = null, showPhoto = true;
const photoKey = id => 'evlokantasi_foto_' + id;
const getPhoto = id => { try { return localStorage.getItem(photoKey(id)); } catch (e) { return null; } };
function speechItems(r) {
  const it = [{t: `${r.n}. İki kişilik, yaklaşık ${r.s} dakika.`, ref: 'h'}, {t: 'Malzemeler: ' + r.m.join(', ') + '.', ref: 'm'}];
  r.a.forEach((a, i) => it.push({t: `${i + 1}. adım. ${a}`, ref: 's' + i}));
  if (r.p) it.push({t: 'Püf noktası: ' + r.p, ref: 'p'});
  it.push({t: 'Afiyet olsun.', ref: 'e'}); return it;
}
function markSpeaking(idx) {
  document.querySelectorAll('.speaking').forEach(el => el.classList.remove('speaking'));
  if (idx < 0 || !cur || !speakState) return;
  const ref = speakState.items[idx] && speakState.items[idx].ref; if (!ref) return;
  const el = ref === 'm' ? $('#ingl') : ref[0] === 's' ? document.getElementById('st' + ref.slice(1)) : ref === 'p' ? $('#tip') : null;
  if (el) { el.classList.add('speaking'); el.scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'center'}); }
}
function updVoiceUI() {
  const b = $('#vplay'); if (!b) return;
  const on = !!speakState; b.setAttribute('aria-label', on ? 'Durdur' : 'Sesli anlat');
  b.innerHTML = on ? '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' : '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';
  const it = speakState && speakState.items[speakState.i];
  $('#vtxt').innerHTML = on ? `<b>Okunuyor</b>${esc(it ? (it.ref[0] === 's' ? (+it.ref.slice(1) + 1) + '. adım' : it.ref === 'm' ? 'Malzemeler' : it.ref === 'p' ? 'Püf noktası' : cur.n) : '')}` : '<b>Sesli tarif</b>Telefonu tezgaha koyun, tarif okunsun';
}
function renderTarif(id) {
  const r = BY[id]; if (!r) { location.hash = 'tabela'; return; }
  cur = r; const ph = getPhoto(id); const ck = S.checks[id] || [];
  const inMenu = S.menu && S.menu.ids[r.k] === r.i;
  $('#tarif').innerHTML = `
  <button class="back" id="back"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Geri</button>
  <div class="board">
    <div class="hero" id="hero">${ph && showPhoto ? `<img src="${ph}" alt="${esc(r.n)} fotoğrafımız">` : art(r)}</div>
    ${ph ? `<div class="herotabs"><button data-ph="1" class="${showPhoto ? 'on' : ''}">Bizim tabağımız</button><button data-ph="0" class="${showPhoto ? '' : 'on'}">Çizim</button></div>` : ''}
    <div class="lbl" style="margin-top:14px">${KAD[r.k]}</div>
    <h2 class="title">${esc(r.n)}</h2>
    <div class="chips"><span class="chip">2 kişilik</span><span class="chip">${r.s} dakika</span><span class="chip">${ZOR[r.z]}</span><span class="chip">${r.a.length} adım</span></div>
    <div class="voice"><button class="play" id="vplay"></button><div class="txt" id="vtxt"></div>
      <button class="iconbtn" id="vprev" aria-label="Önceki bölüm"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
      <button class="iconbtn" id="vnext" aria-label="Sonraki bölüm"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button></div>
    <div class="sec">Malzemeler</div>
    <ul class="ing" id="ingl">${r.m.map((m, i) => `<li><button data-ck="${i}" class="${ck.includes(i) ? 'ok' : ''}" aria-pressed="${ck.includes(i)}"><span class="box"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg></span><span>${esc(m)}</span></button></li>`).join('')}</ul>
    <div class="sec">Hazırlanışı</div>
    <ol class="steps">${r.a.map((a, i) => { const mn = stepMin(a); return `<li class="step" id="st${i}"><div class="ic"><span class="no">${i + 1}</span>${stepIcon(a)}</div><div><p>${esc(a)}</p>${mn ? `<button class="tbtn" data-t="${mn}" data-l="${esc(r.n)} · ${i + 1}. adım"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>${mn} dk sayaç</button>` : ''}</div></li>`; }).join('')}</ol>
    ${r.p ? `<div class="tip" id="tip"><span class="lbl">PÜF NOKTASI</span>${esc(r.p)}</div>` : ''}
    <div class="photo">
      <label class="ghost sm" for="phin" style="flex:1"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>${ph ? 'Fotoğrafı değiştir' : 'Kendi fotoğrafımızı ekle'}</label>
      <input id="phin" type="file" accept="image/*" style="position:absolute;left:-9999px">
      ${ph ? '<button class="ghost sm" id="phdel" style="flex:none;padding:0 14px">Sil</button>' : ''}
      ${inMenu ? '' : `<button class="ghost sm" id="tomenu" style="flex:1 1 100%">Bugünün menüsüne koy</button>`}
    </div>
  </div>`;
  updVoiceUI();
}
$('#tarif').addEventListener('click', e => {
  const t = e.target;
  if (t.closest('#back')) { stopSpeak(); history.length > 1 ? history.back() : (location.hash = 'tabela'); return; }
  const ckb = t.closest('[data-ck]'); if (ckb) { const i = +ckb.dataset.ck; const a = S.checks[cur.i] = S.checks[cur.i] || []; const j = a.indexOf(i); j < 0 ? a.push(i) : a.splice(j, 1); ckb.classList.toggle('ok'); ckb.setAttribute('aria-pressed', ckb.classList.contains('ok')); save(); return; }
  const tb = t.closest('[data-t]'); if (tb) { startTimer(+tb.dataset.t, tb.dataset.l); return; }
  const pb = t.closest('[data-ph]'); if (pb) { showPhoto = pb.dataset.ph === '1'; renderTarif(cur.i); return; }
  if (t.closest('#vplay')) { if (speakState) stopSpeak(); else speakList(speechItems(cur), 0, markSpeaking); return; }
  if (t.closest('#vnext') || t.closest('#vprev')) { const its = speechItems(cur); const at = speakState ? speakState.i : 0; const n = Math.max(0, Math.min(its.length - 1, at + (t.closest('#vnext') ? 1 : -1))); speakList(its, n, markSpeaking); return; }
  if (t.closest('#phdel')) { try { localStorage.removeItem(photoKey(cur.i)); } catch (er) {} renderTarif(cur.i); toast('Fotoğraf silindi'); return; }
  if (t.closest('#tomenu')) { S.menu.ids[cur.k] = cur.i; if (!S.used[cur.k].includes(cur.i)) S.used[cur.k].push(cur.i); S.combos.push(comboKey(S.menu.ids)); logHist(); save(); renderTarif(cur.i); toast('Bugünün menüsüne kondu'); }
});
$('#tarif').addEventListener('change', e => {
  if (e.target.id !== 'phin' || !e.target.files[0]) return;
  const f = e.target.files[0], img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => { const max = 900, sc = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * sc; c.height = img.height * sc; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    try { localStorage.setItem(photoKey(cur.i), c.toDataURL('image/jpeg', .72)); showPhoto = true; renderTarif(cur.i); toast('Fotoğraf eklendi'); } catch (er) { toast('Hafıza dolu, fotoğraf kaydedilemedi'); } };
  img.onerror = () => toast('Fotoğraf açılamadı'); img.src = url;
});

/* ---------- tüm tarifler ---------- */
let filt = 'all';
function renderList() {
  $('#filters').innerHTML = [['all', 'Hepsi']].concat(K.map(k => [k, KADS[k]])).map(([k, n]) => `<button data-f="${k}" class="${filt === k ? 'on' : ''}">${n}</button>`).join('');
  const q = low($('#q').value.trim());
  const list = T.filter(r => (filt === 'all' || r.k === filt) && allowed(r) && (!q || low(r.n).includes(q) || r.m.some(m => low(m).includes(q))));
  $('#grid').innerHTML = list.length ? list.map(r => `<button class="card" data-go="${r.i}">${art(r)}<b>${esc(r.n)}</b><small>${KAD[r.k].toLocaleLowerCase('tr')} · ${r.s} dk</small></button>`).join('') : '<p class="note" style="grid-column:1/-1">Bu aramaya uyan tarif yok.</p>';
}
$('#filters').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { filt = b.dataset.f; renderList(); } };
$('#q').oninput = renderList;
$('#grid').onclick = e => { const b = e.target.closest('[data-go]'); if (b) location.hash = 'tarif-' + b.dataset.go; };

/* ---------- geçmiş ---------- */
function renderHist() {
  $('#hist').innerHTML = S.hist.length ? S.hist.map(h => `<li><span class="d">${esc(fmtDay(h.d))}</span>${h.p ? '<span class="p">pişirildi</span>' : ''}<div>${K.filter(k => BY[h.ids[k]]).map(k => `<a href="#tarif-${h.ids[k]}">${esc(BY[h.ids[k]].n)}</a>`).join(' · ')}</div></li>`).join('') : '<li class="note">Henüz kayıt yok.</li>';
}

/* ---------- ayarlar ---------- */
function renderSet() {
  $('#tags').innerHTML = S.ex.map((w, i) => `<span class="tag">${esc(w)}<button data-rm="${i}" aria-label="${esc(w)} kaldır">×</button></span>`).join('') || '<span class="note">Liste boş.</span>';
  $('#rate').value = S.rate; $('#ratev').textContent = S.rate.toFixed(2) + 'x';
  $('#stat').innerHTML = K.map(k => `<div><b>${S.used[k].filter(i => BY[i] && allowed(BY[i])).length} / ${pool(k).length}</b>${KADS[k]} bu turda çıktı</div>`).join('');
  loadVoices();
}
$('#tags').onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { S.ex.splice(+b.dataset.rm, 1); save(); renderSet(); } };
const addEx = () => { const w = low($('#exin').value.trim()); if (!w) return; if (!S.ex.includes(w)) S.ex.push(w); $('#exin').value = ''; save(); ensureMenu(); save(); renderSet(); toast(w + ' artık gelmeyecek'); };
$('#exadd').onclick = addEx; $('#exin').onkeydown = e => { if (e.key === 'Enter') addEx(); };
$('#rate').oninput = e => { S.rate = +e.target.value; $('#ratev').textContent = S.rate.toFixed(2) + 'x'; save(); };
$('#voicesel').onchange = e => { S.voice = e.target.value; save(); };
$('#vtest').onclick = () => speakList([{t: 'Merhaba, bugün ne pişirsek? Tabelaya bir bakalım.'}], 0, () => {});
$('#reset').onclick = () => { $('#resetask').style.display = 'flex'; };
$('#resetno').onclick = () => { $('#resetask').style.display = 'none'; };
$('#resetyes').onclick = () => { S.used = {c: [], a: [], y: [], t: []}; S.combos = []; save(); $('#resetask').style.display = 'none'; renderSet(); toast('Liste baştan başladı'); };
if (SY && 'onvoiceschanged' in SY) SY.onvoiceschanged = loadVoices;

/* ---------- yönlendirme ---------- */
function route() {
  const h = location.hash.slice(1) || 'tabela';
  const v = h.startsWith('tarif-') ? 'tarif' : (['tabela', 'tarifler', 'gecmis', 'ayarlar'].includes(h) ? h : 'tabela');
  if (v !== 'tarif') stopSpeak();
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('on', el.id === 'v-' + v));
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v || (v === 'tarif' && a.dataset.v === 'tarifler')));
  if (v === 'tabela') { ensureMenu(); renderTabela(); }
  if (v === 'tarif') { showPhoto = true; renderTarif(h.slice(6)); }
  if (v === 'tarifler') renderList();
  if (v === 'gecmis') renderHist();
  if (v === 'ayarlar') renderSet();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
ensureMenu(); route();
}
