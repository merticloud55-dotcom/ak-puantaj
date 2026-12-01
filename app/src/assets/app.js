/* AK Puantaj — şantiye puantaj, personel ve maliyet takibi
   Bulut (Firebase) senkronlu; Yönetici / Şantiye şefi / Çalışan rolleri, telefon + şifre ile giriş */
(function () {
  'use strict';

  var VERSION = '2.5.4';
  var DEFAULT_SETTINGS = { currency: '₺', hours: 8, otMult: 1.5, monthDiv: 30, paidWeekendDaily: false };
  var ROLE_LABEL = { admin: 'Yönetici', chief: 'Şantiye şefi', worker: 'Çalışan', pending: 'Onay bekliyor' };
  var FB = window.FB;
  var CFG = window.AKP_CONFIG || {};

  // ---------- In-memory data (filled by Firestore listeners) ----------
  var db;
  function emptyDb() {
    return { settings: Object.assign({ company: '' }, DEFAULT_SETTINGS), sites: [], workers: [], att: {}, payments: [], expenses: [], members: [] };
  }
  db = emptyDb();
  var S = { user: null, phone: '', firmId: '', firm: null, me: null, unsubs: [], raw: {} };

  // ---------- Helpers ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; }
  function round2(n) { return Math.round(n * 100) / 100; }
  function money(n) {
    var v = round2(n || 0);
    return v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + db.settings.currency;
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today() { return ymd(new Date()); }
  function thisMonth() { return today().slice(0, 7); }
  function parseYmd(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +(p[2] || 1)); }
  function addDays(s, n) { var d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
  function daysInMonth(ym) { var p = ym.split('-'); return new Date(+p[0], +p[1], 0).getDate(); }
  var MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  var WD = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  function monthLabel(ym) { var p = ym.split('-'); return MONTHS[+p[1] - 1] + ' ' + p[0]; }
  function dateLabel(s) { var d = parseYmd(s); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' + WD[d.getDay()]; }
  function shortDate(s) { var d = parseYmd(s); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear(); }
  function addMonths(ym, n) { var d = parseYmd(ym + '-01'); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7); }
  function initials(name) { return (name || '?').trim().split(/\s+/).slice(0, 2).map(function (w) { return w[0]; }).join('').toLocaleUpperCase('tr-TR'); }
  function byName(a, b) { return (a.name || '').localeCompare(b.name || '', 'tr'); }
  function site(id) { for (var i = 0; i < db.sites.length; i++) if (db.sites[i].id === id) return db.sites[i]; return null; }
  function worker(id) { for (var i = 0; i < db.workers.length; i++) if (db.workers[i].id === id) return db.workers[i]; return null; }
  function siteName(id) { var s = site(id); return s ? s.name : 'Şantiye yok'; }
  function role() { return S.me ? S.me.role : ''; }
  function isAdmin() { return role() === 'admin'; }
  function isChief() { return role() === 'chief'; }
  function mySites() { return (S.me && S.me.sites) || []; }
  function canSeeMoney() { return isAdmin(); }

  function normPhone(p) {
    var d = String(p || '').replace(/\D/g, '');
    if (d.length === 12 && d.indexOf('90') === 0) d = d.slice(2);
    if (d.length === 11 && d[0] === '0') d = d.slice(1);
    return /^5\d{9}$/.test(d) ? d : '';
  }
  function fmtPhone(p) { return p && p.length === 10 ? '0' + p.slice(0, 3) + ' ' + p.slice(3, 6) + ' ' + p.slice(6, 8) + ' ' + p.slice(8) : (p || ''); }

  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2600);
  }
  function errMsg(e) {
    var c = (e && e.code) || '';
    if (c.indexOf('permission-denied') >= 0) return 'Bu işlem için yetkiniz yok';
    if (c === 'auth/wrong-password' || c === 'auth/invalid-credential' || c === 'auth/invalid-login-credentials') return 'Telefon numarası veya şifre hatalı';
    if (c === 'auth/too-many-requests') return 'Çok fazla deneme yapıldı, biraz sonra tekrar deneyin';
    if (c === 'auth/network-request-failed' || c === 'unavailable') return 'İnternet bağlantısı yok';
    if (c === 'auth/weak-password') return 'Şifre en az 6 karakter olmalı';
    if (c === 'auth/email-already-in-use') return 'Bu numara zaten kayıtlı';
    if (c === 'auth/requires-recent-login') return 'Güvenlik için çıkış yapıp tekrar girin';
    return 'Hata: ' + ((e && e.message) || e);
  }
  function fail(e) { console.error(e); toast(errMsg(e)); }

  // ---------- Status / constants ----------
  var STATUS = {
    T: { label: 'Tam', short: 'T', color: 'var(--ok)' },
    Y: { label: 'Yarım', short: 'Y', color: 'var(--half)' },
    X: { label: 'Gelmedi', short: 'X', color: 'var(--bad)' },
    I: { label: 'İzinli', short: 'İ', color: 'var(--leave)' },
    R: { label: 'Raporlu', short: 'R', color: 'var(--sick)' },
    H: { label: 'Tatil', short: 'H', color: 'var(--off)' }
  };
  var CYCLE = ['', 'T', 'Y', 'X', 'I', 'R', 'H'];
  var EXP_CATS = ['Malzeme', 'Yemek', 'Yakıt', 'Ulaşım', 'Kira', 'Ekipman', 'Konaklama', 'Fatura', 'Taşeron', 'Diğer'];
  var PAY_TYPES = { avans: 'Avans', odeme: 'Maaş ödemesi', prim: 'Prim / Ek ödeme', kesinti: 'Kesinti' };
  // İşçi sınıfları (raporlarda bu sırayla gruplanır)
  var ROLES = ['Usta', 'Kalfa', 'Yardımcı', 'Çırak', 'Düz işçi', 'Formen', 'Operatör', 'Şoför', 'Mühendis', 'Teknisyen', 'Diğer'];
  function roleOf(w) { return (w && w.role) || 'Diğer'; }
  function roleRank(r) { var i = ROLES.indexOf(r); return i < 0 ? ROLES.length : i; }
  function byRoleName(a, b) { return roleRank(roleOf(a)) - roleRank(roleOf(b)) || byName(a, b); }
  // Ödeme durumu: hakedişin tamamı ödendiyse "Ödendi", bir kısmı ödendiyse "Kısmen", hiç ödenmediyse "Ödenmedi"
  function payStatus(r) {
    if (r.earned <= 0.004 && r.paid <= 0.004) return { k: 'none', label: '–', cls: '' };
    if (r.balance <= 0.004) return { k: 'paid', label: 'Ödendi', cls: 'green' };
    if (r.paid > 0.004) return { k: 'part', label: 'Kısmen', cls: 'amber' };
    return { k: 'unpaid', label: 'Ödenmedi', cls: 'red' };
  }
  var PAY_FIELDS = ['payType', 'wage', 'otRate', 'iban', 'tc'];
  var WORKER_FIELDS = ['name', 'phone', 'role', 'site', 'start', 'note', 'active'];

  // ---------- Firestore refs ----------
  function fref() { return FB.doc(FB.db, 'firms', S.firmId); }
  function col(name) { return FB.collection(FB.db, 'firms', S.firmId, name); }
  function dref(name, id) { return FB.doc(FB.db, 'firms', S.firmId, name, id); }
  function attId(wid, ym, siteId) { return wid + '_' + ym + '_' + (siteId || '_'); }
  function pick(o, keys) { var r = {}; keys.forEach(function (k) { if (o[k] !== undefined) r[k] = o[k]; }); return r; }
  function clean(o) { var r = {}; Object.keys(o).forEach(function (k) { if (k !== 'id' && o[k] !== undefined) r[k] = o[k]; }); return r; }

  // ---------- Listeners ----------
  function stopListeners() { S.unsubs.forEach(function (u) { try { u(); } catch (e) {} }); S.unsubs = []; }
  function listen(q, cb) {
    S.unsubs.push(FB.onSnapshot(q, cb, function (e) { console.warn('listener', e); if (e.code !== 'permission-denied') toast(errMsg(e)); }));
  }
  function listToArr(snap) { var a = []; snap.forEach(function (d) { var o = d.data(); o.id = d.id; a.push(o); }); return a; }

  function startData() {
    stopListeners();
    db = emptyDb();
    S.raw = { workers: [], pay: {}, att: {} };
    var r = role(), wid = S.me.worker;
    listen(fref(), function (d) {
      if (!d.exists()) return;
      S.firm = d.data();
      db.settings = Object.assign({}, DEFAULT_SETTINGS, S.firm.settings || {}, { company: S.firm.name || '' });
      scheduleRender();
    });
    listen(col('sites'), function (s) { db.sites = listToArr(s); scheduleRender(); });

    function onAtt(s) {
      s.docChanges().forEach(function (ch) {
        if (ch.type === 'removed') delete S.raw.att[ch.doc.id]; else S.raw.att[ch.doc.id] = ch.doc.data();
      });
      rebuildAtt(); scheduleRender();
    }
    if (r === 'admin') {
      listen(col('workers'), function (s) { S.raw.workers = listToArr(s); mergeWorkers(); scheduleRender(); });
      listen(col('pay'), function (s) { S.raw.pay = {}; s.forEach(function (d) { S.raw.pay[d.id] = d.data(); }); mergeWorkers(); scheduleRender(); });
      listen(col('att'), onAtt);
      listen(col('payments'), function (s) { db.payments = listToArr(s); scheduleRender(); });
      listen(col('expenses'), function (s) { db.expenses = listToArr(s); scheduleRender(); });
      listen(col('members'), function (s) { db.members = listToArr(s); scheduleRender(); updateBadge(); });
    } else if (r === 'chief') {
      listen(col('workers'), function (s) { S.raw.workers = listToArr(s); mergeWorkers(); scheduleRender(); });
      listen(col('att'), onAtt); // tüm şantiyeler (sadece okuma; yazma kurallarla kendi şantiyeleriyle sınırlı)
      var ss = mySites().slice(0, 30);
      if (ss.length) {
        listen(FB.query(col('expenses'), FB.where('site', 'in', ss)), function (s) { db.expenses = listToArr(s); scheduleRender(); });
      }
    } else if (r === 'worker' && wid) {
      listen(dref('workers', wid), function (d) { S.raw.workers = d.exists() ? [Object.assign(d.data(), { id: d.id })] : []; mergeWorkers(); scheduleRender(); });
      listen(dref('pay', wid), function (d) { S.raw.pay = {}; if (d.exists()) S.raw.pay[wid] = d.data(); mergeWorkers(); scheduleRender(); });
      listen(FB.query(col('att'), FB.where('worker', '==', wid)), onAtt);
      listen(FB.query(col('payments'), FB.where('worker', '==', wid)), function (s) { db.payments = listToArr(s); scheduleRender(); });
    }
  }
  function mergeWorkers() {
    db.workers = S.raw.workers.map(function (w) { return Object.assign({ payType: 'daily', wage: 0, otRate: '' }, w, S.raw.pay[w.id] || {}); });
  }
  function rebuildAtt() {
    var att = {};
    Object.keys(S.raw.att).forEach(function (id) {
      var a = S.raw.att[id], days = a.d || {};
      Object.keys(days).forEach(function (dd) {
        var date = a.ym + '-' + dd;
        if (!att[date]) att[date] = {};
        att[date][a.worker] = Object.assign({}, days[dd], { site: a.site || '' });
      });
    });
    db.att = att;
  }

  var renderTimer = null, renderPending = false;
  function scheduleRender() {
    renderPending = true;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(function () {
      var a = document.activeElement;
      if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && $('#view').contains(a)) return; // kullanıcı yazarken bozma
      renderPending = false;
      if (S.ready) renderKeepScroll();
    }, 60);
  }
  document.addEventListener('focusout', function () { if (renderPending) setTimeout(scheduleRender, 50); });
  function renderKeepScroll() {
    var y = window.scrollY, gw = $('.grid-wrap'), gl = gw ? gw.scrollLeft : 0;
    render();
    var g2 = $('.grid-wrap'); if (g2 && gw) g2.scrollLeft = gl;
    window.scrollTo(0, y);
  }

  // ---------- Writes ----------
  function getAtt(date, wid) { return (db.att[date] && db.att[date][wid]) || null; }
  function setAtt(date, wid, patch) {
    var cur = getAtt(date, wid) || {};
    var w = worker(wid);
    var next = Object.assign({}, cur, patch);
    if (next.site === undefined || next.site === null) next.site = (w && w.site) || '';
    var ym = date.slice(0, 7), dd = date.slice(8, 10);
    var entry = {};
    if (next.s) entry.s = next.s;
    if (num(next.m)) entry.m = num(next.m);
    if (next.n) entry.n = next.n;
    var empty = !Object.keys(entry).length;
    // local (anında görünsün)
    if (!db.att[date]) db.att[date] = {};
    if (empty) delete db.att[date][wid]; else db.att[date][wid] = Object.assign({ site: next.site }, entry);
    var ops = [];
    if (cur.site !== undefined && getAttDocHas(wid, ym, cur.site, dd) && (cur.site !== next.site || empty)) {
      var upd = {}; upd['d.' + dd] = FB.deleteField();
      ops.push(FB.updateDoc(dref('att', attId(wid, ym, cur.site)), upd));
    }
    if (!empty) {
      var data = { worker: wid, ym: ym, site: next.site || '', d: {} };
      data.d[dd] = entry;
      ops.push(FB.setDoc(dref('att', attId(wid, ym, next.site)), data, { merge: true }));
      // merge:true iç içe alanları birleştirir; gün kaydının eski alanlarını temizlemek için tamamen yaz
      var upd2 = {}; upd2['d.' + dd] = entry;
      ops.push(FB.updateDoc(dref('att', attId(wid, ym, next.site)), upd2).catch(function () {}));
    }
    Promise.all(ops).catch(fail);
  }
  function getAttDocHas(wid, ym, siteId, dd) {
    var a = S.raw.att[attId(wid, ym, siteId)];
    return !!(a && a.d && a.d[dd]);
  }
  function saveSite(s) { var id = s.id || uid(); FB.setDoc(dref('sites', id), clean(s)).catch(fail); return id; }
  function saveWorker(w) {
    var id = w.id || uid();
    var b = FB.writeBatch(FB.db);
    var base = pick(w, WORKER_FIELDS); base.active = !!w.active;
    b.set(dref('workers', id), base);
    var p = pick(w, PAY_FIELDS); p.wage = num(p.wage); p.otRate = p.otRate === '' || p.otRate == null ? '' : num(p.otRate);
    b.set(dref('pay', id), p);
    b.commit().catch(fail);
    return id;
  }
  function saveDoc(colName, o) {
    var id = o.id || uid();
    FB.setDoc(dref(colName, id), clean(o)).catch(fail);
    return id;
  }
  function delDoc(colName, id) { FB.deleteDoc(dref(colName, id)).catch(fail); }
  function commitOps(ops) { // [ [type, ref, data] ] — 400'lük parçalar halinde
    var chunks = [];
    for (var i = 0; i < ops.length; i += 400) chunks.push(ops.slice(i, i + 400));
    return chunks.reduce(function (p, ch) {
      return p.then(function () {
        var b = FB.writeBatch(FB.db);
        ch.forEach(function (o) { if (o[0] === 'set') b.set(o[1], o[2]); else if (o[0] === 'del') b.delete(o[1]); else b.update(o[1], o[2]); });
        return b.commit();
      });
    }, Promise.resolve());
  }

  // ---------- Calculations ----------
  function dayRate(w) {
    if (w.payType === 'monthly') return num(w.wage) / (num(db.settings.monthDiv) || 30);
    return num(w.wage);
  }
  function otRate(w) {
    if (num(w.otRate) > 0) return num(w.otRate);
    return dayRate(w) / (num(db.settings.hours) || 8) * (num(db.settings.otMult) || 1.5);
  }
  function unitFor(w, s) {
    if (s === 'T') return 1;
    if (s === 'Y') return 0.5;
    if (w.payType === 'monthly' && (s === 'I' || s === 'H')) return 1;
    if (w.payType !== 'monthly' && s === 'H' && db.settings.paidWeekendDaily) return 1;
    return 0;
  }
  // Ödemenin sayıldığı ay: "Öde" ile yapılan ödemelerde hangi ayın hakedişi olduğu (for), yoksa ödeme tarihi
  function payMonth(p) { return p.for || (p.date || '').slice(0, 7); }
  function workerMonth(w, ym, siteId) {
    var r = { T: 0, Y: 0, X: 0, I: 0, R: 0, H: 0, paidDays: 0, otHours: 0, base: 0, ot: 0, prim: 0, kesinti: 0, avans: 0, odeme: 0 };
    var n = daysInMonth(ym);
    for (var d = 1; d <= n; d++) {
      var e = getAtt(ym + '-' + pad(d), w.id);
      if (!e) continue;
      if (siteId && e.site !== siteId) continue;
      if (e.s) { r[e.s]++; r.paidDays += unitFor(w, e.s); }
      r.otHours += num(e.m);
    }
    r.base = dayRate(w) * r.paidDays;
    r.ot = otRate(w) * r.otHours;
    db.payments.forEach(function (p) {
      if (p.worker !== w.id || payMonth(p) !== ym) return;
      if (siteId && p.site && p.site !== siteId) return;
      r[p.type] = (r[p.type] || 0) + num(p.amount);
    });
    r.earned = r.base + r.ot + r.prim - r.kesinti;
    r.paid = r.avans + r.odeme;
    r.balance = r.earned - r.paid;
    return r;
  }
  // Personelin o ay hangi şantiyede kaç gün çalıştığı: [{site, days, ot, amt}] (çok günden aza)
  function workerSites(w, ym) {
    var m = {}, n = daysInMonth(ym);
    for (var d = 1; d <= n; d++) {
      var e = getAtt(ym + '-' + pad(d), w.id);
      if (!e || !(e.s || num(e.m))) continue;
      var k = e.site || '';
      if (!m[k]) m[k] = { site: k, days: 0, ot: 0, amt: 0 };
      var u = unitFor(w, e.s);
      m[k].days += u; m[k].ot += num(e.m); m[k].amt += dayRate(w) * u + otRate(w) * num(e.m);
    }
    return Object.keys(m).map(function (k) { return m[k]; }).filter(function (x) { return x.days || x.ot; })
      .sort(function (a, b) { return b.days - a.days; });
  }
  function sitesLine(w, ym) {
    return workerSites(w, ym).map(function (x) { return siteName(x.site) + ' ' + fmtN(x.days) + ' gün' + (x.ot ? ' +' + fmtN(x.ot) + ' sa' : ''); }).join(' · ');
  }
  function siteMonth(siteId, ym) {
    var labor = 0, days = 0, ot = 0;
    db.workers.forEach(function (w) {
      var r = workerMonth(w, ym, siteId);
      labor += r.base + r.ot + r.prim - r.kesinti; days += r.paidDays; ot += r.otHours;
    });
    var exp = 0, byCat = {};
    db.expenses.forEach(function (x) {
      if (x.date.slice(0, 7) !== ym) return;
      if (siteId && x.site !== siteId) return;
      exp += num(x.amount); byCat[x.cat] = (byCat[x.cat] || 0) + num(x.amount);
    });
    return { labor: labor, days: days, ot: ot, exp: exp, byCat: byCat, total: labor + exp };
  }

  // ---------- Router ----------
  var state = {
    tab: 'home', sub: null,
    attMode: 'day', attDate: today(), attMonth: thisMonth(), attSite: '',
    wFilter: 'active', wSearch: '',
    moneyMode: 'exp', moneyMonth: thisMonth(), moneySite: '',
    repMode: 'workers', repMonth: thisMonth(), repSite: '',
    meMonth: thisMonth()
  };
  var TITLES = { home: 'AK Puantaj', att: 'Puantaj', workers: 'Personel', money: 'Finans', reports: 'Raporlar', sites: 'Şantiyeler', settings: 'Ayarlar', users: 'Kullanıcılar', account: 'Hesabım', me: 'Puantajım', tools: 'Hava durumu ve hesaplar' };
  function svgI(d) { return '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  var TI = {
    home: svgI('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'),
    check: svgI('<path d="M4 12l5 5L20 6"/>'),
    users: svgI('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c1.8.8 3 2.6 3.5 5.2"/>'),
    wallet: svgI('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>'),
    chart: svgI('<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>'),
    user: svgI('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6"/>')
  };
  var TABS = {
    admin: [['home', TI.home, 'Özet'], ['att', TI.check, 'Puantaj'], ['workers', TI.users, 'Personel'], ['money', TI.wallet, 'Finans'], ['reports', TI.chart, 'Rapor']],
    chief: [['att', TI.check, 'Puantaj'], ['workers', TI.users, 'Personel'], ['money', TI.wallet, 'Giderler'], ['account', TI.user, 'Hesabım']],
    worker: [['me', TI.check, 'Puantajım'], ['account', TI.user, 'Hesabım']]
  };
  function buildTabs() {
    var tabs = TABS[role()] || [];
    $('#tabbar').innerHTML = tabs.map(function (t) {
      return '<button data-tab="' + t[0] + '"><span class="ti">' + t[1] + '</span><span>' + t[2] + '</span>' + (t[0] === 'home' ? '<i class="badge hidden" id="pendBadge"></i>' : '') + '</button>';
    }).join('');
    $$('#tabbar button').forEach(function (b) { b.onclick = function () { go(b.dataset.tab); }; });
    state.tab = tabs.length ? tabs[0][0] : 'home';
  }
  function updateBadge() {
    var b = $('#pendBadge'); if (!b) return;
    var n = db.members.filter(function (m) { return m.role === 'pending'; }).length;
    b.textContent = n; b.classList.toggle('hidden', !n);
  }
  function setChrome(on) {
    $('#topbar').classList.toggle('hidden', !on);
    $('#tabbar').classList.toggle('hidden', !on);
    document.body.classList.toggle('bare', !on);
  }
  function go(tab, sub) {
    state.tab = tab; state.sub = sub || null;
    $$('#tabbar button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    render();
    window.scrollTo(0, 0);
  }
  function render() {
    if (!S.ready) return;
    var name = state.sub || state.tab;
    $('#title').textContent = name === 'home' ? (db.settings.company || 'AK Puantaj') : TITLES[name];
    $('#backBtn').classList.toggle('hidden', !state.sub);
    $('#topActions').innerHTML = '';
    var old = $('.fab'); if (old) old.remove();
    VIEWS[name]($('#view'));
  }
  function setActions(html) { $('#topActions').innerHTML = html; }
  function fab(onClick) {
    var b = document.createElement('button'); b.className = 'fab'; b.textContent = '+';
    b.addEventListener('click', onClick); document.body.appendChild(b);
  }

  window.appBack = function () {
    if (!$('#sheet').classList.contains('hidden')) { closeSheet(); return true; }
    if (!S.ready) { if (authBack) { authBack(); return true; } return false; }
    if (state.sub) { go(state.tab); return true; }
    var first = (TABS[role()] || [['home']])[0][0];
    if (state.tab !== first) { go(first); return true; }
    return false;
  };

  // ---------- Sheet ----------
  function openSheet(title, html, bind) {
    $('#sheetTitle').textContent = title;
    $('#sheetBody').innerHTML = html;
    $('#sheet').classList.remove('hidden');
    if (bind) bind($('#sheetBody'));
  }
  function closeSheet() { $('#sheet').classList.add('hidden'); $('#sheetBody').innerHTML = ''; }
  function confirmBox(msg, onYes, yesLabel) {
    openSheet('Onay', '<p>' + esc(msg) + '</p><div class="btn-row"><button class="btn ghost" data-no>Vazgeç</button><button class="btn danger" data-yes>' + esc(yesLabel || 'Sil') + '</button></div>', function (b) {
      $('[data-no]', b).onclick = closeSheet;
      $('[data-yes]', b).onclick = function () { closeSheet(); onYes(); };
    });
  }
  function visibleSites() {
    var all = db.sites.slice().sort(byName);
    if (isChief()) return all.filter(function (s) { return mySites().indexOf(s.id) >= 0; });
    return all;
  }
  function siteOptions(sel, allLabel, onlyActive) {
    var h = allLabel ? '<option value="">' + esc(allLabel) + '</option>' : '';
    visibleSites().forEach(function (s) {
      if (onlyActive && s.status === 'closed' && s.id !== sel) return;
      h += '<option value="' + s.id + '"' + (s.id === sel ? ' selected' : '') + '>' + esc(s.name) + (s.status === 'closed' ? ' (kapalı)' : '') + '</option>';
    });
    return h;
  }
  function workerOptions(sel, onlyActive, placeholder) {
    var h = '<option value="">' + esc(placeholder || 'Personel seçin') + '</option>';
    db.workers.slice().sort(byName).forEach(function (w) {
      if (onlyActive && !w.active && w.id !== sel) return;
      h += '<option value="' + w.id + '"' + (w.id === sel ? ' selected' : '') + '>' + esc(w.name) + '</option>';
    });
    return h;
  }
  function seg(items, cur, attr) {
    return '<div class="seg">' + items.map(function (it) {
      return '<button ' + attr + '="' + it[0] + '" class="' + (it[0] === cur ? 'on' : '') + '">' + it[1] + '</button>';
    }).join('') + '</div>';
  }
  function emptyBox(icon, text) { return '<div class="empty"><div class="e">' + icon + '</div>' + text + '</div>'; }
  function formVals(root) {
    var v = {};
    $$('input[name],select[name],textarea[name]', root).forEach(function (i) {
      if (i.type === 'checkbox' && i.dataset.multi) { if (!v[i.name]) v[i.name] = []; if (i.checked) v[i.name].push(i.value); }
      else v[i.name] = i.type === 'checkbox' ? i.checked : i.value;
    });
    return v;
  }

  // ---------- File I/O ----------
  function saveFile(name, mime, content) {
    if (window.AndroidApp) { window.AndroidApp.saveFile(name, mime, content); return; }
    var blob = new Blob([content], { type: mime });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function shareText(title, text) {
    if (window.AndroidApp) { window.AndroidApp.shareText(title, text); return; }
    if (navigator.share) navigator.share({ title: title, text: text }).catch(function () {});
    else { try { navigator.clipboard.writeText(text); toast('Panoya kopyalandı'); } catch (e) { alert(text); } }
  }
  function printPage(name) { if (window.AndroidApp) window.AndroidApp.print(name); else window.print(); }
  function csv(rows) {
    return '﻿' + rows.map(function (r) {
      return r.map(function (c) {
        var s = String(c == null ? '' : c);
        return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(';');
    }).join('\r\n');
  }
  function csvNum(n) { return round2(n).toFixed(2).replace('.', ','); }

  // Yedek formatı (v1): { settings, sites, workers(+ücret), att{tarih:{personel:{s,m,n,site}}}, payments, expenses }
  function exportData() {
    return { v: 1, settings: Object.assign({}, db.settings), sites: db.sites, workers: db.workers, att: db.att, payments: db.payments, expenses: db.expenses };
  }
  function importData(data, replace) {
    var ops = [];
    if (replace) {
      db.sites.forEach(function (x) { ops.push(['del', dref('sites', x.id)]); });
      db.workers.forEach(function (x) { ops.push(['del', dref('workers', x.id)]); ops.push(['del', dref('pay', x.id)]); });
      Object.keys(S.raw.att).forEach(function (id) { ops.push(['del', dref('att', id)]); });
      db.payments.forEach(function (x) { ops.push(['del', dref('payments', x.id)]); });
      db.expenses.forEach(function (x) { ops.push(['del', dref('expenses', x.id)]); });
    }
    (data.sites || []).forEach(function (s) { ops.push(['set', dref('sites', s.id), clean(s)]); });
    (data.workers || []).forEach(function (w) {
      var base = pick(w, WORKER_FIELDS); base.active = w.active !== false;
      ops.push(['set', dref('workers', w.id), base]);
      var p = pick(w, PAY_FIELDS); p.wage = num(p.wage);
      ops.push(['set', dref('pay', w.id), p]);
    });
    var docs = {};
    Object.keys(data.att || {}).forEach(function (date) {
      Object.keys(data.att[date]).forEach(function (wid) {
        var e = data.att[date][wid], ym = date.slice(0, 7), id = attId(wid, ym, e.site || '');
        if (!docs[id]) docs[id] = { worker: wid, ym: ym, site: e.site || '', d: {} };
        var entry = {}; if (e.s) entry.s = e.s; if (num(e.m)) entry.m = num(e.m); if (e.n) entry.n = e.n;
        if (Object.keys(entry).length) docs[id].d[date.slice(8, 10)] = entry;
      });
    });
    Object.keys(docs).forEach(function (id) { ops.push(['set', dref('att', id), docs[id]]); });
    (data.payments || []).forEach(function (p) { ops.push(['set', dref('payments', p.id), clean(p)]); });
    (data.expenses || []).forEach(function (x) { ops.push(['set', dref('expenses', x.id), clean(x)]); });
    if (data.settings) {
      var st = pick(data.settings, Object.keys(DEFAULT_SETTINGS));
      ops.push(['update', fref(), { settings: Object.assign({}, db.settings && pick(db.settings, Object.keys(DEFAULT_SETTINGS)), st) }]);
    }
    toast('Aktarılıyor…');
    return commitOps(ops).then(function () { toast('Veriler aktarıldı'); }).catch(fail);
  }
  window.onFileImported = function (text) {
    try {
      var data = JSON.parse(text);
      if (!data || !Array.isArray(data.workers) || !Array.isArray(data.sites)) throw new Error('Geçersiz yedek dosyası');
      confirmBox('Firmadaki mevcut tüm veriler yedekteki verilerle değiştirilecek. Devam edilsin mi?', function () { importData(data, true); }, 'Geri yükle');
    } catch (e) { toast('Hata: ' + e.message); }
  };
  function importBackup() {
    if (window.AndroidApp) { window.AndroidApp.openFile(); return; }
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var r = new FileReader(); r.onload = function () { window.onFileImported(r.result); }; r.readAsText(f);
    };
    inp.click();
  }

  // =====================================================================
  // AUTH SCREENS
  // =====================================================================
  var authBack = null;
  function authScreen(html, bind, back) {
    S.ready = false;
    setChrome(false);
    closeSheet();
    var old = $('.fab'); if (old) old.remove();
    authBack = back || null;
    $('#view').innerHTML = '<div class="auth"><div class="auth-logo"><img src="icon.png" alt=""><div><b>AK Puantaj</b><span>Şantiye puantaj ve maliyet takibi</span></div></div>' + html + '</div>';
    if (bind) bind($('#view'));
    window.scrollTo(0, 0);
  }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.l = btn.textContent; btn.textContent = label || 'Lütfen bekleyin…'; btn.disabled = true; }
    else { btn.textContent = btn.dataset.l || btn.textContent; btn.disabled = false; }
  }
  function pwField(name, label, ph) {
    return '<label class="f"><span>' + label + '</span><div class="pw"><input type="password" name="' + name + '" autocomplete="' + (name === 'pw' ? 'current-password' : 'new-password') + '" placeholder="' + (ph || '') + '"><button type="button" class="eye" tabindex="-1">👁</button></div></label>';
  }
  function bindEyes(root) {
    $$('.eye', root).forEach(function (b) { b.onclick = function () { var i = b.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; }; });
  }
  function phoneField(val) {
    return '<label class="f"><span>Cep telefonu</span><input type="tel" name="phone" inputmode="tel" autocomplete="tel" placeholder="05xx xxx xx xx" value="' + esc(val || '') + '"></label>';
  }

  function showSetupNeeded() {
    authScreen('<div class="card"><h3>Kurulum gerekli</h3><p class="muted">Bu sürümde bulut bağlantı ayarları (Firebase) henüz girilmemiş. Uygulamayı derleyen kişinin <b>config.js</b> dosyasına Firebase proje bilgilerini eklemesi gerekiyor.</p></div>');
  }

  function showLogin(msg) {
    authScreen(
      (msg ? '<div class="card notice">' + esc(msg) + '</div>' : '') +
      '<div class="card"><h3>Giriş yap</h3>' + phoneField(localStorage.getItem('akp_last_phone') || '') + pwField('pw', 'Şifre') +
      '<button class="btn block" data-login>Giriş yap</button>' +
      '<button class="link" data-forgot>Şifremi unuttum</button></div>' +
      '<div class="card"><h3>Hesabınız yok mu?</h3>' +
      '<button class="btn block ghost" data-join>Firmaya katıl (şef / çalışan)</button>' +
      '<button class="btn block ghost" data-new style="margin-top:8px">Yeni firma oluştur (yönetici)</button></div>' +
      '<p class="muted small center">v' + VERSION + '</p>',
      function (el) {
        bindEyes(el);
        $('[data-login]', el).onclick = function () { doLogin(el, this); };
        $('[name=pw]', el).addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(el, $('[data-login]', el)); });
        $('[data-join]', el).onclick = function () { showRegister('join'); };
        $('[data-new]', el).onclick = function () { showRegister('new'); };
        $('[data-forgot]', el).onclick = function () {
          openSheet('Şifremi unuttum', '<p>Güvenlik nedeniyle şifre SMS ile sıfırlanmaz.</p><ol class="muted"><li>Firmanızdaki <b>yöneticiye</b> haber verin.</li><li>Yönetici <b>Ayarlar → Kullanıcılar</b> ekranında adınıza dokunup <b>"Şifre sıfırla"</b> der.</li><li>Siz aynı telefon numarasıyla <b>"Firmaya katıl"</b> diyerek yeni şifre belirlersiniz. Yönetici onaylayınca eski kayıtlarınız aynen görünür.</li></ol><p class="muted small">Yöneticiyseniz ve şifrenizi unuttuysanız, firmadaki diğer bir yönetici bu işlemi yapabilir. Bu yüzden en az iki yönetici tanımlamanız önerilir.</p><button class="btn block" data-ok>Tamam</button>', function (b) { $('[data-ok]', b).onclick = closeSheet; });
        };
      });
  }
  function doLogin(el, btn) {
    var phone = normPhone($('[name=phone]', el).value), pw = $('[name=pw]', el).value;
    if (!phone) { toast('Geçerli bir cep telefonu girin (05xx…)'); return; }
    if (!pw) { toast('Şifre girin'); return; }
    busy(btn, true, 'Giriş yapılıyor…');
    FB.getDoc(FB.doc(FB.db, 'phones', phone)).then(function (d) {
      if (!d.exists()) throw { code: 'x/no-phone' };
      return FB.signInWithEmailAndPassword(FB.auth, d.data().email, pw);
    }).then(function () {
      localStorage.setItem('akp_last_phone', fmtPhone(phone));
    }).catch(function (e) {
      busy(btn, false);
      if (e.code === 'x/no-phone') toast('Bu numarayla kayıt bulunamadı. Önce kayıt olun.');
      else toast(errMsg(e));
    });
  }

  function showRegister(mode) {
    var signed = !!S.user;
    authScreen(
      '<div class="card"><h3>' + (mode === 'new' ? 'Yeni firma oluştur' : 'Firmaya katıl') + '</h3>' +
      (mode === 'new'
        ? '<p class="muted small">Firmayı oluşturan kişi <b>yönetici</b> olur. Ardından size verilen <b>firma kodunu</b> şef ve çalışanlarınızla paylaşırsınız.</p><label class="f"><span>Firma adı</span><input name="firm" placeholder="Örn. AK İnşaat"></label>'
        : '<p class="muted small">Firma kodunu yöneticinizden alın. Kayıttan sonra yönetici sizi onaylayıp görevinizi (şef / çalışan) belirler.</p><label class="f"><span>Firma kodu</span><input name="code" maxlength="6" autocapitalize="characters" placeholder="Örn. K7M2QX" style="text-transform:uppercase;letter-spacing:3px;font-weight:700"></label>' +
          '<label class="f"><span>Görevim</span><select name="want"><option value="worker">Çalışan</option><option value="chief">Şantiye şefi / puantajcı</option></select></label>') +
      '<label class="f"><span>Ad soyad</span><input name="name" autocomplete="name"></label>' +
      (signed ? '' : phoneField('') + pwField('pw1', 'Şifre belirleyin', 'En az 6 karakter') + pwField('pw2', 'Şifre (tekrar)')) +
      '<button class="btn block" data-go>' + (mode === 'new' ? 'Firmayı oluştur' : 'Katılım isteği gönder') + '</button></div>' +
      (signed ? '<button class="link" data-out>Çıkış yap</button>' : '<button class="link" data-back>← Girişe dön</button>'),
      function (el) {
        bindEyes(el);
        var back = $('[data-back]', el); if (back) back.onclick = function () { showLogin(); };
        var out = $('[data-out]', el); if (out) out.onclick = logout;
        $('[data-go]', el).onclick = function () { doRegister(mode, el, this); };
      }, signed ? null : function () { showLogin(); });
  }
  function randCode() {
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)];
    return s;
  }
  function doRegister(mode, el, btn) {
    var v = formVals(el);
    var name = (v.name || '').trim();
    var phone = S.user ? S.phone : normPhone(v.phone);
    if (mode === 'new' && !(v.firm || '').trim()) { toast('Firma adı girin'); return; }
    var code = (v.code || '').trim().toUpperCase();
    if (mode === 'join' && code.length !== 6) { toast('6 haneli firma kodunu girin'); return; }
    if (name.length < 3) { toast('Ad soyad girin'); return; }
    if (!phone) { toast('Geçerli bir cep telefonu girin (05xx…)'); return; }
    if (!S.user) {
      if ((v.pw1 || '').length < 6) { toast('Şifre en az 6 karakter olmalı'); return; }
      if (v.pw1 !== v.pw2) { toast('Şifreler aynı değil'); return; }
    }
    busy(btn, true, 'Kaydediliyor…');
    var joinFirm = '';
    var p = Promise.resolve();
    if (mode === 'join') {
      p = p.then(function () { return FB.getDoc(FB.doc(FB.db, 'codes', code)); }).then(function (d) {
        if (!d.exists()) throw { code: 'x/bad-code' };
        joinFirm = d.data().firm;
      });
    }
    if (!S.user) {
      p = p.then(function () { return FB.getDoc(FB.doc(FB.db, 'phones', phone)); }).then(function (d) {
        if (d.exists()) throw { code: 'x/phone-used' };
        var email = phone + '.' + Math.random().toString(36).slice(2, 8) + '@akpuantaj.app';
        S.registering = true;
        return FB.createUserWithEmailAndPassword(FB.auth, email, v.pw1).then(function (cred) {
          return FB.setDoc(FB.doc(FB.db, 'phones', phone), { uid: cred.user.uid, email: email, firm: '', created: Date.now() }).then(function () { return cred.user; });
        });
      });
    } else {
      p = p.then(function () { return S.user; });
    }
    p.then(function (user) {
      var b = FB.writeBatch(FB.db);
      var fid;
      if (mode === 'new') {
        fid = FB.doc(FB.collection(FB.db, 'firms')).id;
        var c = randCode();
        b.set(FB.doc(FB.db, 'firms', fid), { name: v.firm.trim(), owner: user.uid, code: c, settings: DEFAULT_SETTINGS, created: Date.now() });
        b.set(FB.doc(FB.db, 'firms', fid, 'members', user.uid), { name: name, phone: phone, role: 'admin', sites: [], worker: '', created: Date.now() });
        b.set(FB.doc(FB.db, 'codes', c), { firm: fid });
      } else {
        fid = joinFirm;
        b.set(FB.doc(FB.db, 'firms', fid, 'members', user.uid), { name: name, phone: phone, role: 'pending', want: v.want || 'worker', sites: [], worker: '', created: Date.now() });
      }
      b.set(FB.doc(FB.db, 'users', user.uid), { firm: fid, phone: phone, name: name });
      b.set(FB.doc(FB.db, 'phones', phone), { uid: user.uid, email: user.email, firm: fid }, { merge: true });
      return b.commit();
    }).then(function () {
      S.registering = false;
      localStorage.setItem('akp_last_phone', fmtPhone(phone));
      boot(FB.auth.currentUser);
    }).catch(function (e) {
      S.registering = false;
      busy(btn, false);
      if (e.code === 'x/bad-code') toast('Firma kodu bulunamadı');
      else if (e.code === 'x/phone-used') toast('Bu numara zaten kayıtlı. Giriş yapın.');
      else fail(e);
      if (FB.auth.currentUser && !S.user) boot(FB.auth.currentUser);
    });
  }

  function showPending() {
    authScreen('<div class="card center"><div style="font-size:44px">⏳</div><h3>Onay bekleniyor</h3><p class="muted">Katılım isteğiniz <b>' + esc((S.firm && S.firm.name) || 'firmaya') + '</b> yöneticisine iletildi. Yönetici onayladığında uygulama otomatik açılacak.</p><p class="muted small">' + esc(S.me.name) + ' · ' + fmtPhone(S.phone) + '</p></div>' +
      '<button class="btn block ghost" data-cancel>İsteği iptal et</button><button class="link" data-out>Çıkış yap</button>',
      function (el) {
        $('[data-out]', el).onclick = logout;
        $('[data-cancel]', el).onclick = function () {
          FB.deleteDoc(FB.doc(FB.db, 'firms', S.firmId, 'members', S.user.uid)).then(function () { return FB.setDoc(FB.doc(FB.db, 'users', S.user.uid), { firm: '' }, { merge: true }); })
            .then(function () { boot(S.user); }).catch(fail);
        };
      });
  }
  function showNoFirm(msg) {
    authScreen((msg ? '<div class="card notice">' + esc(msg) + '</div>' : '') +
      '<div class="card"><h3>Firma bağlantısı</h3><p class="muted">Hesabınız şu an bir firmaya bağlı değil.</p>' +
      '<button class="btn block" data-join>Firma koduyla katıl</button><button class="btn block ghost" style="margin-top:8px" data-new>Yeni firma oluştur</button></div>' +
      '<button class="link" data-out>Çıkış yap</button>',
      function (el) {
        $('[data-join]', el).onclick = function () { showRegister('join'); };
        $('[data-new]', el).onclick = function () { showRegister('new'); };
        $('[data-out]', el).onclick = logout;
      });
  }
  function logout() {
    stopListeners(); stopSession();
    S.ready = false;
    FB.signOut(FB.auth).catch(function () {});
  }

  // ---------- Session boot ----------
  var sessionUnsubs = [];
  function stopSession() { sessionUnsubs.forEach(function (u) { try { u(); } catch (e) {} }); sessionUnsubs = []; }
  function loading(text) { authScreen('<div class="card center"><div class="spinner"></div><p class="muted">' + esc(text || 'Yükleniyor…') + '</p></div>'); }

  function boot(user) {
    stopListeners(); stopSession();
    S.user = user; S.ready = false; S.me = null; S.firm = null; S.firmId = '';
    if (!user) { showLogin(); return; }
    if (S.registering) return;
    loading();
    FB.getDoc(FB.doc(FB.db, 'users', user.uid)).then(function (u) {
      var data = u.exists() ? u.data() : {};
      S.phone = data.phone || (user.email || '').split('.')[0];
      if (!data.firm) { showNoFirm(); return; }
      S.firmId = data.firm;
      var lastKey = '';
      sessionUnsubs.push(FB.onSnapshot(FB.doc(FB.db, 'firms', S.firmId, 'members', user.uid), function (m) {
        if (!m.exists()) {
          stopListeners(); S.ready = false;
          FB.setDoc(FB.doc(FB.db, 'users', user.uid), { firm: '' }, { merge: true }).catch(function () {});
          showNoFirm('Hesabınız firmadan çıkarıldı veya katılım isteğiniz reddedildi.');
          return;
        }
        S.me = m.data(); S.me.uid = user.uid;
        var key = S.me.role + '|' + (S.me.sites || []).join(',') + '|' + (S.me.worker || '');
        if (S.me.role === 'pending') {
          lastKey = key;
          FB.getDoc(FB.doc(FB.db, 'firms', S.firmId)).then(function (f) { S.firm = f.exists() ? f.data() : null; showPending(); }).catch(function () { showPending(); });
          return;
        }
        if (key !== lastKey) {
          lastKey = key;
          enterApp();
        }
      }, function (e) { fail(e); showNoFirm(); }));
    }).catch(function (e) {
      if (e && e.code === 'unavailable') { toast('İnternet bağlantısı yok — tekrar deneniyor'); setTimeout(function () { boot(user); }, 4000); }
      else { fail(e); showLogin(); }
    });
  }
  function enterApp() {
    startData();
    S.ready = true;
    setChrome(true);
    authBack = null;
    buildTabs();
    if (isChief() && state.attSite && mySites().indexOf(state.attSite) < 0) state.attSite = '';
    go(state.tab);
    if (isAdmin()) setTimeout(offerLegacyImport, 1500);
  }
  function offerLegacyImport() {
    var raw;
    try { raw = localStorage.getItem('akp_data_v1'); } catch (e) { return; }
    if (!raw || localStorage.getItem('akp_legacy_done')) return;
    var data; try { data = JSON.parse(raw); } catch (e) { return; }
    if (!data || !(data.workers || []).length) return;
    openSheet('Eski veriler bulundu', '<p>Bu telefonda uygulamanın önceki (çevrimdışı) sürümünden kalan <b>' + data.workers.length + ' personel</b> ve <b>' + (data.sites || []).length + ' şantiye</b> kaydı var. Firmanıza aktarılsın mı?</p><div class="btn-row"><button class="btn ghost" data-no>Hayır</button><button class="btn" data-yes>Aktar</button></div>', function (b) {
      $('[data-no]', b).onclick = function () { localStorage.setItem('akp_legacy_done', '1'); closeSheet(); };
      $('[data-yes]', b).onclick = function () { localStorage.setItem('akp_legacy_done', '1'); closeSheet(); importData(data, false); };
    });
  }

  // =====================================================================
  // VIEWS
  // =====================================================================
  var VIEWS = {};

  // ---------- HOME (yönetici) ----------
  VIEWS.home = function (el) {
    setActions('<button class="icon-btn" data-go="settings" aria-label="Ayarlar">&#9881;</button>');
    $('[data-go]', $('#topActions')).onclick = function () { go('home', 'settings'); };
    var t = today(), ym = thisMonth();
    var activeWorkers = db.workers.filter(function (w) { return w.active; });
    var activeSites = db.sites.filter(function (s) { return s.status !== 'closed'; });
    var day = db.att[t] || {};
    var present = 0, marked = 0;
    activeWorkers.forEach(function (w) {
      var e = day[w.id]; if (!e || !e.s) return;
      marked++;
      if (e.s === 'T' || e.s === 'Y') present++;
    });
    var m = siteMonth('', ym);
    var paidOut = 0;
    db.payments.forEach(function (p) { if (p.date.slice(0, 7) === ym && (p.type === 'avans' || p.type === 'odeme')) paidOut += num(p.amount); });
    var pend = db.members.filter(function (x) { return x.role === 'pending'; });

    var h = '';
    if (pend.length) {
      h += '<div class="card notice row between" data-act="users"><span><b>' + pend.length + ' katılım isteği</b> onay bekliyor</span><span class="btn sm">Gör</span></div>';
    }
    if (!db.workers.length && !db.sites.length) {
      h += '<div class="card"><h3>Hoş geldiniz 👋</h3><p class="muted">Başlamak için önce bir şantiye, ardından personel ekleyin. Şef ve çalışanlarınızı davet etmek için <b>firma kodunuzu</b> paylaşın.</p>' +
        '<div class="btn-row"><button class="btn" data-act="newsite">Şantiye ekle</button><button class="btn ghost" data-act="users">Firma kodu</button></div>' +
        '<button class="btn block ghost" style="margin-top:8px" data-act="demo">Örnek veri yükle</button></div>';
    }
    h += '<div class="stats">' +
      '<div class="stat blue"><div class="l">Bugün çalışan</div><div class="v">' + present + ' / ' + activeWorkers.length + '</div><div class="l">' + (activeWorkers.length - marked) + ' kişi işaretlenmedi</div></div>' +
      '<div class="stat"><div class="l">Aktif şantiye</div><div class="v">' + activeSites.length + '</div><div class="l">' + db.sites.length + ' toplam</div></div>' +
      '<div class="stat"><div class="l">' + MONTHS[new Date().getMonth()] + ' işçilik</div><div class="v" style="font-size:18px">' + money(m.labor) + '</div><div class="l">' + round2(m.days) + ' yevmiye</div></div>' +
      '<div class="stat"><div class="l">' + MONTHS[new Date().getMonth()] + ' gider</div><div class="v" style="font-size:18px">' + money(m.exp) + '</div><div class="l">Ödenen: ' + money(paidOut) + '</div></div>' +
      '</div>';
    h += '<div class="card"><h3>Hızlı işlemler</h3><div class="two">' +
      '<button class="btn" data-act="today">✓ Bugünün puantajı</button>' +
      '<button class="btn ghost" data-act="exp">+ Gider ekle</button>' +
      '<button class="btn ghost" data-act="pay">+ Avans / ödeme</button>' +
      '<button class="btn ghost" data-act="worker">+ Personel ekle</button>' +
      '</div><button class="btn block ghost" style="margin-top:8px" data-act="tools">☁ Hava durumu · 📐 Hesaplar</button></div>';
    h += '<div class="card"><div class="row between"><h3>Şantiyeler</h3><button class="btn sm ghost" data-act="sites">Tümü</button></div>';
    if (!activeSites.length) h += '<p class="muted">Aktif şantiye yok.</p>';
    activeSites.slice(0, 5).forEach(function (s) {
      var sm = siteMonth(s.id, ym);
      var cnt = Object.keys(day).filter(function (wid) { var e = day[wid]; return e.site === s.id && (e.s === 'T' || e.s === 'Y'); }).length;
      h += '<div class="list-item" data-site="' + s.id + '"><div class="avatar">🏗</div><div class="grow"><div class="bold ellipsis">' + esc(s.name) + '</div><div class="muted">Bugün ' + cnt + ' kişi · bu ay ' + money(sm.total) + '</div></div></div>';
    });
    h += '</div>';
    var recent = [];
    db.expenses.forEach(function (x) { recent.push({ d: x.date, c: x.created || 0, t: x.cat + (x.desc ? ' – ' + x.desc : ''), s: siteName(x.site), a: num(x.amount) }); });
    db.payments.forEach(function (p) { var w = worker(p.worker); recent.push({ d: p.date, c: p.created || 0, t: PAY_TYPES[p.type] + ' · ' + (w ? w.name : '?'), s: p.note || '', a: num(p.amount) }); });
    recent.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : b.c - a.c; });
    h += '<div class="card"><h3>Son hareketler</h3>';
    if (!recent.length) h += '<p class="muted">Henüz kayıt yok.</p>';
    recent.slice(0, 6).forEach(function (r) {
      h += '<div class="list-item"><div class="grow"><div class="ellipsis">' + esc(r.t) + '</div><div class="muted small">' + shortDate(r.d) + (r.s ? ' · ' + esc(r.s) : '') + '</div></div><div class="bold">' + money(r.a) + '</div></div>';
    });
    h += '</div>';
    el.innerHTML = h;
    $$('[data-act]', el).forEach(function (b) {
      b.onclick = function () {
        var a = b.dataset.act;
        if (a === 'today') { state.attMode = 'day'; state.attDate = today(); go('att'); }
        else if (a === 'exp') expenseForm();
        else if (a === 'pay') paymentForm();
        else if (a === 'worker') workerForm();
        else if (a === 'sites') go('home', 'sites');
        else if (a === 'users') go('home', 'users');
        else if (a === 'newsite') siteForm();
        else if (a === 'demo') importData(buildDemo(), false);
        else if (a === 'tools') go('home', 'tools');
      };
    });
    $$('[data-site]', el).forEach(function (b) { b.onclick = function () { siteDetail(b.dataset.site); }; });
  };

  // ---------- SITES ----------
  VIEWS.sites = function (el) {
    fab(function () { siteForm(); });
    if (!db.sites.length) { el.innerHTML = emptyBox('🏗', 'Henüz şantiye eklenmedi.<br>Sağ alttaki + ile ekleyin.'); return; }
    var ym = thisMonth();
    var h = '<div class="card">';
    db.sites.slice().sort(function (a, b) { return (a.status === 'closed') - (b.status === 'closed') || byName(a, b); }).forEach(function (s) {
      var tday = db.att[today()] || {};
      var cnt = Object.keys(tday).filter(function (wid) { var e = tday[wid]; return e.site === s.id && (e.s === 'T' || e.s === 'Y'); }).length;
      var chiefs = db.members.filter(function (m) { return m.role === 'chief' && (m.sites || []).indexOf(s.id) >= 0; }).map(function (m) { return m.name; });
      var sm = siteMonth(s.id, ym);
      h += '<div class="list-item" data-id="' + s.id + '"><div class="avatar">🏗</div><div class="grow"><div class="row"><span class="bold ellipsis grow">' + esc(s.name) + '</span>' +
        (s.status === 'closed' ? '<span class="chip red">Kapalı</span>' : '<span class="chip green">Aktif</span>') + '</div>' +
        '<div class="muted ellipsis">Bugün ' + cnt + ' kişi · bu ay ' + money(sm.total) + (chiefs.length ? ' · Şef: ' + esc(chiefs.join(', ')) : '') + '</div></div></div>';
    });
    el.innerHTML = h + '</div>';
    $$('[data-id]', el).forEach(function (b) { b.onclick = function () { siteDetail(b.dataset.id); }; });
  };
  function siteForm(id) {
    var s = id ? site(id) : { name: '', address: '', employer: '', start: today(), status: 'active', budget: '', note: '' };
    openSheet(id ? 'Şantiyeyi düzenle' : 'Yeni şantiye',
      '<label class="f"><span>Şantiye / proje adı *</span><input name="name" value="' + esc(s.name) + '" placeholder="Örn. Ataşehir Konut Projesi"></label>' +
      '<label class="f"><span>İşveren / müşteri</span><input name="employer" value="' + esc(s.employer) + '"></label>' +
      '<label class="f"><span>Adres</span><input name="address" value="' + esc(s.address) + '"></label>' +
      '<div class="two"><label class="f"><span>Başlangıç</span><input type="date" name="start" value="' + esc(s.start) + '"></label>' +
      '<label class="f"><span>Bütçe (' + esc(db.settings.currency) + ')</span><input type="number" inputmode="decimal" name="budget" value="' + esc(s.budget) + '"></label></div>' +
      '<label class="f"><span>Durum</span><select name="status"><option value="active"' + (s.status !== 'closed' ? ' selected' : '') + '>Aktif</option><option value="closed"' + (s.status === 'closed' ? ' selected' : '') + '>Kapalı</option></select></label>' +
      '<label class="f"><span>Not</span><textarea name="note" rows="2">' + esc(s.note) + '</textarea></label>' +
      '<div class="btn-row">' + (id ? '<button class="btn danger" data-del>Sil</button>' : '') + '<button class="btn" data-save>Kaydet</button></div>',
      function (b) {
        $('[data-save]', b).onclick = function () {
          var v = formVals(b);
          if (!v.name.trim()) { toast('Şantiye adı gerekli'); return; }
          v.name = v.name.trim(); v.budget = v.budget === '' ? '' : num(v.budget);
          if (id) v.id = id;
          saveSite(v); closeSheet(); toast('Şantiye kaydedildi');
        };
        if (id) $('[data-del]', b).onclick = function () {
          confirmBox('"' + s.name + '" silinsin mi? Bu şantiyeye bağlı giderler de silinir; personel ve puantaj kayıtları korunur.', function () {
            var ops = [['del', dref('sites', id)]];
            db.expenses.forEach(function (x) { if (x.site === id) ops.push(['del', dref('expenses', x.id)]); });
            db.workers.forEach(function (w) { if (w.site === id) ops.push(['update', dref('workers', w.id), { site: '' }]); });
            commitOps(ops).then(function () { toast('Şantiye silindi'); }).catch(fail);
          });
        };
      });
  }
  function siteDetail(id) {
    var s = site(id); if (!s) return;
    var ym = thisMonth(), sm = siteMonth(id, ym);
    var ws = db.workers.map(function (w) { return { w: w, r: workerMonth(w, ym, id) }; }).filter(function (x) { return x.r.paidDays || x.r.otHours || x.r.X; })
      .sort(function (a, b) { return b.r.paidDays - a.r.paidDays; });
    var total = 0;
    db.expenses.forEach(function (x) { if (x.site === id) total += num(x.amount); });
    var h = '<p class="muted">' + (s.employer ? esc(s.employer) + ' · ' : '') + (s.address ? esc(s.address) : '') + '</p>' +
      '<div class="stats"><div class="stat"><div class="l">Bu ay işçilik</div><div class="v" style="font-size:17px">' + money(sm.labor) + '</div></div>' +
      '<div class="stat"><div class="l">Bu ay gider</div><div class="v" style="font-size:17px">' + money(sm.exp) + '</div></div>' +
      '<div class="stat"><div class="l">Toplam gider</div><div class="v" style="font-size:17px">' + money(total) + '</div></div>' +
      '<div class="stat"><div class="l">Bütçe</div><div class="v" style="font-size:17px">' + (num(s.budget) ? money(num(s.budget)) : '—') + '</div></div></div>' +
      '<h3>Bu ay bu şantiyede çalışanlar (' + ws.length + ')</h3>' +
      (ws.length ? ws.map(function (x) { return '<div class="list-item"><div class="avatar">' + esc(initials(x.w.name)) + '</div><div class="grow"><div class="bold">' + esc(x.w.name) + '</div><div class="muted">' + esc(x.w.role || '') + '</div></div><div class="bold">' + round2(x.r.paidDays) + ' gün</div></div>'; }).join('') : '<p class="muted">Bu ay bu şantiyede puantaj kaydı yok.</p>') +
      '<div class="btn-row"><button class="btn ghost" data-att>Puantaj</button><button class="btn ghost" data-rep>Rapor</button><button class="btn" data-edit>Düzenle</button></div>';
    openSheet(s.name, h, function (b) {
      $('[data-edit]', b).onclick = function () { siteForm(id); };
      $('[data-att]', b).onclick = function () { closeSheet(); state.attSite = id; go('att'); };
      $('[data-rep]', b).onclick = function () { closeSheet(); state.repSite = id; state.repMode = 'sites'; go('reports'); };
    });
  }

  // ---------- WORKERS ----------
  VIEWS.workers = function (el) {
    if (isAdmin()) fab(function () { workerForm(); });
    var h = '<input id="wSearch" placeholder="🔍 Personel ara…" value="' + esc(state.wSearch) + '" style="margin-bottom:10px">' +
      seg([['active', 'Aktif'], ['passive', 'Ayrılan'], ['all', 'Tümü']], state.wFilter, 'data-f') + '<div id="wList"></div>';
    el.innerHTML = h;
    function list() {
      var q = state.wSearch.toLocaleLowerCase('tr-TR');
      var ws = db.workers.filter(function (w) {
        if (state.wFilter === 'active' && !w.active) return false;
        if (state.wFilter === 'passive' && w.active) return false;
        return !q || (w.name + ' ' + (w.role || '') + ' ' + siteName(daySite(w.id, today()))).toLocaleLowerCase('tr-TR').indexOf(q) >= 0;
      }).sort(byName);
      if (!ws.length) { $('#wList').innerHTML = emptyBox('👷', db.workers.length ? 'Sonuç bulunamadı.' : (isAdmin() ? 'Henüz personel eklenmedi.<br>Sağ alttaki + ile ekleyin.' : 'Şantiyenizde personel yok.')); return; }
      var ym = thisMonth();
      $('#wList').innerHTML = '<div class="card">' + ws.map(function (w) {
        var right = '';
        if (canSeeMoney()) { var r = workerMonth(w, ym); right = '<span class="' + (r.balance > 0.004 ? 'neg' : 'pos') + ' small bold">' + money(r.balance) + '</span>'; }
        var acct = db.members.some(function (m) { return m.worker === w.id; });
        return '<div class="list-item" data-id="' + w.id + '"><div class="avatar">' + esc(initials(w.name)) + '</div><div class="grow"><div class="row"><span class="bold ellipsis grow">' + esc(w.name) + (acct ? ' <span title="Uygulamayı kullanıyor">📱</span>' : '') + '</span>' + right + '</div>' +
          '<div class="muted ellipsis">' + esc(w.role || '—') + ' · ' + esc(siteLabel(w.id)) + (canSeeMoney() ? ' · ' + (w.payType === 'monthly' ? 'Aylık ' : 'Yevmiye ') + money(num(w.wage)) : '') + '</div></div></div>';
      }).join('') + '</div>' + (canSeeMoney() ? '<p class="muted small" style="text-align:center">Sağdaki tutar bu ayki kalan alacağıdır. 📱 = uygulamayı kullanıyor.</p>' : '');
      $$('[data-id]', $('#wList')).forEach(function (b) { b.onclick = function () { workerDetail(b.dataset.id); }; });
    }
    $('#wSearch').oninput = function () { state.wSearch = this.value; list(); };
    $$('[data-f]', el).forEach(function (b) { b.onclick = function () { state.wFilter = b.dataset.f; render(); }; });
    list();
  };
  function workerForm(id, preset) {
    var w = id ? worker(id) : Object.assign({ name: '', tc: '', phone: '', role: 'Düz işçi', site: state.attSite || (db.sites[0] && db.sites[0].id) || '', payType: 'daily', wage: '', otRate: '', start: today(), iban: '', note: '', active: true }, preset || {});
    openSheet(id ? 'Personeli düzenle' : 'Yeni personel',
      '<label class="f"><span>Ad soyad *</span><input name="name" value="' + esc(w.name) + '"></label>' +
      '<div class="two"><label class="f"><span>Telefon</span><input type="tel" name="phone" value="' + esc(w.phone) + '"></label>' +
      '<label class="f"><span>TC kimlik no</span><input inputmode="numeric" maxlength="11" name="tc" value="' + esc(w.tc) + '"></label></div>' +
      '<div class="two"><label class="f"><span>Sınıf (usta, yardımcı…)</span><select name="role">' + (w.role && ROLES.indexOf(w.role) < 0 ? [w.role] : []).concat(ROLES).map(function (r) { return '<option' + (r === w.role ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Varsayılan şantiye</span><select name="site"><option value="">—</option>' + siteOptions(w.site, '', true) + '</select></label></div>' +
      '<div class="two"><label class="f"><span>Ücret tipi</span><select name="payType"><option value="daily"' + (w.payType !== 'monthly' ? ' selected' : '') + '>Günlük yevmiye</option><option value="monthly"' + (w.payType === 'monthly' ? ' selected' : '') + '>Aylık maaş</option></select></label>' +
      '<label class="f"><span>Ücret (' + esc(db.settings.currency) + ') *</span><input type="number" inputmode="decimal" name="wage" value="' + esc(w.wage || '') + '"></label></div>' +
      '<div class="two"><label class="f"><span>Mesai saat ücreti</span><input type="number" inputmode="decimal" name="otRate" value="' + esc(w.otRate) + '" placeholder="Otomatik"></label>' +
      '<label class="f"><span>İşe giriş</span><input type="date" name="start" value="' + esc(w.start) + '"></label></div>' +
      '<label class="f"><span>IBAN</span><input name="iban" value="' + esc(w.iban) + '" placeholder="TR.."></label>' +
      '<label class="f"><span>Not</span><textarea name="note" rows="2">' + esc(w.note) + '</textarea></label>' +
      '<label class="row" style="margin-bottom:6px"><input type="checkbox" name="active" style="width:auto"' + (w.active ? ' checked' : '') + '> <span>Aktif çalışıyor</span></label>' +
      '<p class="muted small">Personel farklı şantiyelerde çalışabilir; hangi gün hangi şantiyede olduğunu puantajda seçersiniz. Varsayılan şantiye sadece ilk öneridir.</p><p class="muted small">Ücret, IBAN ve TC bilgilerini sadece yöneticiler ve personelin kendisi görür. Mesai saat ücreti boş bırakılırsa: günlük ücret ÷ ' + db.settings.hours + ' saat × ' + db.settings.otMult + '.</p>' +
      '<div class="btn-row">' + (id ? '<button class="btn danger" data-del>Sil</button>' : '') + '<button class="btn" data-save>Kaydet</button></div>',
      function (b) {
        $('[data-save]', b).onclick = function () {
          var v = formVals(b);
          if (!v.name.trim()) { toast('Ad soyad gerekli'); return; }
          if (!(num(v.wage) > 0)) { toast('Ücret girin'); return; }
          v.name = v.name.trim();
          if (id) v.id = id;
          var nid = saveWorker(v);
          closeSheet(); toast('Personel kaydedildi');
          if (preset && preset.onSaved) preset.onSaved(nid);
        };
        if (id) $('[data-del]', b).onclick = function () {
          confirmBox('"' + w.name + '" ve tüm puantaj / ödeme kayıtları silinsin mi? (Sadece işten ayrıldıysa "Aktif" işaretini kaldırmanız önerilir.)', function () {
            var ops = [['del', dref('workers', id)], ['del', dref('pay', id)]];
            Object.keys(S.raw.att).forEach(function (aid) { if (S.raw.att[aid].worker === id) ops.push(['del', dref('att', aid)]); });
            db.payments.forEach(function (p) { if (p.worker === id) ops.push(['del', dref('payments', p.id)]); });
            db.members.forEach(function (m) { if (m.worker === id) ops.push(['update', dref('members', m.id), { worker: '' }]); });
            commitOps(ops).then(function () { toast('Personel silindi'); }).catch(fail);
          });
        };
      });
  }
  function workerDetail(id, ym) {
    var w = worker(id); if (!w) return;
    if (!canSeeMoney()) {
      openSheet(w.name, '<p>' + esc(w.role || '') + ' · ' + esc(siteLabel(w.id)) + '</p>' + (w.phone ? '<p class="muted">' + esc(w.phone) + '</p><button class="btn block" data-call>📞 Ara</button>' : ''), function (b) {
        var c = $('[data-call]', b); if (c) c.onclick = function () { callPhone(w.phone); };
      });
      return;
    }
    ym = ym || thisMonth();
    var r = workerMonth(w, ym);
    var pays = db.payments.filter(function (p) { return p.worker === id && payMonth(p) === ym; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var h = '<div class="row" style="margin-bottom:8px"><div class="avatar">' + esc(initials(w.name)) + '</div><div class="grow"><div class="bold">' + esc(w.role || '') + ' · ' + esc(siteLabel(w.id)) + '</div>' +
      '<div class="muted">' + (w.payType === 'monthly' ? 'Aylık maaş ' : 'Günlük yevmiye ') + money(num(w.wage)) + ' · Mesai ' + money(otRate(w)) + '/saat</div></div>' +
      (w.phone ? '<button class="btn sm ghost" data-call>📞</button>' : '') + '</div>' +
      '<div class="datebar"><button class="btn ghost" data-m="-1">‹</button><div class="grow bold" style="text-align:center">' + monthLabel(ym) + '</div><button class="btn ghost" data-m="1">›</button></div>' +
      (payStatus(r).k !== 'none' ? '<p style="margin:0 0 8px"><span class="chip ' + payStatus(r).cls + '">' + (payStatus(r).k === 'paid' ? '✓ ' : '') + payStatus(r).label + '</span></p>' : '') +
      (function () {
        var ss = workerSites(w, ym);
        return ss.length ? '<h3>Çalıştığı şantiyeler</h3><table class="rep" style="margin-bottom:12px">' + ss.map(function (x) {
          return '<tr><td>' + esc(siteName(x.site)) + '</td><td>' + fmtN(x.days) + ' gün' + (x.ot ? ' +' + fmtN(x.ot) + ' sa' : '') + '</td><td>' + money(x.amt) + '</td></tr>';
        }).join('') + '</table>' : '';
      })() +
      summaryTable(r) +
      '<h3 style="margin-top:16px">Ödemeler</h3>' +
      (pays.length ? pays.map(function (p) {
        return '<div class="list-item" data-pay="' + p.id + '"><div class="grow"><div>' + PAY_TYPES[p.type] + '</div><div class="muted small">' + shortDate(p.date) + (p.note ? ' · ' + esc(p.note) : '') + '</div></div><div class="bold">' + money(num(p.amount)) + '</div></div>';
      }).join('') : '<p class="muted">Bu ay ödeme yok.</p>') +
      '<div class="btn-row"><button class="btn ghost" data-share>Paylaş</button>' + (window.AndroidApp ? '' : '<button class="btn ghost" data-pdf>PDF</button>') + '<button class="btn ghost" data-edit>Düzenle</button>' +
      (r.balance > 0.004 ? '<button class="btn" data-settle>Öde</button>' : '<button class="btn" data-addpay>+ Ödeme</button>') + '</div>';
    openSheet(w.name, h, function (b) {
      $$('[data-m]', b).forEach(function (x) { x.onclick = function () { workerDetail(id, addMonths(ym, +x.dataset.m)); }; });
      $('[data-edit]', b).onclick = function () { workerForm(id); };
      var ap = $('[data-addpay]', b); if (ap) ap.onclick = function () { paymentForm(null, id); };
      var se = $('[data-settle]', b); if (se) se.onclick = function () { settleForm(id, ym, ''); };
      var pd = $('[data-pdf]', b); if (pd) pd.onclick = function () { workerPdf(w, ym); };
      if (w.phone) $('[data-call]', b).onclick = function () { callPhone(w.phone); };
      $$('[data-pay]', b).forEach(function (x) { x.onclick = function () { paymentForm(x.dataset.pay); }; });
      $('[data-share]', b).onclick = function () { shareText(w.name + ' – ' + monthLabel(ym), summaryText(w, ym, r)); };
    });
  }
  function summaryTable(r) {
    return '<table class="rep">' +
      '<tr><td>Tam gün / Yarım gün</td><td>' + r.T + ' / ' + r.Y + '</td></tr>' +
      '<tr><td>Gelmedi / İzinli / Raporlu / Tatil</td><td>' + r.X + ' / ' + r.I + ' / ' + r.R + ' / ' + r.H + '</td></tr>' +
      '<tr><td>Ücretli gün</td><td>' + round2(r.paidDays) + '</td></tr>' +
      '<tr><td>Gün ücreti tutarı</td><td>' + money(r.base) + '</td></tr>' +
      '<tr><td>Fazla mesai (' + round2(r.otHours) + ' saat)</td><td>' + money(r.ot) + '</td></tr>' +
      '<tr><td>Prim / Kesinti</td><td>' + money(r.prim) + ' / ' + money(r.kesinti) + '</td></tr>' +
      '<tr><td class="bold">Hakediş</td><td class="bold">' + money(r.earned) + '</td></tr>' +
      '<tr><td>Avans + ödenen</td><td>' + money(r.paid) + '</td></tr>' +
      '<tr><td class="bold">Kalan alacak</td><td class="bold ' + (r.balance > 0.004 ? 'neg' : 'pos') + '">' + money(r.balance) + '</td></tr>' +
      '</table>';
  }
  function summaryText(w, ym, r) {
    return db.settings.company + '\n' + w.name + ' – ' + monthLabel(ym) + ' hakediş özeti\n' +
      'Ücretli gün: ' + round2(r.paidDays) + ' (Tam ' + r.T + ', Yarım ' + r.Y + ')\n' +
      'Fazla mesai: ' + round2(r.otHours) + ' saat = ' + money(r.ot) + '\n' +
      'Hakediş: ' + money(r.earned) + '\nÖdenen/avans: ' + money(r.paid) + '\nKalan: ' + money(r.balance);
  }
  function callPhone(p) { if (window.AndroidApp) window.AndroidApp.call(p); else location.href = 'tel:' + p; }

  // ---------- ATTENDANCE ----------
  // Personel bir şantiyeye kilitli değildir: her gün hangi şantiyede çalıştığı puantajda belirlenir.
  VIEWS.att = function (el) {
    if (isChief() && !mySites().length) {
      el.innerHTML = emptyBox('🏗', 'Size henüz şantiye atanmadı.<br>Yöneticinizden şantiye atamasını isteyin.');
      return;
    }
    var h = seg([['day', 'Günlük'], ['month', 'Aylık çizelge']], state.attMode, 'data-mode');
    el.innerHTML = h + '<div id="attBody"></div>';
    $$('[data-mode]', el).forEach(function (b) { b.onclick = function () { state.attMode = b.dataset.mode; render(); }; });
    if (state.attMode === 'day') attDay($('#attBody')); else attMonth($('#attBody'));
  };
  function canMark(siteId) { return isAdmin() ? !!siteId || !db.sites.length : (isChief() && mySites().indexOf(siteId) >= 0); }
  function hasEntry(e) { return !!(e && (e.s || num(e.m) || e.n)); }
  // Kişinin o gün için önerilen şantiyesi: son 30 gün içinde en son çalıştığı şantiye, yoksa varsayılan şantiyesi
  function guessSite(wid, date) {
    for (var i = 1; i <= 30; i++) {
      var e = getAtt(addDays(date, -i), wid);
      if (hasEntry(e) && e.site) return e.site;
    }
    var w = worker(wid);
    return (w && w.site) || '';
  }
  function daySite(wid, date) { var e = getAtt(date, wid); return hasEntry(e) ? (e.site || '') : guessSite(wid, date); }
  function siteLabel(wid) {
    var e = getAtt(today(), wid);
    if (hasEntry(e)) return 'Bugün: ' + siteName(e.site);
    var s = guessSite(wid, today());
    return s ? 'Son: ' + siteName(s) : 'Şantiye yok';
  }
  function attDay(el) {
    var d = state.attDate, sel = state.attSite;
    var all = db.workers.filter(function (w) { return w.active || hasEntry(getAtt(d, w.id)); }).sort(byName);
    var main = [], others = [];
    all.forEach(function (w) {
      var e = getAtt(d, w.id), s = daySite(w.id, d);
      var inMain = sel ? s === sel : (!isChief() || mySites().indexOf(s) >= 0);
      (inMain ? main : others).push(w);
    });
    var h = '<div class="datebar"><button class="btn ghost" data-d="-1">‹</button><input type="date" id="attDate" value="' + d + '"><button class="btn ghost" data-d="1">›</button></div>' +
      '<div class="muted" style="margin:-6px 0 8px;text-align:center">' + dateLabel(d) + (d === today() ? ' · Bugün' : '') + '</div>' +
      '<select id="attSite" style="margin-bottom:10px">' + siteOptions(sel, isChief() ? 'Tüm şantiyelerim' : 'Tüm şantiyeler') + '</select>';
    if (!all.length) {
      el.innerHTML = h + emptyBox('👷', 'Aktif personel yok.');
    } else {
      var cnt = { T: 0, Y: 0, X: 0, I: 0, R: 0, H: 0, none: 0 };
      main.forEach(function (w) { var e = getAtt(d, w.id); if (e && e.s) cnt[e.s]++; else cnt.none++; });
      h += '<div class="card" style="padding:10px 14px"><span class="small">' + (sel ? '<b>' + esc(siteName(sel)) + ':</b> ' : '') + '✓ ' + cnt.T + ' tam · ½ ' + cnt.Y + ' · ✗ ' + cnt.X + ' · İzin/Rapor ' + (cnt.I + cnt.R) + ' · Boş ' + cnt.none + '</span></div>';
      if (main.length) h += '<div class="btn-row no-print" style="margin:0 0 12px"><button class="btn sm" data-all="T">Hepsi Tam</button><button class="btn sm ghost" data-all="H">Hepsi Tatil</button><button class="btn sm ghost" data-all="">Temizle</button><button class="btn sm ghost" data-copy>Dünü kopyala</button></div>';
      else h += '<p class="muted small">Bu şantiyede bugün kayıtlı personel yok. Aşağıdaki listeden çalışanları işaretleyerek bu şantiyeye ekleyin.</p>';
      main.forEach(function (w) { h += attCard(w, d, sel, false); });
      if (others.length) {
        h += '<div class="section-h"><b>' + (sel ? 'Diğer personel' : 'Diğer şantiyelerdeki personel') + ' (' + others.length + ')</b><span class="muted small">' +
          (sel ? 'İşaretlediğiniz kişi bugün <b>' + esc(siteName(sel)) + '</b> şantiyesinde çalışmış sayılır.' : 'Şantiyesini seçip işaretleyin.') + '</span></div>';
        others.forEach(function (w) { h += attCard(w, d, sel, true); });
      }
      el.innerHTML = h;
    }
    $('#attDate').onchange = function () { if (this.value) { state.attDate = this.value; render(); } };
    $$('[data-d]', el).forEach(function (b) { b.onclick = function () { state.attDate = addDays(state.attDate, +b.dataset.d); render(); }; });
    $('#attSite').onchange = function () { state.attSite = this.value; render(); };
    function cardSite(card) {
      if (sel) return sel;
      var s = $('[data-site]', card);
      return s ? s.value : daySite(card.dataset.w, d);
    }
    function guard(siteId) {
      if (!siteId && db.sites.length) { toast('Önce şantiye seçin'); return false; }
      if (!canMark(siteId)) { toast('Bu şantiye için yetkiniz yok'); return false; }
      return true;
    }
    $$('[data-w]', el).forEach(function (card) {
      var wid = card.dataset.w;
      $$('[data-s]', card).forEach(function (b) {
        b.onclick = function () {
          var site = cardSite(card), cur = getAtt(d, wid);
          if (!guard(site)) return;
          if (cur && hasEntry(cur) && cur.site && cur.site !== site && !canMark(cur.site)) { toast('Bu kişi bugün başka şantiyede kayıtlı: ' + siteName(cur.site)); return; }
          var s = (cur && cur.s === b.dataset.s && cur.site === site) ? '' : b.dataset.s;
          setAtt(d, wid, { s: s, site: site });
          renderKeepScroll();
        };
      });
      var ss = $('[data-site]', card);
      if (ss) ss.onchange = function () {
        var cur = getAtt(d, wid);
        if (hasEntry(cur)) {
          if (!guard(this.value) || (cur.site && !canMark(cur.site))) { this.value = cur.site || ''; return; }
          setAtt(d, wid, { site: this.value }); toast(worker(wid).name + ' → ' + siteName(this.value));
          renderKeepScroll();
        }
      };
      $('[data-ot]', card).onchange = function () { var site = cardSite(card); if (guard(site)) setAtt(d, wid, { m: num(this.value), site: site }); };
      $('[data-note]', card).onchange = function () { var site = cardSite(card); if (guard(site)) setAtt(d, wid, { n: this.value.trim(), site: site }); };
    });
    $$('[data-all]', el).forEach(function (b) {
      b.onclick = function () {
        var n = 0;
        main.forEach(function (w) {
          var card = $('[data-w="' + w.id + '"]', el), site = card ? cardSite(card) : daySite(w.id, d);
          if (canMark(site)) { setAtt(d, w.id, { s: b.dataset.all, site: site }); n++; }
        });
        renderKeepScroll(); toast(b.dataset.all ? n + ' kişi işaretlendi' : 'Temizlendi');
      };
    });
    var cp = $('[data-copy]', el);
    if (cp) cp.onclick = function () {
      var prev = addDays(d, -1), n = 0;
      all.forEach(function (w) {
        var e = getAtt(prev, w.id);
        if (!e || !e.s || (sel && e.site !== sel) || !canMark(e.site)) return;
        var cur = getAtt(d, w.id);
        if (hasEntry(cur) && cur.site !== e.site && !canMark(cur.site)) return;
        setAtt(d, w.id, { s: e.s, site: e.site }); n++;
      });
      renderKeepScroll(); toast(n ? n + ' kayıt kopyalandı' : 'Önceki günde kayıt yok');
    };
  }
  function attCard(w, d, sel, other) {
    var e = getAtt(d, w.id) || {}, has = hasEntry(e), s = daySite(w.id, d);
    var siteLine;
    if (sel) siteLine = other ? (has ? '<span class="chip amber">Bugün: ' + esc(siteName(e.site)) + '</span>' : (s ? 'Son: ' + esc(siteName(s)) : '')) : '';
    else siteLine = '';
    var siteSel = sel ? '' : '<select class="site-sel" data-site>' + (s ? '' : '<option value="">— Şantiye seçin —</option>') + siteOptions(s, '', true) +
      (isChief() && s && mySites().indexOf(s) < 0 ? '<option value="' + s + '" selected disabled>' + esc(siteName(s)) + '</option>' : '') + '</select>';
    return '<div class="card' + (other ? ' other' : '') + '" data-w="' + w.id + '"><div class="row"><div class="avatar">' + esc(initials(w.name)) + '</div><div class="grow"><div class="bold ellipsis">' + esc(w.name) + '</div><div class="muted small ellipsis">' + esc(w.role || '') + (siteLine ? ' · ' + siteLine : '') + '</div></div></div>' +
      siteSel +
      '<div class="st-group">' + Object.keys(STATUS).map(function (k) { return '<button class="st ' + k + (e.s === k && (!sel || e.site === sel) ? ' on' : '') + '" data-s="' + k + '">' + STATUS[k].label + '</button>'; }).join('') + '</div>' +
      '<div class="ot"><span class="muted small">Mesai</span><input type="number" inputmode="decimal" min="0" step="0.5" data-ot value="' + (num(e.m) && (!sel || e.site === sel) ? e.m : '') + '" placeholder="saat"><input class="note" data-note value="' + esc((!sel || e.site === sel) ? e.n || '' : '') + '" placeholder="Not"></div></div>';
  }
  function attMonth(el) {
    var ym = state.attMonth, n = daysInMonth(ym), sel = state.attSite;
    var ws = db.workers.filter(function (w) {
      if (w.active) return true;
      for (var d = 1; d <= n; d++) { var e = getAtt(ym + '-' + pad(d), w.id); if (hasEntry(e) && (!sel || e.site === sel)) return true; }
      return false;
    }).sort(function (a, b) {
      // seçili şantiyede bu ay çalışanlar üstte
      if (sel) { var ra = workerMonth(a, ym, sel).paidDays + workerMonth(a, ym, sel).X, rb = workerMonth(b, ym, sel).paidDays + workerMonth(b, ym, sel).X; if (!!ra !== !!rb) return rb ? 1 : -1; }
      return byName(a, b);
    });
    var h = '<div class="datebar"><button class="btn ghost" data-m="-1">‹</button><input type="month" id="attMonth" value="' + ym + '"><button class="btn ghost" data-m="1">›</button></div>' +
      '<select id="attSite" style="margin-bottom:10px">' + siteOptions(sel, isChief() ? 'Tüm şantiyelerim' : 'Tüm şantiyeler') + '</select>' +
      '<div class="legend">' + Object.keys(STATUS).map(function (k) { return '<span style="--c:' + STATUS[k].color + '">' + STATUS[k].short + ' ' + STATUS[k].label + '</span>'; }).join('') + '<span style="--c:#cbd5e1">· Başka şantiyede</span></div>' +
      '<p class="muted small" style="margin-top:-4px">' + (sel ? 'Dokunduğunuz gün, kişi <b>' + esc(siteName(sel)) + '</b> şantiyesinde çalışmış sayılır.' : 'Hücreye dokunarak durumu değiştirin (kişinin o günkü/son şantiyesine yazılır).') + ' Uzun basarak şantiye, mesai ve not girin.</p>';
    if (!ws.length) { el.innerHTML = h + emptyBox('📅', 'Gösterilecek personel yok.'); }
    else {
      h += '<div class="grid-wrap"><table class="grid"><thead><tr><th class="name">Personel</th>';
      for (var d = 1; d <= n; d++) { var wd = parseYmd(ym + '-' + pad(d)).getDay(); h += '<th class="' + (wd === 0 || wd === 6 ? 'we' : '') + '">' + d + '<br><span style="font-weight:400;font-size:9px">' + WD[wd].slice(0, 2) + '</span></th>'; }
      h += '<th>Gün</th><th>Msi</th></tr></thead><tbody>';
      ws.forEach(function (w) {
        var r = workerMonth(w, ym, sel);
        h += '<tr><td class="name">' + esc(w.name) + '</td>';
        for (var d = 1; d <= n; d++) {
          var e = getAtt(ym + '-' + pad(d), w.id);
          var other = hasEntry(e) && ((sel && e.site !== sel) || (!sel && isChief() && mySites().indexOf(e.site) < 0));
          var s = e && e.s && !other ? e.s : '';
          h += '<td class="' + (s ? 'c ' + s : '') + (other ? ' oth' : '') + '" data-w="' + w.id + '" data-day="' + d + '">' + (s ? STATUS[s].short : (other ? '·' : '')) + (e && num(e.m) && !other ? '<sup>+</sup>' : '') + '</td>';
        }
        h += '<td class="sum">' + round2(r.paidDays) + '</td><td class="sum">' + round2(r.otHours) + '</td></tr>';
      });
      h += '</tbody></table></div>';
      el.innerHTML = h;
    }
    $('#attMonth').onchange = function () { if (this.value) { state.attMonth = this.value; render(); } };
    $$('[data-m]', el).forEach(function (b) { b.onclick = function () { state.attMonth = addMonths(state.attMonth, +b.dataset.m); render(); }; });
    $('#attSite').onchange = function () { state.attSite = this.value; render(); };
    $$('td[data-w]', el).forEach(function (td) {
      var timer, longPressed = false;
      var date = ym + '-' + pad(+td.dataset.day), wid = td.dataset.w;
      td.addEventListener('touchstart', function () { longPressed = false; timer = setTimeout(function () { longPressed = true; cellEdit(date, wid); }, 550); }, { passive: true });
      td.addEventListener('touchend', function () { clearTimeout(timer); });
      td.addEventListener('touchmove', function () { clearTimeout(timer); }, { passive: true });
      td.addEventListener('contextmenu', function (ev) { ev.preventDefault(); if (!longPressed) cellEdit(date, wid); });
      td.addEventListener('click', function () {
        if (longPressed) { longPressed = false; return; }
        var e = getAtt(date, wid);
        if (hasEntry(e) && sel && e.site !== sel) {
          if (!canMark(e.site)) { toast('Bu gün ' + siteName(e.site) + ' şantiyesinde kayıtlı'); return; }
          confirmBox(worker(wid).name + ' ' + shortDate(date) + ' tarihinde ' + siteName(e.site) + ' şantiyesinde kayıtlı. ' + siteName(sel) + ' şantiyesine taşınsın mı?', function () {
            setAtt(date, wid, { site: sel }); renderKeepScroll();
          }, 'Taşı');
          return;
        }
        var target = sel || (hasEntry(e) ? e.site : guessSite(wid, date));
        if (!target && db.sites.length) { cellEdit(date, wid); return; }
        if (!canMark(target)) { toast('Bu şantiye için yetkiniz yok'); return; }
        var cur = e && e.s ? e.s : '';
        var next = CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];
        setAtt(date, wid, { s: next, site: target });
        renderKeepScroll();
      });
    });
    var wrap = $('.grid-wrap');
    if (wrap && ym === thisMonth() && !wrap.dataset.init) { wrap.scrollLeft = Math.max(0, (new Date().getDate() - 6) * 27); wrap.dataset.init = 1; }
  }
  function cellEdit(date, wid) {
    var w = worker(wid), e = getAtt(date, wid) || {};
    var site0 = hasEntry(e) ? e.site : (state.attSite || guessSite(wid, date));
    if (hasEntry(e) && e.site && !canMark(e.site)) { toast('Bu gün ' + siteName(e.site) + ' şantiyesinde kayıtlı'); return; }
    openSheet(w.name + ' · ' + shortDate(date),
      '<label class="f"><span>Çalıştığı şantiye</span><select name="site">' + (site0 ? '' : '<option value="">— Şantiye seçin —</option>') + siteOptions(site0, '', true) + '</select></label>' +
      '<div class="st-group" style="margin-bottom:12px">' + Object.keys(STATUS).map(function (k) { return '<button class="st ' + k + (e.s === k ? ' on' : '') + '" data-s="' + k + '">' + STATUS[k].label + '</button>'; }).join('') + '</div>' +
      '<div class="two"><label class="f"><span>Fazla mesai (saat)</span><input type="number" inputmode="decimal" name="m" value="' + (num(e.m) || '') + '"></label>' +
      '<label class="f"><span>Not</span><input name="n" value="' + esc(e.n || '') + '"></label></div>' +
      '<div class="btn-row"><button class="btn ghost" data-clear>Temizle</button><button class="btn" data-save>Kaydet</button></div>',
      function (b) {
        var selS = e.s || '';
        $$('[data-s]', b).forEach(function (x) {
          x.onclick = function () { selS = selS === x.dataset.s ? '' : x.dataset.s; $$('[data-s]', b).forEach(function (y) { y.classList.toggle('on', y.dataset.s === selS); }); };
        });
        $('[data-save]', b).onclick = function () {
          var v = formVals(b);
          if (!v.site && db.sites.length) { toast('Şantiye seçin'); return; }
          if (!canMark(v.site)) { toast('Bu şantiye için yetkiniz yok'); return; }
          setAtt(date, wid, { s: selS, m: num(v.m), n: v.n.trim(), site: v.site }); closeSheet(); renderKeepScroll();
        };
        $('[data-clear]', b).onclick = function () { setAtt(date, wid, { s: '', m: 0, n: '' }); closeSheet(); renderKeepScroll(); };
      });
  }

  // ---------- MONEY ----------
  VIEWS.money = function (el) {
    var ym = state.moneyMonth;
    if (isChief()) state.moneyMode = 'exp';
    var h = (isAdmin() ? seg([['exp', 'Giderler'], ['pay', 'Avans & Ödemeler']], state.moneyMode, 'data-mode') : '') +
      '<div class="datebar"><button class="btn ghost" data-m="-1">‹</button><input type="month" id="mMonth" value="' + ym + '"><button class="btn ghost" data-m="1">›</button></div>' +
      '<select id="mSite" style="margin-bottom:10px">' + siteOptions(state.moneySite, isChief() ? 'Tüm şantiyelerim' : 'Tüm şantiyeler') + '</select>';
    var total = 0, rows = '';
    if (state.moneyMode === 'exp') {
      if (isAdmin() || mySites().length) fab(function () { expenseForm(); });
      var xs = db.expenses.filter(function (x) { return x.date.slice(0, 7) === ym && (!state.moneySite || x.site === state.moneySite); })
        .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created || 0) - (a.created || 0); });
      var byCat = {};
      xs.forEach(function (x) {
        total += num(x.amount); byCat[x.cat] = (byCat[x.cat] || 0) + num(x.amount);
        var who = x.byName && isAdmin() ? ' · ' + esc(x.byName) : '';
        rows += '<div class="list-item" data-x="' + x.id + '"><div class="avatar" style="background:var(--warnbg);color:var(--warn)">' + esc((x.cat || '?')[0]) + '</div><div class="grow"><div class="ellipsis">' + esc(x.cat) + (x.desc ? ' – ' + esc(x.desc) : '') + '</div><div class="muted small ellipsis">' + shortDate(x.date) + ' · ' + esc(siteName(x.site)) + (x.payMethod ? ' · ' + esc(x.payMethod) : '') + who + '</div></div><div class="bold">' + money(num(x.amount)) + '</div></div>';
      });
      h += '<div class="stat blue" style="margin-bottom:12px"><div class="l">' + monthLabel(ym) + ' toplam gider</div><div class="v">' + money(total) + '</div></div>';
      var cats = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; });
      if (cats.length) h += '<div class="card"><h3>Kategoriler</h3>' + cats.map(function (c) {
        var pct = total ? byCat[c] / total * 100 : 0;
        return '<div style="margin-bottom:8px"><div class="row between small"><span>' + esc(c) + '</span><span class="bold">' + money(byCat[c]) + '</span></div><div style="height:6px;background:var(--line);border-radius:3px"><div style="height:6px;border-radius:3px;background:var(--accent);width:' + pct.toFixed(1) + '%"></div></div></div>';
      }).join('') + '</div>';
      h += '<div class="card">' + (rows || '<p class="muted">Bu ay gider kaydı yok.</p>') + '</div>';
    } else {
      fab(function () { paymentForm(); });
      var ps = db.payments.filter(function (p) {
        if (p.date.slice(0, 7) !== ym) return false;
        if (!state.moneySite) return true;
        var w = worker(p.worker); return p.site ? p.site === state.moneySite : (w && w.site === state.moneySite);
      }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created || 0) - (a.created || 0); });
      var sums = { avans: 0, odeme: 0, prim: 0, kesinti: 0 };
      ps.forEach(function (p) {
        sums[p.type] += num(p.amount);
        var w = worker(p.worker);
        rows += '<div class="list-item" data-p="' + p.id + '"><div class="avatar">' + esc(initials(w ? w.name : '?')) + '</div><div class="grow"><div class="ellipsis">' + esc(w ? w.name : 'Silinmiş personel') + '</div><div class="muted small ellipsis">' + shortDate(p.date) + ' · ' + PAY_TYPES[p.type] + (p.note ? ' · ' + esc(p.note) : '') + '</div></div><div class="bold ' + (p.type === 'kesinti' ? 'neg' : '') + '">' + money(num(p.amount)) + '</div></div>';
      });
      h += '<div class="stats"><div class="stat"><div class="l">Avans</div><div class="v" style="font-size:17px">' + money(sums.avans) + '</div></div>' +
        '<div class="stat"><div class="l">Maaş ödemesi</div><div class="v" style="font-size:17px">' + money(sums.odeme) + '</div></div>' +
        '<div class="stat"><div class="l">Prim</div><div class="v" style="font-size:17px">' + money(sums.prim) + '</div></div>' +
        '<div class="stat"><div class="l">Kesinti</div><div class="v" style="font-size:17px">' + money(sums.kesinti) + '</div></div></div>';
      h += '<div class="card">' + (rows || '<p class="muted">Bu ay ödeme kaydı yok.</p>') + '</div>';
    }
    el.innerHTML = h;
    $$('[data-mode]', el).forEach(function (b) { b.onclick = function () { state.moneyMode = b.dataset.mode; render(); }; });
    $('#mMonth').onchange = function () { if (this.value) { state.moneyMonth = this.value; render(); } };
    $$('[data-m]', el).forEach(function (b) { b.onclick = function () { state.moneyMonth = addMonths(state.moneyMonth, +b.dataset.m); render(); }; });
    $('#mSite').onchange = function () { state.moneySite = this.value; render(); };
    $$('[data-x]', el).forEach(function (b) { b.onclick = function () { expenseForm(b.dataset.x); }; });
    $$('[data-p]', el).forEach(function (b) { b.onclick = function () { paymentForm(b.dataset.p); }; });
  };
  function expenseForm(id) {
    var x = id ? db.expenses.filter(function (e) { return e.id === id; })[0] : { date: today(), site: state.moneySite || state.attSite || (visibleSites()[0] && visibleSites()[0].id) || '', cat: 'Malzeme', amount: '', desc: '', payMethod: 'Nakit', supplier: '' };
    if (!visibleSites().length) { toast(isAdmin() ? 'Önce bir şantiye ekleyin' : 'Size şantiye atanmamış'); if (isAdmin()) siteForm(); return; }
    var editable = !id || isAdmin() || x.by === S.user.uid;
    openSheet(id ? (editable ? 'Gideri düzenle' : 'Gider') : 'Yeni gider',
      '<div class="two"><label class="f"><span>Tarih</span><input type="date" name="date" value="' + esc(x.date) + '"></label>' +
      '<label class="f"><span>Tutar (' + esc(db.settings.currency) + ') *</span><input type="number" inputmode="decimal" name="amount" value="' + esc(x.amount) + '"></label></div>' +
      '<label class="f"><span>Şantiye *</span><select name="site">' + siteOptions(x.site, '', true) + '</select></label>' +
      '<div class="two"><label class="f"><span>Kategori</span><select name="cat">' + EXP_CATS.map(function (c) { return '<option' + (c === x.cat ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Ödeme şekli</span><select name="payMethod">' + ['Nakit', 'Kart', 'Havale/EFT', 'Çek', 'Veresiye'].map(function (c) { return '<option' + (c === x.payMethod ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="f"><span>Firma / tedarikçi</span><input name="supplier" value="' + esc(x.supplier) + '"></label>' +
      '<label class="f"><span>Açıklama</span><input name="desc" value="' + esc(x.desc) + '" placeholder="Örn. 20 torba çimento"></label>' +
      (x.byName ? '<p class="muted small">Ekleyen: ' + esc(x.byName) + '</p>' : '') +
      (editable ? '<div class="btn-row">' + (id ? '<button class="btn danger" data-del>Sil</button>' : '') + '<button class="btn" data-save>Kaydet</button></div>' : '<p class="muted small">Bu gideri sadece ekleyen kişi veya yönetici değiştirebilir.</p>'),
      function (b) {
        if (!editable) { $$('input,select', b).forEach(function (i) { i.disabled = true; }); return; }
        $('[data-save]', b).onclick = function () {
          var v = formVals(b);
          if (!(num(v.amount) > 0)) { toast('Tutar girin'); return; }
          if (!v.site) { toast('Şantiye seçin'); return; }
          v.amount = num(v.amount);
          if (id) { v = Object.assign({}, x, v); }
          else { v.created = Date.now(); v.by = S.user.uid; v.byName = S.me.name; }
          if (id) v.id = id;
          saveDoc('expenses', v); closeSheet(); toast('Gider kaydedildi');
        };
        if (id) $('[data-del]', b).onclick = function () { confirmBox('Bu gider silinsin mi?', function () { delDoc('expenses', id); }); };
      });
  }
  function paymentForm(id, presetWorker) {
    var p = id ? db.payments.filter(function (e) { return e.id === id; })[0] : { date: today(), worker: presetWorker || '', type: 'avans', amount: '', note: '', method: 'Nakit' };
    if (!db.workers.length) { toast('Önce personel ekleyin'); workerForm(); return; }
    openSheet(id ? 'Ödemeyi düzenle' : 'Avans / ödeme',
      '<label class="f"><span>Personel *</span><select name="worker">' + workerOptions(p.worker, !id) + '</select></label>' +
      '<div class="two"><label class="f"><span>Tür</span><select name="type">' + Object.keys(PAY_TYPES).map(function (k) { return '<option value="' + k + '"' + (k === p.type ? ' selected' : '') + '>' + PAY_TYPES[k] + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Tarih</span><input type="date" name="date" value="' + esc(p.date) + '"></label></div>' +
      '<div class="two"><label class="f"><span>Tutar (' + esc(db.settings.currency) + ') *</span><input type="number" inputmode="decimal" name="amount" value="' + esc(p.amount) + '"></label>' +
      '<label class="f"><span>Ödeme şekli</span><select name="method">' + ['Nakit', 'Havale/EFT', 'Kart'].map(function (c) { return '<option' + (c === p.method ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="f"><span>Not</span><input name="note" value="' + esc(p.note) + '"></label>' +
      '<p class="muted small" id="balHint"></p>' +
      '<div class="btn-row">' + (id ? '<button class="btn danger" data-del>Sil</button>' : '') + '<button class="btn" data-save>Kaydet</button></div>',
      function (b) {
        function hint() {
          var w = worker($('[name=worker]', b).value), dt = $('[name=date]', b).value;
          $('#balHint').textContent = w && dt ? monthLabel(dt.slice(0, 7)) + ' kalan alacak: ' + money(workerMonth(w, dt.slice(0, 7)).balance) : '';
        }
        $('[name=worker]', b).onchange = hint; $('[name=date]', b).onchange = hint; hint();
        $('[data-save]', b).onclick = function () {
          var v = formVals(b);
          if (!v.worker) { toast('Personel seçin'); return; }
          if (!(num(v.amount) > 0)) { toast('Tutar girin'); return; }
          v.amount = num(v.amount);
          var w = worker(v.worker); v.site = w ? w.site || '' : '';
          if (id) { v = Object.assign({}, p, v); v.id = id; } else { v.created = Date.now(); }
          saveDoc('payments', v); closeSheet(); toast('Kaydedildi');
        };
        if (id) $('[data-del]', b).onclick = function () { confirmBox('Bu ödeme kaydı silinsin mi?', function () { delDoc('payments', id); }); };
      });
  }

  // ---------- PDF (web / iPhone): jsPDF ile gerçek PDF dosyası ----------
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = src; s.onload = res;
      s.onerror = function () { s.remove(); rej(new Error('yüklenemedi: ' + src)); };
      document.head.appendChild(s);
    });
  }
  function pdfLibs() {
    var p = window.jspdf ? Promise.resolve() : loadScript('pdf/jspdf.umd.min.js');
    return p.then(function () { return window.AKP_PDF_FONTS ? null : loadScript('pdf/fonts.js'); });
  }
  // o = { title, sub, cols: [[başlık, genişlik mm, 'l'|'r']], body: [[...]], foot: [...], summary: [[etiket, değer]], sign: bool }
  function buildPdf(o) {
    var doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' }), F = window.AKP_PDF_FONTS;
    doc.addFileToVFS('ws-r.ttf', F.r); doc.addFont('ws-r.ttf', 'WS', 'normal');
    doc.addFileToVFS('ws-b.ttf', F.b); doc.addFont('ws-b.ttf', 'WS', 'bold');
    var M = 14, W = 210 - 2 * M, PH = 297, y = M, RH = 7;
    function font(b, size, rgb) { doc.setFont('WS', b ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor.apply(doc, rgb || [15, 23, 42]); }
    function fit(t, w) {
      t = String(t == null ? '' : t);
      if (doc.getTextWidth(t) <= w) return t;
      while (t.length > 1 && doc.getTextWidth(t + '…') > w) t = t.slice(0, -1);
      return t + '…';
    }
    function row(cells, opt) {
      opt = opt || {};
      if (opt.fill) { doc.setFillColor.apply(doc, opt.fill); doc.rect(M, y, W, RH, 'F'); }
      font(opt.bold, opt.size || 8.5, opt.color);
      var x = M;
      o.cols.forEach(function (c, i) {
        var cell = cells[i], col = null;
        if (cell && typeof cell === 'object') { col = cell.c; cell = cell.t; }
        if (col) font(true, opt.size || 8.5, col);
        var t = fit(cell, c[1] - 3);
        if (c[2] === 'r') doc.text(t, x + c[1] - 1.5, y + RH - 2.3, { align: 'right' });
        else doc.text(t, x + 1.5, y + RH - 2.3);
        if (col) font(opt.bold, opt.size || 8.5, opt.color);
        x += c[1];
      });
      y += RH;
    }
    // Grup başlığı satırı (ör. "Usta (3 kişi)" ya da şantiye adı): tam genişlik, sağda ara toplam
    function groupRow(g) {
      doc.setFillColor(254, 243, 199); doc.rect(M, y, W, RH, 'F');
      font(true, 9, [120, 53, 15]);
      doc.text(fit(g.g, W * 0.65), M + 1.5, y + RH - 2.3);
      if (g.r) doc.text(fit(g.r, W * 0.33), M + W - 1.5, y + RH - 2.3, { align: 'right' });
      y += RH;
    }
    function head() { row(o.cols.map(function (c) { return c[0]; }), { fill: [30, 58, 138], bold: true, color: [255, 255, 255] }); }
    // Başlık
    font(true, 16); doc.text(fit(db.settings.company || 'AK Puantaj', W - 45), M, y + 5);
    var now = new Date();
    font(false, 8.5, [100, 116, 139]); doc.text('Oluşturma: ' + shortDate(today()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()), M + W, y + 5, { align: 'right' });
    y += 12; font(true, 12.5); doc.text(o.title, M, y);
    y += 6; font(false, 10, [71, 85, 105]); doc.text(o.sub, M, y);
    y += 4; doc.setDrawColor(30, 58, 138); doc.setLineWidth(0.6); doc.line(M, y, M + W, y); y += 5;
    if (o.summary && o.summary.length) {
      var bw = W / o.summary.length;
      o.summary.forEach(function (s, i) {
        var x = M + i * bw;
        doc.setFillColor(i === 0 ? 30 : 241, i === 0 ? 58 : 245, i === 0 ? 138 : 249); doc.roundedRect(x, y, bw - 3, 15, 2, 2, 'F');
        font(false, 8.5, i === 0 ? [219, 234, 254] : [100, 116, 139]); doc.text(s[0], x + 3, y + 5.5);
        font(true, 12, i === 0 ? [255, 255, 255] : [15, 23, 42]); doc.text(fit(s[1], bw - 8), x + 3, y + 12);
      });
      y += 21;
    }
    head();
    var zebra = 0;
    o.body.forEach(function (r) {
      if (y + RH * (r.g ? 2 : 1) > PH - 18) { doc.addPage(); y = M; head(); }
      if (r.g) { groupRow(r); zebra = 0; return; }
      if (r.n) { font(false, 7.5, [71, 85, 105]); doc.text(fit(r.n, W - 8), M + 5, y + 3.6); y += 5; return; }
      row(r, { fill: zebra++ % 2 ? [241, 245, 249] : null });
    });
    if (o.foot) {
      if (y + RH > PH - 18) { doc.addPage(); y = M; head(); }
      doc.setDrawColor(30, 58, 138); doc.setLineWidth(0.4); doc.line(M, y, M + W, y);
      row(o.foot, { bold: true, fill: [219, 234, 254] });
    }
    if (o.note) { y += 4; font(false, 8, [100, 116, 139]); doc.splitTextToSize(o.note, W).forEach(function (l) { if (y > PH - 18) { doc.addPage(); y = M; } y += 4; doc.text(l, M, y); }); }
    if (o.sign) {
      if (y + 30 > PH - 18) { doc.addPage(); y = M; }
      y += 18; font(false, 9, [71, 85, 105]); doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.3);
      [['Hazırlayan', M], ['Onaylayan', M + W / 2 + 5]].forEach(function (s) {
        doc.line(s[1], y, s[1] + W / 2 - 5, y); doc.text(s[0] + ' (ad, imza)', s[1], y + 5);
      });
    }
    var n = doc.getNumberOfPages();
    for (var p = 1; p <= n; p++) {
      doc.setPage(p); font(false, 7.5, [148, 163, 184]);
      doc.text('AK Puantaj', M, PH - 8); doc.text('Sayfa ' + p + ' / ' + n, M + W, PH - 8, { align: 'right' });
    }
    return doc.output('blob');
  }
  function makePdf(o, fname) {
    if (!o.body.length) { toast('Bu ay için kayıt yok'); return; }
    toast('PDF hazırlanıyor…');
    pdfLibs().then(function () { pdfReady(buildPdf(o), fname + '.pdf'); })
      .catch(function (e) { console.error(e); toast('PDF oluşturulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.'); });
  }
  function pdfReady(blob, fname) {
    var url = URL.createObjectURL(blob), file = null;
    try { file = new File([blob], fname, { type: 'application/pdf' }); } catch (e) {}
    var canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
    openSheet('PDF hazır', '<div class="list-item"><div class="avatar">📄</div><div class="grow"><div class="bold ellipsis">' + esc(fname) + '</div><div class="muted small">' + Math.max(1, Math.round(blob.size / 1024)) + ' KB</div></div></div>' +
      (canShare ? '<button class="btn block" data-sh style="margin-top:10px">Paylaş / Dosyalara kaydet</button>' : '') +
      '<a class="btn block' + (canShare ? ' ghost' : '') + '" style="margin-top:8px;display:block;text-align:center;text-decoration:none" href="' + url + '" target="_blank" rel="noopener" download="' + esc(fname) + '">Önizle</a>' +
      '<p class="muted small">WhatsApp\'a göndermek ya da Dosyalar\'a kaydetmek için "Paylaş"ı kullanın. Önizleme ekranından paylaşırsanız yanına bağlantı yazısı da eklenebilir.</p>', function (b) {
      var sh = $('[data-sh]', b);
      if (sh) sh.onclick = function () {
        navigator.share({ files: [file] }) // sadece dosya: başlık/bağlantı eklenirse WhatsApp'a "blob:" yazısı da gidiyor.catch(function (e) { if (!e || e.name !== 'AbortError') toast('Paylaşılamadı, tekrar deneyin'); });
      };
    });
  }

  // ---------- REPORTS ----------
  var PF_PDF = { paid: [22, 128, 61], part: [180, 83, 9], unpaid: [200, 30, 40] };
  VIEWS.reports = function (el) {
    var ym = state.repMonth, sid = state.repSite;
    setActions('<button class="top-btn" data-a="print">PDF</button><button class="top-btn ghost" data-a="csv">Excel</button><button class="icon-btn" data-a="share" aria-label="Paylaş">' + svgI('<path d="M12 3v12"/><path d="M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/>') + '</button>');
    var h = seg([['workers', 'Personel hakediş'], ['sites', 'Şantiye maliyet']], state.repMode, 'data-mode') +
      '<div class="no-print"><div class="datebar"><button class="btn ghost" data-m="-1">‹</button><input type="month" id="rMonth" value="' + ym + '"><button class="btn ghost" data-m="1">›</button></div>' +
      '<select id="rSite" style="margin-bottom:10px">' + siteOptions(sid, 'Tüm şantiyeler') + '</select>' +
      (state.repMode === 'workers' ? seg([['all', 'Tümü'], ['unpaid', 'Ödenmedi'], ['paid', 'Ödendi']], state.repPay || 'all', 'data-pf') : '') + '</div>' +
      '<div class="print-head"><h2 style="margin:0">' + esc(db.settings.company) + '</h2><div>' + (state.repMode === 'workers' ? 'Personel hakediş raporu' : 'Şantiye maliyet raporu') + ' · ' + monthLabel(ym) + (sid ? ' · ' + esc(siteName(sid)) : '') + '</div></div>';
    var report = state.repMode === 'workers' ? workerReport(ym, sid, state.repPay || 'all') : siteReport(ym, sid);
    el.innerHTML = h + report.html;
    $$('[data-mode]', el).forEach(function (b) { b.onclick = function () { state.repMode = b.dataset.mode; render(); }; });
    $$('[data-pf]', el).forEach(function (b) { b.onclick = function () { state.repPay = b.dataset.pf; render(); }; });
    $('#rMonth').onchange = function () { if (this.value) { state.repMonth = this.value; render(); } };
    $$('[data-m]', el).forEach(function (b) { b.onclick = function () { state.repMonth = addMonths(state.repMonth, +b.dataset.m); render(); }; });
    $('#rSite').onchange = function () { state.repSite = this.value; render(); };
    $$('[data-wid]', el).forEach(function (b) { b.onclick = function () { workerDetail(b.dataset.wid, ym); }; });
    $$('[data-pay]', el).forEach(function (b) { b.onclick = function (ev) { ev.stopPropagation(); settleForm(b.dataset.pay, ym, b.dataset.ps || ''); }; });
    $$('[data-paid]', el).forEach(function (b) { b.onclick = function (ev) { ev.stopPropagation(); paidSheet(b.dataset.paid, ym, b.dataset.ps || ''); }; });
    var all = $('[data-payall]', el); if (all) all.onclick = function () { settleAll(report.unpaid, ym, sid); };
    var fname = (state.repMode === 'workers' ? 'hakedis_' : 'maliyet_') + ym + (sid ? '_' + siteName(sid).replace(/[^\wğüşöçıİĞÜŞÖÇ]+/g, '_') : '');
    $$('[data-a]', $('#topActions')).forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.a === 'print') {
          if (window.AndroidApp) printPage(fname);
          else makePdf(Object.assign({ sub: monthLabel(ym) + (sid ? ' · ' + siteName(sid) : ' · Tüm şantiyeler') }, report.pdf), fname);
        }
        else if (b.dataset.a === 'csv') saveFile(fname + '.csv', 'text/csv', csv(report.rows));
        else shareText(fname, report.text);
      };
    });
  };
  function wageLabel(w) { return w.payType === 'monthly' ? 'Aylık ' + money(num(w.wage)) : 'Yevmiye ' + money(num(w.wage)); }
  function statusChip(w, r, siteId) {
    var sa = ' data-ps="' + (siteId || '') + '"';
    var st = payStatus(r);
    if (st.k === 'none') return '';
    if (st.k === 'paid') return '<button class="chip green chip-btn"' + sa + ' data-paid="' + w.id + '">✓ Ödendi</button>';
    return '<span class="chip ' + st.cls + '">' + st.label + '</span>' + (isAdmin() ? '<button class="btn sm pay-btn no-print"' + sa + ' data-pay="' + w.id + '">Öde</button>' : '');
  }
  // Bir personelin satırı: ad, sınıf/yevmiye, gün, tutar, ödeme durumu
  function workerRow(w, r, amount, siteId, sl) {
    return '<div class="wrow" data-wid="' + w.id + '"><div class="grow" style="min-width:0"><div class="bold ellipsis">' + esc(w.name) + '</div>' +
      '<div class="muted small">' + wageLabel(w) + ' · ' + fmtN(r.paidDays) + ' gün' + (r.otHours ? ' + ' + fmtN(r.otHours) + ' sa' : '') + '</div>' +
      (sl ? '<div class="site-line small">🏗 ' + esc(sl) + '</div>' : '') +
      (r.paid > 0.004 && r.balance > 0.004 ? '<div class="muted small">Ödenen ' + money(r.paid) + ' · <span class="neg">Kalan ' + money(r.balance) + '</span></div>' : '') +
      '</div><div class="wr-r"><div class="bold">' + money(amount) + '</div><div class="wr-st">' + statusChip(w, r, siteId) + '</div></div></div>';
  }
  function groupByRole(list) { // list: [{w, r}] → [{role, items}]
    var g = {}, order = [];
    list.forEach(function (x) { var k = roleOf(x.w); if (!g[k]) { g[k] = []; order.push(k); } g[k].push(x); });
    order.sort(function (a, b) { return roleRank(a) - roleRank(b) || a.localeCompare(b, 'tr'); });
    return order.map(function (k) { return { role: k, items: g[k] }; });
  }
  function workerReport(ym, sid, pf) {
    var allWs = db.workers.slice().sort(byRoleName).map(function (w) { return { w: w, r: workerMonth(w, ym, sid) }; })
      .filter(function (x) { var r = x.r; return r.paidDays || r.otHours || r.paid || r.prim || r.kesinti || r.X || r.I || r.R || r.H || (x.w.active && (!sid || x.w.site === sid)); });
    var all = { earned: 0, paid: 0, bal: 0, nPaid: 0, nUnpaid: 0 };
    allWs.forEach(function (x) {
      all.earned += x.r.earned; all.paid += x.r.paid; all.bal += Math.max(0, x.r.balance);
      var k = payStatus(x.r).k; if (k === 'paid') all.nPaid++; else if (k !== 'none') all.nUnpaid++;
    });
    var ws = allWs.filter(function (x) {
      var k = payStatus(x.r).k;
      return pf === 'paid' ? k === 'paid' : pf === 'unpaid' ? (k === 'unpaid' || k === 'part') : true;
    });
    var unpaid = ws.filter(function (x) { var k = payStatus(x.r).k; return k === 'unpaid' || k === 'part'; }).map(function (x) { return x.w.id; });
    var unpaidSum = 0; ws.forEach(function (x) { if (unpaid.indexOf(x.w.id) >= 0) unpaidSum += x.r.balance; });
    var tot = { days: 0, ot: 0, earned: 0, paid: 0, bal: 0, av: 0, od: 0 };
    var rows = [['Personel', 'Sınıf', 'Ücret tipi', 'Ücret', 'Tam', 'Yarım', 'Gelmedi', 'İzinli', 'Raporlu', 'Tatil', 'Ücretli gün', 'Mesai saat', 'Gün tutarı', 'Mesai tutarı', 'Prim', 'Kesinti', 'Hakediş', 'Avans', 'Ödenen', 'Kalan', 'Durum', 'Şantiyeler', 'IBAN']];
    var text = db.settings.company + ' – ' + monthLabel(ym) + ' hakediş' + (sid ? ' (' + siteName(sid) + ')' : '') + '\n';
    var pb = [], html = '';
    groupByRole(ws).forEach(function (g) {
      var gs = { days: 0, earned: 0 };
      g.items.forEach(function (x) { gs.days += x.r.paidDays; gs.earned += x.r.earned; });
      pb.push({ g: g.role + ' (' + g.items.length + ' kişi · ' + fmtN(gs.days) + ' gün)', r: money(gs.earned) });
      text += '\n*' + g.role + '*\n';
      html += '<div class="card grp"><div class="grp-h"><span class="bold">' + esc(g.role) + '</span><span class="muted small">' + g.items.length + ' kişi · ' + fmtN(gs.days) + ' gün · ' + money(gs.earned) + '</span></div>';
      g.items.forEach(function (x) {
        var w = x.w, r = x.r, st = payStatus(r), sl = sid ? '' : sitesLine(w, ym);
        tot.days += r.paidDays; tot.ot += r.otHours; tot.earned += r.earned; tot.paid += r.paid; tot.bal += r.balance; tot.av += r.avans; tot.od += r.odeme;
        html += workerRow(w, r, r.earned, sid, sl);
        pb.push([w.name, w.payType === 'monthly' ? fmtN(num(w.wage)) + '/ay' : money(num(w.wage)), fmtN(r.paidDays), r.otHours ? fmtN(r.otHours) : '–', money(r.earned), r.paid ? money(r.paid) : '–', money(r.balance), { t: st.k === 'none' ? '–' : st.label, c: PF_PDF[st.k] }]);
        if (sl) pb.push({ n: 'Şantiye: ' + sl });
        rows.push([w.name, roleOf(w), w.payType === 'monthly' ? 'Aylık' : 'Günlük', csvNum(num(w.wage)), r.T, r.Y, r.X, r.I, r.R, r.H, csvNum(r.paidDays), csvNum(r.otHours), csvNum(r.base), csvNum(r.ot), csvNum(r.prim), csvNum(r.kesinti), csvNum(r.earned), csvNum(r.avans), csvNum(r.odeme), csvNum(r.balance), st.k === 'none' ? '' : st.label, sitesLine(w, ym), w.iban || '']);
        text += '• ' + w.name + ' (' + wageLabel(w).toLocaleLowerCase('tr-TR') + '): ' + fmtN(r.paidDays) + ' gün' + (r.otHours ? ' + ' + fmtN(r.otHours) + ' sa mesai' : '') + ' → ' + money(r.earned) + (st.k === 'none' ? '' : ' – ' + st.label.toLocaleUpperCase('tr-TR')) + (st.k === 'part' ? ' (kalan ' + money(r.balance) + ')' : '') + '\n' + (sl ? '   🏗 ' + sl + '\n' : '');
      });
      html += '</div>';
    });
    rows.push(['TOPLAM', '', '', '', '', '', '', '', '', '', csvNum(tot.days), csvNum(tot.ot), '', '', '', '', csvNum(tot.earned), csvNum(tot.av), csvNum(tot.od), csvNum(tot.bal), '', '', '']);
    text += '\nToplam hakediş: ' + money(tot.earned) + '\nÖdenen: ' + money(tot.paid) + '\nKalan: ' + money(tot.bal);
    var stats = '<div class="stats"><div class="stat blue"><div class="l">Toplam hakediş</div><div class="v" style="font-size:18px">' + money(all.earned) + '</div><div class="l">' + allWs.length + ' kişi</div></div>' +
      '<div class="stat"><div class="l">Kalan ödenecek</div><div class="v ' + (all.bal > 0.004 ? 'neg' : 'pos') + '" style="font-size:18px">' + money(all.bal) + '</div><div class="l"><span class="pos">' + all.nPaid + ' ödendi</span> · <span class="neg">' + all.nUnpaid + ' ödenmedi</span></div></div></div>';
    html = stats + (ws.length ? html +
      '<div class="card tot-row"><span class="bold">Toplam (' + ws.length + ' kişi · ' + fmtN(tot.days) + ' gün)</span><span class="bold">' + money(tot.earned) + '</span></div>' +
      (isAdmin() && unpaid.length > 1 ? '<button class="btn block no-print" data-payall style="margin-bottom:10px">Hepsini öde · ' + unpaid.length + ' kişi · ' + money(unpaidSum) + '</button>' : '') +
      '<p class="muted small no-print">"Öde"ye basınca kalan tutar ödendi olarak kaydedilir. "✓ Ödendi"ye basarak geri alabilirsiniz. Satıra dokunursanız personelin detayı açılır.</p>'
      : emptyBox('📊', pf === 'all' ? 'Bu ay için kayıt yok.' : pf === 'paid' ? 'Bu ay ödenmiş hakediş yok.' : 'Ödenmemiş hakediş kalmadı. 👍'));
    var pdf = { title: 'Personel hakediş raporu' + (pf === 'unpaid' ? ' (ödenmeyenler)' : pf === 'paid' ? ' (ödenenler)' : ''), sign: true,
      cols: [['Personel', 46, 'l'], ['Yevmiye', 22, 'r'], ['Gün', 12, 'r'], ['Mesai', 12, 'r'], ['Hakediş', 25, 'r'], ['Ödenen', 23, 'r'], ['Kalan', 23, 'r'], ['Durum', 19, 'l']],
      body: pb, foot: ['Toplam (' + ws.length + ' kişi)', '', fmtN(tot.days), tot.ot ? fmtN(tot.ot) : '–', money(tot.earned), money(tot.paid), money(tot.bal), ''],
      summary: [['Toplam hakediş', money(tot.earned)], ['Ödenen', money(tot.paid)], ['Kalan ödenecek', money(tot.bal)]],
      note: 'Hakediş = yevmiye × gün + mesai + prim - kesinti. Kalan = hakediş - avans - ödeme. Personel sınıfa göre (usta, kalfa, yardımcı, çırak…) gruplanmıştır.' };
    return { html: html, rows: rows, text: text, pdf: pdf, unpaid: unpaid };
  }
  function siteReport(ym, sid) {
    var list = sid ? db.sites.filter(function (s) { return s.id === sid; }) : db.sites.slice().sort(byName);
    var rows = [['Şantiye', 'Yevmiye (gün)', 'Mesai (saat)', 'İşçilik', 'Gider', 'Toplam maliyet']];
    var wrows = [[], ['Şantiye', 'Personel', 'Sınıf', 'Yevmiye', 'Gün', 'Mesai saat', 'İşçilik', 'Durum']];
    var tot = { labor: 0, exp: 0, total: 0, days: 0 };
    var text = db.settings.company + ' – ' + monthLabel(ym) + ' şantiye maliyetleri\n';
    var body = '', detail = '', pb = [];
    list.forEach(function (s) {
      var m = siteMonth(s.id, ym);
      if (!m.total && s.status === 'closed') return;
      if (!m.total && !sid) return;
      tot.labor += m.labor; tot.exp += m.exp; tot.total += m.total; tot.days += m.days;
      rows.push([s.name, csvNum(m.days), csvNum(m.ot), csvNum(m.labor), csvNum(m.exp), csvNum(m.total)]);
      text += '\n*' + s.name + '*: işçilik ' + money(m.labor) + ' + gider ' + money(m.exp) + ' = ' + money(m.total) + '\n';
      body += '<tr><td><div class="bold">' + esc(s.name) + '</div><div class="muted small">' + fmtN(m.days) + ' yevmiye</div></td><td>' + money(m.labor) + '</td><td>' + money(m.exp) + '</td><td class="bold">' + money(m.total) + '</td></tr>';
      // İşçilik dağılımı: kim, hangi sınıf, kaç gün, yevmiyesi ne
      var ws = db.workers.map(function (w) { return { w: w, r: workerMonth(w, ym, s.id) }; })
        .filter(function (x) { return x.r.paidDays || x.r.otHours || x.r.prim || x.r.kesinti; });
      pb.push({ g: s.name + ' · ' + fmtN(m.days) + ' yevmiye', r: 'Toplam ' + money(m.total) });
      var card = '<div class="card grp"><div class="grp-h"><span class="bold">' + esc(s.name) + ' · işçilik</span><span class="muted small">' + ws.length + ' kişi · ' + money(m.labor) + '</span></div>';
      groupByRole(ws).forEach(function (g) {
        var gs = { days: 0, amt: 0 };
        g.items.forEach(function (x) { gs.days += x.r.paidDays; gs.amt += x.r.earned; });
        card += '<div class="grp-sub"><span>' + esc(g.role.toLocaleUpperCase('tr-TR')) + ' (' + g.items.length + ')</span><span>' + fmtN(gs.days) + ' gün · ' + money(gs.amt) + '</span></div>';
        g.items.forEach(function (x) {
          var w = x.w, r = x.r, st = payStatus(r);
          card += workerRow(w, r, r.earned, s.id, workerSites(w, ym).length > 1 ? 'Toplam: ' + sitesLine(w, ym) : '');
          pb.push([w.name, roleOf(w), w.payType === 'monthly' ? fmtN(num(w.wage)) + '/ay' : money(num(w.wage)), fmtN(r.paidDays), r.otHours ? fmtN(r.otHours) : '–', money(r.earned), { t: st.k === 'none' ? '–' : st.label, c: PF_PDF[st.k] }]);
          wrows.push([s.name, w.name, roleOf(w), csvNum(num(w.wage)), csvNum(r.paidDays), csvNum(r.otHours), csvNum(r.earned), st.k === 'none' ? '' : st.label]);
          text += '• ' + w.name + ' (' + roleOf(w) + ', ' + wageLabel(w).toLocaleLowerCase('tr-TR') + '): ' + fmtN(r.paidDays) + ' gün → ' + money(r.earned) + (st.k === 'none' ? '' : ' – ' + st.label) + '\n';
        });
      });
      if (!ws.length) card += '<p class="muted">Bu ay bu şantiyede puantaj kaydı yok.</p>';
      var cats = Object.keys(m.byCat).sort(function (a, b) { return m.byCat[b] - m.byCat[a]; });
      if (m.exp) {
        card += '<div class="grp-sub"><span>GİDERLER</span><span>' + money(m.exp) + '</span></div>' + cats.map(function (c) { return '<div class="wrow"><div class="grow">' + esc(c) + '</div><div class="bold">' + money(m.byCat[c]) + '</div></div>'; }).join('');
        pb.push(['Giderler: ' + cats.join(', '), '', '', '', '', money(m.exp), '']);
      }
      detail += card + '</div>';
      if (sid && num(s.budget)) {
        var spentAll = 0;
        db.expenses.forEach(function (x) { if (x.site === s.id) spentAll += num(x.amount); });
        db.workers.forEach(function (w) {
          Object.keys(db.att).forEach(function (d) { var e = db.att[d][w.id]; if (e && e.site === s.id && e.s) spentAll += dayRate(w) * unitFor(w, e.s) + otRate(w) * num(e.m); });
        });
        var pct = Math.min(100, spentAll / num(s.budget) * 100);
        detail += '<div class="card"><h3>Bütçe kullanımı (tüm zamanlar)</h3><div class="row between small"><span>' + money(spentAll) + ' / ' + money(num(s.budget)) + '</span><span class="bold">%' + pct.toFixed(0) + '</span></div><div style="height:8px;background:var(--line);border-radius:4px;margin-top:6px"><div style="height:8px;border-radius:4px;background:' + (pct > 90 ? 'var(--bad)' : 'var(--ok)') + ';width:' + pct.toFixed(1) + '%"></div></div></div>';
      }
    });
    rows.push(['TOPLAM', csvNum(tot.days), '', csvNum(tot.labor), csvNum(tot.exp), csvNum(tot.total)]);
    rows = rows.concat(wrows);
    text += '\nToplam: ' + money(tot.total);
    var nSites = body.split('<tr>').length - 1;
    var html = '<div class="stats"><div class="stat blue"><div class="l">Toplam maliyet</div><div class="v" style="font-size:18px">' + money(tot.total) + '</div></div>' +
      '<div class="stat"><div class="l">İşçilik / Gider</div><div class="v" style="font-size:15px">' + money(tot.labor) + '<br>' + money(tot.exp) + '</div></div></div>' +
      (body ? (nSites > 1 ? '<div class="card" style="padding:8px 10px"><table class="rep"><thead><tr><th>Şantiye</th><th>İşçilik</th><th>Gider</th><th>Toplam</th></tr></thead><tbody>' + body + '</tbody>' +
        '<tfoot><tr><td>Toplam</td><td>' + money(tot.labor) + '</td><td>' + money(tot.exp) + '</td><td>' + money(tot.total) + '</td></tr></tfoot></table></div>' : '') + detail
        : emptyBox('🏗', 'Bu ay için kayıt yok.'));
    var pdf = { title: 'Şantiye maliyet raporu',
      cols: [['Personel', 52, 'l'], ['Sınıf', 24, 'l'], ['Yevmiye', 24, 'r'], ['Gün', 14, 'r'], ['Mesai', 14, 'r'], ['Tutar', 32, 'r'], ['Durum', 22, 'l']],
      body: pb, foot: ['Toplam', '', '', fmtN(tot.days), '', money(tot.total), ''],
      summary: [['Toplam maliyet', money(tot.total)], ['İşçilik', money(tot.labor)], ['Gider', money(tot.exp)]],
      note: 'Her şantiyenin altında o ay çalışan personel, sınıfı, yevmiyesi ve çalıştığı gün sayısı yer alır. Durum: o personelin bu şantiyedeki hakedişinin ödenip ödenmediği.' };
    return { html: html, rows: rows, text: text, pdf: pdf, unpaid: [] };
  }

  // ---------- Ödeme: "Öde" / "Ödendi" ----------
  function settleDate(ym) { return thisMonth() === ym ? today() : (ym < thisMonth() ? today() : ym + '-01'); }
  function settleDoc(w, ym, sid, amount, method) {
    return { date: settleDate(ym), worker: w.id, type: 'odeme', amount: round2(amount), method: method || 'Nakit',
      note: 'Hakediş ödemesi – ' + monthLabel(ym), site: sid || w.site || '', for: ym, settle: ym, created: Date.now() };
  }
  function settleForm(wid, ym, sid) {
    var w = worker(wid); if (!w || !isAdmin()) return;
    var r = workerMonth(w, ym, sid);
    openSheet('Öde – ' + w.name,
      '<table class="rep"><tr><td>' + esc(roleOf(w)) + ' · ' + wageLabel(w) + '</td><td>' + fmtN(r.paidDays) + ' gün</td></tr>' +
      '<tr><td>Hakediş (' + monthLabel(ym) + (sid ? ', ' + esc(siteName(sid)) : '') + ')</td><td>' + money(r.earned) + '</td></tr>' +
      '<tr><td>Daha önce ödenen / avans</td><td>' + money(r.paid) + '</td></tr>' +
      '<tr><td class="bold">Kalan</td><td class="bold neg">' + money(r.balance) + '</td></tr></table>' +
      '<div class="two" style="margin-top:12px"><label class="f"><span>Ödenecek tutar</span><input type="number" inputmode="decimal" name="amount" value="' + round2(r.balance) + '"></label>' +
      '<label class="f"><span>Ödeme şekli</span><select name="method"><option>Nakit</option><option>Havale/EFT</option><option>Kart</option></select></label></div>' +
      (w.iban ? '<p class="muted small">IBAN: ' + esc(w.iban) + '</p>' : '') +
      '<p class="muted small">Tutarın tamamı ödenirse "Ödendi", bir kısmı ödenirse "Kısmen" görünür.</p>' +
      '<div class="btn-row"><button class="btn ghost" data-no>Vazgeç</button><button class="btn" data-yes>Ödendi olarak kaydet</button></div>',
      function (b) {
        $('[data-no]', b).onclick = closeSheet;
        $('[data-yes]', b).onclick = function () {
          var v = formVals(b);
          if (!(num(v.amount) > 0)) { toast('Tutar girin'); return; }
          saveDoc('payments', settleDoc(w, ym, sid, num(v.amount), v.method));
          closeSheet(); toast(w.name + ': ödendi olarak kaydedildi');
        };
      });
  }
  function settleAll(ids, ym, sid) {
    var items = ids.map(function (id) { var w = worker(id); return w ? { w: w, r: workerMonth(w, ym, sid) } : null; })
      .filter(function (x) { return x && x.r.balance > 0.004; });
    if (!items.length) return;
    var sum = 0; items.forEach(function (x) { sum += x.r.balance; });
    openSheet('Hepsini öde',
      '<p>' + items.length + ' kişinin ' + monthLabel(ym) + ' kalan hakedişi ödendi olarak kaydedilecek:</p>' +
      '<div class="card" style="padding:6px 10px">' + items.map(function (x) { return '<div class="wrow"><div class="grow">' + esc(x.w.name) + ' <span class="muted small">' + esc(roleOf(x.w)) + '</span></div><div class="bold">' + money(x.r.balance) + '</div></div>'; }).join('') +
      '<div class="wrow"><div class="grow bold">Toplam</div><div class="bold">' + money(sum) + '</div></div></div>' +
      '<div class="btn-row"><button class="btn ghost" data-no>Vazgeç</button><button class="btn" data-yes>Hepsi ödendi</button></div>',
      function (b) {
        $('[data-no]', b).onclick = closeSheet;
        $('[data-yes]', b).onclick = function () {
          var ops = items.map(function (x) { return ['set', dref('payments', uid()), clean(settleDoc(x.w, ym, sid, x.r.balance, 'Nakit'))]; });
          closeSheet();
          commitOps(ops).then(function () { toast(items.length + ' kişi ödendi olarak kaydedildi'); }).catch(fail);
        };
      });
  }
  // "✓ Ödendi"ye basınca: o ayın ödemelerini göster, "Ödenmedi" olarak geri alma
  function paidSheet(wid, ym, sid) {
    var w = worker(wid); if (!w) return;
    var pays = db.payments.filter(function (p) { return p.worker === wid && payMonth(p) === ym && (p.type === 'odeme' || p.type === 'avans') && (!sid || !p.site || p.site === sid); });
    var auto = pays.filter(function (p) { return p.settle === ym; });
    openSheet(w.name + ' · ' + monthLabel(ym),
      '<p><span class="chip green">✓ Ödendi</span></p>' +
      pays.map(function (p) { return '<div class="list-item" data-p="' + p.id + '"><div class="grow"><div>' + PAY_TYPES[p.type] + (p.method ? ' · ' + esc(p.method) : '') + '</div><div class="muted small">' + shortDate(p.date) + (p.note ? ' · ' + esc(p.note) : '') + '</div></div><div class="bold">' + money(num(p.amount)) + '</div></div>'; }).join('') +
      (isAdmin() ? (auto.length ? '<button class="btn danger block" data-undo style="margin-top:12px">Ödenmedi olarak işaretle</button><p class="muted small">"Öde" ile girilen ' + auto.length + ' ödeme kaydı silinir.</p>'
        : '<p class="muted small">Bu ödemeler elle girilmiş. Düzeltmek için ödemeye dokunun.</p>') : ''),
      function (b) {
        if (!isAdmin()) return;
        $$('[data-p]', b).forEach(function (x) { x.onclick = function () { paymentForm(x.dataset.p); }; });
        var u = $('[data-undo]', b);
        if (u) u.onclick = function () {
          closeSheet();
          commitOps(auto.map(function (p) { return ['del', dref('payments', p.id)]; })).then(function () { toast(w.name + ': ödenmedi olarak işaretlendi'); }).catch(fail);
        };
      });
  }

  // ---------- Personel hakediş pusulası (tek kişi, PDF) ----------
  function workerPdf(w, ym) {
    var r = workerMonth(w, ym), n = daysInMonth(ym), body = [];
    for (var d = 1; d <= n; d++) {
      var date = ym + '-' + pad(d), e = getAtt(date, w.id);
      if (!e || !(e.s || num(e.m))) continue;
      var amt = dayRate(w) * unitFor(w, e.s) + otRate(w) * num(e.m);
      body.push([shortDate(date), WD[parseYmd(date).getDay()], e.s ? STATUS[e.s].label : '–', siteName(e.site), num(e.m) ? fmtN(num(e.m)) : '–', amt ? money(amt) : '–']);
    }
    db.payments.filter(function (p) { return p.worker === w.id && payMonth(p) === ym; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (p, i) {
      if (!i) body.push({ g: 'Ödemeler ve kesintiler', r: '' });
      body.push([shortDate(p.date), '', PAY_TYPES[p.type], p.note || p.method || '', '', (p.type === 'prim' ? '+' : '-') + money(num(p.amount))]);
    });
    var st = payStatus(r);
    makePdf({ title: 'Hakediş pusulası – ' + w.name, sign: true,
      sub: monthLabel(ym) + ' · ' + roleOf(w) + ' · ' + wageLabel(w) + (w.iban ? ' · IBAN ' + w.iban : ''),
      cols: [['Tarih', 26, 'l'], ['Gün', 16, 'l'], ['Durum', 28, 'l'], ['Şantiye / not', 62, 'l'], ['Mesai sa', 18, 'r'], ['Tutar', 32, 'r']],
      body: body, foot: ['Toplam', '', fmtN(r.paidDays) + ' gün', '', r.otHours ? fmtN(r.otHours) : '–', money(r.earned)],
      summary: [['Hakediş', money(r.earned)], ['Ödenen', money(r.paid)], ['Kalan · ' + (st.k === 'none' ? '–' : st.label), money(r.balance)]],
      note: (sitesLine(w, ym) ? 'Şantiyeler: ' + sitesLine(w, ym) + '. ' : '') + 'Tam ' + r.T + ', Yarım ' + r.Y + ', Gelmedi ' + r.X + ', İzinli ' + r.I + ', Raporlu ' + r.R + ', Tatil ' + r.H + '. Hakediş = gün tutarı ' + money(r.base) + ' + mesai ' + money(r.ot) + ' + prim ' + money(r.prim) + ' - kesinti ' + money(r.kesinti) + '.' },
      'hakedis_' + ym + '_' + w.name.replace(/[^\wğüşöçıİĞÜŞÖÇ]+/g, '_'));
  }

  // ---------- WORKER: Puantajım ----------
  VIEWS.me = function (el) {
    var wid = S.me.worker, w = wid ? worker(wid) : null;
    if (!wid) { el.innerHTML = '<div class="card"><h3>Merhaba ' + esc(S.me.name) + '</h3><p class="muted">Yöneticiniz hesabınızı henüz personel kaydınızla eşleştirmedi. Eşleştirildiğinde çalıştığınız günler ve hakedişiniz burada görünecek.</p></div>'; return; }
    if (!w) { el.innerHTML = '<div class="empty"><div class="spinner"></div>Yükleniyor…</div>'; return; }
    var ym = state.meMonth, r = workerMonth(w, ym), n = daysInMonth(ym);
    var first = (parseYmd(ym + '-01').getDay() + 6) % 7; // Pazartesi başlangıç
    var cal = '<div class="cal">' + ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'].map(function (d) { return '<div class="cal-h">' + d + '</div>'; }).join('');
    for (var i = 0; i < first; i++) cal += '<div></div>';
    for (var d = 1; d <= n; d++) {
      var date = ym + '-' + pad(d), e = getAtt(date, wid);
      cal += '<div class="cal-d ' + (e && e.s ? 'c ' + e.s : '') + (date === today() ? ' today' : '') + '" data-date="' + date + '"><b>' + d + '</b>' + (e && e.s ? '<span>' + STATUS[e.s].short + '</span>' : '') + (e && num(e.m) ? '<i>+' + round2(num(e.m)) + '</i>' : '') + '</div>';
    }
    cal += '</div>';
    var pays = db.payments.filter(function (p) { return payMonth(p) === ym; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    el.innerHTML = '<div class="card row"><div class="avatar">' + esc(initials(w.name)) + '</div><div class="grow"><div class="bold">' + esc(w.name) + '</div><div class="muted small">' + esc(w.role || '') + ' · ' + esc(siteLabel(w.id)) + '</div></div></div>' +
      '<div class="datebar"><button class="btn ghost" data-m="-1">‹</button><div class="grow bold" style="text-align:center">' + monthLabel(ym) + '</div><button class="btn ghost" data-m="1">›</button></div>' +
      '<div class="stats"><div class="stat blue"><div class="l">Ücretli gün</div><div class="v">' + round2(r.paidDays) + '</div><div class="l">+' + round2(r.otHours) + ' saat mesai</div></div>' +
      '<div class="stat"><div class="l">Kalan alacağım</div><div class="v" style="font-size:18px">' + money(r.balance) + '</div><div class="l">Hakediş ' + money(r.earned) + '</div></div></div>' +
      '<div class="card">' + cal + '<div class="legend" style="margin-bottom:0">' + Object.keys(STATUS).map(function (k) { return '<span style="--c:' + STATUS[k].color + '">' + STATUS[k].label + '</span>'; }).join('') + '</div></div>' +
      '<div class="card"><h3>Hakediş özeti</h3>' + summaryTable(r) + '</div>' +
      '<div class="card"><h3>Aldığım ödemeler</h3>' + (pays.length ? pays.map(function (p) {
        return '<div class="list-item"><div class="grow"><div>' + PAY_TYPES[p.type] + '</div><div class="muted small">' + shortDate(p.date) + (p.note ? ' · ' + esc(p.note) : '') + '</div></div><div class="bold">' + money(num(p.amount)) + '</div></div>';
      }).join('') : '<p class="muted">Bu ay ödeme kaydı yok.</p>') + '</div>' +
      '<button class="btn block ghost" data-share>Özeti paylaş</button><p class="muted small" style="text-align:center">Kayıtlarda hata varsa şantiye şefinize veya yöneticinize bildirin.</p>';
    $$('[data-m]', el).forEach(function (b) { b.onclick = function () { state.meMonth = addMonths(state.meMonth, +b.dataset.m); render(); }; });
    $('[data-share]', el).onclick = function () { shareText(w.name + ' – ' + monthLabel(ym), summaryText(w, ym, r)); };
    $$('[data-date]', el).forEach(function (c) {
      c.onclick = function () { var e = getAtt(c.dataset.date, wid); if (e) toast(shortDate(c.dataset.date) + ': ' + (e.s ? STATUS[e.s].label : '') + (num(e.m) ? ' · ' + e.m + ' sa mesai' : '') + (e.n ? ' · ' + e.n : '') + ' · ' + siteName(e.site)); };
    });
  };

  // ---------- USERS (yönetici) ----------
  VIEWS.users = function (el) {
    var code = (S.firm && S.firm.code) || '—';
    var pend = db.members.filter(function (m) { return m.role === 'pending'; }).sort(byName);
    var others = db.members.filter(function (m) { return m.role !== 'pending'; }).sort(function (a, b) { return ['admin', 'chief', 'worker'].indexOf(a.role) - ['admin', 'chief', 'worker'].indexOf(b.role) || byName(a, b); });
    var h = '<div class="card center"><div class="muted">Firma kodu</div><div class="code">' + esc(code) + '</div><p class="muted small">Şef ve çalışanlarınız uygulamayı indirip <b>"Firmaya katıl"</b> ekranında bu kodu girer. İstekleri aşağıda onaylarsınız.</p>' +
      '<button class="btn block" data-share>Kodu paylaş (WhatsApp vb.)</button></div>';
    h += '<div class="card"><h3>Onay bekleyenler (' + pend.length + ')</h3>' + (pend.length ? pend.map(function (m) {
      return '<div class="list-item" data-uid="' + m.id + '"><div class="avatar" style="background:var(--warnbg);color:var(--warn)">' + esc(initials(m.name)) + '</div><div class="grow"><div class="bold">' + esc(m.name) + '</div><div class="muted small">' + fmtPhone(m.phone) + ' · ' + (m.want === 'chief' ? 'Şef olarak' : 'Çalışan olarak') + ' katılmak istiyor</div></div><span class="btn sm">İncele</span></div>';
    }).join('') : '<p class="muted">Bekleyen istek yok.</p>') + '</div>';
    h += '<div class="card"><h3>Kullanıcılar (' + others.length + ')</h3>' + others.map(function (m) {
      var extra = m.role === 'chief' ? ((m.sites || []).map(siteName).join(', ') || 'şantiye atanmadı') : m.role === 'worker' ? (m.worker && worker(m.worker) ? '→ ' + worker(m.worker).name : 'personel eşleşmedi') : '';
      var owner = S.firm && S.firm.owner === m.id;
      return '<div class="list-item" data-uid="' + m.id + '"><div class="avatar">' + esc(initials(m.name)) + '</div><div class="grow"><div class="row"><span class="bold ellipsis grow">' + esc(m.name) + (m.id === S.user.uid ? ' (siz)' : '') + '</span><span class="chip ' + (m.role === 'admin' ? 'amber' : m.role === 'chief' ? 'green' : '') + '">' + ROLE_LABEL[m.role] + (owner ? ' ★' : '') + '</span></div><div class="muted small ellipsis">' + fmtPhone(m.phone) + (extra ? ' · ' + esc(extra) : '') + '</div></div></div>';
    }).join('') + '</div>';
    el.innerHTML = h;
    $('[data-share]', el).onclick = function () {
      shareText('AK Puantaj firma kodu', (S.firm ? S.firm.name : '') + ' firmasına AK Puantaj uygulamasından katılmak için:\n1) Uygulamayı açın, "Firmaya katıl" deyin\n2) Firma kodu: ' + code + '\n3) Telefon numaranız ve bir şifre ile kayıt olun');
    };
    $$('[data-uid]', el).forEach(function (b) { b.onclick = function () { memberForm(b.dataset.uid); }; });
  };
  function memberForm(muid) {
    var m = db.members.filter(function (x) { return x.id === muid; })[0]; if (!m) return;
    var owner = S.firm && S.firm.owner === muid, self = muid === S.user.uid;
    var pending = m.role === 'pending';
    var curRole = pending ? (m.want === 'chief' ? 'chief' : 'worker') : m.role;
    // otomatik eşleşme önerisi: aynı telefonlu personel
    var suggested = m.worker || (db.workers.filter(function (w) { return normPhone(w.phone) === m.phone; })[0] || {}).id || '';
    openSheet(m.name,
      '<p class="muted">' + fmtPhone(m.phone) + (pending ? ' · katılım isteği' : '') + '</p>' +
      (owner ? '<p class="notice card small">Firmanın kurucusu. Yetkisi değiştirilemez.</p>' :
      '<label class="f"><span>Görevi / yetkisi</span><select name="role"><option value="worker"' + (curRole === 'worker' ? ' selected' : '') + '>Çalışan — sadece kendi puantajını görür</option><option value="chief"' + (curRole === 'chief' ? ' selected' : '') + '>Şantiye şefi — atandığı şantiyelerin puantajını girer</option><option value="admin"' + (curRole === 'admin' ? ' selected' : '') + '>Yönetici — her şeyi görür ve yönetir</option></select></label>' +
      '<div data-for="chief"><div class="muted small" style="margin-bottom:4px">Sorumlu olduğu şantiyeler</div>' + (db.sites.length ? db.sites.slice().sort(byName).map(function (s) {
        return '<label class="row check"><input type="checkbox" data-multi="1" name="sites" value="' + s.id + '"' + ((m.sites || []).indexOf(s.id) >= 0 ? ' checked' : '') + '> ' + esc(s.name) + '</label>';
      }).join('') : '<p class="muted small">Önce şantiye ekleyin.</p>') + '</div>' +
      '<div data-for="worker"><label class="f"><span>Personel kaydı (puantajı buna göre görür)</span><select name="worker">' + workerOptions(suggested, false, '— Eşleştirilmedi —') + '<option value="__new">+ Yeni personel kaydı oluştur</option></select></label></div>') +
      '<div class="btn-row">' + (pending ? '<button class="btn danger" data-reject>Reddet</button><button class="btn" data-save>Onayla</button>' : (owner ? '' : '<button class="btn" data-save>Kaydet</button>')) + '</div>' +
      (!pending && !self ? '<div class="btn-row"><button class="btn ghost sm" data-reset>Şifre sıfırla</button>' + (owner ? '' : '<button class="btn danger sm" data-remove>Firmadan çıkar</button>') + '</div>' : ''),
      function (b) {
        var rs = $('[name=role]', b);
        function toggle() { if (!rs) return; $$('[data-for]', b).forEach(function (x) { x.classList.toggle('hidden', x.dataset.for !== rs.value); }); }
        if (rs) { rs.onchange = toggle; toggle(); }
        var save = $('[data-save]', b);
        if (save) save.onclick = function () {
          var v = formVals(b);
          var upd = { role: v.role, sites: v.role === 'chief' ? (v.sites || []) : [], worker: v.role === 'worker' ? (v.worker || '') : (v.worker && v.worker !== '__new' ? v.worker : (m.worker || '')) };
          if (v.role === 'chief' && !upd.sites.length) { toast('En az bir şantiye seçin'); return; }
          function commit() {
            FB.updateDoc(dref('members', muid), upd).then(function () { toast(pending ? 'Onaylandı' : 'Kaydedildi'); }).catch(fail);
            closeSheet();
          }
          if (v.role === 'worker' && v.worker === '__new') {
            workerForm(null, { name: m.name, phone: fmtPhone(m.phone), onSaved: function (nid) { upd.worker = nid; FB.updateDoc(dref('members', muid), upd).then(function () { toast('Onaylandı ve personel kaydı oluşturuldu'); }).catch(fail); } });
            return;
          }
          commit();
        };
        var rej = $('[data-reject]', b);
        if (rej) rej.onclick = function () { confirmBox(m.name + ' adlı kişinin katılım isteği reddedilsin mi?', function () { delDoc('members', muid); }, 'Reddet'); };
        var rm = $('[data-remove]', b);
        if (rm) rm.onclick = function () { confirmBox(m.name + ' firmadan çıkarılsın mı? Uygulamaya artık giremez. (Personel kaydı ve puantajı silinmez.)', function () { delDoc('members', muid); }, 'Çıkar'); };
        var rs2 = $('[data-reset]', b);
        if (rs2) rs2.onclick = function () {
          confirmBox(m.name + ' için şifre sıfırlansın mı? Kişi aynı numarayla "Firmaya katıl" diyerek yeni şifre belirler, siz tekrar onaylarsınız.', function () {
            var b2 = FB.writeBatch(FB.db);
            b2.delete(FB.doc(FB.db, 'phones', m.phone));
            b2.delete(dref('members', muid));
            b2.commit().then(function () { toast('Sıfırlandı. Kişi aynı numarayla yeniden kayıt olabilir.'); }).catch(fail);
          }, 'Sıfırla');
        };
      });
  }

  // ---------- ACCOUNT ----------
  VIEWS.account = function (el) {
    el.innerHTML = '<div class="card row"><div class="avatar">' + esc(initials(S.me.name)) + '</div><div class="grow"><div class="bold">' + esc(S.me.name) + '</div><div class="muted small">' + fmtPhone(S.phone) + ' · ' + ROLE_LABEL[role()] + '</div><div class="muted small">' + esc(db.settings.company) + '</div></div></div>' +
      (isChief() ? '<div class="card"><h3>Şantiyelerim</h3>' + (mySites().map(function (id) { return '<div class="list-item">🏗 ' + esc(siteName(id)) + '</div>'; }).join('') || '<p class="muted">Atanmış şantiye yok.</p>') + '</div>' : '') +
      '<div class="card"><div class="menu-item" data-tools><div class="mi">☁</div><div class="grow">Hava durumu ve hesaplar</div></div></div>' +
      '<div class="card"><h3>Şifre değiştir</h3>' + pwField('old', 'Mevcut şifre') + pwField('pw1', 'Yeni şifre', 'En az 6 karakter') + pwField('pw2', 'Yeni şifre (tekrar)') + '<button class="btn block" data-pw>Şifreyi değiştir</button></div>' +
      '<button class="btn block danger" data-out>Çıkış yap</button><p class="muted small" style="text-align:center">AK Puantaj v' + VERSION + '</p>';
    bindEyes(el);
    $('[data-tools]', el).onclick = function () { go(state.tab, 'tools'); };
    $('[data-out]', el).onclick = function () { confirmBox('Çıkış yapılsın mı?', logout, 'Çıkış yap'); };
    $('[data-pw]', el).onclick = function () {
      var v = formVals(el), btn = this;
      if (v.pw1.length < 6) { toast('Yeni şifre en az 6 karakter olmalı'); return; }
      if (v.pw1 !== v.pw2) { toast('Yeni şifreler aynı değil'); return; }
      busy(btn, true);
      var u = FB.auth.currentUser;
      FB.reauthenticateWithCredential(u, FB.EmailAuthProvider.credential(u.email, v.old)).then(function () { return FB.updatePassword(u, v.pw1); })
        .then(function () { busy(btn, false); toast('Şifre değiştirildi'); $$('input', el).forEach(function (i) { i.value = ''; }); })
        .catch(function (e) { busy(btn, false); toast(e.code && e.code.indexOf('auth/') === 0 && e.code !== 'auth/weak-password' && e.code !== 'auth/network-request-failed' ? 'Mevcut şifre hatalı' : errMsg(e)); });
    };
  };

  // ---------- SETTINGS (yönetici) ----------
  VIEWS.settings = function (el) {
    var s = db.settings;
    var pend = db.members.filter(function (m) { return m.role === 'pending'; }).length;
    el.innerHTML =
      '<div class="card"><div class="menu-item" data-a="users"><div class="mi">👥</div><div class="grow">Kullanıcılar ve firma kodu</div>' + (pend ? '<span class="chip amber">' + pend + ' bekliyor</span>' : '') + '</div>' +
      '<div class="menu-item" data-a="sites"><div class="mi">🏗</div><div class="grow">Şantiyeleri yönet</div></div>' +
      '<div class="menu-item" data-a="account"><div class="mi">👤</div><div class="grow">Hesabım / şifre / çıkış</div></div></div>' +
      '<div class="card"><h3>Firma ve hesaplama</h3>' +
      '<label class="f"><span>Firma adı</span><input name="company" value="' + esc(s.company) + '"></label>' +
      '<div class="two"><label class="f"><span>Para birimi</span><input name="currency" value="' + esc(s.currency) + '"></label>' +
      '<label class="f"><span>Günlük çalışma saati</span><input type="number" inputmode="decimal" name="hours" value="' + esc(s.hours) + '"></label></div>' +
      '<div class="two"><label class="f"><span>Fazla mesai çarpanı</span><input type="number" inputmode="decimal" step="0.1" name="otMult" value="' + esc(s.otMult) + '"></label>' +
      '<label class="f"><span>Aylık maaş gün böleni</span><input type="number" inputmode="numeric" name="monthDiv" value="' + esc(s.monthDiv) + '"></label></div>' +
      '<label class="row" style="margin-bottom:8px"><input type="checkbox" name="paidWeekendDaily" style="width:auto"' + (s.paidWeekendDaily ? ' checked' : '') + '> <span>Yevmiyelilerde "Tatil" günü ücretli sayılsın</span></label>' +
      '<p class="muted small">Aylık maaşlılarda Tam, İzinli ve Tatil günleri ücretli; Gelmedi ve Raporlu günler ücretten düşülür. Yarım gün 0,5 sayılır.</p>' +
      '<button class="btn block" data-save>Kaydet</button></div>' +
      '<div class="card"><h3>Yedekleme</h3><p class="muted">Veriler bulutta saklanır ve tüm telefonlarda eşitlenir. İsterseniz ayrıca dosya olarak yedek alabilirsiniz.</p>' +
      '<div class="menu-item" data-a="export"><div class="mi">⬇</div><div class="grow">Yedek al (.json)</div></div>' +
      '<div class="menu-item" data-a="import"><div class="mi">⬆</div><div class="grow">Yedekten geri yükle</div></div>' +
      '<div class="menu-item" data-a="demo"><div class="mi">★</div><div class="grow">Örnek veri yükle</div></div>' +
      '<div class="menu-item" data-a="wipe" style="color:var(--bad)"><div class="mi" style="background:var(--badbg);color:var(--bad)">✕</div><div class="grow">Tüm puantaj ve finans verilerini sil</div></div></div>' +
      '<p class="muted small" style="text-align:center">' + db.sites.length + ' şantiye · ' + db.workers.length + ' personel · ' + Object.keys(S.raw.att).length + ' puantaj kaydı · ' + db.expenses.length + ' gider · ' + db.payments.length + ' ödeme<br>AK Puantaj v' + VERSION + '</p>';
    $('[data-save]', el).onclick = function () {
      var v = formVals(el);
      var st = { currency: v.currency.trim() || '₺', hours: num(v.hours) || 8, otMult: num(v.otMult) || 1.5, monthDiv: num(v.monthDiv) || 30, paidWeekendDaily: !!v.paidWeekendDaily };
      FB.updateDoc(fref(), { name: v.company.trim() || 'Firmam', settings: st }).then(function () { toast('Ayarlar kaydedildi'); }).catch(fail);
    };
    $$('[data-a]', el).forEach(function (b) {
      b.onclick = function () {
        var a = b.dataset.a;
        if (a === 'export') saveFile('ak-puantaj-yedek-' + today() + '.json', 'application/json', JSON.stringify(exportData()));
        else if (a === 'import') importBackup();
        else if (a === 'sites') go('home', 'sites');
        else if (a === 'users') go('home', 'users');
        else if (a === 'account') go('home', 'account');
        else if (a === 'demo') confirmBox('Firmaya örnek şantiye, personel ve puantaj kayıtları eklenecek.', function () { importData(buildDemo(), false); }, 'Yükle');
        else if (a === 'wipe') confirmBox('Tüm şantiye, personel, puantaj, gider ve ödeme kayıtları HERKES için kalıcı olarak silinecek. Önce yedek almanız önerilir.', function () { importData({ sites: [], workers: [] }, true); }, 'Hepsini sil');
      };
    });
  };

  // ---------- ARAÇLAR: şantiye hava durumu + hesaplar ----------
  var WX_KEY = 'akp_wx_loc', CALC_KEY = 'akp_calc';
  var WX = { loc: null, data: null, at: 0, loading: false, err: '', day: 0 };
  try { WX.loc = JSON.parse(localStorage.getItem(WX_KEY) || 'null'); } catch (e) {}
  function wxSetLoc(l) {
    WX.loc = l; WX.data = null; WX.day = 0; WX.err = '';
    try { localStorage.setItem(WX_KEY, JSON.stringify(l)); } catch (e) {}
  }
  var WMO = { 0: ['☀️', 'Açık'], 1: ['🌤', 'Az bulutlu'], 2: ['⛅', 'Parçalı bulutlu'], 3: ['☁️', 'Kapalı'], 45: ['🌫', 'Sisli'], 48: ['🌫', 'Kırağılı sis'],
    51: ['🌦', 'Hafif çisenti'], 53: ['🌦', 'Çisenti'], 55: ['🌧', 'Yoğun çisenti'], 56: ['🌧', 'Donan çisenti'], 57: ['🌧', 'Donan çisenti'],
    61: ['🌦', 'Hafif yağmur'], 63: ['🌧', 'Yağmur'], 65: ['🌧', 'Kuvvetli yağmur'], 66: ['🌧', 'Donan yağmur'], 67: ['🌧', 'Donan yağmur'],
    71: ['🌨', 'Hafif kar'], 73: ['🌨', 'Kar'], 75: ['❄️', 'Yoğun kar'], 77: ['🌨', 'Kar taneleri'], 80: ['🌦', 'Hafif sağanak'], 81: ['🌧', 'Sağanak'],
    82: ['⛈', 'Şiddetli sağanak'], 85: ['🌨', 'Kar sağanağı'], 86: ['❄️', 'Yoğun kar sağanağı'], 95: ['⛈', 'Gök gürültülü fırtına'], 96: ['⛈', 'Dolulu fırtına'], 99: ['⛈', 'Dolulu fırtına'] };
  function wmo(c) { return WMO[c] || ['☁️', '']; }
  function r0(n) { return Math.round(n); }
  function fmtN(n, d) { return (isFinite(n) ? n : 0).toLocaleString('tr-TR', { maximumFractionDigits: d == null ? 2 : d }); }
  function getJSON(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function wxFetch() {
    var l = WX.loc; if (!l || WX.loading) return;
    WX.loading = true; WX.err = '';
    getJSON('https://api.open-meteo.com/v1/forecast?latitude=' + l.lat + '&longitude=' + l.lon +
      '&current=temperature_2m,weather_code,wind_speed_10m' +
      '&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max' +
      '&timezone=auto&forecast_days=5')
      .then(function (d) { WX.data = d; WX.at = Date.now(); })
      .catch(function () { WX.err = 'Hava durumu alınamadı. İnternet bağlantınızı kontrol edip Yenile\'ye basın.'; })
      .then(function () { WX.loading = false; if (state.sub === 'tools') render(); });
  }
  // Bir günü beton/kalıp işi açısından değerlendir: 0 uygun, 1 dikkat, 2 riskli
  function wxJudge(d, i) {
    var D = d.daily, tmin = D.temperature_2m_min[i], tmax = D.temperature_2m_max[i], rain = D.precipitation_sum[i] || 0,
      prob = D.precipitation_probability_max[i] || 0, wind = D.wind_speed_10m_max[i] || 0, gust = D.wind_gusts_10m_max[i] || 0, code = D.weather_code[i];
    var lvl = 0, notes = [];
    function add(l, t) { if (l > lvl) lvl = l; notes.push(t); }
    if (tmin <= 0) add(2, 'Don var (en düşük ' + r0(tmin) + '°C). Beton dökülecekse antifriz katkı, sıcak su ve örtü şart.');
    else if (tmin < 5) add(1, 'Gece ' + r0(tmin) + '°C. Dökülen betonu örtün, don önlemi alın.');
    if (tmax >= 32) add(1, 'Sıcak (' + r0(tmax) + '°C). Betonu sabah erken dökün, sık sulayın.');
    if ([71, 73, 75, 77, 85, 86].indexOf(code) >= 0) add(2, 'Kar yağışı bekleniyor.');
    if (rain >= 5 || prob >= 70) add(2, 'Yağmur bekleniyor (' + fmtN(rain, 1) + ' mm, %' + prob + '). Beton dökümü riskli.');
    else if (rain >= 1 || prob >= 40) add(1, 'Yağmur ihtimali %' + prob + ' (' + fmtN(rain, 1) + ' mm). Naylon hazır olsun.');
    if (code >= 95) add(2, 'Gök gürültülü fırtına. Vinç ve iskele işini durdurun.');
    if (gust >= 60 || wind >= 45) add(2, 'Kuvvetli rüzgâr (hamle ' + r0(gust) + ' km/s). Plywood, kalıp ve iskele işi tehlikeli.');
    else if (gust >= 40 || wind >= 30) add(1, 'Rüzgârlı (hamle ' + r0(gust) + ' km/s). Plywood taşırken ve iskelede dikkat.');
    if (!notes.length) notes.push('Beton ve kalıp işi için uygun görünüyor.');
    return { lvl: lvl, notes: notes };
  }
  var VERDICT = [['ok', 'Uygun'], ['warn', 'Dikkat'], ['bad', 'Riskli']];
  function wxHours(d, date) {
    var H = d.hourly, out = [];
    for (var i = 0; i < H.time.length; i++) {
      if (H.time[i].slice(0, 10) !== date) continue;
      var h = +H.time[i].slice(11, 13);
      if (h < 6 || h > 20) continue;
      out.push({ h: h, t: H.temperature_2m[i], p: H.precipitation_probability[i] || 0, mm: H.precipitation[i] || 0, w: H.wind_speed_10m[i] || 0, g: H.wind_gusts_10m[i] || 0, c: H.weather_code[i] });
    }
    return out;
  }
  function rainWindows(hours) {
    var res = [], st = null;
    hours.forEach(function (x, k) {
      var wet = x.p >= 50 || x.mm >= 0.5;
      if (wet && st === null) st = x.h;
      if ((!wet || k === hours.length - 1) && st !== null) { res.push(pad(st) + ':00–' + pad((wet ? x.h : hours[k - 1].h) + 1) + ':00'); st = null; }
    });
    return res;
  }
  function wxView() {
    var l = WX.loc, h = '';
    if (!l) {
      return '<div class="card"><h3>Şantiye hava durumu</h3><p class="muted">Beton dökümü ve kalıp işi için saatlik yağmur, don ve rüzgâr uyarısı. Önce konumu seçin.</p>' +
        '<button class="btn block" data-wx="loc">Konum seç</button></div>';
    }
    h += '<div class="card row between"><div class="grow"><div class="muted small">Konum</div><div class="bold ellipsis">📍 ' + esc(l.name) + '</div></div>' +
      '<button class="btn sm ghost" data-wx="loc">Değiştir</button></div>';
    var d = WX.data;
    if (!d) {
      h += WX.err ? '<div class="card"><p>' + esc(WX.err) + '</p><button class="btn block" data-wx="refresh">Yenile</button></div>'
        : '<div class="card"><p class="muted">Hava durumu yükleniyor…</p></div>';
      return h;
    }
    var c = d.current || {}, w = wmo(c.weather_code);
    h += '<div class="card"><div class="wx-now"><div class="wx-ico">' + w[0] + '</div><div class="grow"><div class="big">' + r0(c.temperature_2m) + '°C</div>' +
      '<div class="muted">' + w[1] + ' · rüzgâr ' + r0(c.wind_speed_10m || 0) + ' km/s</div></div></div></div>';
    var D = d.daily;
    h += '<div class="card"><h3>Önümüzdeki günler</h3>';
    D.time.forEach(function (t, i) {
      var j = wxJudge(d, i), dt = parseYmd(t), lbl = i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : WD[dt.getDay()];
      h += '<div class="wx-day' + (i === WX.day ? ' sel' : '') + '" data-day="' + i + '"><div><div class="bold">' + lbl + '</div><div class="muted small">' + dt.getDate() + ' ' + MONTHS[dt.getMonth()].slice(0, 3) + '</div></div>' +
        '<div class="wx-ico" style="font-size:24px">' + wmo(D.weather_code[i])[0] + '</div>' +
        '<div class="small">' + r0(D.temperature_2m_min[i]) + '° / <b>' + r0(D.temperature_2m_max[i]) + '°</b><br><span class="muted">💧 %' + (D.precipitation_probability_max[i] || 0) + ' · 💨 ' + r0(D.wind_gusts_10m_max[i] || 0) + '</span></div>' +
        '<span class="verdict ' + VERDICT[j.lvl][0] + '">' + VERDICT[j.lvl][1] + '</span></div>';
    });
    h += '</div>';
    var i = WX.day, jj = wxJudge(d, i), hours = wxHours(d, D.time[i]), wins = rainWindows(hours), dt2 = parseYmd(D.time[i]);
    var notes = jj.notes.slice();
    if (wins.length) notes.unshift('Yağmur beklenen saatler: ' + wins.join(', '));
    h += '<div class="card"><div class="row between"><h3>' + (i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : WD[dt2.getDay()]) + ', ' + dt2.getDate() + ' ' + MONTHS[dt2.getMonth()] + '</h3>' +
      '<span class="verdict ' + VERDICT[jj.lvl][0] + '">' + VERDICT[jj.lvl][1] + '</span></div>' +
      '<ul class="wx-notes">' + notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
    if (hours.length) {
      h += '<h3 style="margin-top:12px">Saatlik (06:00–20:00)</h3><div class="hours">' + hours.map(function (x) {
        return '<div class="hour' + (x.p >= 50 || x.mm >= 0.5 ? ' rain' : '') + (x.t < 3 ? ' cold' : '') + '"><div class="muted">' + pad(x.h) + ':00</div><div>' + wmo(x.c)[0] + '</div>' +
          '<div class="t">' + r0(x.t) + '°</div><div>💧%' + x.p + '</div><div class="muted">💨' + r0(x.g) + '</div></div>';
      }).join('') + '</div><p class="muted small">💧 yağmur ihtimali · 💨 rüzgâr hamlesi (km/s). Mavi kutular yağmurlu saatler.</p>';
    }
    h += '</div>';
    var at = new Date(WX.at);
    h += '<div class="row between"><span class="muted small">Güncelleme ' + pad(at.getHours()) + ':' + pad(at.getMinutes()) + ' · Kaynak: Open-Meteo</span><button class="btn sm ghost" data-wx="refresh">Yenile</button></div>';
    return h;
  }
  function geocode(q) {
    return getJSON('https://geocoding-api.open-meteo.com/v1/search?count=8&language=tr&format=json&name=' + encodeURIComponent(q))
      .then(function (r) { return r.results || []; });
  }
  function placeLabel(p) { return [p.name, p.admin2 && p.admin2 !== p.name ? p.admin2 : '', p.admin1 && p.admin1 !== p.name ? p.admin1 : ''].filter(Boolean).join(', '); }
  function siteGeocode(s) { // "Ataşehir / İstanbul" gibi adresi sırayla dener
    var parts = String(s.address || '').split(/[\/,\-]|\s{2,}/).map(function (x) { return x.trim(); }).filter(function (x) { return x.length > 1; });
    var k = 0;
    function next() {
      if (k >= parts.length) return Promise.resolve(null);
      return geocode(parts[k++]).then(function (rs) {
        var tr = rs.filter(function (p) { return p.country_code === 'TR'; });
        return (tr[0] || rs[0]) || next();
      });
    }
    return next();
  }
  function wxLocSheet() {
    var sites = visibleSites().filter(function (s) { return s.status !== 'closed' && s.address; });
    var html = '<label class="f"><span>İl, ilçe ya da köy adı</span><div class="row"><input id="wxq" placeholder="Örn. Çankaya" enterkeyhint="search"><button class="btn" id="wxgo">Ara</button></div></label>' +
      '<div id="wxres"></div>' +
      '<button class="btn block ghost" id="wxgps">📍 Bulunduğum yeri kullan</button>' +
      (sites.length ? '<h3 style="margin-top:14px">Şantiye adresinden</h3>' + sites.map(function (s) {
        return '<div class="list-item" data-sid="' + s.id + '"><div class="avatar">🏗</div><div class="grow"><div class="bold ellipsis">' + esc(s.name) + '</div><div class="muted small ellipsis">' + esc(s.address) + '</div></div></div>';
      }).join('') : '');
    openSheet('Konum seç', html, function (b) {
      var res = $('#wxres', b), found = [];
      function pickLoc(l) { wxSetLoc(l); closeSheet(); wxFetch(); render(); }
      function search() {
        var q = $('#wxq', b).value.trim(); if (q.length < 2) return;
        res.innerHTML = '<p class="muted">Aranıyor…</p>';
        geocode(q).then(function (rs) {
          found = rs;
          res.innerHTML = rs.length ? rs.map(function (p, i) { return '<div class="list-item" data-pi="' + i + '"><div class="grow"><div class="bold">' + esc(p.name) + '</div><div class="muted small">' + esc(placeLabel(p)) + (p.country_code !== 'TR' ? ' · ' + esc(p.country || '') : '') + '</div></div></div>'; }).join('')
            : '<p class="muted">Bulunamadı. İlçe ya da il adıyla deneyin.</p>';
          $$('[data-pi]', res).forEach(function (el) { el.onclick = function () { var p = found[+el.dataset.pi]; pickLoc({ name: placeLabel(p), lat: p.latitude, lon: p.longitude }); }; });
        }).catch(function () { res.innerHTML = '<p class="muted">Arama yapılamadı, internet bağlantınızı kontrol edin.</p>'; });
      }
      $('#wxgo', b).onclick = search;
      $('#wxq', b).onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); search(); } };
      $('#wxgps', b).onclick = function () {
        var btn = this;
        if (!navigator.geolocation) { toast('Bu cihaz konum vermiyor'); return; }
        busy(btn, true);
        navigator.geolocation.getCurrentPosition(function (p) {
          busy(btn, false);
          pickLoc({ name: 'Bulunduğum yer', lat: Math.round(p.coords.latitude * 1000) / 1000, lon: Math.round(p.coords.longitude * 1000) / 1000 });
        }, function () { busy(btn, false); toast('Konum alınamadı. Ayarlardan konum iznini açın ya da adla arayın.'); }, { timeout: 12000, maximumAge: 600000 });
      };
      $$('[data-sid]', b).forEach(function (el) {
        el.onclick = function () {
          var s = site(el.dataset.sid);
          el.style.opacity = '.5';
          siteGeocode(s).then(function (p) {
            el.style.opacity = '';
            if (!p) { toast('Adres bulunamadı, ilçe adıyla arayın'); return; }
            pickLoc({ name: s.name + ' (' + p.name + ')', lat: p.latitude, lon: p.longitude });
          }).catch(function () { el.style.opacity = ''; toast('İnternet bağlantınızı kontrol edin'); });
        };
      });
    });
  }

  // Hesaplar
  var CALC_DEF = { k_len: '', k_h: '', k_two: true, k_price: '', k_unit: 'm2', b_len: '', b_w: '', b_h: '', b_n: '1', b_fire: '3', b_mix: '10', g_a: '', g_b: '' };
  function calcVals() { var v = {}; try { v = JSON.parse(localStorage.getItem(CALC_KEY) || '{}'); } catch (e) {} return Object.assign({}, CALC_DEF, v); }
  function calcView() {
    var v = calcVals(), cur = esc(db.settings.currency || '₺');
    function inp(n, label, ph) { return '<label class="f"><span>' + label + '</span><input type="text" inputmode="decimal" name="' + n + '" value="' + esc(v[n]) + '" placeholder="' + (ph || '') + '"></label>'; }
    return '<div class="card"><h3>Kalıp metrekaresi ve işçilik</h3>' +
      '<div class="two">' + inp('k_len', 'Uzunluk (m)', 'Örn. 35') + inp('k_h', 'Yükseklik (m)', 'Örn. 1,70') + '</div>' +
      '<label class="row" style="margin-bottom:10px"><input type="checkbox" name="k_two" style="width:auto"' + (v.k_two ? ' checked' : '') + '> <span>Arkalı önlü (iki yüz kalıp)</span></label>' +
      '<div class="two">' + inp('k_price', 'Fiyat (' + cur + ')', 'Örn. 450') + '<label class="f"><span>Fiyat türü</span><select name="k_unit"><option value="m2"' + (v.k_unit === 'm2' ? ' selected' : '') + '>m² fiyatı</option><option value="mt"' + (v.k_unit === 'mt' ? ' selected' : '') + '>Metre fiyatı (kırık ölçü)</option></select></label></div>' +
      '<div class="result" id="r_k"></div></div>' +
      '<div class="card"><h3>Beton metreküpü</h3>' +
      '<div class="three">' + inp('b_len', 'Uzunluk (m)', '35') + inp('b_w', 'En (cm)', '50') + inp('b_h', 'Yükseklik (cm)', '70') + '</div>' +
      '<div class="three">' + inp('b_n', 'Adet', '1') + inp('b_fire', 'Fire (%)', '3') + inp('b_mix', 'Mikser (m³)', '10') + '</div>' +
      '<p class="muted small" style="margin-top:0">Kolon için uzunluğa kolon boyunu, adede kolon sayısını yazın. Döşemede en = döşeme genişliği, yükseklik = kalınlık.</p>' +
      '<div class="result" id="r_b"></div></div>' +
      '<div class="card"><h3>Gönye (köşegen) kontrolü</h3>' +
      '<div class="two">' + inp('g_a', 'Bina eni (m)', '10') + inp('g_b', 'Bina boyu (m)', '15') + '</div>' +
      '<div class="result" id="r_g"></div>' +
      '<p class="muted small">İki köşegen birbirine eşitse köşeler 90°\'dir. İlk köşeyi kurmak için bir ipe 3 m, diğerine 4 m işaretleyin; iki işaret arası 5 m olmalı. Büyük binada 6-8-10 kullanın.</p></div>';
  }
  function calcUpdate(el) {
    var v = {};
    $$('input[name],select[name]', el).forEach(function (i) { v[i.name] = i.type === 'checkbox' ? i.checked : i.value; });
    try { localStorage.setItem(CALC_KEY, JSON.stringify(v)); } catch (e) {}
    var len = num(v.k_len), hh = num(v.k_h), faces = v.k_two ? 2 : 1, tl = len * faces, m2 = tl * hh, price = num(v.k_price);
    var tut = v.k_unit === 'mt' ? tl * price : m2 * price;
    $('#r_k', el).innerHTML = '<div class="v">' + fmtN(m2) + ' m²</div><div class="l">' + fmtN(len) + ' m × ' + faces + ' yüz = ' + fmtN(tl) + ' m kalıp · × ' + fmtN(hh) + ' m yükseklik</div>' +
      (price ? '<div class="v" style="margin-top:8px">' + money(tut) + '</div><div class="l">' + (v.k_unit === 'mt' ? fmtN(tl) + ' m × ' + money(price) + ' (metre fiyatı)' : fmtN(m2) + ' m² × ' + money(price)) + '</div>' : '');
    var m3 = num(v.b_len) * num(v.b_w) / 100 * num(v.b_h) / 100 * (num(v.b_n) || 1), ord = m3 * (1 + num(v.b_fire) / 100), mix = num(v.b_mix) || 10;
    $('#r_b', el).innerHTML = '<div class="v">' + fmtN(m3) + ' m³</div><div class="l">Fireli sipariş: <b>' + fmtN(Math.ceil(ord * 2) / 2, 1) + ' m³</b> · ' + (ord ? Math.ceil(ord / mix) : 0) + ' mikser (' + fmtN(mix, 1) + ' m³\'lük)</div>';
    var a = num(v.g_a), b2 = num(v.g_b), dg = Math.sqrt(a * a + b2 * b2);
    $('#r_g', el).innerHTML = '<div class="v">' + fmtN(dg, 3) + ' m</div><div class="l">Her iki köşegen de bu ölçüde olmalı (≈ ' + fmtN(Math.round(dg * 100), 0) + ' cm)</div>';
  }
  VIEWS.tools = function (el) {
    var mode = state.toolMode || 'wx';
    el.innerHTML = seg([['wx', '☁ Hava durumu'], ['calc', '📐 Hesaplar']], mode, 'data-tm') + (mode === 'wx' ? wxView() : calcView());
    $$('[data-tm]', el).forEach(function (b) { b.onclick = function () { state.toolMode = b.dataset.tm; render(); }; });
    if (mode === 'calc') {
      calcUpdate(el);
      $$('input,select', el).forEach(function (i) { i.addEventListener('input', function () { calcUpdate(el); }); i.addEventListener('change', function () { calcUpdate(el); }); });
      return;
    }
    if (WX.loc && !WX.loading && (!WX.data || Date.now() - WX.at > 30 * 60000) && !WX.err) wxFetch();
    $$('[data-wx]', el).forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.wx === 'loc') wxLocSheet();
        else { WX.err = ''; WX.data = null; wxFetch(); render(); }
      };
    });
    $$('[data-day]', el).forEach(function (b) { b.onclick = function () { WX.day = +b.dataset.day; render(); }; });
  };

  // ---------- Demo data ----------
  function buildDemo() {
    var d0 = { sites: [], workers: [], att: {}, payments: [], expenses: [] };
    var s1 = { id: uid(), name: 'Merkez Konut Projesi', employer: 'Yıldız Yapı', address: 'Ataşehir / İstanbul', start: addDays(today(), -60), status: 'active', budget: 2500000, note: '' };
    var s2 = { id: uid(), name: 'Sanayi Deposu', employer: 'Demir Lojistik', address: 'Gebze / Kocaeli', start: addDays(today(), -30), status: 'active', budget: 900000, note: '' };
    d0.sites.push(s1, s2);
    var people = [['Ahmet Yılmaz', 'Usta', s1, 'daily', 2200], ['Mehmet Kaya', 'Kalfa', s1, 'daily', 1700], ['Ali Demir', 'Düz işçi', s1, 'daily', 1300],
      ['Hasan Çelik', 'Operatör', s2, 'monthly', 42000], ['Mustafa Şahin', 'Düz işçi', s2, 'daily', 1300], ['Emre Aydın', 'Formen', s1, 'monthly', 55000]];
    var ws = people.map(function (p, i) {
      var w = { id: uid(), name: p[0], role: p[1], site: p[2].id, payType: p[3], wage: p[4], otRate: '', phone: '0555 000 00 ' + pad(i + 10), tc: '', iban: '', start: addDays(today(), -60), note: '', active: true };
      d0.workers.push(w); return w;
    });
    var start = parseYmd(thisMonth() + '-01'), end = parseYmd(today());
    for (var d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      var ds = ymd(d), wd = d.getDay();
      d0.att[ds] = {};
      ws.forEach(function (w, i) {
        var r = (d.getDate() * 7 + i * 13) % 20;
        var s = wd === 0 ? 'H' : r === 0 ? 'X' : r === 1 ? 'Y' : r === 2 && i === 2 ? 'R' : 'T';
        d0.att[ds][w.id] = { s: s, m: (s === 'T' && r > 16) ? 2 : 0, site: w.site };
      });
    }
    var ym = thisMonth();
    d0.payments.push({ id: uid(), worker: ws[0].id, type: 'avans', amount: 5000, date: ym + '-05', note: 'Kira için', method: 'Nakit', site: s1.id, created: 1 });
    d0.payments.push({ id: uid(), worker: ws[2].id, type: 'avans', amount: 2000, date: ym + '-08', note: '', method: 'Nakit', site: s1.id, created: 2 });
    d0.payments.push({ id: uid(), worker: ws[3].id, type: 'prim', amount: 3000, date: ym + '-10', note: 'Performans', method: 'Havale/EFT', site: s2.id, created: 3 });
    [['Malzeme', 18500, 'Çimento ve demir', s1], ['Yemek', 4200, 'Öğle yemekleri', s1], ['Yakıt', 6300, 'İş makinesi mazot', s2], ['Ekipman', 3500, 'Kalıp malzemesi', s1], ['Ulaşım', 2400, 'Servis', s2]].forEach(function (e, i) {
      d0.expenses.push({ id: uid(), date: ym + '-' + pad(Math.min(2 + i * 3, new Date().getDate())), site: e[3].id, cat: e[0], amount: e[1], desc: e[2], payMethod: 'Nakit', supplier: '', created: i, by: S.user.uid, byName: S.me.name });
    });
    return d0;
  }

  // ---------- Otomatik güncelleme (web): yeni sürüm yayınlandıysa sayfayı yeni adresle yeniden yükle ----------
  function checkUpdate() {
    if (window.AndroidApp || !window.fetch || location.protocol === 'file:') return;
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.v || j.v === VERSION) return;
      var a = document.activeElement;
      if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return; // yazarken bozma
      if (sessionStorage.getItem('akp_upd') === j.v) return; // döngüye girmesin
      sessionStorage.setItem('akp_upd', j.v);
      location.replace(location.pathname + '?v=' + encodeURIComponent(j.v));
    }).catch(function () {});
  }
  checkUpdate();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkUpdate(); });

  // ---------- Boot ----------
  $('#backBtn').onclick = function () { window.appBack(); };
  $('#sheetClose').onclick = closeSheet;
  $('.sheet-backdrop').onclick = closeSheet;
  if (!FB || !CFG.firebase || !CFG.firebase.apiKey) { showSetupNeeded(); return; }
  loading('Bağlanıyor…');
  FB.onAuthStateChanged(FB.auth, function (u) {
    if (S.registering) return;
    if (u && S.user && u.uid === S.user.uid && S.ready) return;
    boot(u);
  });
  window.__AKP = { S: S, db: function () { return db; } }; // test/teşhis için
})();
