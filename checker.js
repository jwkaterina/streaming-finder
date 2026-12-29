/* Streaming finder: background check for new titles that match saved alerts.
   Loaded by the page (<script src>) and by the service worker (importScripts),
   so it uses only IndexedDB and fetch, never the DOM or localStorage. */
(function (G) {
  const DBN = 'streaming-finder';
  let dbp;
  const open = () => dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => { const d = r.result; for (const s of ['shows', 'ratings', 'kv']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const get = async (s, k) => { const d = await open(); return new Promise((res, rej) => { const q = d.transaction(s).objectStore(s).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };
  const put = async (s, k, v) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction(s, 'readwrite'); t.objectStore(s).put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); };

  const LANG = { eng: 'English', spa: 'Spanish', fra: 'French', deu: 'German', ita: 'Italian', por: 'Portuguese', ukr: 'Ukrainian', rus: 'Russian', pol: 'Polish', nld: 'Dutch', swe: 'Swedish', nor: 'Norwegian', dan: 'Danish', fin: 'Finnish', ces: 'Czech', slk: 'Slovak', hun: 'Hungarian', ron: 'Romanian', bul: 'Bulgarian', hrv: 'Croatian', srp: 'Serbian', slv: 'Slovenian', ell: 'Greek', tur: 'Turkish', heb: 'Hebrew', ara: 'Arabic', hin: 'Hindi', tam: 'Tamil', tel: 'Telugu', jpn: 'Japanese', kor: 'Korean', zho: 'Chinese', yue: 'Cantonese', tha: 'Thai', vie: 'Vietnamese', ind: 'Indonesian', msa: 'Malay', fil: 'Filipino', cat: 'Catalan', eus: 'Basque', est: 'Estonian', lav: 'Latvian', lit: 'Lithuanian', isl: 'Icelandic' };
  const ALIAS = { fre: 'fra', fr: 'fra', ger: 'deu', de: 'deu', dut: 'nld', nob: 'nor', nno: 'nor', cze: 'ces', slo: 'slk', rum: 'ron', gre: 'ell', chi: 'zho', cmn: 'zho', may: 'msa', tgl: 'fil', baq: 'eus', ice: 'isl', en: 'eng', es: 'spa', it: 'ita', pt: 'por', uk: 'ukr', ru: 'rus', pl: 'pol', nl: 'nld' };
  const canon = c => { c = String(c || '').toLowerCase(); return ALIAS[c] || c; };
  const PLAN = ['subscription', 'free', 'addon'];

  async function usage(which) {
    const u = (await get('kv', 'usage')) || {}; const d = new Date(); const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    if (u.day !== day) { u.day = day; u.sa = 0; u.om = 0; u.un = 0; }
    u[which] = (u[which] || 0) + 1; await put('kv', 'usage', u);
  }
  async function sa(path, params, key) {
    const direct = key.startsWith('motn-key-');
    const base = direct ? 'https://api.movieofthenight.com/v4' : 'https://streaming-availability.p.rapidapi.com';
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null));
    await usage('sa');
    const r = await fetch(`${base}${path}?${qs}`, { headers: direct ? { 'X-API-Key': key } : { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': 'streaming-availability.p.rapidapi.com' } });
    if (!r.ok) throw new Error('sa ' + r.status);
    return r.json();
  }
  async function unogs(path, params, key) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null));
    await usage('un');
    const r = await fetch(`https://unogsng.p.rapidapi.com${path}?${qs}`, { headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': 'unogsng.p.rapidapi.com' } });
    if (!r.ok) throw new Error('unogs ' + r.status);
    return r.json();
  }
  // OMDb record for a show. Titles without an IMDb id (Netflix-only ones from uNoGS) are looked up by title:
  // exact year first, then a year either side (Netflix and IMDb often differ by one), then a title search.
  // count() is called once per request so the caller can track the daily limit.
  async function omdbFind(show, key, count) {
    const call = async q => {
      await count();
      const j = await (await fetch(`https://www.omdbapi.com/?apikey=${encodeURIComponent(key)}&${q}`)).json();
      if (j.Response === 'False') {
        if (/limit/i.test(j.Error || '')) throw new Error('omdb-limit');
        if (/invalid api key/i.test(j.Error || '')) throw new Error('omdb-key');
        return null;
      }
      return j;
    };
    const type = show.showType === 'series' ? 'series' : 'movie';
    const yr = show.releaseYear || show.firstAirYear || 0;
    const start = j => parseInt(j.Year) || 0;
    let j = null;
    if (show.imdbId) j = await call(`i=${encodeURIComponent(show.imdbId)}`);
    else {
      const t = encodeURIComponent(show.title);
      j = await call(`t=${t}&type=${type}${yr ? `&y=${yr}` : ''}`);
      if (!j && yr) {
        j = await call(`t=${t}&type=${type}`);
        if (j && Math.abs(start(j) - yr) > 1 && !(type === 'series' && start(j) <= yr && (parseInt(String(j.Year).split(/[–-]/)[1]) || 9999) >= yr)) j = null;
      }
      if (!j) {
        const s = await call(`s=${t}&type=${type}`);
        const norm = x => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
        const hit = (s?.Search || []).find(x => norm(x.Title) === norm(show.title) && (!yr || Math.abs(start(x) - yr) <= 1))
          || (s?.Search || []).find(x => !yr || Math.abs(start(x) - yr) <= 1);
        if (hit) j = await call(`i=${hit.imdbID}`);
      }
    }
    const na = v => v && v !== 'N/A' ? v : '';
    if (!j) return { imdb: null, rt: null, country: '', genre: '', seasons: null, years: '', found: false, v: 3, t: Date.now() };
    const rt = (j.Ratings || []).find(x => x.Source === 'Rotten Tomatoes')?.Value;
    return { imdb: parseFloat(j.imdbRating) || null, rt: rt ? parseInt(rt) : null, votes: j.imdbVotes, country: na(j.Country), genre: na(j.Genre),
      seasons: parseInt(j.totalSeasons) || null, years: na(j.Year).replace(/[-–]/, '–'), imdbId: j.imdbID, found: true, v: 3, t: Date.now() };
  }
  const omdb = (show, key) => omdbFind(show, key, () => usage('om'));

  // OMDb genre names -> the catalog's genre ids
  const GENRE = { 'sci-fi': 'scifi', 'reality-tv': 'reality', 'talk-show': 'talk', 'game-show': 'reality' };
  const genreIds = (show, r) => {
    const ids = (show.genres || []).map(g => g.id);
    for (const g of String(r?.genre || '').split(',')) { const k = g.trim().toLowerCase(); if (k) ids.push(GENRE[k] || k); }
    return ids;
  };
  // Countries of origin from IMDb ("United States, Ukraine"), with older short names made consistent
  const CN = { usa: 'United States', us: 'United States', uk: 'United Kingdom', 'great britain': 'United Kingdom', 'korea, south': 'South Korea', 'republic of korea': 'South Korea', 'czechia': 'Czech Republic', 'west germany': 'Germany', 'soviet union': 'Soviet Union' };
  const origins = r => String(r?.country || '').split(',').map(c => c.trim()).filter(Boolean).map(c => CN[c.toLowerCase()] || c);
  // An alert's include / exclude choices. Alerts saved before this had one genre (w.genre).
  const selOf = (w, k) => k === 'genre' ? (w.genres || { inc: w.genre ? [w.genre] : [], exc: [] }) : (w.origin || { inc: [], exc: [] });
  const selPass = (sel, values) => {
    if (!(sel.inc.length || sel.exc.length) || !values.length) return true; // unknown values never hide a title
    if (sel.exc.some(v => values.includes(v))) return false;
    return !sel.inc.length || sel.inc.some(v => values.includes(v));
  };
  // 'movie', 'series', 'mini' or 'unsure'. Like IMDb: a single year ("2026") is a mini series, a run ("2026–") a series.
  // Without IMDb's years: more than one season is a series; one season could be either.
  const kind = (show, r) => {
    if (show.showType !== 'series') return 'movie';
    if (r?.years) return /^\d{4}$/.test(r.years) ? 'mini' : 'series';
    return (show.seasonCount || r?.seasons || 0) > 1 ? 'series' : 'unsure';
  };
  const decode = s => String(s ?? '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const rk = s => s.imdbId || s.id;

  // Does a show pass the alert's filters? ratings: OMDb record or undefined. Returns true / false / 'rate' (needs a rating first).
  // hasOm: an OMDb key is set (otherwise ratings fall back to the catalog's own score).
  function test(show, w, r, hasOm = true) {
    const yr = show.releaseYear || show.firstAirYear || 0;
    if (w.type === 'movie' && show.showType !== 'movie') return false;
    if ((w.type === 'series' || w.type === 'mini') && show.showType !== 'series') return false;
    if (w.yearMin > 1000 && yr < w.yearMin) return false;
    if (w.yearMax > 1000 && yr > w.yearMax) return false;
    const opts = (show.streamingOptions?.[w.country] || []).filter(o => (!w.services.length || w.services.includes(o.service.id)) && (!w.inPlan || PLAN.includes(o.type)));
    if (!opts.length) return false;
    const nf = show._nf?.[w.country];
    const unknownLangs = w.unk !== false && !!show._unk?.[w.country] && opts.some(o => o.service.id === 'netflix');
    const langs = (field, sub) => opts.flatMap(o => (o[field] || []).map(x => canon(sub ? x.locale?.language : x.language)).concat(o.service.id === 'netflix' && nf ? nf[sub ? 'subs' : 'audios'] : []));
    if (w.audio && !unknownLangs && !langs('audios').includes(w.audio)) return false;
    if (w.subs && !unknownLangs && !langs('subtitles', true).includes(w.subs)) return false;
    // genre: only rule a title out once some source says which genres it has
    const gs = selOf(w, 'genre'), os = selOf(w, 'origin');
    if (gs.inc.length || gs.exc.length) { const g = genreIds(show, r); if (!selPass(gs, g)) return false; if (!g.length && hasOm && !r) return 'rate'; }
    if (os.inc.length || os.exc.length) { if (!r && hasOm) return 'rate'; if (!selPass(os, origins(r))) return false; }
    const needsRating = w.imdb || w.type === 'mini' || w.type === 'series';
    if (!r && hasOm) return needsRating ? 'rate' : true;
    if (w.imdb) {
      const v = r ? r.imdb : (show.rating ? show.rating / 10 : null);
      if (v == null) { if (w.unrated === false) return false; } // no rating yet: kept unless the alert excludes unrated titles
      else if (v < w.imdb) return false;
    }
    if (w.type === 'mini' || w.type === 'series') { const k = kind(show, r); if (k !== 'unsure' && k !== w.type) return false; }
    return true;
  }

  async function checkWatch(w, k) {
    const now = Math.floor(Date.now() / 1000);
    const first = !w.last;
    const from = w.last || now - 2 * 86400;
    const cands = new Map();
    const langFilter = !!(w.audio || w.subs);
    const netflix = !w.services.length || w.services.includes('netflix');
    const netflixOnly = w.services.length === 1 && w.services[0] === 'netflix';
    // 1. New titles on the chosen services (Streaming Availability). Netflix language data is missing there, so a
    //    Netflix-only alert with a language filter relies on uNoGS alone.
    if (!(netflixOnly && langFilter)) {
      let cursor = '';
      // the catalog accepts at most 32 entries (alerts saved before this limit was handled may have more)
      let cats = (w.catalogs || '').split(',').filter(Boolean);
      if (cats.length > 32) cats = [...new Set(cats.map(c => c.split('.')[0]))];
      if (cats.length > 32) cats = [];
      w.catalogs = cats.join(',');
      // resume where an interrupted check stopped, so a busy day can't push titles past the page budget
      if (w.saCursor && w.saFrom) { cursor = w.saCursor; }
      const saFrom = w.saCursor && w.saFrom ? w.saFrom : from;
      let more = false;
      for (let page = 0; page < 20; page++) {
        const res = await sa('/changes', { country: w.country, change_type: 'new', item_type: 'show', catalogs: w.catalogs, show_type: w.type === 'mini' ? 'series' : w.type, from: saFrom, include_unknown_dates: false, output_language: 'en', cursor }, k.sa);
        for (const s of Object.values(res.shows || {})) cands.set(s.id, s);
        more = !!res.hasMore; if (!more) break; cursor = res.nextCursor;
      }
      if (more) { w.saCursor = cursor; w.saFrom = saFrom; } else { delete w.saCursor; delete w.saFrom; }
    }
    // 2. Netflix titles in the chosen language: anything uNoGS lists that this alert hasn't seen before.
    if (netflix && langFilter) {
      const cid = (await get('kv', 'unogsCountries'))?.map?.[w.country];
      if (cid) {
        const j = await unogs('/search', { countrylist: cid, audio: w.audio ? LANG[w.audio] : '', subtitle: w.subs ? LANG[w.subs] : '', audiosubtitle_andor: 'and', type: w.type === 'mini' ? 'series' : w.type, orderby: 'dateDesc', limit: 100 }, k.sa);
        const seen = new Set(w.seen || []);
        for (const x of j.results || []) {
          if (seen.has(x.nfid)) continue;
          seen.add(x.nfid);
          if (first) continue; // the first run only learns what is already there
          const yr = +x.year || 0; const img = [x.poster, x.img].find(v => /^https:\/\//.test(v || ''));
          const id = 'nf' + x.nfid;
          const s = (await get('shows', id)) || { id, imdbId: '', title: decode(x.title), originalTitle: decode(x.title), overview: decode(x.synopsis), showType: x.vtype === 'series' ? 'series' : 'movie', releaseYear: yr, firstAirYear: yr, genres: [], rating: 0, imageSet: img ? { verticalPoster: { w240: img } } : {}, streamingOptions: {} };
          s.streamingOptions[w.country] ||= [];
          if (!s.streamingOptions[w.country].some(o => o.service.id === 'netflix')) s.streamingOptions[w.country].push({ service: { id: 'netflix', name: 'Netflix' }, type: 'subscription', link: `https://www.netflix.com/title/${encodeURIComponent(x.nfid)}`, audios: [], subtitles: [] });
          s._nf ||= {}; const nf = s._nf[w.country] ||= { audios: [], subs: [] };
          if (w.audio && !nf.audios.includes(w.audio)) nf.audios.push(w.audio);
          if (w.subs && !nf.subs.includes(w.subs)) nf.subs.push(w.subs);
          cands.set(id, s);
        }
        // Titles Netflix added since the last check whose languages uNoGS hasn't recorded yet
        if (!first && w.unk !== false) {
          const d = new Date((w.last - 86400) * 1000); const since = d.toISOString().slice(0, 10);
          const all = [];
          for (let off = 0; off < 1000; off += 100) {
            const j2 = await unogs('/search', { countrylist: cid, type: w.type === 'mini' ? 'series' : w.type, newdate: since, orderby: 'dateDesc', limit: 100, offset: off }, k.sa);
            all.push(...(j2.results || []));
            if ((j2.results || []).length < 100) break;
          }
          for (const x of all) {
            const id = 'nf' + x.nfid;
            if (seen.has('u' + x.nfid) || cands.has(id)) continue;
            seen.add('u' + x.nfid);
            const yr = +x.year || 0; const img = [x.poster, x.img].find(v => /^https:\/\//.test(v || ''));
            const s = (await get('shows', id)) || { id, imdbId: '', title: decode(x.title), originalTitle: decode(x.title), overview: decode(x.synopsis), showType: x.vtype === 'series' ? 'series' : 'movie', releaseYear: yr, firstAirYear: yr, genres: [], rating: 0, imageSet: img ? { verticalPoster: { w240: img } } : {}, streamingOptions: {} };
            if (s._nf?.[w.country]) continue; // languages known and it wasn't in the language search
            s.streamingOptions[w.country] ||= [];
            if (!s.streamingOptions[w.country].some(o => o.service.id === 'netflix')) s.streamingOptions[w.country].push({ service: { id: 'netflix', name: 'Netflix' }, type: 'subscription', link: `https://www.netflix.com/title/${encodeURIComponent(x.nfid)}`, audios: [], subtitles: [] });
            s._unk ||= {}; s._unk[w.country] = true;
            cands.set(id, s);
          }
        }
        w.seen = [...seen].slice(-3000);
      }
    }
    // 3. Filter, fetching ratings only for titles that pass everything else.
    //    Titles still waiting for a rating (daily limit, OMDb down) stay pending and are judged on the next check.
    const hits = [];
    let rated = 0, omOk = !!k.om;
    const marks = (await get('kv', 'marks')) || {};
    const since = w.pendingSince || {};
    for (const id of Object.keys(since)) if (!cands.has(id)) { const s = await get('shows', id); if (s) cands.set(id, s); }
    const pending = {};
    for (const s of cands.values()) {
      if (marks[rk(s)] === 'seen') continue;
      let r = await get('ratings', rk(s));
      let ok = test(s, w, r, !!k.om);
      if (ok === 'rate' && omOk && rated < 60) {
        try { r = await omdb(s, k.om); rated++; await put('ratings', rk(s), r); ok = test(s, w, r); } catch { omOk = false; }
      }
      // after 3 days without a rating, judge it on what is known (better a surplus alert than a missed title)
      if (ok === 'rate' && Date.now() - (since[s.id] || Date.now()) > 3 * 864e5) ok = test(s, w, r, false);
      if (ok === 'rate') { pending[s.id] = since[s.id] || Date.now(); await put('shows', s.id, s); }
      if (ok === true) hits.push(s);
    }
    w.pendingSince = Object.fromEntries(Object.entries(pending).slice(-500));
    for (const s of hits) {
      const old = await get('shows', s.id);
      if (old?.streamingOptions) s.streamingOptions = { ...old.streamingOptions, ...s.streamingOptions };
      if (old?._nf && !s._nf) s._nf = old._nf;
      if (old?._unk && !s._unk) s._unk = old._unk;
      await put('shows', s.id, s);
    }
    w.last = now;
    return hits;
  }

  // New seasons of followed series: one /changes request (or a few pages) per country since the last check.
  async function checkSeasons(k, fresh, known) {
    const follow = (await get('kv', 'follow')) || {};
    const byCountry = {};
    for (const [id, f] of Object.entries(follow)) (byCountry[f.country] ||= []).push(id);
    const last = (await get('kv', 'seasonCheck')) || {};
    const now = Math.floor(Date.now() / 1000);
    const out = [];
    for (const [country, ids] of Object.entries(byCountry)) {
      const want = new Set(ids);
      const from = last[country] || now - 2 * 86400;
      let cursor = '';
      for (let page = 0; page < 20; page++) {
        const res = await sa('/changes', { country, change_type: 'new', item_type: 'season', from, include_unknown_dates: false, output_language: 'en', cursor }, k.sa);
        for (const c of res.changes || []) {
          if (!want.has(c.showId) || !c.season) continue;
          const key = `${c.showId}#${c.season}`;
          if (known.has(key)) continue;
          known.add(key);
          const s = res.shows?.[c.showId];
          if (s) {
            const old = await get('shows', s.id);
            if (old?.streamingOptions) s.streamingOptions = { ...old.streamingOptions, ...s.streamingOptions };
            if (old?._nf) s._nf = old._nf;
            await put('shows', s.id, s);
          }
          const item = { id: c.showId, season: c.season, service: c.service?.name || '', title: s?.title || follow[c.showId].title, t: Date.now() };
          fresh.unshift(item); out.push(item);
        }
        if (!res.hasMore) break; cursor = res.nextCursor;
      }
      last[country] = now;
    }
    await put('kv', 'seasonCheck', last);
    return out;
  }

  async function run() {
    const k = (await get('kv', 'keys')) || {};
    const watches = (await get('kv', 'watches')) || [];
    const follow = (await get('kv', 'follow')) || {};
    if (!k.sa || (!watches.length && !Object.keys(follow).length)) return { found: [], seasons: [], errors: 0 };
    const fresh = (await get('kv', 'fresh')) || [];
    const known = new Set(fresh.map(f => f.season ? `${f.id}#${f.season}` : f.id));
    const found = []; let errors = 0; let seasons = [];
    try { seasons = await checkSeasons(k, fresh, known); } catch { errors++; }
    for (const w of watches) {
      try {
        for (const s of await checkWatch(w, k)) if (!known.has(s.id)) { known.add(s.id); found.push(s); fresh.unshift({ id: s.id, watch: w.id, t: Date.now() }); }
      } catch (e) { errors++; }
    }
    await put('kv', 'watches', watches);
    await put('kv', 'fresh', fresh.slice(0, 300));
    await put('kv', 'lastCheck', Date.now());
    return { found, seasons, errors };
  }

  async function notify(reg, found, seasons = []) {
    if (!reg?.showNotification) return;
    if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') return;
    for (const x of seasons.slice(0, 5))
      await reg.showNotification(`New season: ${x.title}`, { body: `Season ${x.season}${x.service ? ' is on ' + x.service : ' is out'}.`, icon: 'icon-192.png', badge: 'badge-96.png', tag: `sf-season-${x.id}`, data: { url: './#new' } });
    if (!found.length) return;
    const names = found.slice(0, 3).map(s => s.title).join(', ');
    await reg.showNotification(found.length === 1 ? `New: ${found[0].title}` : `${found.length} new titles for you`, {
      body: found.length === 1 ? 'It matches one of your alerts.' : names + (found.length > 3 ? ` and ${found.length - 3} more` : ''),
      icon: 'icon-192.png', badge: 'badge-96.png', tag: 'sf-new', data: { url: './#new' }
    });
  }

  G.SFCheck = { run, notify, test, omdbFind, genreIds, kind, origins, selOf };
})(self);
