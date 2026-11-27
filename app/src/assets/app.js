/* AK Puantaj — şantiye puantaj, personel ve maliyet takibi (çevrimdışı) */
(function () {
  'use strict';

  // ---------- Storage ----------
  var KEY = 'akp_data_v1';
  var DEFAULT_SETTINGS = {
    company: 'Firmam',
    currency: '₺',
    hours: 8,          // günlük çalışma saati
    otMult: 1.5,       // fazla mesai çarpanı
    monthDiv: 30,      // aylık maaştan günlük hesap böleni
    paidWeekendDaily: false // yevmiyelilerde hafta tatili ücretli mi
  };
  var db;

  function emptyDb() {
    return { v: 1, settings: Object.assign({}, DEFAULT_SETTINGS), sites: [], workers: [], att: {}, payments: [], expenses: [] };
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      db = raw ? JSON.parse(raw) : emptyDb();
    } catch (e) { db = emptyDb(); }
    db.settings = Object.assign({}, DEFAULT_SETTINGS, db.settings || {});
    ['sites', 'workers', 'payments', 'expenses'].forEach(function (k) { if (!Array.isArray(db[k])) db[k] = []; });
    if (!db.att || typeof db.att !== 'object') db.att = {};
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { toast('Kayıt hatası: ' + e.message); }
  }

  // ---------- Helpers ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { var n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; }
  function round2(n) { return Math.round(n * 100) / 100; }
  function money(n) {
    var v = round2(n || 0);
    var s = v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return s + ' ' + db.settings.currency;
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
  function byName(a, b) { return a.name.localeCompare(b.name, 'tr'); }
  function site(id) { for (var i = 0; i < db.sites.length; i++) if (db.sites[i].id === id) return db.sites[i]; return null; }
  function worker(id) { for (var i = 0; i < db.workers.length; i++) if (db.workers[i].id === id) return db.workers[i]; return null; }
  function siteName(id) { var s = site(id); return s ? s.name : 'Şantiye yok'; }

  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2200);
  }

  // ---------- Attendance statuses ----------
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
  var ROLES = ['Usta', 'Kalfa', 'Düz işçi', 'Operatör', 'Formen', 'Şoför', 'Mühendis', 'Teknisyen', 'Diğer'];

  function getAtt(date, wid) { return (db.att[date] && db.att[date][wid]) || null; }
  function setAtt(date, wid, patch) {
    if (!db.att[date]) db.att[date] = {};
    var cur = db.att[date][wid] || {};
    var w = worker(wid);
    var next = Object.assign({}, cur, patch);
    if (!next.site && w) next.site = w.site || '';
    if (!next.s && !num(next.m) && !next.n) delete db.att[date][wid];
    else db.att[date][wid] = next;
    if (!Object.keys(db.att[date]).length) delete db.att[date];
    save();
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
  // Summary for worker within a month; optional siteId restricts entries to that site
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
      if (p.worker !== w.id || p.date.slice(0, 7) !== ym) return;
      if (siteId && p.site && p.site !== siteId) return;
      r[p.type] = (r[p.type] || 0) + num(p.amount);
    });
    r.earned = r.base + r.ot + r.prim - r.kesinti;
    r.paid = r.avans + r.odeme;
    r.balance = r.earned - r.paid;
    return r;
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
    repMode: 'workers', repMonth: thisMonth(), repSite: ''
  };
  var TITLES = { home: 'AK Puantaj', att: 'Puantaj', workers: 'Personel', money: 'Finans', reports: 'Raporlar', sites: 'Şantiyeler', settings: 'Ayarlar' };

  function go(tab, sub) {
    state.tab = tab; state.sub = sub || null;
    $$('#tabbar button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    render();
    window.scrollTo(0, 0);
  }
  function render() {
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
    if (state.sub) { go(state.tab); return true; }
    if (state.tab !== 'home') { go('home'); return true; }
    return false;
  };

  // ---------- Sheet (modal) ----------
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

  function siteOptions(sel, allLabel, onlyActive) {
    var h = allLabel ? '<option value="">' + esc(allLabel) + '</option>' : '';
    db.sites.slice().sort(byName).forEach(function (s) {
      if (onlyActive && s.status === 'closed' && s.id !== sel) return;
      h += '<option value="' + s.id + '"' + (s.id === sel ? ' selected' : '') + '>' + esc(s.name) + (s.status === 'closed' ? ' (kapalı)' : '') + '</option>';
    });
    return h;
  }
  function workerOptions(sel, onlyActive) {
    var h = '<option value="">Personel seçin</option>';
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
  function printPage(name) {
    if (window.AndroidApp) window.AndroidApp.print(name); else window.print();
  }
  function csv(rows) {
    return '﻿' + rows.map(function (r) {
      return r.map(function (c) {
        var s = String(c == null ? '' : c);
        return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(';');
    }).join('\r\n');
  }
  function csvNum(n) { return round2(n).toFixed(2).replace('.', ','); }

  window.onFileImported = function (text) {
    try {
      var data = JSON.parse(text);
      if (!data || !Array.isArray(data.workers) || !Array.isArray(data.sites)) throw new Error('Geçersiz yedek dosyası');
      confirmBox('Mevcut tüm veriler yedekteki verilerle değiştirilecek. Devam edilsin mi?', function () {
        localStorage.setItem(KEY, JSON.stringify(data)); load(); go('home'); toast('Yedek geri yüklendi');
      }, 'Geri yükle');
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
  // VIEWS
  // =====================================================================
  var VIEWS = {};

  // ---------- HOME ----------
  VIEWS.home = function (el) {
    setActions('<button class="icon-btn" data-go="settings" aria-label="Ayarlar">&#9881;</button>');
    $('[data-go]', $('#topActions')).onclick = function () { go('home', 'settings'); };
    var t = today(), ym = thisMonth();
    var activeWorkers = db.workers.filter(function (w) { return w.active; });
    var activeSites = db.sites.filter(function (s) { return s.status !== 'closed'; });
    var day = db.att[t] || {};
    var present = 0, absent = 0, marked = 0;
    activeWorkers.forEach(function (w) {
      var e = day[w.id]; if (!e || !e.s) return;
      marked++;
      if (e.s === 'T' || e.s === 'Y') present++; else absent++;
    });
    var m = siteMonth('', ym);
    var paidOut = 0;
    db.payments.forEach(function (p) { if (p.date.slice(0, 7) === ym && (p.type === 'avans' || p.type === 'odeme')) paidOut += num(p.amount); });

    var h = '';
    if (!db.workers.length && !db.sites.length) {
      h += '<div class="card"><h3>Hoş geldiniz 👋</h3><p class="muted">Başlamak için önce bir şantiye, ardından personel ekleyin. Uygulamayı denemek isterseniz örnek veri de yükleyebilirsiniz.</p>' +
        '<div class="btn-row"><button class="btn" data-act="newsite">Şantiye ekle</button><button class="btn ghost" data-act="demo">Örnek veri</button></div></div>';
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
      '</div></div>';

    // Site overview
    h += '<div class="card"><div class="row between"><h3>Şantiyeler</h3><button class="btn sm ghost" data-act="sites">Tümü</button></div>';
    if (!activeSites.length) h += '<p class="muted">Aktif şantiye yok.</p>';
    activeSites.slice(0, 5).forEach(function (s) {
      var sm = siteMonth(s.id, ym);
      var cnt = activeWorkers.filter(function (w) { return w.site === s.id; }).length;
      h += '<div class="list-item" data-site="' + s.id + '"><div class="avatar">🏗</div><div class="grow"><div class="bold ellipsis">' + esc(s.name) + '</div><div class="muted">' + cnt + ' personel · bu ay ' + money(sm.total) + '</div></div></div>';
    });
    h += '</div>';

    // Recent
    var recent = [];
    db.expenses.forEach(function (x) { recent.push({ d: x.date, c: x.created || 0, t: x.cat + (x.desc ? ' – ' + x.desc : ''), s: siteName(x.site), a: -num(x.amount) }); });
    db.payments.forEach(function (p) { var w = worker(p.worker); recent.push({ d: p.date, c: p.created || 0, t: PAY_TYPES[p.type] + ' · ' + (w ? w.name : '?'), s: p.note || '', a: (p.type === 'prim' || p.type === 'kesinti') ? 0 : -num(p.amount), raw: num(p.amount) }); });
    recent.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : b.c - a.c; });
    h += '<div class="card"><h3>Son hareketler</h3>';
    if (!recent.length) h += '<p class="muted">Henüz kayıt yok.</p>';
    recent.slice(0, 6).forEach(function (r) {
      h += '<div class="list-item"><div class="grow"><div class="ellipsis">' + esc(r.t) + '</div><div class="muted small">' + shortDate(r.d) + (r.s ? ' · ' + esc(r.s) : '') + '</div></div><div class="bold">' + money(r.raw != null ? r.raw : -r.a) + '</div></div>';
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
        else if (a === 'newsite') siteForm();
        else if (a === 'demo') { loadDemo(); render(); toast('Örnek veriler yüklendi'); }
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
      var cnt = db.workers.filter(function (w) { return w.active && w.site === s.id; }).length;
      var sm = siteMonth(s.id, ym);
      h += '<div class="list-item" data-id="' + s.id + '"><div class="avatar">🏗</div><div class="grow"><div class="row"><span class="bold ellipsis grow">' + esc(s.name) + '</span>' +
        (s.status === 'closed' ? '<span class="chip red">Kapalı</span>' : '<span class="chip green">Aktif</span>') + '</div>' +
        '<div class="muted ellipsis">' + (s.address ? esc(s.address) + ' · ' : '') + cnt + ' personel · ' + money(sm.total) + '</div></div></div>';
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
          if (id) Object.assign(s, v); else { v.id = uid(); db.sites.push(v); }
          save(); closeSheet(); render(); toast('Şantiye kaydedildi');
        };
        if (id) $('[data-del]', b).onclick = function () {
          confirmBox('"' + s.name + '" silinsin mi? Bu şantiyeye bağlı giderler de silinir; personel kayıtları korunur.', function () {
            db.sites = db.sites.filter(function (x) { return x.id !== id; });
            db.expenses = db.expenses.filter(function (x) { return x.site !== id; });
            db.workers.forEach(function (w) { if (w.site === id) w.site = ''; });
            save(); render(); toast('Şantiye silindi');
          });
        };
      });
  }
  function siteDetail(id) {
    var s = site(id); if (!s) return;
    var ym = thisMonth(), sm = siteMonth(id, ym);
    var ws = db.workers.filter(function (w) { return w.active && w.site === id; }).sort(byName);
    var total = 0;
    db.expenses.forEach(function (x) { if (x.site === id) total += num(x.amount); });
    var h = '<p class="muted">' + (s.employer ? esc(s.employer) + ' · ' : '') + (s.address ? esc(s.address) : '') + '</p>' +
      '<div class="stats"><div class="stat"><div class="l">Bu ay işçilik</div><div class="v" style="font-size:17px">' + money(sm.labor) + '</div></div>' +
      '<div class="stat"><div class="l">Bu ay gider</div><div class="v" style="font-size:17px">' + money(sm.exp) + '</div></div>' +
      '<div class="stat"><div class="l">Toplam gider (tüm zamanlar)</div><div class="v" style="font-size:17px">' + money(total) + '</div></div>' +
      '<div class="stat"><div class="l">Bütçe</div><div class="v" style="font-size:17px">' + (num(s.budget) ? money(num(s.budget)) : '—') + '</div></div></div>' +
      '<h3>Personel (' + ws.length + ')</h3>' +
      (ws.length ? ws.map(function (w) { return '<div class="list-item"><div class="avatar">' + esc(initials(w.name)) + '</div><div class="grow"><div class="bold">' + esc(w.name) + '</div><div class="muted">' + esc(w.role || '') + '</div></div></div>'; }).join('') : '<p class="muted">Bu şantiyeye atanmış personel yok.</p>') +
      '<div class="btn-row"><button class="btn ghost" data-att>Puantaj</button><button class="btn ghost" data-rep>Rapor</button><button class="btn" data-edit>Düzenle</button></div>';
    openSheet(s.name, h, function (b) {
      $('[data-edit]', b).onclick = function () { siteForm(id); };
      $('[data-att]', b).onclick = function () { closeSheet(); state.attSite = id; go('att'); };
      $('[data-rep]', b).onclick = function () { closeSheet(); state.repSite = id; state.repMode = 'sites'; go('reports'); };
    });
  }
  function formVals(root) {
    var v = {};
    $$('input[name],select[name],textarea[name]', root).forEach(function (i) { v[i.name] = i.type === 'checkbox' ? i.checked : i.value; });
    return v;
  }

  // ---------- WORKERS ----------
  VIEWS.workers = function (el) {
    fab(function () { workerForm(); });
    var h = '<input id="wSearch" placeholder="🔍 Personel ara…" value="' + esc(state.wSearch) + '" style="margin-bottom:10px">' +
      seg([['active', 'Aktif'], ['passive', 'Ayrılan'], ['all', 'Tümü']], state.wFilter, 'data-f') + '<div id="wList"></div>';
    el.innerHTML = h;
    function list() {
      var q = state.wSearch.toLocaleLowerCase('tr-TR');
      var ws = db.workers.filter(function (w) {
        if (state.wFilter === 'active' && !w.active) return false;
        if (state.wFilter === 'passive' && w.active) return false;
        return !q || (w.name + ' ' + (w.role || '') + ' ' + siteName(w.site)).toLocaleLowerCase('tr-TR').indexOf(q) >= 0;
      }).sort(byName);
      if (!ws.length) { $('#wList').innerHTML = emptyBox('👷', db.workers.length ? 'Sonuç bulunamadı.' : 'Henüz personel eklenmedi.<br>Sağ alttaki + ile ekleyin.'); return; }
      var ym = thisMonth();
      $('#wList').innerHTML = '<div class="card">' + ws.map(function (w) {
        var r = workerMonth(w, ym);
        return '<div class="list-item" data-id="' + w.id + '"><div class="avatar">' + esc(initials(w.name)) + '</div><div class="grow"><div class="row"><span class="bold ellipsis grow">' + esc(w.name) + '</span>' +
          '<span class="' + (r.balance > 0.004 ? 'neg' : 'pos') + ' small bold">' + money(r.balance) + '</span></div>' +
          '<div class="muted ellipsis">' + esc(w.role || '—') + ' · ' + esc(siteName(w.site)) + ' · ' + (w.payType === 'monthly' ? 'Aylık ' : 'Yevmiye ') + money(num(w.wage)) + '</div></div></div>';
      }).join('') + '</div><p class="muted small center">Sağdaki tutar bu ayki kalan alacağıdır.</p>';
      $$('[data-id]', $('#wList')).forEach(function (b) { b.onclick = function () { workerDetail(b.dataset.id); }; });
    }
    $('#wSearch').oninput = function () { state.wSearch = this.value; list(); };
    $$('[data-f]', el).forEach(function (b) { b.onclick = function () { state.wFilter = b.dataset.f; render(); }; });
    list();
  };

  function workerForm(id) {
    var w = id ? worker(id) : { name: '', tc: '', phone: '', role: 'Düz işçi', site: state.attSite || (db.sites[0] && db.sites[0].id) || '', payType: 'daily', wage: '', otRate: '', start: today(), iban: '', note: '', active: true };
    openSheet(id ? 'Personeli düzenle' : 'Yeni personel',
      '<label class="f"><span>Ad soyad *</span><input name="name" value="' + esc(w.name) + '"></label>' +
      '<div class="two"><label class="f"><span>Telefon</span><input type="tel" name="phone" value="' + esc(w.phone) + '"></label>' +
      '<label class="f"><span>TC kimlik no</span><input inputmode="numeric" maxlength="11" name="tc" value="' + esc(w.tc) + '"></label></div>' +
      '<div class="two"><label class="f"><span>Görev</span><select name="role">' + ROLES.map(function (r) { return '<option' + (r === w.role ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Şantiye</span><select name="site"><option value="">—</option>' + siteOptions(w.site, '', true).replace(/^<option value="">.*?<\/option>/, '') + '</select></label></div>' +
      '<div class="two"><label class="f"><span>Ücret tipi</span><select name="payType"><option value="daily"' + (w.payType !== 'monthly' ? ' selected' : '') + '>Günlük yevmiye</option><option value="monthly"' + (w.payType === 'monthly' ? ' selected' : '') + '>Aylık maaş</option></select></label>' +
      '<label class="f"><span>Ücret (' + esc(db.settings.currency) + ') *</span><input type="number" inputmode="decimal" name="wage" value="' + esc(w.wage) + '"></label></div>' +
      '<div class="two"><label class="f"><span>Mesai saat ücreti</span><input type="number" inputmode="decimal" name="otRate" value="' + esc(w.otRate) + '" placeholder="Otomatik"></label>' +
      '<label class="f"><span>İşe giriş</span><input type="date" name="start" value="' + esc(w.start) + '"></label></div>' +
      '<label class="f"><span>IBAN</span><input name="iban" value="' + esc(w.iban) + '" placeholder="TR.."></label>' +
      '<label class="f"><span>Not</span><textarea name="note" rows="2">' + esc(w.note) + '</textarea></label>' +
      '<label class="row" style="margin-bottom:6px"><input type="checkbox" name="active" style="width:auto"' + (w.active ? ' checked' : '') + '> <span>Aktif çalışıyor</span></label>' +
      '<p class="muted small">Mesai saat ücreti boş bırakılırsa: günlük ücret ÷ ' + db.settings.hours + ' saat × ' + db.settings.otMult + ' olarak hesaplanır.</p>' +
      '<div class="btn-row">' + (id ? '<button class="btn danger" data-del>Sil</button>' : '') + '<button class="btn" data-save>Kaydet</button></div>',
      function (b) {
        $('[data-save]', b).onclick = function () {
          var v = formVals(b);
          if (!v.name.trim()) { toast('Ad soyad gerekli'); return; }
          if (!(num(v.wage) > 0)) { toast('Ücret girin'); return; }
          if (id) Object.assign(w, v); else { v.id = uid(); db.workers.push(v); }
          save(); closeSheet(); render(); toast('Personel kaydedildi');
        };
        if (id) $('[data-del]', b).onclick = function () {
          confirmBox('"' + w.name + '" ve tüm puantaj / ödeme kayıtları silinsin mi? (Sadece işten ayrıldıysa "Aktif" işaretini kaldırmanız önerilir.)', function () {
            db.workers = db.workers.filter(function (x) { return x.id !== id; });
            db.payments = db.payments.filter(function (x) { return x.worker !== id; });
            Object.keys(db.att).forEach(function (d) { delete db.att[d][id]; if (!Object.keys(db.att[d]).length) delete db.att[d]; });
            save(); render(); toast('Personel silindi');
          });
        };
      });
  }

  function workerDetail(id, ym) {
    var w = worker(id); if (!w) return;
    ym = ym || thisMonth();
    var r = workerMonth(w, ym);
    var pays = db.payments.filter(function (p) { return p.worker === id && p.date.slice(0, 7) === ym; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var h = '<div class="row" style="margin-bottom:8px"><div class="avatar">' + esc(initials(w.name)) + '</div><div class="grow"><div class="bold">' + esc(w.role || '') + ' · ' + esc(siteName(w.site)) + '</div>' +
      '<div class="muted">' + (w.payType === 'monthly' ? 'Aylık maaş ' : 'Günlük yevmiye ') + money(num(w.wage)) + ' · Mesai ' + money(otRate(w)) + '/saat</div></div>' +
      (w.phone ? '<button class="btn sm ghost" data-call>📞</button>' : '') + '</div>' +
      '<div class="datebar"><button class="btn ghost" data-m="-1">‹</button><div class="grow bold" style="text-align:center">' + monthLabel(ym) + '</div><button class="btn ghost" data-m="1">›</button></div>' +
      '<table class="rep">' +
      '<tr><td>Tam gün / Yarım gün</td><td>' + r.T + ' / ' + r.Y + '</td></tr>' +
      '<tr><td>Gelmedi / İzinli / Raporlu / Tatil</td><td>' + r.X + ' / ' + r.I + ' / ' + r.R + ' / ' + r.H + '</td></tr>' +
      '<tr><td>Ücretli gün</td><td>' + round2(r.paidDays) + '</td></tr>' +
      '<tr><td>Gün ücreti tutarı</td><td>' + money(r.base) + '</td></tr>' +
      '<tr><td>Fazla mesai (' + round2(r.otHours) + ' saat)</td><td>' + money(r.ot) + '</td></tr>' +
      '<tr><td>Prim / Kesinti</td><td>' + money(r.prim) + ' / ' + money(r.kesinti) + '</td></tr>' +
      '<tr><td class="bold">Hakediş</td><td class="bold">' + money(r.earned) + '</td></tr>' +
      '<tr><td>Avans + ödenen</td><td>' + money(r.paid) + '</td></tr>' +
      '<tr><td class="bold">Kalan alacak</td><td class="bold ' + (r.balance > 0.004 ? 'neg' : 'pos') + '">' + money(r.balance) + '</td></tr>' +
      '</table>' +
      '<h3 style="margin-top:16px">Ödemeler</h3>' +
      (pays.length ? pays.map(function (p) {
        return '<div class="list-item" data-pay="' + p.id + '"><div class="grow"><div>' + PAY_TYPES[p.type] + '</div><div class="muted small">' + shortDate(p.date) + (p.note ? ' · ' + esc(p.note) : '') + '</div></div><div class="bold">' + money(num(p.amount)) + '</div></div>';
      }).join('') : '<p class="muted">Bu ay ödeme yok.</p>') +
      '<div class="btn-row"><button class="btn ghost" data-share>Paylaş</button><button class="btn ghost" data-edit>Düzenle</button><button class="btn" data-addpay>+ Ödeme</button></div>';
    openSheet(w.name, h, function (b) {
      $$('[data-m]', b).forEach(function (x) { x.onclick = function () { workerDetail(id, addMonths(ym, +x.dataset.m)); }; });
      $('[data-edit]', b).onclick = function () { workerForm(id); };
      $('[data-addpay]', b).onclick = function () { paymentForm(null, id); };
      if (w.phone) $('[data-call]', b).onclick = function () { if (window.AndroidApp) window.AndroidApp.call(w.phone); else location.href = 'tel:' + w.phone; };
      $$('[data-pay]', b).forEach(function (x) { x.onclick = function () { paymentForm(x.dataset.pay); }; });
      $('[data-share]', b).onclick = function () {
        shareText(w.name + ' – ' + monthLabel(ym), db.settings.company + '\n' + w.name + ' – ' + monthLabel(ym) + ' hakediş özeti\n' +
          'Ücretli gün: ' + round2(r.paidDays) + ' (Tam ' + r.T + ', Yarım ' + r.Y + ')\n' +
          'Fazla mesai: ' + round2(r.otHours) + ' saat = ' + money(r.ot) + '\n' +
          'Hakediş: ' + money(r.earned) + '\nÖdenen/avans: ' + money(r.paid) + '\nKalan: ' + money(r.balance));
      };
    });
  }

  // ---------- ATTENDANCE ----------
  VIEWS.att = function (el) {
    var h = seg([['day', 'Günlük'], ['month', 'Aylık çizelge']], state.attMode, 'data-mode');
    el.innerHTML = h + '<div id="attBody"></div>';
    $$('[data-mode]', el).forEach(function (b) { b.onclick = function () { state.attMode = b.dataset.mode; render(); }; });
    if (state.attMode === 'day') attDay($('#attBody')); else attMonth($('#attBody'));
  };

  function attWorkers(siteId, date) {
    return db.workers.filter(function (w) {
      var e = date ? getAtt(date, w.id) : null;
      if (siteId) {
        if (e && e.site) return e.site === siteId;
        return w.site === siteId && (w.active || e);
      }
      return w.active || e;
    }).sort(byName);
  }

  function attDay(el) {
    var d = state.attDate;
    var ws = attWorkers(state.attSite, d);
    var h = '<div class="datebar"><button class="btn ghost" data-d="-1">‹</button><input type="date" id="attDate" value="' + d + '"><button class="btn ghost" data-d="1">›</button></div>' +
      '<div class="muted" style="margin:-6px 0 8px;text-align:center">' + dateLabel(d) + (d === today() ? ' · Bugün' : '') + '</div>' +
      '<select id="attSite" style="margin-bottom:10px">' + siteOptions(state.attSite, 'Tüm şantiyeler') + '</select>';
    if (!ws.length) {
      el.innerHTML = h + emptyBox('👷', 'Bu şantiyede aktif personel yok.');
    } else {
      var cnt = { T: 0, Y: 0, X: 0, I: 0, R: 0, H: 0, none: 0 };
      ws.forEach(function (w) { var e = getAtt(d, w.id); if (e && e.s) cnt[e.s]++; else cnt.none++; });
      h += '<div class="card row between" style="padding:10px 14px"><span class="small">✓ ' + cnt.T + ' tam · ½ ' + cnt.Y + ' · ✗ ' + cnt.X + ' · İzin/Rapor ' + (cnt.I + cnt.R) + ' · Boş ' + cnt.none + '</span></div>' +
        '<div class="btn-row no-print" style="margin:0 0 12px"><button class="btn sm" data-all="T">Hepsi Tam</button><button class="btn sm ghost" data-all="H">Hepsi Tatil</button><button class="btn sm ghost" data-all="">Temizle</button><button class="btn sm ghost" data-copy>Dünü kopyala</button></div>';
      ws.forEach(function (w) {
        var e = getAtt(d, w.id) || {};
        h += '<div class="card" data-w="' + w.id + '"><div class="row"><div class="avatar">' + esc(initials(w.name)) + '</div><div class="grow"><div class="bold ellipsis">' + esc(w.name) + '</div><div class="muted small ellipsis">' + esc(w.role || '') + (state.attSite ? '' : ' · ' + esc(siteName(e.site || w.site))) + '</div></div></div>' +
          '<div class="st-group">' + Object.keys(STATUS).map(function (k) { return '<button class="st ' + k + (e.s === k ? ' on' : '') + '" data-s="' + k + '">' + STATUS[k].label + '</button>'; }).join('') + '</div>' +
          '<div class="ot"><span class="muted small">Mesai</span><input type="number" inputmode="decimal" min="0" step="0.5" data-ot value="' + (num(e.m) ? e.m : '') + '" placeholder="saat"><input class="note" data-note value="' + esc(e.n || '') + '" placeholder="Not"></div></div>';
      });
      el.innerHTML = h;
    }
    $('#attDate').onchange = function () { if (this.value) { state.attDate = this.value; render(); } };
    $$('[data-d]', el).forEach(function (b) { b.onclick = function () { state.attDate = addDays(state.attDate, +b.dataset.d); render(); }; });
    $('#attSite').onchange = function () { state.attSite = this.value; render(); };
    $$('[data-w]', el).forEach(function (card) {
      var wid = card.dataset.w;
      $$('[data-s]', card).forEach(function (b) {
        b.onclick = function () {
          var cur = getAtt(d, wid);
          var s = (cur && cur.s === b.dataset.s) ? '' : b.dataset.s;
          setAtt(d, wid, { s: s, site: (cur && cur.site) || state.attSite || (worker(wid).site || '') });
          render();
        };
      });
      $('[data-ot]', card).onchange = function () { setAtt(d, wid, { m: num(this.value) }); };
      $('[data-note]', card).onchange = function () { setAtt(d, wid, { n: this.value.trim() }); };
    });
    $$('[data-all]', el).forEach(function (b) {
      b.onclick = function () {
        ws.forEach(function (w) { var cur = getAtt(d, w.id); setAtt(d, w.id, { s: b.dataset.all, site: (cur && cur.site) || state.attSite || w.site || '' }); });
        render(); toast(b.dataset.all ? 'Tümü işaretlendi' : 'Temizlendi');
      };
    });
    var cp = $('[data-copy]', el);
    if (cp) cp.onclick = function () {
      var prev = addDays(d, -1), n = 0;
      ws.forEach(function (w) { var e = getAtt(prev, w.id); if (e && e.s) { setAtt(d, w.id, { s: e.s, site: e.site }); n++; } });
      render(); toast(n ? n + ' kayıt kopyalandı' : 'Önceki günde kayıt yok');
    };
  }

  function attMonth(el) {
    var ym = state.attMonth, n = daysInMonth(ym);
    var ws = db.workers.filter(function (w) {
      if (state.attSite) {
        if (w.site === state.attSite && w.active) return true;
        for (var d = 1; d <= n; d++) { var e = getAtt(ym + '-' + pad(d), w.id); if (e && e.site === state.attSite) return true; }
        return false;
      }
      if (w.active) return true;
      for (var k = 1; k <= n; k++) if (getAtt(ym + '-' + pad(k), w.id)) return true;
      return false;
    }).sort(byName);
    var h = '<div class="datebar"><button class="btn ghost" data-m="-1">‹</button><input type="month" id="attMonth" value="' + ym + '"><button class="btn ghost" data-m="1">›</button></div>' +
      '<select id="attSite" style="margin-bottom:10px">' + siteOptions(state.attSite, 'Tüm şantiyeler') + '</select>' +
      '<div class="legend">' + Object.keys(STATUS).map(function (k) { return '<span style="--c:' + STATUS[k].color + '">' + STATUS[k].short + ' ' + STATUS[k].label + '</span>'; }).join('') + '</div>' +
      '<p class="muted small" style="margin-top:-4px">Hücreye dokunarak durumu değiştirin. Uzun basarak mesai/not girin.</p>';
    if (!ws.length) { el.innerHTML = h + emptyBox('📅', 'Gösterilecek personel yok.'); }
    else {
      h += '<div class="grid-wrap"><table class="grid"><thead><tr><th class="name">Personel</th>';
      for (var d = 1; d <= n; d++) { var wd = parseYmd(ym + '-' + pad(d)).getDay(); h += '<th class="' + (wd === 0 || wd === 6 ? 'we' : '') + '">' + d + '<br><span style="font-weight:400;font-size:9px">' + WD[wd].slice(0, 2) + '</span></th>'; }
      h += '<th>Gün</th><th>Msi</th></tr></thead><tbody>';
      ws.forEach(function (w) {
        var r = workerMonth(w, ym, state.attSite);
        h += '<tr><td class="name">' + esc(w.name) + '</td>';
        for (var d = 1; d <= n; d++) {
          var e = getAtt(ym + '-' + pad(d), w.id);
          var other = e && state.attSite && e.site && e.site !== state.attSite;
          var s = e && e.s && !other ? e.s : '';
          h += '<td class="' + (s ? 'c ' + s : '') + '" data-w="' + w.id + '" data-day="' + d + '"' + (other ? ' style="background:#f1f5f9" title="Başka şantiye"' : '') + '>' + (s ? STATUS[s].short : (other ? '·' : '')) + (e && num(e.m) && !other ? '<sup>+</sup>' : '') + '</td>';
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
        if (e && state.attSite && e.site && e.site !== state.attSite) { toast('Bu gün başka şantiyede: ' + siteName(e.site)); return; }
        var cur = e && e.s ? e.s : '';
        var next = CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];
        setAtt(date, wid, { s: next, site: (e && e.site) || state.attSite || worker(wid).site || '' });
        var sx = window.scrollX, wrap = $('.grid-wrap'), sl = wrap ? wrap.scrollLeft : 0, sy = window.scrollY;
        render();
        var w2 = $('.grid-wrap'); if (w2) w2.scrollLeft = sl; window.scrollTo(sx, sy);
      });
    });
    var wrap = $('.grid-wrap');
    if (wrap && ym === thisMonth()) wrap.scrollLeft = Math.max(0, (new Date().getDate() - 6) * 27);
  }

  function cellEdit(date, wid) {
    var w = worker(wid), e = getAtt(date, wid) || {};
    openSheet(w.name + ' · ' + shortDate(date),
      '<div class="st-group" style="margin-bottom:12px">' + Object.keys(STATUS).map(function (k) { return '<button class="st ' + k + (e.s === k ? ' on' : '') + '" data-s="' + k + '">' + STATUS[k].label + '</button>'; }).join('') + '</div>' +
      '<div class="two"><label class="f"><span>Fazla mesai (saat)</span><input type="number" inputmode="decimal" name="m" value="' + (num(e.m) || '') + '"></label>' +
      '<label class="f"><span>Şantiye</span><select name="site">' + siteOptions(e.site || w.site || '', '—') + '</select></label></div>' +
      '<label class="f"><span>Not</span><input name="n" value="' + esc(e.n || '') + '"></label>' +
      '<div class="btn-row"><button class="btn ghost" data-clear>Temizle</button><button class="btn" data-save>Kaydet</button></div>',
      function (b) {
        var sel = e.s || '';
        $$('[data-s]', b).forEach(function (x) {
          x.onclick = function () { sel = sel === x.dataset.s ? '' : x.dataset.s; $$('[data-s]', b).forEach(function (y) { y.classList.toggle('on', y.dataset.s === sel); }); };
        });
        $('[data-save]', b).onclick = function () { var v = formVals(b); setAtt(date, wid, { s: sel, m: num(v.m), n: v.n.trim(), site: v.site }); closeSheet(); render(); };
        $('[data-clear]', b).onclick = function () { setAtt(date, wid, { s: '', m: 0, n: '' }); closeSheet(); render(); };
      });
  }

  // ---------- MONEY (expenses + payments) ----------
  VIEWS.money = function (el) {
    var ym = state.moneyMonth;
    var h = seg([['exp', 'Giderler'], ['pay', 'Avans & Ödemeler']], state.moneyMode, 'data-mode') +
      '<div class="datebar"><button class="btn ghost" data-m="-1">‹</button><input type="month" id="mMonth" value="' + ym + '"><button class="btn ghost" data-m="1">›</button></div>' +
      '<select id="mSite" style="margin-bottom:10px">' + siteOptions(state.moneySite, 'Tüm şantiyeler') + '</select>';
    var total = 0, rows = '';
    if (state.moneyMode === 'exp') {
      fab(function () { expenseForm(); });
      var xs = db.expenses.filter(function (x) { return x.date.slice(0, 7) === ym && (!state.moneySite || x.site === state.moneySite); })
        .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created || 0) - (a.created || 0); });
      var byCat = {};
      xs.forEach(function (x) {
        total += num(x.amount); byCat[x.cat] = (byCat[x.cat] || 0) + num(x.amount);
        rows += '<div class="list-item" data-x="' + x.id + '"><div class="avatar" style="background:#fef3c7;color:#92400e">' + esc(x.cat[0]) + '</div><div class="grow"><div class="ellipsis">' + esc(x.cat) + (x.desc ? ' – ' + esc(x.desc) : '') + '</div><div class="muted small ellipsis">' + shortDate(x.date) + ' · ' + esc(siteName(x.site)) + (x.payMethod ? ' · ' + esc(x.payMethod) : '') + '</div></div><div class="bold">' + money(num(x.amount)) + '</div></div>';
      });
      h += '<div class="stat blue" style="margin-bottom:12px"><div class="l">' + monthLabel(ym) + ' toplam gider</div><div class="v">' + money(total) + '</div></div>';
      var cats = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; });
      if (cats.length) h += '<div class="card"><h3>Kategoriler</h3>' + cats.map(function (c) {
        var pct = total ? byCat[c] / total * 100 : 0;
        return '<div style="margin-bottom:8px"><div class="row between small"><span>' + esc(c) + '</span><span class="bold">' + money(byCat[c]) + '</span></div><div style="height:6px;background:#e2e8f0;border-radius:3px"><div style="height:6px;border-radius:3px;background:var(--accent);width:' + pct.toFixed(1) + '%"></div></div></div>';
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
    var x = id ? db.expenses.filter(function (e) { return e.id === id; })[0] : { date: today(), site: state.moneySite || state.attSite || (db.sites[0] && db.sites[0].id) || '', cat: 'Malzeme', amount: '', desc: '', payMethod: 'Nakit', supplier: '' };
    if (!db.sites.length) { toast('Önce bir şantiye ekleyin'); siteForm(); return; }
    openSheet(id ? 'Gideri düzenle' : 'Yeni gider',
      '<div class="two"><label class="f"><span>Tarih</span><input type="date" name="date" value="' + esc(x.date) + '"></label>' +
      '<label class="f"><span>Tutar (' + esc(db.settings.currency) + ') *</span><input type="number" inputmode="decimal" name="amount" value="' + esc(x.amount) + '"></label></div>' +
      '<label class="f"><span>Şantiye *</span><select name="site">' + siteOptions(x.site, '', true) + '</select></label>' +
      '<div class="two"><label class="f"><span>Kategori</span><select name="cat">' + EXP_CATS.map(function (c) { return '<option' + (c === x.cat ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>Ödeme şekli</span><select name="payMethod">' + ['Nakit', 'Kart', 'Havale/EFT', 'Çek', 'Veresiye'].map(function (c) { return '<option' + (c === x.payMethod ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="f"><span>Firma / tedarikçi</span><input name="supplier" value="' + esc(x.supplier) + '"></label>' +
      '<label class="f"><span>Açıklama</span><input name="desc" value="' + esc(x.desc) + '" placeholder="Örn. 20 torba çimento"></label>' +
      '<div class="btn-row">' + (id ? '<button class="btn danger" data-del>Sil</button>' : '') + '<button class="btn" data-save>Kaydet</button></div>',
      function (b) {
        $('[data-save]', b).onclick = function () {
          var v = formVals(b);
          if (!(num(v.amount) > 0)) { toast('Tutar girin'); return; }
          if (!v.site) { toast('Şantiye seçin'); return; }
          v.amount = num(v.amount);
          if (id) Object.assign(x, v); else { v.id = uid(); v.created = Date.now(); db.expenses.push(v); }
          save(); closeSheet(); render(); toast('Gider kaydedildi');
        };
        if (id) $('[data-del]', b).onclick = function () {
          confirmBox('Bu gider silinsin mi?', function () { db.expenses = db.expenses.filter(function (e) { return e.id !== id; }); save(); render(); });
        };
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
          if (id) Object.assign(p, v); else { v.id = uid(); v.created = Date.now(); db.payments.push(v); }
          save(); closeSheet(); render(); toast('Kaydedildi');
        };
        if (id) $('[data-del]', b).onclick = function () {
          confirmBox('Bu ödeme kaydı silinsin mi?', function () { db.payments = db.payments.filter(function (e) { return e.id !== id; }); save(); render(); });
        };
      });
  }

  // ---------- REPORTS ----------
  VIEWS.reports = function (el) {
    var ym = state.repMonth, sid = state.repSite;
    setActions('<button class="icon-btn" data-a="print" aria-label="PDF">&#128438;</button><button class="icon-btn" data-a="csv" aria-label="Excel">&#8681;</button><button class="icon-btn" data-a="share" aria-label="Paylaş">&#8682;</button>');
    var h = seg([['workers', 'Personel hakediş'], ['sites', 'Şantiye maliyet']], state.repMode, 'data-mode') +
      '<div class="no-print"><div class="datebar"><button class="btn ghost" data-m="-1">‹</button><input type="month" id="rMonth" value="' + ym + '"><button class="btn ghost" data-m="1">›</button></div>' +
      '<select id="rSite" style="margin-bottom:10px">' + siteOptions(sid, 'Tüm şantiyeler') + '</select></div>' +
      '<div class="print-head"><h2 style="margin:0">' + esc(db.settings.company) + '</h2><div>' + (state.repMode === 'workers' ? 'Personel hakediş raporu' : 'Şantiye maliyet raporu') + ' · ' + monthLabel(ym) + (sid ? ' · ' + esc(siteName(sid)) : '') + '</div></div>';
    var report = state.repMode === 'workers' ? workerReport(ym, sid) : siteReport(ym, sid);
    el.innerHTML = h + report.html;
    $$('[data-mode]', el).forEach(function (b) { b.onclick = function () { state.repMode = b.dataset.mode; render(); }; });
    $('#rMonth').onchange = function () { if (this.value) { state.repMonth = this.value; render(); } };
    $$('[data-m]', el).forEach(function (b) { b.onclick = function () { state.repMonth = addMonths(state.repMonth, +b.dataset.m); render(); }; });
    $('#rSite').onchange = function () { state.repSite = this.value; render(); };
    $$('[data-wid]', el).forEach(function (b) { b.onclick = function () { workerDetail(b.dataset.wid, ym); }; });
    var fname = (state.repMode === 'workers' ? 'hakedis_' : 'maliyet_') + ym + (sid ? '_' + siteName(sid).replace(/[^\wğüşöçıİĞÜŞÖÇ]+/g, '_') : '');
    $$('[data-a]', $('#topActions')).forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.a === 'print') printPage(fname);
        else if (b.dataset.a === 'csv') saveFile(fname + '.csv', 'text/csv', csv(report.rows));
        else shareText(fname, report.text);
      };
    });
  };

  function workerReport(ym, sid) {
    var ws = db.workers.slice().sort(byName).map(function (w) { return { w: w, r: workerMonth(w, ym, sid) }; })
      .filter(function (x) { var r = x.r; return r.paidDays || r.otHours || r.paid || r.prim || r.kesinti || r.X || r.I || r.R || r.H || (x.w.active && (!sid || x.w.site === sid)); });
    var tot = { days: 0, ot: 0, earned: 0, paid: 0, bal: 0 };
    var rows = [['Personel', 'Görev', 'Ücret tipi', 'Ücret', 'Tam', 'Yarım', 'Gelmedi', 'İzinli', 'Raporlu', 'Tatil', 'Ücretli gün', 'Mesai saat', 'Gün tutarı', 'Mesai tutarı', 'Prim', 'Kesinti', 'Hakediş', 'Avans', 'Ödenen', 'Kalan', 'IBAN']];
    var text = db.settings.company + ' – ' + monthLabel(ym) + ' hakediş' + (sid ? ' (' + siteName(sid) + ')' : '') + '\n\n';
    var body = ws.map(function (x) {
      var w = x.w, r = x.r;
      tot.days += r.paidDays; tot.ot += r.otHours; tot.earned += r.earned; tot.paid += r.paid; tot.bal += r.balance;
      rows.push([w.name, w.role || '', w.payType === 'monthly' ? 'Aylık' : 'Günlük', csvNum(num(w.wage)), r.T, r.Y, r.X, r.I, r.R, r.H, csvNum(r.paidDays), csvNum(r.otHours), csvNum(r.base), csvNum(r.ot), csvNum(r.prim), csvNum(r.kesinti), csvNum(r.earned), csvNum(r.avans), csvNum(r.odeme), csvNum(r.balance), w.iban || '']);
      text += '• ' + w.name + ': ' + round2(r.paidDays) + ' gün' + (r.otHours ? ' + ' + round2(r.otHours) + ' sa mesai' : '') + ' → ' + money(r.earned) + ' | ödenen ' + money(r.paid) + ' | kalan ' + money(r.balance) + '\n';
      return '<tr data-wid="' + w.id + '"><td><div class="bold">' + esc(w.name) + '</div><div class="muted small">' + r.T + 'T ' + r.Y + 'Y ' + r.X + 'X' + (r.I ? ' ' + r.I + 'İ' : '') + (r.R ? ' ' + r.R + 'R' : '') + '</div></td><td>' + round2(r.paidDays) + (r.otHours ? '<div class="muted small">+' + round2(r.otHours) + 'sa</div>' : '') + '</td><td>' + money(r.earned) + '</td><td>' + money(r.paid) + '</td><td class="bold ' + (r.balance > 0.004 ? 'neg' : '') + '">' + money(r.balance) + '</td></tr>';
    }).join('');
    rows.push(['TOPLAM', '', '', '', '', '', '', '', '', '', csvNum(tot.days), csvNum(tot.ot), '', '', '', '', csvNum(tot.earned), '', csvNum(tot.paid), csvNum(tot.bal), '']);
    text += '\nToplam hakediş: ' + money(tot.earned) + '\nToplam ödenen: ' + money(tot.paid) + '\nToplam kalan: ' + money(tot.bal);
    var html = '<div class="stats"><div class="stat blue"><div class="l">Toplam hakediş</div><div class="v" style="font-size:18px">' + money(tot.earned) + '</div></div>' +
      '<div class="stat"><div class="l">Kalan ödenecek</div><div class="v" style="font-size:18px">' + money(tot.bal) + '</div></div></div>' +
      (ws.length ? '<div class="card" style="padding:8px 10px"><table class="rep"><thead><tr><th>Personel</th><th>Gün</th><th>Hakediş</th><th>Ödenen</th><th>Kalan</th></tr></thead><tbody>' + body +
        '</tbody><tfoot><tr><td>Toplam</td><td>' + round2(tot.days) + '</td><td>' + money(tot.earned) + '</td><td>' + money(tot.paid) + '</td><td>' + money(tot.bal) + '</td></tr></tfoot></table></div><p class="muted small no-print">Satıra dokunarak personel detayını açın. Üstteki simgelerle PDF / Excel (CSV) alabilir veya paylaşabilirsiniz.</p>'
        : emptyBox('📊', 'Bu ay için kayıt yok.'));
    return { html: html, rows: rows, text: text };
  }

  function siteReport(ym, sid) {
    var list = sid ? db.sites.filter(function (s) { return s.id === sid; }) : db.sites.slice().sort(byName);
    var rows = [['Şantiye', 'Yevmiye (gün)', 'Mesai (saat)', 'İşçilik', 'Gider', 'Toplam maliyet']];
    var tot = { labor: 0, exp: 0, total: 0, days: 0 };
    var text = db.settings.company + ' – ' + monthLabel(ym) + ' şantiye maliyetleri\n\n';
    var body = '', detail = '';
    list.forEach(function (s) {
      var m = siteMonth(s.id, ym);
      if (!m.total && s.status === 'closed') return;
      tot.labor += m.labor; tot.exp += m.exp; tot.total += m.total; tot.days += m.days;
      rows.push([s.name, csvNum(m.days), csvNum(m.ot), csvNum(m.labor), csvNum(m.exp), csvNum(m.total)]);
      text += '• ' + s.name + ': işçilik ' + money(m.labor) + ' + gider ' + money(m.exp) + ' = ' + money(m.total) + '\n';
      body += '<tr><td><div class="bold">' + esc(s.name) + '</div><div class="muted small">' + round2(m.days) + ' yevmiye</div></td><td>' + money(m.labor) + '</td><td>' + money(m.exp) + '</td><td class="bold">' + money(m.total) + '</td></tr>';
      var cats = Object.keys(m.byCat);
      if (sid && cats.length) {
        detail += '<div class="card"><h3>Gider dağılımı</h3><table class="rep">' + cats.sort(function (a, b) { return m.byCat[b] - m.byCat[a]; }).map(function (c) { return '<tr><td>' + esc(c) + '</td><td>' + money(m.byCat[c]) + '</td></tr>'; }).join('') + '</table></div>';
        if (num(s.budget)) {
          var spentAll = 0;
          db.expenses.forEach(function (x) { if (x.site === s.id) spentAll += num(x.amount); });
          db.workers.forEach(function (w) {
            Object.keys(db.att).forEach(function (d) { var e = db.att[d][w.id]; if (e && e.site === s.id && e.s) spentAll += dayRate(w) * unitFor(w, e.s) + otRate(w) * num(e.m); });
          });
          var pct = Math.min(100, spentAll / num(s.budget) * 100);
          detail += '<div class="card"><h3>Bütçe kullanımı (tüm zamanlar)</h3><div class="row between small"><span>' + money(spentAll) + ' / ' + money(num(s.budget)) + '</span><span class="bold">%' + pct.toFixed(0) + '</span></div><div style="height:8px;background:#e2e8f0;border-radius:4px;margin-top:6px"><div style="height:8px;border-radius:4px;background:' + (pct > 90 ? 'var(--bad)' : 'var(--ok)') + ';width:' + pct.toFixed(1) + '%"></div></div></div>';
        }
      }
    });
    rows.push(['TOPLAM', csvNum(tot.days), '', csvNum(tot.labor), csvNum(tot.exp), csvNum(tot.total)]);
    text += '\nToplam: ' + money(tot.total);
    var html = '<div class="stats"><div class="stat blue"><div class="l">Toplam maliyet</div><div class="v" style="font-size:18px">' + money(tot.total) + '</div></div>' +
      '<div class="stat"><div class="l">İşçilik / Gider</div><div class="v" style="font-size:15px">' + money(tot.labor) + '<br>' + money(tot.exp) + '</div></div></div>' +
      (body ? '<div class="card" style="padding:8px 10px"><table class="rep"><thead><tr><th>Şantiye</th><th>İşçilik</th><th>Gider</th><th>Toplam</th></tr></thead><tbody>' + body + '</tbody>' +
        (list.length > 1 ? '<tfoot><tr><td>Toplam</td><td>' + money(tot.labor) + '</td><td>' + money(tot.exp) + '</td><td>' + money(tot.total) + '</td></tr></tfoot>' : '') + '</table></div>' + detail
        : emptyBox('🏗', 'Bu ay için kayıt yok.'));
    return { html: html, rows: rows, text: text };
  }

  // ---------- SETTINGS ----------
  VIEWS.settings = function (el) {
    var s = db.settings;
    var attDays = Object.keys(db.att).length;
    el.innerHTML = '<div class="card"><h3>Firma ve hesaplama</h3>' +
      '<label class="f"><span>Firma adı</span><input name="company" value="' + esc(s.company) + '"></label>' +
      '<div class="two"><label class="f"><span>Para birimi</span><input name="currency" value="' + esc(s.currency) + '"></label>' +
      '<label class="f"><span>Günlük çalışma saati</span><input type="number" inputmode="decimal" name="hours" value="' + esc(s.hours) + '"></label></div>' +
      '<div class="two"><label class="f"><span>Fazla mesai çarpanı</span><input type="number" inputmode="decimal" step="0.1" name="otMult" value="' + esc(s.otMult) + '"></label>' +
      '<label class="f"><span>Aylık maaş gün böleni</span><input type="number" inputmode="numeric" name="monthDiv" value="' + esc(s.monthDiv) + '"></label></div>' +
      '<label class="row" style="margin-bottom:8px"><input type="checkbox" name="paidWeekendDaily" style="width:auto"' + (s.paidWeekendDaily ? ' checked' : '') + '> <span>Yevmiyelilerde "Tatil" günü ücretli sayılsın</span></label>' +
      '<p class="muted small">Aylık maaşlılarda Tam, İzinli ve Tatil günleri ücretli; Gelmedi ve Raporlu günler ücretten düşülür. Yarım gün 0,5 sayılır.</p>' +
      '<button class="btn block" data-save>Kaydet</button></div>' +
      '<div class="card"><h3>Yedekleme</h3><p class="muted">Veriler yalnızca bu telefonda saklanır. Telefon değiştirirken veya düzenli olarak yedek alın.</p>' +
      '<div class="menu-item" data-a="export"><div class="mi">⬇</div><div class="grow">Yedek al (.json)</div></div>' +
      '<div class="menu-item" data-a="import"><div class="mi">⬆</div><div class="grow">Yedekten geri yükle</div></div>' +
      '<div class="menu-item" data-a="sites"><div class="mi">🏗</div><div class="grow">Şantiyeleri yönet</div></div>' +
      '<div class="menu-item" data-a="demo"><div class="mi">★</div><div class="grow">Örnek veri yükle</div></div>' +
      '<div class="menu-item" data-a="wipe" style="color:var(--bad)"><div class="mi" style="background:#fee2e2;color:var(--bad)">✕</div><div class="grow">Tüm verileri sil</div></div></div>' +
      '<p class="muted small center" style="text-align:center">' + db.sites.length + ' şantiye · ' + db.workers.length + ' personel · ' + attDays + ' gün puantaj · ' + db.expenses.length + ' gider · ' + db.payments.length + ' ödeme<br>AK Puantaj v1.0</p>';
    $('[data-save]', el).onclick = function () {
      var v = formVals(el);
      db.settings = Object.assign(db.settings, { company: v.company.trim() || 'Firmam', currency: v.currency.trim() || '₺', hours: num(v.hours) || 8, otMult: num(v.otMult) || 1.5, monthDiv: num(v.monthDiv) || 30, paidWeekendDaily: !!v.paidWeekendDaily });
      save(); toast('Ayarlar kaydedildi'); render();
    };
    $$('[data-a]', el).forEach(function (b) {
      b.onclick = function () {
        var a = b.dataset.a;
        if (a === 'export') saveFile('ak-puantaj-yedek-' + today() + '.json', 'application/json', JSON.stringify(db));
        else if (a === 'import') importBackup();
        else if (a === 'sites') go('home', 'sites');
        else if (a === 'demo') confirmBox('Mevcut verilere örnek şantiye, personel ve puantaj kayıtları eklenecek.', function () { loadDemo(); render(); toast('Örnek veriler yüklendi'); }, 'Yükle');
        else if (a === 'wipe') confirmBox('TÜM veriler kalıcı olarak silinecek. Önce yedek almanız önerilir.', function () { db = emptyDb(); save(); go('home'); toast('Veriler silindi'); }, 'Hepsini sil');
      };
    });
  };

  // ---------- Demo data ----------
  function loadDemo() {
    var s1 = { id: uid(), name: 'Merkez Konut Projesi', employer: 'Yıldız Yapı', address: 'Ataşehir / İstanbul', start: addDays(today(), -60), status: 'active', budget: 2500000, note: '' };
    var s2 = { id: uid(), name: 'Sanayi Deposu', employer: 'Demir Lojistik', address: 'Gebze / Kocaeli', start: addDays(today(), -30), status: 'active', budget: 900000, note: '' };
    db.sites.push(s1, s2);
    var people = [['Ahmet Yılmaz', 'Usta', s1, 'daily', 2200], ['Mehmet Kaya', 'Kalfa', s1, 'daily', 1700], ['Ali Demir', 'Düz işçi', s1, 'daily', 1300],
      ['Hasan Çelik', 'Operatör', s2, 'monthly', 42000], ['Mustafa Şahin', 'Düz işçi', s2, 'daily', 1300], ['Emre Aydın', 'Formen', s1, 'monthly', 55000]];
    var ws = people.map(function (p, i) {
      var w = { id: uid(), name: p[0], role: p[1], site: p[2].id, payType: p[3], wage: p[4], otRate: '', phone: '0555 000 00 ' + pad(i + 10), tc: '', iban: '', start: addDays(today(), -60), note: '', active: true };
      db.workers.push(w); return w;
    });
    var start = parseYmd(thisMonth() + '-01'), end = parseYmd(today());
    for (var d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      var ds = ymd(d), wd = d.getDay();
      ws.forEach(function (w, i) {
        var r = (d.getDate() * 7 + i * 13) % 20;
        var s = wd === 0 ? 'H' : r === 0 ? 'X' : r === 1 ? 'Y' : r === 2 && i === 2 ? 'R' : 'T';
        setAtt(ds, w.id, { s: s, m: (s === 'T' && r > 16) ? 2 : 0, site: w.site });
      });
    }
    var ym = thisMonth();
    db.payments.push({ id: uid(), worker: ws[0].id, type: 'avans', amount: 5000, date: ym + '-05', note: 'Kira için', method: 'Nakit', site: s1.id, created: 1 });
    db.payments.push({ id: uid(), worker: ws[2].id, type: 'avans', amount: 2000, date: ym + '-08', note: '', method: 'Nakit', site: s1.id, created: 2 });
    db.payments.push({ id: uid(), worker: ws[3].id, type: 'prim', amount: 3000, date: ym + '-10', note: 'Performans', method: 'Havale/EFT', site: s2.id, created: 3 });
    [['Malzeme', 18500, 'Çimento ve demir', s1], ['Yemek', 4200, 'Öğle yemekleri', s1], ['Yakıt', 6300, 'İş makinesi mazot', s2], ['Ekipman', 3500, 'Kalıp malzemesi', s1], ['Ulaşım', 2400, 'Servis', s2]].forEach(function (e, i) {
      db.expenses.push({ id: uid(), date: ym + '-' + pad(Math.min(2 + i * 3, new Date().getDate())), site: e[3].id, cat: e[0], amount: e[1], desc: e[2], payMethod: 'Nakit', supplier: '', created: i });
    });
    if (db.settings.company === 'Firmam') db.settings.company = 'AK İnşaat';
    save();
  }

  // ---------- Boot ----------
  load();
  $$('#tabbar button').forEach(function (b) { b.onclick = function () { go(b.dataset.tab); }; });
  $('#backBtn').onclick = function () { window.appBack(); };
  $('#sheetClose').onclick = closeSheet;
  $('.sheet-backdrop').onclick = closeSheet;
  go('home');
})();
