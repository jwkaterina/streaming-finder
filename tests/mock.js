// Mock APIs for the streaming finder: Streaming Availability, uNoGS, OMDb. Built to hit the edge cases.
const H = { 'access-control-allow-origin': '*' };
const J = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: H, body: JSON.stringify(body) });
const nfOpt = (aud = ['eng']) => ({ service: { id: 'netflix', name: 'Netflix' }, type: 'subscription', link: 'https://www.netflix.com/title/1', audios: aud.map(language => ({ language })), subtitles: [] });
function saShows() {
  const L = [];
  L.push({ id: 'sa1', imdbId: 'tt1001', title: 'Norway: The Dark Horse', originalTitle: 'Norway: The Dark Horse', showType: 'series', firstAirYear: 2026, seasonCount: 1, rating: 70, genres: [{ id: 'documentary', name: 'Documentary' }], streamingOptions: { de: [nfOpt(['eng', 'deu'])] } });
  L.push({ id: 'sa2', imdbId: 'tt1002', title: 'Ready or Not: Texas', originalTitle: 'Ready or Not: Texas', showType: 'series', firstAirYear: 2026, seasonCount: 1, rating: 0, genres: [{ id: 'crime', name: 'Crime' }], streamingOptions: { de: [nfOpt()] } });
  for (let i = 0; i < 28; i++) L.push({ id: 'saf' + i, imdbId: 'tt11' + String(i).padStart(2, '0'), title: 'Filler Movie ' + i, originalTitle: 'Filler Movie ' + i, showType: 'movie', releaseYear: 2026, rating: 65, genres: [{ id: 'drama', name: 'Drama' }], streamingOptions: { de: [nfOpt()] } });
  L.push({ id: 'saOld', imdbId: 'tt1200', title: 'Old Show', originalTitle: 'Old Show', showType: 'movie', releaseYear: 2020, rating: 80, genres: [{ id: 'drama', name: 'Drama' }], streamingOptions: { de: [nfOpt()] } });
  return L;
}
function dateMinus(base, days) { const d = new Date(base + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - days); return d.toISOString().slice(0, 10); }
function uaList() { // 250 Ukrainian-audio titles, newest added first (data stops 2026-06-09)
  const special = [
    { nfid: 1, title: 'Norway: The Dark Horse', vtype: 'series', year: 2026 },
    { nfid: 2, title: 'Brazil &#39;70: The Third Star', vtype: 'series', year: 2026 },
    { nfid: 3, title: 'The Marked Woman', vtype: 'movie', year: 2026 },
    { nfid: 4, title: 'Office Romance', vtype: 'movie', year: 2026 },
    { nfid: 5, title: 'Mating Season', vtype: 'series', year: 2026 },
    { nfid: 6, title: 'The Witness', vtype: 'series', year: 2026 },
  ];
  const L = [];
  for (let i = 0; i < 250; i++) {
    const td = dateMinus('2026-06-09', Math.floor(i * 3.2));
    const sp = special[i];
    L.push({ nfid: sp ? sp.nfid : 1000 + i, title: sp ? sp.title : (i === 230 ? 'Deep Page Title' : 'UA Title ' + i), vtype: sp ? sp.vtype : (i % 2 ? 'series' : 'movie'), year: sp ? sp.year : +td.slice(0, 4), titledate: td, synopsis: 'x', img: '' });
  }
  return L;
}
function unkList(extra) { // Netflix titles added after language data stopped (audio "Unknown")
  const L = [{ nfid: 82925778, title: 'The Murder of JonBen&eacute;t Ramsey', vtype: 'series', year: 2026, titledate: '2026-12-10' },
    { nfid: 9001, title: 'Licensed Old Movie', vtype: 'movie', year: 1999, titledate: '2026-11-01' }];
  for (let i = 0; i < 120; i++) L.push({ nfid: 9100 + i, title: 'Unk Filler ' + i, vtype: i % 2 ? 'series' : 'movie', year: 2026, titledate: dateMinus('2026-12-01', Math.floor(i * 1.3)) });
  return (extra || []).concat(L).sort((a, b) => b.titledate.localeCompare(a.titledate));
}
const OM = { // by imdb id
  tt1001: { Title: 'Norway: The Dark Horse', Year: '2026–', imdbRating: '7.2', Genre: 'Documentary', totalSeasons: '1', Country: 'Norway' },
  tt1002: { Title: 'Ready or Not: Texas', Year: '2026–', imdbRating: 'N/A', Genre: 'Crime', totalSeasons: '1', Country: 'USA' },
  tt1200: { Title: 'Old Show', Year: '2020', imdbRating: '8.0', Genre: 'Drama', Country: 'USA' },
  tt1500: { Title: 'Fresh Arrival', Year: '2026', imdbRating: '7.7', Genre: 'Drama', Country: 'USA' },
  tt2002: { Title: "Brazil 70: The Third Star", Year: '2026–', imdbRating: '7.3', Genre: 'Documentary, Sport', totalSeasons: '1', Country: 'Brazil' },
  tt2003: { Title: 'The Marked Woman', Year: '2025', imdbRating: '7.4', Genre: 'Thriller', Country: 'Spain' },
  tt2005: { Title: 'Mating Season', Year: '2026', imdbRating: '7.8', Genre: 'Comedy', totalSeasons: '1', Country: 'USA' },
  tt2006: { Title: 'The Witness', Year: '2026–', imdbRating: '8.1', Genre: 'Crime, Drama', totalSeasons: '1', Country: 'UK' },
  tt2007: { Title: 'The Murder of JonBenét Ramsey', Year: '2026', imdbRating: 'N/A', Genre: 'Documentary, Crime', totalSeasons: '1', Country: 'USA' },
};
for (let i = 0; i < 28; i++) OM['tt11' + String(i).padStart(2, '0')] = { Title: 'Filler Movie ' + i, Year: '2026', imdbRating: '6.5', Genre: 'Drama', Country: 'USA' };
const byTitle = {}; for (const [id, o] of Object.entries(OM)) byTitle[o.Title.toLowerCase()] = id;

function install(ctx, opt = {}) {
  const log = { sa: [], un: [], om: [] };
  const st = { omLimit: false, extraUnk: [], changes: [{ id: 'sa500', imdbId: 'tt1500', title: 'Fresh Arrival', originalTitle: 'Fresh Arrival', showType: 'movie', releaseYear: 2026, rating: 77, genres: [{ id: 'drama', name: 'Drama' }], streamingOptions: { de: [nfOpt()] } }], changePages: 1 };
  const SA = saShows(), UA = uaList();
  ctx.route('https://streaming-availability.p.rapidapi.com/**', r => {
    const u = new URL(r.request().url()); const q = Object.fromEntries(u.searchParams); log.sa.push(u.pathname + u.search);
    if (u.pathname === '/countries') return J(r, { de: { countryCode: 'de', name: 'Germany', services: [{ id: 'netflix', name: 'Netflix', streamingOptionTypes: { subscription: true } }, { id: 'prime', name: 'Prime Video', streamingOptionTypes: { subscription: true, rent: true, buy: true } }] } });
    if (u.pathname === '/genres') return J(r, ['action', 'comedy', 'crime', 'documentary', 'drama', 'thriller'].map(id => ({ id, name: id[0].toUpperCase() + id.slice(1) })));
    if (u.pathname === '/shows/search/filters') {
      let L = SA.filter(s => (!q.year_min || (s.releaseYear || s.firstAirYear) >= +q.year_min) && (!q.show_type || s.showType === q.show_type) && (!q.genres || s.genres.some(g => g.id === q.genres)) && (!q.rating_min || s.rating >= +q.rating_min));
      const off = +q.cursor || 0; const page = L.slice(off, off + 20);
      return J(r, { shows: page, hasMore: off + 20 < L.length, nextCursor: String(off + 20) });
    }
    if (u.pathname === '/changes') {
      const pg = +q.cursor || 0;
      if (q.item_type === 'season') return J(r, { changes: [], shows: {}, hasMore: false });
      const shows = pg === 0 ? Object.fromEntries(st.changes.map(s => [s.id, s])) : {};
      return J(r, { changes: [], shows, hasMore: pg + 1 < st.changePages, nextCursor: String(pg + 1) });
    }
    return J(r, {}, 404);
  });
  ctx.route('https://unogsng.p.rapidapi.com/**', r => {
    const u = new URL(r.request().url()); const q = Object.fromEntries(u.searchParams); log.un.push(u.search);
    if (u.pathname === '/countries') return J(r, { results: [{ id: 39, countrycode: 'DE ' }, { id: 78, countrycode: 'US' }] });
    let L;
    if (q.audio === 'Ukrainian') L = UA;
    else if (q.audio || q.subtitle) L = [];
    else if (q.newdate) L = unkList(st.extraUnk).filter(x => x.titledate >= q.newdate);
    else L = UA.concat(unkList(st.extraUnk));
    if (q.type) L = L.filter(x => x.vtype === q.type);
    if (q.query) L = L.filter(x => x.title.toLowerCase().includes(q.query.toLowerCase()));
    const off = +q.offset || 0, lim = +q.limit || 100;
    const body = { results: L.slice(off, off + lim) };
    if (off === 0) body.total = L.length; // like uNoGS: total only on the first page
    return J(r, body);
  });
  ctx.route('https://www.omdbapi.com/**', r => {
    const q = Object.fromEntries(new URL(r.request().url()).searchParams); log.om.push(q);
    if (st.omLimit) return J(r, { Response: 'False', Error: 'Request limit reached!' });
    const out = id => { const o = OM[id]; return o ? J(r, { Response: 'True', imdbID: id, Type: 'x', Ratings: [], imdbVotes: '100', ...o }) : J(r, { Response: 'False', Error: 'Incorrect IMDb ID.' }); };
    if (q.i) return out(q.i);
    const norm = s => String(s || '').toLowerCase().normalize('NFC');
    if (q.t) { const id = byTitle[norm(q.t)]; if (id && (!q.y || parseInt(OM[id].Year) === +q.y)) return out(id); return J(r, { Response: 'False', Error: 'Movie not found!' }); }
    if (q.s) { const w = norm(q.s).replace(/[^a-z0-9 ]/g, '').split(' ').filter(Boolean); const hits = Object.entries(OM).filter(([, o]) => w.every(x => norm(o.Title).replace(/[^a-z0-9 ]/g, '').includes(x))).map(([id, o]) => ({ Title: o.Title, Year: o.Year, imdbID: id }));
      return J(r, hits.length ? { Response: 'True', Search: hits } : { Response: 'False', Error: 'Movie not found!' }); }
    return J(r, { Response: 'False', Error: 'x' });
  });
  ctx.route(/fonts\.|nflxso|media-amazon|images-na/, r => r.abort());
  return { log, st };
}
module.exports = { install };
