// Türkiye'deki radar noktalarını OpenStreetMap'ten indirip tek dosyaya yazar. Yayın sırasında pages.yml çalıştırır.
// Kullanım: node navigasyon/radar-indir.js çıktı.json [önceki yayının adresi]
const G = require('./geo.js'), fs = require('fs');
const SUNUCU = (process.env.OVERPASS || 'https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter').split(',');
const KUTU = '(35.5,25.5,42.5,45)', Q = `[out:json][timeout:90];(node["highway"="speed_camera"]${KUTU};relation["type"="enforcement"]${KUTU};);out geom;`;
const EN_AZ = 100, BEKLE = +(process.env.BEKLE || 12000);
(async () => {
  const [cikti, onceki] = process.argv.slice(2);
  for (let i = 0; i < 6; i++) {
    const u = SUNUCU[i % SUNUCU.length];
    try {
      const r = await fetch(u, { method: 'POST', body: new URLSearchParams({ data: Q }), headers: { 'user-agent': 'ak-navigasyon-yayin' }, signal: AbortSignal.timeout(100000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(); if (j.remark) throw new Error(j.remark);
      const c = G.radarCevir(j).map(({ v, ...x }) => v ? { ...x, v } : x);
      if (c.length < EN_AZ) throw new Error('beklenenden az nokta: ' + c.length);
      fs.writeFileSync(cikti, JSON.stringify({ z: Date.now(), c })); console.log(c.length + ' radar noktası yazıldı'); return;
    } catch (e) { console.log(u + ': ' + e.message); await new Promise(r => setTimeout(r, BEKLE)); }
  }
  // Sunucular meşgulse önceki yayındaki listeyi koru
  if (onceki) try { const r = await fetch(onceki, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status); const t = await r.text(); JSON.parse(t); fs.writeFileSync(cikti, t); console.log('Önceki liste korundu'); return; } catch (e) { console.log('Önceki liste yok: ' + e.message); }
  console.log('::warning::Radar listesi indirilemedi; uygulama radarları doğrudan sunucudan isteyecek.');
})();
