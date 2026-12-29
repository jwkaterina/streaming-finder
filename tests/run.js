const { chromium } = require('playwright'); const { install } = require('./mock');
const URL0 = 'http://localhost:8765/';
let fails = 0; const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
async function fresh(b, opt = {}) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const m = install(ctx); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL0); await p.waitForTimeout(300);
  await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.unregister(); localStorage.clear(); await new Promise(res => { const q = indexedDB.deleteDatabase('streaming-finder'); q.onsuccess = q.onerror = q.onblocked = res; }); });
  await p.evaluate(k => { localStorage.setItem('sf.saKey', JSON.stringify('abc')); if (k) localStorage.setItem('sf.omKey', JSON.stringify('def')); }, opt.om !== false);
  await p.reload(); await p.waitForTimeout(800);
  return { ctx, p, m, errs };
}
const set = (p, f) => p.evaluate(f => { const { S, changed, drawServices } = __sf; const $ = id => document.getElementById(id);
  S.country = 'de'; S.services.de = f.services || ['netflix']; S.type = f.type || '';
  $('audio').value = f.audio || ''; $('subs').value = ''; S.sel.genre = f.genres || { inc: f.genre ? [f.genre] : [], exc: [] }; S.sel.origin = f.origin || { inc: [], exc: [] }; $('imdb').value = f.imdb || 0;
  $('yearMin').value = f.yearMin || ''; $('yearMax').value = ''; $('unrated').checked = f.unrated !== false; $('unkLangs').checked = f.unk !== false; $('q').value = '';
  drawServices(); changed();
}, f);
const titles = p => p.evaluate(() => __sf.visible.map(s => s.title));
const loadAll = async p => { await p.evaluate(() => __sf.fetchPages(200)); await p.waitForTimeout(300); for (let i = 0; i < 60; i++) { const busy = await p.evaluate(() => __sf.busy); if (!busy) break; await p.waitForTimeout(500); } await p.waitForTimeout(400); };

(async () => {
  const b = await chromium.launch();
  // ---------- A. Her case: Netflix, Germany, Ukrainian audio, from 2026, any rating ----------
  { const { ctx, p, m, errs } = await fresh(b);
    await set(p, { audio: 'ukr', yearMin: 2026 });
    await loadAll(p);
    const t = await titles(p);
    ok(t.includes('The Murder of JonBenét Ramsey'), 'A: JonBenét Ramsey (languages not listed) is in the list');
    ok(!t.includes('Licensed Old Movie'), 'A: a 1999 film added recently is left out by the year filter');
    ok(t.includes('Norway: The Dark Horse') && t.includes("Brazil '70: The Third Star") && t.includes('Office Romance'), 'A: Ukrainian-audio 2026 titles are listed');
    const ua2026 = 6 + (await p.evaluate(() => 0)) ; // specials
    const expectedUA = require('./mock') && null;
    const nUA = t.filter(x => x.startsWith('UA Title')).length, nUnk = t.filter(x => x.startsWith('Unk Filler')).length;
    ok(nUnk === 120, `A: all 120 recently added Netflix titles with unknown languages are listed (${nUnk})`);
    // UA titles with year 2026: indices 6..? whose titledate year is 2026
    ok(nUA > 40 && !t.some(x => x === 'Deep Page Title'), `A: ${nUA} more Ukrainian 2026 titles, nothing older`);
    ok(await p.evaluate(() => __sf.queryDone()), 'A: app says everything is loaded');
    const langCalls = m.log.un.filter(x => x.includes('audio=Ukrainian')).length;
    ok(langCalls <= 3, `A: language search stopped early thanks to the year (${langCalls} calls)`);
    ok(await p.locator('text=Languages not listed yet').count() > 0, 'A: unknown-language titles carry the chip');
    await set(p, { audio: 'ukr', yearMin: 2026, unk: false }); await p.waitForTimeout(200);
    const conf = await titles(p);
    ok(!conf.includes('The Murder of JonBenét Ramsey') && conf.includes('The Witness') && !conf.some(x => x.startsWith('Unk Filler')), `A: unticking "languages not listed" leaves only confirmed Ukrainian titles (${conf.length})`);
    await set(p, { audio: 'ukr', yearMin: 2026 }); await p.waitForTimeout(200);
    ok(/titles$/.test(await p.textContent('#count')), 'A: count has no "so far" once complete: ' + await p.textContent('#count'));
    ok(!errs.length, 'A: no page errors ' + errs.join(' | '));
    // IMDb 7+ with unrated on/off
    await set(p, { audio: 'ukr', yearMin: 2026, imdb: 7 }); await p.waitForTimeout(300); await loadAll(p);
    let t2 = await titles(p);
    ok(t2.includes('The Marked Woman'), 'B: found on IMDb even though Netflix says 2026 and IMDb 2025 (7.4)');
    ok(t2.includes("Brazil '70: The Third Star"), 'B: found on IMDb by title search despite punctuation (7.3)');
    ok(t2.includes('The Witness') && t2.includes('Mating Season') && t2.includes('Norway: The Dark Horse'), 'B: 7+ titles kept');
    ok(t2.includes('Office Romance') && t2.includes('The Murder of JonBenét Ramsey'), 'B: titles with no IMDb rating yet are kept');
    ok(await p.locator('text=No IMDb rating yet').count() > 0, 'B: they carry the "No IMDb rating yet" chip');
    await set(p, { audio: 'ukr', yearMin: 2026, imdb: 7, unrated: false }); await p.waitForTimeout(200);
    t2 = await titles(p);
    ok(!t2.includes('Office Romance') && !t2.includes('The Murder of JonBenét Ramsey') && t2.includes('The Witness'), 'B: unticking the box hides unrated titles only');
    // type
    await set(p, { audio: 'ukr', yearMin: 2026, type: 'series' }); await p.waitForTimeout(200);
    const ser = await titles(p);
    await set(p, { audio: 'ukr', yearMin: 2026, type: 'mini' }); await p.waitForTimeout(200);
    const mini = await titles(p);
    ok(ser.includes('The Witness') && !mini.includes('The Witness'), 'C: "2026–" on IMDb = Series');
    ok(mini.includes('Mating Season') && !ser.includes('Mating Season'), 'C: "2026" on IMDb = Mini series');
    ok(mini.includes('The Murder of JonBenét Ramsey'), 'C: JonBenét (IMDb "2026") is a Mini series');
    const unsure = (await p.evaluate(() => [...__sf.S.shows.values()].filter(s => s.showType === 'series' && SFCheck.kind(s, __sf.S.ratings.get(__sf.rk(s))) === 'unsure' && (s.releaseYear || s.firstAirYear) >= 2026).map(s => s.title)));
    ok(unsure.length > 0 && unsure.every(x => ser.includes(x) && mini.includes(x)), `C: ${unsure.length} series IMDb can't classify show under both Series and Mini series`);
    // genre
    await set(p, { audio: 'ukr', yearMin: 2026, genre: 'crime' }); await p.waitForTimeout(200);
    const cr = await titles(p);
    ok(cr.includes('The Witness') && cr.includes('The Murder of JonBenét Ramsey'), 'D: Netflix-only titles match a genre through IMDb (Crime)');
    ok(!cr.includes('Mating Season'), 'D: a Comedy is left out of Crime');
    ok(cr.includes('Office Romance'), 'D: a title with no genre info anywhere is kept');
    // several genres, and excluding
    await set(p, { audio: 'ukr', yearMin: 2026, genres: { inc: ['crime', 'comedy'], exc: [] } }); await p.waitForTimeout(200);
    let g2 = await titles(p);
    ok(g2.includes('The Witness') && g2.includes('Mating Season'), 'J: Crime OR Comedy shows both');
    await set(p, { audio: 'ukr', yearMin: 2026, genres: { inc: [], exc: ['comedy'] } }); await p.waitForTimeout(200);
    g2 = await titles(p);
    ok(!g2.includes('Mating Season') && g2.includes('The Witness') && g2.includes('Office Romance'), 'J: excluding Comedy hides only comedies');
    await set(p, { audio: 'ukr', yearMin: 2026, genres: { inc: ['crime'], exc: ['documentary'] } }); await p.waitForTimeout(200);
    g2 = await titles(p);
    ok(g2.includes('The Witness') && !g2.includes('The Murder of JonBenét Ramsey'), 'J: Crime but not Documentary');
    // country of origin
    await set(p, { audio: 'ukr', yearMin: 2026, origin: { inc: ['United Kingdom', 'Spain'], exc: [] } }); await p.waitForTimeout(200);
    let o = await titles(p);
    ok(o.includes('The Witness') && o.includes('The Marked Woman') && !o.includes('Mating Season'), 'K: made in UK or Spain');
    ok(o.includes('Office Romance') && await p.locator('text=Country not known').count() > 0, 'K: a title with unknown origin is kept, with a chip');
    await set(p, { audio: 'ukr', yearMin: 2026, origin: { inc: [], exc: ['United States'] } }); await p.waitForTimeout(200);
    o = await titles(p);
    ok(!o.includes('The Murder of JonBenét Ramsey') && !o.includes('Mating Season') && o.includes('The Witness'), 'K: excluding the US (IMDb says "USA") works');
    const opts = await p.evaluate(() => [...document.querySelectorAll('.tri[data-pick=origin] button[data-v]')].map(b => b.dataset.v).slice(0, 8));
    ok(opts.includes('United States') && opts.includes('Spain') && opts.includes('Norway'), 'K: country list starts with countries in your titles: ' + opts.join(', '));
    // picker taps: none -> include -> exclude -> none
    await set(p, { audio: 'ukr', yearMin: 2026 }); await p.evaluate(() => document.getElementById('genrePick').open = true);
    const btn = p.locator('.tri[data-pick=genre] button[data-v=crime]');
    await btn.click(); const s1 = await btn.getAttribute('data-s'); await btn.click(); const s2 = await btn.getAttribute('data-s'); await btn.click(); const s3 = await btn.getAttribute('data-s');
    ok(s1 === 'inc' && s2 === 'exc' && s3 === '', `K: tapping cycles include, exclude, off (${s1}, ${s2}, "${s3}")`);
    // wishlist screen
    await p.evaluate(async () => { const { S, DB, rk } = __sf; for (const t of ['The Witness', 'Mating Season', 'Office Romance']) { const s = [...S.shows.values()].find(x => x.title === t); S.marks[rk(s)] = 'wish'; } await DB.put('kv', 'marks', S.marks); });
    await set(p, { audio: 'ukr', yearMin: 2026, type: 'movie' }); // browse filters must not affect the wishlist
    await p.click('#tabWish'); await p.waitForTimeout(400);
    let wl = await titles(p);
    ok(wl.length === 3, 'L: wishlist shows all 3 saved titles whatever the Browse filters say: ' + wl.join(', '));
    ok(await p.isVisible('#wishBar') && !(await p.isVisible('#filters')), 'L: wishlist has its own filter bar; Browse filters are hidden');
    ok(await p.getAttribute('#tabWish', 'aria-current') === 'page' && await p.textContent('#wishN') === '3', 'L: Wishlist tab is active and shows 3');
    await p.click('#wType button[data-v=series]'); await p.waitForTimeout(200);
    wl = await titles(p); ok(wl.length === 1 && wl[0] === 'The Witness', 'L: wishlist type filter (Series): ' + wl.join(', '));
    await p.click('#wType button[data-v=""]'); await p.evaluate(() => document.getElementById('wGenrePick').open = true);
    await p.click('.tri[data-pick=wgenre] button[data-v=comedy]'); await p.click('.tri[data-pick=wgenre] button[data-v=comedy]'); await p.waitForTimeout(200);
    wl = await titles(p); ok(wl.length === 2 && !wl.includes('Mating Season'), 'L: wishlist can exclude a genre: ' + wl.join(', '));
    await p.click('#tabBrowse'); await p.waitForTimeout(300);
    ok(await p.isVisible('#filters') && !(await p.isVisible('#wishBar')) && !(await titles(p)).includes('The Witness'), 'L: back on Browse, its own filters apply again (Movies)');
    await p.reload(); await p.waitForTimeout(1200);
    ok(await p.textContent('#wishN') === '3', 'L: wishlist survives a reload');
    ok(!errs.length, 'A-D: no page errors ' + errs.join(' | '));
    await ctx.close(); }

  // ---------- E. No language filter, IMDb 7+: the catalog must not drop unscored titles ----------
  { const { ctx, p, m, errs } = await fresh(b);
    await set(p, { yearMin: 2026, imdb: 7 }); await loadAll(p);
    const t = await titles(p);
    ok(!m.log.sa.some(x => x.includes('rating_min')), 'E: catalog search sends no rating_min');
    ok(t.includes('Ready or Not: Texas'), 'E: a title the catalog scores 0 and IMDb hasn\'t rated is kept');
    ok(t.includes('Norway: The Dark Horse') && !t.some(x => x.startsWith('Filler')), 'E: 7.2 kept, 6.5 fillers out');
    ok(await p.evaluate(() => __sf.queryDone()), 'E: complete');
    // F. refresh after 12 hours
    await p.evaluate(() => { for (const q of Object.values(__sf.S.queries)) q.t = Date.now() - 13 * 3600e3; __sf.LS.set('queries', __sf.S.queries); });
    await p.reload(); await p.waitForTimeout(800); await p.evaluate(() => __sf.changed()); await p.waitForTimeout(2500); await loadAll(p);
    ok(m.log.sa.some(x => x.startsWith('/changes')), 'F: a finished search checks for newly added titles after 12 h');
    ok((await titles(p)).includes('Fresh Arrival'), 'F: the newly added title appears');
    ok(!errs.length, 'E-F: no page errors ' + errs.join(' | '));
    await ctx.close(); }

  // ---------- G. OMDb daily limit used up: titles must still show ----------
  { const { ctx, p, m, errs } = await fresh(b);
    m.st.omLimit = true;
    await set(p, { audio: 'ukr', yearMin: 2026, imdb: 7 }); await loadAll(p);
    const t = await titles(p);
    ok(t.includes('Office Romance') && t.includes('The Witness'), `G: with OMDb's limit reached, titles still show (${t.length})`);
    ok(!errs.length, 'G: no page errors ' + errs.join(' | '));
    await ctx.close(); }

  // ---------- H. No language, no year: paging goes past uNoGS page 2 ----------
  { const { ctx, p, m, errs } = await fresh(b);
    await set(p, { audio: 'ukr' }); await loadAll(p);
    const t = await titles(p);
    ok(t.includes('Deep Page Title'), 'H: a title on the 3rd page of the language search is loaded');
    ok(t.filter(x => x.startsWith('UA Title') || x === 'Deep Page Title').length === 244, 'H: all 250 Ukrainian titles loaded (244 generic + 6 named)');
    await ctx.close(); }

  // ---------- I. Alerts (background check) ----------
  { const { ctx, p, m, errs } = await fresh(b);
    const r = await p.evaluate(async () => { const { DB, unogsCountryId } = __sf;
      const w = { id: '1', country: 'de', services: ['netflix'], catalogs: 'netflix', type: '', imdb: 7, audio: 'ukr', subs: '', genre: '', yearMin: 2026, yearMax: 0, inPlan: true, unrated: true, last: 0, seen: [] };
      await DB.put('kv', 'watches', [w]); await DB.put('kv', 'keys', { sa: 'abc', om: 'def' }); await unogsCountryId('de');
      const r1 = await SFCheck.run();
      const ws = await DB.get('kv', 'watches'); ws[0].last -= 3600; await DB.put('kv', 'watches', ws);
      return { r1: r1.found.length };
    });
    ok(r.r1 === 0, 'I: first check only learns what is there');
    m.st.extraUnk = [{ nfid: 7777, title: 'Brand New Ukrainian Hit', vtype: 'series', year: 2026, titledate: new Date().toISOString().slice(0, 10) },
                     { nfid: 7778, title: 'Brand New Old Film', vtype: 'movie', year: 1990, titledate: new Date().toISOString().slice(0, 10) }];
    const r2 = await p.evaluate(async () => (await SFCheck.run()).found.map(s => s.title));
    ok(r2.includes('Brand New Ukrainian Hit'), 'I: a title Netflix added today (languages not listed, no rating yet) triggers the alert: ' + r2.join(', '));
    ok(!r2.includes('Brand New Old Film'), 'I: an old film added today does not (year filter)');
    // test() unit checks
    const u = await p.evaluate(() => {
      const w = { country: 'de', services: ['netflix'], type: 'series', imdb: 7, audio: '', subs: '', genre: 'crime', yearMin: 0, yearMax: 0, inPlan: true };
      const show = { id: 'x', showType: 'series', firstAirYear: 2026, seasonCount: 1, genres: [], rating: 0, streamingOptions: { de: [{ service: { id: 'netflix' }, type: 'subscription', audios: [], subtitles: [] }] } };
      return {
        needsRating: SFCheck.test(show, w, undefined),
        unrated: SFCheck.test(show, w, { imdb: null, genre: 'Crime', years: '' }),
        unratedOff: SFCheck.test(show, { ...w, unrated: false }, { imdb: null, genre: 'Crime', years: '' }),
        wrongGenre: SFCheck.test(show, w, { imdb: 8, genre: 'Comedy', years: '2026–' }),
        mini: SFCheck.test(show, w, { imdb: 8, genre: 'Crime', years: '2026' }),
        noOmdb: SFCheck.test(show, w, undefined, false),
      };
    });
    const legacy = await p.evaluate(() => {
      const show = { id: 'x', showType: 'movie', releaseYear: 2026, genres: [{ id: 'drama' }], rating: 0, streamingOptions: { de: [{ service: { id: 'netflix' }, type: 'subscription', audios: [], subtitles: [] }] } };
      const base = { country: 'de', services: ['netflix'], type: '', imdb: 0, audio: '', subs: '', yearMin: 0, yearMax: 0, inPlan: true };
      const r = { imdb: 7, country: 'USA, Ukraine', genre: 'Drama', years: '2026' };
      return [SFCheck.test(show, { ...base, genre: 'drama' }, r), SFCheck.test(show, { ...base, genre: 'comedy' }, r),
        SFCheck.test(show, { ...base, origin: { inc: ['Ukraine'], exc: [] } }, r), SFCheck.test(show, { ...base, origin: { inc: [], exc: ['United States'] } }, r),
        SFCheck.test(show, { ...base, origin: { inc: ['Spain'], exc: [] } }, undefined), SFCheck.test(show, { ...base, genres: { inc: ['comedy', 'drama'], exc: [] } }, r)];
    });
    ok(JSON.stringify(legacy) === '[true,false,true,false,"rate",true]', 'I: alerts: old single-genre alerts still work; country and several genres work ' + JSON.stringify(legacy));
    ok(u.needsRating === 'rate' && u.unrated === true && u.unratedOff === false && u.wrongGenre === false && u.mini === false && u.noOmdb === true, 'I: alert filter rules ' + JSON.stringify(u));
    // SA change feed longer than the page budget: resumes next time
    m.st.changePages = 25;
    const cur = await p.evaluate(async () => { const { DB } = __sf; const ws = await DB.get('kv', 'watches'); ws[0].services = ['netflix', 'prime']; ws[0].audio = ''; await DB.put('kv', 'watches', ws); await SFCheck.run(); return (await DB.get('kv', 'watches'))[0].saCursor; });
    ok(cur === '20', 'I: a very long change feed is resumed on the next check (cursor ' + cur + ')');
    ok(!errs.length, 'I: no page errors ' + errs.join(' | '));
    await ctx.close(); }

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); await b.close();
})();
