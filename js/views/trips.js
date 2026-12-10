// Trips: plan day by day, keep bookings & tickets, tips people gave you, and update as you travel
// (today view, "I'm here", journal with photos), with a map of everything. Works without AI.
import { state, live, get, upsert, remove, cfg } from '../state.js';
import { $, $$, esc, setTitle, openSheet, confirmDlg, toast, today, addDays, fmtDate, fmtMoney, photoImg, hydrate, mapsLink, go, moreBtn } from '../ui.js';
import { uid } from '../storage.js';
import { pickLocation, loadLeaflet } from '../geo.js';
import { reverseGeocode, wikiSummary, aiReady, aiName, ask, parseJson } from '../ai.js';
import { compressImage, uploadRaw, deletePhotos, blobToBase64 } from '../media.js';
import { addUploads, withSigs, jobsFor } from '../uploads.js';
import { keywords } from '../match.js';

export const KINDS = {
  sight: { e: '🏛️', l: 'Sight' }, food: { e: '🍜', l: 'Food' }, cafe: { e: '☕', l: 'Café' }, nature: { e: '🌿', l: 'Nature' }, beach: { e: '🏖️', l: 'Beach' },
  activity: { e: '🎟️', l: 'Activity' }, shop: { e: '🛍️', l: 'Shopping' }, nightlife: { e: '🍸', l: 'Nightlife' }, city: { e: '🏙️', l: 'Town / area' }, other: { e: '📍', l: 'Other' },
};
export const BTYPES = {
  hotel: { e: '🏨', l: 'Stay' }, flight: { e: '✈️', l: 'Flight' }, train: { e: '🚆', l: 'Train' }, bus: { e: '🚌', l: 'Bus' }, car: { e: '🚗', l: 'Car / cab' },
  ferry: { e: '⛴️', l: 'Ferry' }, activity: { e: '🎟️', l: 'Tickets / activity' }, other: { e: '📎', l: 'Other' },
};
const EXP = { stay: '🏨 Stay', travel: '🚕 Travel', food: '🍜 Food', fun: '🎟️ Activities', shop: '🛍️ Shopping', other: '📦 Other' };
const PACK = ['ID / passport', 'Tickets & booking copies', 'Phone charger', 'Power bank', 'Medicines', 'Toiletries', 'Clothes', 'Comfortable shoes', 'Sunscreen', 'Sunglasses', 'Cash & cards', 'Water bottle', 'Umbrella / rain jacket', 'Travel adapter'];

/* ---------- small helpers ---------- */
const kind = k => KINDS[k] || KINDS.other, btype = k => BTYPES[k] || BTYPES.other;
export function tripDays(t) {
  if (!t.start) return [];
  const out = [], end = t.end && t.end >= t.start ? t.end : t.start;
  for (let d = t.start; d <= end && out.length < 60; d = addDays(d, 1)) out.push(d);
  return out;
}
export const tripState = t => { const n = today(); return !t.start ? 'idea' : n < t.start ? 'upcoming' : n > (t.end || t.start) ? 'past' : 'ongoing'; };
const dayLabel = (t, d) => { const i = tripDays(t).indexOf(d); return `Day ${i + 1} · ${new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`; };
// date-only strings get a local midnight, otherwise they'd be read as UTC
const fmtWhen = s => { if (!s) return ''; const d = new Date(s.length === 10 ? s + 'T00:00' : s); return isNaN(d) ? s : d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: s.length > 10 ? 'numeric' : undefined, minute: s.length > 10 ? '2-digit' : undefined }); };
const km = (a, b) => { const R = 6371, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng); return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2)); };
const fmtKm = d => (d < 1 ? `${Math.round(d * 100) * 10} m` : `${d < 10 ? d.toFixed(1) : Math.round(d)} km`);
const dirLink = p => (p?.lat ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}` : p?.address ? mapsLink({ q: p.address }) : p?.name ? mapsLink({ q: p.name }) : '');
const peopleNames = () => live('people').map(p => p.name).sort();
const fresh = id => get('trips', id);
const saveTrip = t => upsert('trips', t);
const stopsOn = (t, d) => (t.stops || []).filter(s => (s.day || '') === d).sort((a, b) => (a.order || 0) - (b.order || 0));
const bookingsOn = (t, d) => (t.bookings || []).filter(b => (b.start || '').slice(0, 10) === d || (b.type === 'hotel' && b.start && b.end && (b.start || '').slice(0, 10) < d && (b.end || '').slice(0, 10) > d));
const sortedStops = t => tripDays(t).flatMap(d => stopsOn(t, d)).concat(stopsOn(t, ''));
const stayOn = (t, d) => (t.bookings || []).find(b => b.type === 'hotel' && b.start && (b.start || '').slice(0, 10) <= d && (b.end || b.start).slice(0, 10) > d);

/* ---------- list of trips ---------- */
export function tripsList(view) {
  setTitle('Trips');
  const all = live('trips').sort((a, b) => ({ ongoing: 0, upcoming: 1, idea: 2, past: 3 }[tripState(a)] - { ongoing: 0, upcoming: 1, idea: 2, past: 3 }[tripState(b)]) || (a.start || '').localeCompare(b.start || ''));
  view.innerHTML = `${all.map(t => {
    const st = tripState(t), n = tripDays(t).length;
    const dIn = t.start ? Math.round((new Date(t.start + 'T00:00') - new Date(today() + 'T00:00')) / 864e5) : null;
    return `<a class="card trip-card ${st}" href="#/t/${t.id}" data-menu="trips:${t.id}">${moreBtn}${t.cover ? `<img class="trip-cover" src="${esc(t.cover)}" alt="" referrerpolicy="no-referrer">` : '<div class="trip-cover none">✈️</div>'}
      <div class="trip-info"><b>${esc(t.title)}</b><small class="muted">${esc(t.destination || '')}${t.start ? ` · ${fmtDate(t.start)}${n > 1 ? ` – ${fmtDate(t.end)}` : ''}` : ''}</small>
      <span class="trip-badge">${st === 'ongoing' ? `🟢 Day ${tripDays(t).indexOf(today()) + 1} of ${n}` : st === 'upcoming' ? `⏳ in ${dIn} day${dIn === 1 ? '' : 's'}` : st === 'past' ? '✓ Done' : '💭 Idea'}</span>
      <small class="muted">${(t.stops || []).length} places · ${(t.bookings || []).length} bookings${(t.tips || []).length ? ` · ${(t.tips || []).length} tips` : ''}</small></div></a>`;
  }).join('') || '<div class="empty">No trips yet. Tap ＋ to start planning one — add places day by day, your bookings and tickets, and the tips people give you.</div>'}
    <label class="btn ghost block">⬆️ Import a trip file<input type="file" id="trip-import" accept=".json,application/json" hidden></label>
    <button class="fab" id="trip-new" aria-label="New trip">＋</button>`;
  $('#trip-new').onclick = () => editTrip(null, t => go('#/t/' + t.id));
  $('#trip-import').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { const ids = await importTrips(JSON.parse(await f.text())); toast(`Imported ${ids.length} trip${ids.length === 1 ? '' : 's'}`); if (ids.length === 1) go('#/t/' + ids[0]); else tripsList(view); }
    catch (err) { toast('Could not import: ' + err.message, 5000); }
  };
}

// Accepts a trip file ({ trips: [...] }), a single trip object, or a full app backup. Importing the same file
// again updates that trip instead of adding a copy (records keep their ids).
export async function importTrips(j) {
  const list = Array.isArray(j?.trips) ? j.trips : j && typeof j === 'object' && (j.stops || j.bookings || j.start) ? [j] : null;
  if (!list?.length) throw new Error('no trips found in that file');
  const ids = [];
  for (const t of list) {
    if (!t.title) throw new Error('a trip is missing its title');
    const keep = ['stops', 'bookings', 'tips', 'journal', 'packing', 'expenses'];
    const rec = { ...t, id: t.id || uid() };
    for (const k of keep) rec[k] = (Array.isArray(t[k]) ? t[k] : []).map(x => ({ ...x, id: x.id || uid() }));
    const ex = get('trips', rec.id);
    if (ex) { rec.journal = ex.journal?.length ? ex.journal : rec.journal; rec.expenses = ex.expenses?.length ? ex.expenses : rec.expenses; } // don't wipe what you logged on the trip
    if (!rec.cover && rec.coverQuery) { const w = await wikiSummary(rec.coverQuery).catch(() => null); if (w?.image) rec.cover = w.image; }
    delete rec.coverQuery; delete rec.deleted;
    ids.push(saveTrip(rec).id);
  }
  return ids;
}

export function editTrip(t, done) {
  const isNew = !t; t = t || { title: '', destination: '', start: '', end: '' };
  const s = openSheet(`<h3>${isNew ? 'New trip' : 'Trip details'}</h3>
    <label>Where to?<input id="tr-dest" value="${esc(t.destination)}" placeholder="e.g. Goa, Kerala, Japan"></label>
    <label>Name<input id="tr-title" value="${esc(t.title)}" placeholder="e.g. Goa with the gang"></label>
    <div class="grid2"><label>From<input type="date" id="tr-start" value="${esc(t.start)}"></label><label>To<input type="date" id="tr-end" value="${esc(t.end)}"></label></div>
    <div class="row">${isNew ? '' : '<button class="btn danger ghost" id="tr-del">Delete trip</button>'}<span class="grow"></span><button class="btn primary" id="tr-ok">${isNew ? 'Create trip' : 'Save'}</button></div>`);
  $('#tr-ok', s.el).onclick = async () => {
    const dest = $('#tr-dest', s.el).value.trim(), title = $('#tr-title', s.el).value.trim() || (dest ? `Trip to ${dest}` : '');
    if (!title) return toast('Where are you going?');
    let start = $('#tr-start', s.el).value, end = $('#tr-end', s.el).value;
    if (start && end && end < start) [start, end] = [end, start];
    const x = { ...(isNew ? { stops: [], bookings: [], tips: [], journal: [], packing: [], expenses: [] } : fresh(t.id)), title, destination: dest, start, end: end || start };
    if (dest && (isNew || dest !== t.destination)) { const w = await wikiSummary(dest).catch(() => null); if (w?.image) x.cover = w.image; }
    const r = saveTrip(x); s.close(); done?.(r);
  };
  $('#tr-del', s.el)?.addEventListener('click', async () => {
    if (!(await confirmDlg(`Delete “${t.title}” with all its places, bookings, tickets and photos?`))) return;
    const x = fresh(t.id); (x.bookings || []).forEach(b => deletePhotos(b.files)); (x.journal || []).forEach(j => deletePhotos(j.photos)); remove('trips', x.id); s.close(); go('#/trips');
  });
}

/* ---------- a trip ---------- */
const TABS = { plan: '🗓️ Plan', map: '🗺️ Map', bookings: '🎫 Bookings', tips: '💡 Tips', journal: '📝 Journal', more: '⋯ More' };
let rerender = () => {};
export function tripPage(view, id, tab = 'plan') {
  const t = fresh(id);
  if (!t) { view.innerHTML = '<div class="empty">Trip not found.</div>'; return; }
  if (!TABS[tab]) tab = 'plan';
  rerender = () => tripPage(view, id, tab);
  setTitle(t.title, true);
  const st = tripState(t), n = tripDays(t).length;
  view.innerHTML = `
    <div class="trip-head">${t.cover ? `<img src="${esc(t.cover)}" alt="" referrerpolicy="no-referrer">` : ''}<div class="trip-head-t"><h2>${esc(t.title)}</h2>
      <small>${esc(t.destination || '')}${t.start ? ` · ${fmtDate(t.start)}${n > 1 ? ` – ${fmtDate(t.end)} · ${n} days` : ''}` : ' · dates not set'}${st === 'ongoing' ? ` · 🟢 Day ${tripDays(t).indexOf(today()) + 1}` : ''}</small></div></div>
    <div class="tabs trip-tabs">${Object.entries(TABS).map(([k, l]) => `<a href="#/t/${id}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div id="ttab"></div>`;
  ({ plan: planTab, map: mapTab, bookings: bookingsTab, tips: tipsTab, journal: journalTab, more: moreTab })[tab]($('#ttab'), t);
  hydrate(view);
}

/* ---------- plan: day by day (+ today, while travelling) ---------- */
function planTab(el, t) {
  const st = tripState(t), d0 = today();
  const days = tripDays(t);
  const now = new Date();
  const next = (t.bookings || []).filter(b => b.start && new Date(b.start) >= now).sort((a, b) => a.start.localeCompare(b.start))[0];
  const todays = st === 'ongoing' ? stopsOn(t, d0) : [];
  el.innerHTML = `
    ${st === 'ongoing' ? `<div class="card today-card"><div class="row"><b class="grow">☀️ Today · ${esc(dayLabel(t, d0))}</b></div>
      ${stayOn(t, d0) ? `<div class="small">🏨 Staying at <b>${esc(stayOn(t, d0).title)}</b> <a href="${esc(dirLink(stayOn(t, d0)))}" target="_blank" rel="noopener">directions</a></div>` : ''}
      ${next ? `<div class="small">⏭️ Next booking: ${btype(next.type).e} <b>${esc(next.title)}</b> · ${esc(fmtWhen(next.start))}</div>` : ''}
      ${todays.length ? `<div class="small muted">${todays.filter(s => s.status === 'visited').length} of ${todays.length} places done today</div>` : '<div class="small muted">Nothing planned for today — add places below.</div>'}
      <div class="row wrap"><button class="btn primary grow" id="tp-here">📍 I'm here</button><button class="btn grow" id="tp-update">📝 Add update</button></div></div>` : ''}
    ${st === 'upcoming' && next ? `<div class="card small">⏭️ First booking: ${btype(next.type).e} <b>${esc(next.title)}</b> · ${esc(fmtWhen(next.start))}</div>` : ''}
    ${!days.length ? `<div class="card small">Set the trip dates (⋯ More → Trip details) to plan day by day. Until then, everything goes under Ideas.</div>` : ''}
    ${days.map(d => {
      const stops = stopsOn(t, d), books = bookingsOn(t, d), stay = stayOn(t, d);
      return `<div class="day ${d === d0 ? 'is-today' : d < d0 && st !== 'upcoming' ? 'is-past' : ''}"><div class="day-h"><b>${esc(dayLabel(t, d))}</b>${stay ? `<small class="muted">🏨 ${esc(stay.title)}</small>` : ''}</div>
        ${books.filter(b => !(b.type === 'hotel' && b.start.slice(0, 10) < d)).map(b => `<button class="stop booking-row" data-bk="${b.id}"><span class="stop-e">${btype(b.type).e}</span><span class="grow"><b>${esc(b.title)}</b><small class="muted">${esc(fmtWhen(b.start).replace(/^\w+, /, ''))}${b.from || b.to ? ` · ${esc([b.from, b.to].filter(Boolean).join(' → '))}` : ''}${b.type === 'hotel' ? ' · check-in' : ''}</small></span></button>`).join('')}
        ${stops.map((s, i) => stopRow(t, s, i, stops.length)).join('')}
        <button class="btn ghost small add-stop" data-day="${d}">＋ Add a place</button></div>`;
    }).join('')}
    <div class="day"><div class="day-h"><b>💭 Ideas — not scheduled yet</b></div>
      ${stopsOn(t, '').map((s, i, a) => stopRow(t, s, i, a.length)).join('') || '<p class="small muted">Places you might go — add them here and move them to a day later.</p>'}
      <button class="btn ghost small add-stop" data-day="">＋ Add an idea</button></div>
    <button class="btn ghost block" id="tp-share">📤 Share itinerary</button>`;
  $$('.add-stop', el).forEach(b => b.onclick = () => editStop(t.id, null, b.dataset.day));
  $$('[data-stop]', el).forEach(b => b.onclick = e => { if (!e.target.closest('[data-mv], [data-tick]')) editStop(t.id, b.dataset.stop); });
  $$('[data-tick]', el).forEach(b => b.onclick = e => { e.stopPropagation(); const x = fresh(t.id), s = x.stops.find(s => s.id === b.dataset.tick); s.status = s.status === 'visited' ? 'planned' : 'visited'; s.visitedAt = s.status === 'visited' ? Date.now() : null; saveTrip(x); if (s.status === 'visited') toast(`✓ ${s.name}`); rerender(); });
  $$('[data-mv]', el).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const x = fresh(t.id), s = x.stops.find(s => s.id === b.dataset.mv), list = stopsOn(x, s.day || ''); const i = list.indexOf(s), j = i + (+b.dataset.dir);
    if (j < 0 || j >= list.length) return;
    list.forEach((y, k) => { y.order = k; }); [list[i].order, list[j].order] = [list[j].order, list[i].order]; saveTrip(x); rerender();
  });
  $$('[data-bk]', el).forEach(b => b.onclick = () => editBooking(t.id, b.dataset.bk));
  $('#tp-here')?.addEventListener('click', () => imHere(t.id));
  $('#tp-update')?.addEventListener('click', () => addJournal(t.id));
  $('#tp-share').onclick = () => shareItinerary(fresh(t.id));
  hydrate(el);
}
function stopRow(t, s, i, n) {
  const tips = (t.tips || []).filter(x => x.stopId === s.id).length;
  return `<div class="stop ${s.status || 'planned'}" data-stop="${s.id}" role="button" tabindex="0">
    <button class="stop-tick" data-tick="${s.id}" title="Visited">${s.status === 'visited' ? '✓' : s.status === 'skipped' ? '–' : ''}</button>
    <span class="stop-e">${kind(s.kind).e}</span>
    <span class="grow"><b>${esc(s.name)}</b><small class="muted">${[s.time, s.notes && s.notes.split('\n')[0].slice(0, 60), tips && `💡 ${tips}`, !s.lat && '📍 no location'].filter(Boolean).map(esc).join(' · ')}</small></span>
    <span class="stop-mv"><button data-mv="${s.id}" data-dir="-1" ${i ? '' : 'disabled'}>▲</button><button data-mv="${s.id}" data-dir="1" ${i < n - 1 ? '' : 'disabled'}>▼</button></span></div>`;
}

export function editStop(tripId, stopId, day = '') {
  const t = fresh(tripId), isNew = !stopId;
  const s = isNew ? { name: '', kind: 'sight', day, time: '', notes: '', status: 'planned' } : t.stops.find(x => x.id === stopId);
  const tips = (t.tips || []).filter(x => x.stopId === s.id);
  const sh = openSheet(`<h3>${isNew ? 'Add a place' : esc(s.name)}</h3>
    <label>Name<input id="st-n" value="${esc(s.name)}" placeholder="e.g. Fort Aguada, Thalassa, Anjuna flea market"></label>
    <div class="chips st-kinds">${Object.entries(KINDS).map(([k, v]) => `<button class="chip ${s.kind === k ? 'on' : ''}" data-k="${k}">${v.e} ${v.l}</button>`).join('')}</div>
    <div class="grid2"><label>Day<select id="st-d"><option value="">💭 Idea (no day yet)</option>${tripDays(t).map(d => `<option value="${d}" ${s.day === d ? 'selected' : ''}>${esc(dayLabel(t, d))}</option>`).join('')}</select></label>
      <label>Time <small>(optional)</small><input id="st-t" value="${esc(s.time || '')}" placeholder="e.g. 7 am, sunset"></label></div>
    <div class="row wrap"><button class="btn small" id="st-loc">${s.lat ? '📍 Change location' : '📍 Set location'}</button><small class="muted grow" id="st-locl">${esc(s.address || (s.lat ? `${s.lat}, ${s.lng}` : 'Paste a Google Maps link, search, or drop a pin'))}</small>
      ${s.lat ? `<a class="btn small ghost" target="_blank" rel="noopener" href="${esc(dirLink(s))}">Directions</a>` : ''}</div>
    <label>Notes<textarea id="st-notes" rows="3" placeholder="Opening hours, what to order, how to get there…">${esc(s.notes || '')}</textarea></label>
    ${isNew ? '' : `<div class="small muted">💡 Tips for this place</div>${tips.map(x => `<div class="tip small">“${esc(x.text)}”${x.from ? ` <span class="muted">— ${esc(x.from)}</span>` : ''}</div>`).join('') || '<p class="small muted">None yet.</p>'}<button class="btn small ghost" id="st-tip">＋ Add a tip</button>`}
    ${isNew ? '' : `<div class="seg block" id="st-status">${[['planned', 'Planned'], ['visited', '✓ Visited'], ['skipped', 'Skipped']].map(([k, l]) => `<button data-s="${k}" class="${(s.status || 'planned') === k ? 'on' : ''}">${l}</button>`).join('')}</div>`}
    <div class="row">${isNew ? '' : '<button class="btn danger ghost" id="st-del">Remove</button>'}<span class="grow"></span><button class="btn primary" id="st-ok">${isNew ? 'Add' : 'Save'}</button></div>`);
  let loc = s.lat ? { lat: s.lat, lng: s.lng, address: s.address } : null, k = s.kind, status = s.status || 'planned';
  $$('[data-k]', sh.el).forEach(b => b.onclick = () => { k = b.dataset.k; $$('[data-k]', sh.el).forEach(x => x.classList.toggle('on', x === b)); });
  $$('#st-status [data-s]', sh.el).forEach(b => b.onclick = () => { status = b.dataset.s; $$('#st-status [data-s]', sh.el).forEach(x => x.classList.toggle('on', x === b)); });
  $('#st-loc', sh.el).onclick = async () => {
    const name = $('#st-n', sh.el).value.trim();
    const p = await pickLocation({ title: name ? `Where is ${name}?` : 'Where is it?', start: loc, query: loc ? '' : [name, t.destination].filter(Boolean).join(', ') });
    if (!p) return;
    loc = { lat: p.lat, lng: p.lng, address: p.label || '' };
    $('#st-locl', sh.el).textContent = loc.address || `${p.lat}, ${p.lng}`;
    if (!$('#st-n', sh.el).value.trim() && p.label) $('#st-n', sh.el).value = p.label.split(',')[0];
  };
  const collect = () => {
    const name = $('#st-n', sh.el).value.trim(); if (!name) { toast('Give the place a name'); return null; }
    const x = fresh(tripId); let y = isNew ? null : x.stops.find(z => z.id === s.id);
    const newDay = $('#st-d', sh.el).value;
    const v = { name, kind: k, day: newDay, time: $('#st-t', sh.el).value.trim(), notes: $('#st-notes', sh.el).value.trim(), status, ...(loc ? { lat: loc.lat, lng: loc.lng, address: loc.address } : {}) };
    if (v.status === 'visited' && !(y?.visitedAt)) v.visitedAt = Date.now();
    if (!y) { y = { id: uid(), order: stopsOn(x, newDay).length, ...v }; x.stops = [...(x.stops || []), y]; }
    else { if (y.day !== newDay) v.order = stopsOn(x, newDay).length; Object.assign(y, v); }
    saveTrip(x); return y;
  };
  $('#st-ok', sh.el).onclick = () => { if (collect()) { sh.close(); rerender(); } };
  $('#st-tip', sh.el)?.addEventListener('click', () => { const y = collect(); if (!y) return; sh.close(); addTip(tripId, y.id, () => { rerender(); editStop(tripId, y.id); }); });
  $('#st-del', sh.el)?.addEventListener('click', async () => { if (!(await confirmDlg(`Remove ${s.name}?`, 'Remove'))) return; const x = fresh(tripId); x.stops = x.stops.filter(z => z.id !== s.id); x.tips = (x.tips || []).filter(z => z.stopId !== s.id); saveTrip(x); sh.close(); rerender(); });
  setTimeout(() => isNew && $('#st-n', sh.el).focus(), 50);
}

/* ---------- on the trip: where am I ---------- */
export function imHere(tripId) {
  if (!navigator.geolocation) return toast('Location not available on this device');
  toast('Finding you…');
  navigator.geolocation.getCurrentPosition(async pos => {
    const me = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    const t = fresh(tripId);
    const near = (t.stops || []).filter(s => s.lat).map(s => ({ s, d: km(me, s) })).sort((a, b) => a.d - b.d);
    const close = near.filter(x => x.d < 0.6 && x.s.status !== 'visited');
    const name = await reverseGeocode(me.lat, me.lng).catch(() => null);
    const sh = openSheet(`<h3>📍 You're here</h3><p class="small muted">${esc(name || `${me.lat.toFixed(5)}, ${me.lng.toFixed(5)}`)}</p>
      ${close.map(({ s, d }) => `<button class="btn block" data-visit="${s.id}">✓ Mark <b>${esc(s.name)}</b> visited <small class="muted">(${fmtKm(d)} away)</small></button>`).join('')}
      <button class="btn block" id="ih-add">＋ Add this spot to today</button>
      <button class="btn block" id="ih-note">📝 Post an update from here</button>
      ${near.length ? `<div class="small muted">Nearest planned: ${near.filter(x => x.s.status !== 'visited').slice(0, 3).map(({ s, d }) => `${esc(s.name)} ${fmtKm(d)}`).join(' · ') || 'all visited 🎉'}</div>` : ''}`);
    $$('[data-visit]', sh.el).forEach(b => b.onclick = () => { const x = fresh(tripId), s = x.stops.find(s => s.id === b.dataset.visit); s.status = 'visited'; s.visitedAt = Date.now(); saveTrip(x); sh.close(); toast(`✓ ${s.name}`); rerender(); });
    $('#ih-add', sh.el).onclick = () => { const x = fresh(tripId), d = tripDays(x).includes(today()) ? today() : ''; x.stops = [...(x.stops || []), { id: uid(), name: (name || 'Spot').split(',')[0], kind: 'other', day: d, order: stopsOn(x, d).length, status: 'visited', visitedAt: Date.now(), lat: +me.lat.toFixed(6), lng: +me.lng.toFixed(6), address: name || '' }]; saveTrip(x); sh.close(); toast('Added to today'); rerender(); };
    $('#ih-note', sh.el).onclick = () => { sh.close(); addJournal(tripId, { here: { ...me, label: name } }); };
  }, err => toast('Could not get your location: ' + err.message, 4000), { enableHighAccuracy: true, timeout: 15000 });
}

/* ---------- map ---------- */
let mapDay = '';
async function mapTab(el, t) {
  const days = tripDays(t);
  el.innerHTML = `<div class="chips day-chips">${[['', 'All'], ...days.map((d, i) => [d, `Day ${i + 1}`]), ['ideas', '💭 Ideas']].map(([k, l]) => `<button class="chip ${mapDay === k ? 'on' : ''}" data-md="${k}">${l}</button>`).join('')}</div>
    <div id="tmap" class="bigmap"></div>
    <div class="legend small"><span><i style="background:var(--accent)"></i>Planned</span><span><i style="background:#3aa17e"></i>Visited</span><span><i style="background:#999"></i>Skipped</span><span>🏨 Stay · 📝 Updates</span></div>
    <div class="row"><button class="btn small" id="tm-me">📍 Show me</button><span class="grow"></span><span class="small muted" id="tm-info"></span></div>`;
  $$('[data-md]', el).forEach(b => b.onclick = () => { mapDay = b.dataset.md; mapTab(el, fresh(t.id)); });
  try { await loadLeaflet(); } catch { $('#tmap').outerHTML = '<div class="empty">The map could not load (offline?).</div>'; return; }
  const map = L.map('tmap');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const pts = [];
  const icon = (html, cls) => L.divIcon({ className: '', html: `<div class="tpin ${cls}">${html}</div>`, iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14] });
  const stops = (mapDay === 'ideas' ? stopsOn(t, '') : mapDay ? stopsOn(t, mapDay) : sortedStops(t)).filter(s => s.lat);
  stops.forEach((s, i) => {
    const m = L.marker([s.lat, s.lng], { icon: icon(mapDay === 'ideas' ? kind(s.kind).e : i + 1, s.status || 'planned') }).addTo(map)
      .bindPopup(`<b>${kind(s.kind).e} ${esc(s.name)}</b><br><small>${s.day ? esc(dayLabel(t, s.day)) : 'Idea'}${s.time ? ' · ' + esc(s.time) : ''}</small>${s.notes ? `<br><small>${esc(s.notes.slice(0, 120))}</small>` : ''}<br><a href="${esc(dirLink(s))}" target="_blank" rel="noopener">Directions ↗</a>`);
    pts.push(m.getLatLng());
  });
  if (stops.length > 1 && mapDay !== 'ideas') L.polyline(stops.map(s => [s.lat, s.lng]), { color: '#d9573b', weight: 3, opacity: .6, dashArray: '6 8' }).addTo(map);
  for (const b of (t.bookings || []).filter(b => b.lat && (!mapDay || mapDay === 'ideas' ? !mapDay : (b.start || '').slice(0, 10) <= mapDay && (b.end || b.start || '').slice(0, 10) >= mapDay))) {
    L.marker([b.lat, b.lng], { icon: icon(btype(b.type).e, 'stay') }).addTo(map).bindPopup(`<b>${btype(b.type).e} ${esc(b.title)}</b><br><small>${esc(fmtWhen(b.start))}${b.end ? ' → ' + esc(fmtWhen(b.end)) : ''}</small><br><a href="${esc(dirLink(b))}" target="_blank" rel="noopener">Directions ↗</a>`);
    pts.push(L.latLng(b.lat, b.lng));
  }
  for (const j of (t.journal || []).filter(j => j.lat && (!mapDay || j.date === mapDay))) {
    L.marker([j.lat, j.lng], { icon: icon('📝', 'note') }).addTo(map).bindPopup(`<small>${esc(fmtWhen(j.at ? new Date(j.at).toISOString() : j.date))}</small><br>${esc((j.text || '').slice(0, 160))}`);
    pts.push(L.latLng(j.lat, j.lng));
  }
  if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 15 });
  else { map.setView([20.6, 78.9], 4); if (t.destination) import('../ai.js').then(m => m.geocode(t.destination)).then(g => g && map.setView([g.lat, g.lng], 11)); }
  const total = stops.reduce((sum, s, i) => sum + (i ? km(stops[i - 1], s) : 0), 0);
  $('#tm-info').textContent = stops.length ? `${stops.length} place${stops.length === 1 ? '' : 's'}${stops.length > 1 && mapDay !== 'ideas' ? ` · ~${fmtKm(total)} in a line` : ''}${(t.stops || []).some(s => !s.lat) ? ` · ${(t.stops || []).filter(s => !s.lat).length} without location` : ''}` : 'Add locations to your places to see them here.';
  let meMarker;
  $('#tm-me').onclick = () => navigator.geolocation?.getCurrentPosition(p => {
    const ll = [p.coords.latitude, p.coords.longitude];
    meMarker ? meMarker.setLatLng(ll) : (meMarker = L.circleMarker(ll, { radius: 9, color: '#fff', weight: 3, fillColor: '#3b7dd8', fillOpacity: 1 }).addTo(map).bindPopup('You'));
    map.setView(ll, Math.max(map.getZoom(), 14));
  }, e => toast(e.message), { enableHighAccuracy: true, timeout: 15000 });
}

/* ---------- bookings & tickets ---------- */
function bookingsTab(el, t) {
  const list = [...(t.bookings || [])].sort((a, b) => (a.start || '9').localeCompare(b.start || '9'));
  const total = {}; for (const b of list) if (b.cost) total[b.currency || cfg('currency')] = (total[b.currency || cfg('currency')] || 0) + +b.cost;
  el.innerHTML = `${list.map(b => `<button class="card booking" data-bk="${b.id}"><span class="bk-e">${btype(b.type).e}</span>
      <span class="grow"><b>${esc(b.title || btype(b.type).l)}</b>
        <small>${esc(fmtWhen(b.start))}${b.end ? ` → ${esc(fmtWhen(b.end))}` : ''}</small>
        ${b.from || b.to ? `<small class="muted">${esc([b.from, b.to].filter(Boolean).join(' → '))}</small>` : ''}
        ${b.confirmation ? `<small>🔖 <span class="mono">${esc(b.confirmation)}</span></small>` : ''}
        <small class="muted">${[b.cost && fmtMoney(b.cost, b.currency && b.currency.length <= 3 && !/^[A-Z]{3}$/.test(b.currency) ? b.currency : undefined), (b.files || []).length && `📎 ${(b.files || []).length}`].filter(Boolean).join(' · ')}</small></span></button>`).join('')
    || '<div class="empty">No bookings yet. Add hotels, flights, trains, cabs and tickets — with the confirmation number and the ticket itself, so it\'s all in one place when you need it.</div>'}
    ${Object.keys(total).length ? `<p class="small muted">Booked so far: ${Object.entries(total).map(([c, v]) => fmtMoney(v, c.length <= 3 && !/^[A-Z]{3}$/.test(c) ? c : undefined)).join(' + ')}</p>` : ''}
    <button class="btn primary block" id="bk-add">＋ Add a booking</button>`;
  $$('[data-bk]', el).forEach(b => b.onclick = () => editBooking(t.id, b.dataset.bk));
  $('#bk-add').onclick = () => editBooking(t.id, null);
}

const BOOK_SYSTEM = `Read this booking (hotel, flight, train, bus, cab, ferry or activity ticket / confirmation email) and return ONLY JSON:
{"type":"hotel|flight|train|bus|car|ferry|activity|other","title":"short title, e.g. 'IndiGo 6E 512 BLR→GOI' or 'Taj Fort Aguada'","start":"YYYY-MM-DDTHH:MM or YYYY-MM-DD (check-in / departure)","end":"same format or null (check-out / arrival)","from":"origin or null","to":"destination or null","address":"hotel/venue address or null","confirmation":"PNR / booking ID or null","cost":number or null,"currency":"INR|USD|…","notes":"seat, platform, terminal, check-in time, cancellation policy, anything useful"}
Use null for anything not present.`;
async function readBooking(files, text) {
  const content = [];
  for (const f of files.slice(0, 3)) content.push(f.type === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await blobToBase64(f) } }
    : { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await blobToBase64(await compressImage(f, 2000, 0.85)) } });
  content.push({ type: 'text', text: text ? `Booking text:\n${text}` : 'Read the booking.' });
  const j = parseJson(await ask({ system: BOOK_SYSTEM, content, tier: 'smart', maxTokens: 1500 }));
  if (!j) throw new Error('Could not read that booking');
  return j;
}

function editBooking(tripId, bookingId) {
  const t = fresh(tripId), isNew = !bookingId;
  const b = isNew ? { type: 'hotel', title: '', start: '', end: '', files: [] } : structuredClone(t.bookings.find(x => x.id === bookingId));
  b.files = b.files || [];
  const added = [];
  const sh = openSheet(`<h3>${isNew ? 'Add a booking' : esc(b.title || 'Booking')}</h3>
    <div class="chips" id="bk-types">${Object.entries(BTYPES).map(([k, v]) => `<button class="chip ${b.type === k ? 'on' : ''}" data-ty="${k}">${v.e} ${v.l}</button>`).join('')}</div>
    <div class="card bk-files"><div class="files edit" id="bk-f"></div>
      <div class="row wrap"><label class="btn small">📷 Ticket photo<input type="file" id="bk-cam" accept="image/*" capture="environment" hidden></label><label class="btn small">📎 Ticket / PDF<input type="file" id="bk-gal" accept="image/*,application/pdf" multiple hidden></label>
      ${aiReady() ? `<button class="btn small" id="bk-paste">📋 Paste email text</button>` : ''}</div>
      <small class="muted" id="bk-st">${aiReady() ? `Attach the ticket or paste the confirmation email and ${aiName()} fills in the details.` : 'Attach the ticket so it\'s handy offline-ish, in your Drive.'}</small></div>
    <label>Title<input id="bk-title" value="${esc(b.title)}" placeholder="e.g. Taj Fort Aguada · IndiGo 6E 512"></label>
    <div class="grid2"><label><span id="bk-sl">${b.type === 'hotel' ? 'Check-in' : 'Starts / departs'}</span><input type="datetime-local" id="bk-start" value="${esc((b.start || '').length === 10 ? b.start + 'T12:00' : b.start || '')}"></label>
      <label><span id="bk-el">${b.type === 'hotel' ? 'Check-out' : 'Ends / arrives'}</span><input type="datetime-local" id="bk-end" value="${esc((b.end || '').length === 10 ? b.end + 'T11:00' : b.end || '')}"></label></div>
    <div class="grid2 bk-route"><label>From<input id="bk-from" value="${esc(b.from || '')}"></label><label>To<input id="bk-to" value="${esc(b.to || '')}"></label></div>
    <div class="grid2"><label>Confirmation / PNR<input id="bk-conf" value="${esc(b.confirmation || '')}" autocomplete="off"></label><label>Cost<input id="bk-cost" type="number" inputmode="decimal" value="${esc(b.cost ?? '')}"></label></div>
    <div class="row wrap"><button class="btn small" id="bk-loc">${b.lat ? '📍 Change location' : '📍 Set location'}</button><small class="muted grow" id="bk-locl">${esc(b.address || (b.lat ? `${b.lat}, ${b.lng}` : 'For stays and venues — shows on the map'))}</small></div>
    <label>Notes<textarea id="bk-notes" rows="3" placeholder="Seat, terminal, check-in time, cancellation policy…">${esc(b.notes || '')}</textarea></label>
    <div class="row">${isNew ? '' : '<button class="btn danger ghost" id="bk-del">Delete</button>'}${b.confirmation ? '<button class="btn ghost" id="bk-copy">📋 Copy PNR</button>' : ''}<span class="grow"></span><button class="btn primary" id="bk-ok">Save</button></div>`,
  { onClose: () => { if (!saved) deletePhotos(added); } });
  let saved = false;
  const setType = k => { b.type = k; $$('[data-ty]', sh.el).forEach(x => x.classList.toggle('on', x.dataset.ty === k)); $('#bk-sl', sh.el).textContent = k === 'hotel' ? 'Check-in' : 'Starts / departs'; $('#bk-el', sh.el).textContent = k === 'hotel' ? 'Check-out' : 'Ends / arrives'; $('.bk-route', sh.el).hidden = ['hotel', 'activity'].includes(k); };
  setType(b.type);
  $$('[data-ty]', sh.el).forEach(x => x.onclick = () => setType(x.dataset.ty));
  const drawFiles = () => {
    $('#bk-f', sh.el).innerHTML = b.files.map((f, i) => `<div class="ph">${f.mime === 'application/pdf' ? `<button class="pdfthumb" data-open="${esc(f.f)}">📄 ${esc((f.name || 'PDF').slice(0, 14))}</button>` : `<img class="thumb" data-fid="${esc(f.t || f.f)}" data-full="${esc(f.f)}" alt="">`}<button class="icon ph-x" data-i="${i}">✕</button></div>`).join('');
    $$('#bk-f .ph-x', sh.el).forEach(x => x.onclick = () => { b.files.splice(+x.dataset.i, 1); drawFiles(); });
    $$('#bk-f [data-open]', sh.el).forEach(x => x.onclick = async () => { const w = window.open('', '_blank'); try { const u = await state.backend.fileUrl(x.dataset.open); if (w) w.location = u; else location.href = u; } catch (e) { w?.close(); toast(e.message); } });
    hydrate($('#bk-f', sh.el));
  };
  drawFiles();
  const fill = j => {
    const set = (id, v) => { const e = $(id, sh.el); if (v !== null && v !== undefined && v !== '' && !e.value) e.value = v; };
    if (j.type && BTYPES[j.type]) setType(j.type);
    set('#bk-title', j.title); set('#bk-from', j.from); set('#bk-to', j.to); set('#bk-conf', j.confirmation); set('#bk-cost', j.cost); set('#bk-notes', j.notes);
    const dt = v => (v ? (v.length === 10 ? v + 'T12:00' : v.slice(0, 16)) : '');
    set('#bk-start', dt(j.start)); set('#bk-end', dt(j.end));
    if (j.currency) b.currency = j.currency;
    if (j.address) { b.address = j.address; $('#bk-locl', sh.el).textContent = j.address; import('../ai.js').then(m => m.geocode(j.address)).then(g => { if (g && !b.lat) { b.lat = g.lat; b.lng = g.lng; } }); }
  };
  const onFiles = async e => {
    const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
    const st = $('#bk-st', sh.el), ok = $('#bk-ok', sh.el); ok.disabled = true;
    try {
      let i = 0;
      for (const f of files) {
        st.textContent = `Saving ${++i}/${files.length}…`;
        if (f.type === 'application/pdf') { const rec = { f: await uploadRaw(f, f.name), mime: 'application/pdf', name: f.name }; b.files.push(rec); added.push(rec); }
        else { const [full, th] = await Promise.all([compressImage(f, 2200, 0.85), compressImage(f, 420, 0.75)]); const rec = { f: await state.backend.putFile(full, `ticket-${today()}-${i}.jpg`), t: await state.backend.putFile(th, `ticket-${today()}-${i}_thumb.jpg`), mime: 'image/jpeg' }; b.files.push(rec); added.push(rec); }
      }
      drawFiles(); st.textContent = `${b.files.length} file(s) attached.`;
      if (aiReady()) { st.textContent = `✨ Reading the ticket…`; try { fill(await readBooking(files)); st.textContent = '✅ Filled in — check the details.'; } catch (err) { st.textContent = `Attached. ${aiName()} couldn't read it (${err.message.slice(0, 80)}) — fill in what you need.`; } }
    } catch (err) { st.textContent = 'Could not attach: ' + err.message; }
    ok.disabled = false;
  };
  $('#bk-cam', sh.el).onchange = onFiles; $('#bk-gal', sh.el).onchange = onFiles;
  $('#bk-paste', sh.el)?.addEventListener('click', async () => {
    let txt = ''; try { txt = await navigator.clipboard.readText(); } catch { txt = prompt('Paste the confirmation email text') || ''; }
    if (!txt.trim()) return toast('Copy the confirmation email first');
    const st = $('#bk-st', sh.el); st.textContent = '✨ Reading…';
    try { fill(await readBooking([], txt)); st.textContent = '✅ Filled in — check the details.'; } catch (err) { st.textContent = `${aiName()} couldn't read it: ${err.message.slice(0, 100)}`; }
  });
  $('#bk-loc', sh.el).onclick = async () => {
    const p = await pickLocation({ title: 'Where is it?', start: b.lat ? b : null, query: b.lat ? '' : [$('#bk-title', sh.el).value.trim(), t.destination].filter(Boolean).join(', ') });
    if (p) { b.lat = p.lat; b.lng = p.lng; b.address = p.label || b.address || ''; $('#bk-locl', sh.el).textContent = b.address || `${p.lat}, ${p.lng}`; }
  };
  $('#bk-copy', sh.el)?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(b.confirmation); toast('Copied ' + b.confirmation); } catch { toast(b.confirmation, 5000); } });
  $('#bk-ok', sh.el).onclick = () => {
    const v = { title: $('#bk-title', sh.el).value.trim() || btype(b.type).l, start: $('#bk-start', sh.el).value, end: $('#bk-end', sh.el).value, from: $('#bk-from', sh.el).value.trim(), to: $('#bk-to', sh.el).value.trim(),
      confirmation: $('#bk-conf', sh.el).value.trim(), cost: $('#bk-cost', sh.el).value === '' ? null : +$('#bk-cost', sh.el).value, notes: $('#bk-notes', sh.el).value.trim() };
    const x = fresh(tripId), rec = { ...b, ...v, id: b.id || uid() };
    x.bookings = isNew ? [...(x.bookings || []), rec] : x.bookings.map(y => (y.id === rec.id ? rec : y));
    saved = true; saveTrip(x); sh.close(); toast('Saved'); rerender();
  };
  $('#bk-del', sh.el)?.addEventListener('click', async () => {
    if (!(await confirmDlg('Delete this booking and its tickets?'))) return;
    const x = fresh(tripId); const old = x.bookings.find(y => y.id === b.id); deletePhotos(old?.files); x.bookings = x.bookings.filter(y => y.id !== b.id); saved = true; saveTrip(x); sh.close(); rerender();
  });
}

/* ---------- tips ---------- */
function relatedNotes(t) {
  const words = new Set([t.destination, ...(t.stops || []).map(s => s.name)].flatMap(x => keywords(x || '')).filter(w => w.length > 3));
  if (!words.size) return [];
  return live('facts').filter(f => keywords(`${f.title} ${f.detail || ''}`).some(w => words.has(w))).slice(0, 12);
}
function tipsTab(el, t) {
  const tips = t.tips || [];
  const general = tips.filter(x => !x.stopId), byStop = (t.stops || []).map(s => [s, tips.filter(x => x.stopId === s.id)]).filter(([, l]) => l.length);
  const rel = relatedNotes(t);
  const tipHtml = x => `<div class="tip" data-tip="${x.id}">“${esc(x.text)}”${x.from ? `<small class="muted"> — ${esc(x.from)}</small>` : ''}<button class="icon small" data-tdel="${x.id}">✕</button></div>`;
  el.innerHTML = `
    <button class="btn primary block" id="tip-add">＋ Add a tip</button>
    ${general.length ? `<h3 class="section">For the whole trip</h3><div class="card">${general.map(tipHtml).join('')}</div>` : ''}
    ${byStop.map(([s, l]) => `<h3 class="section">${kind(s.kind).e} ${esc(s.name)}</h3><div class="card">${l.map(tipHtml).join('')}</div>`).join('')}
    ${!tips.length ? '<div class="empty">Write down the tips and tricks people give you — “go to Anjuna before 10 am”, “try the prawn curry at Ritz Classic” — for the whole trip or a specific place.</div>' : ''}
    ${rel.length ? `<h3 class="section">From your notes about people</h3><div class="card">${rel.map(f => `<div class="tip small">${esc(f.title)}${f.detail && f.detail !== f.title ? ` — ${esc(f.detail)}` : ''} <small class="muted">· ${esc(get('people', f.personId)?.name || '')}</small></div>`).join('')}</div>` : ''}`;
  $('#tip-add').onclick = () => addTip(t.id, null, rerender);
  $$('[data-tdel]', el).forEach(b => b.onclick = async () => { if (!(await confirmDlg('Delete this tip?', 'Delete'))) return; const x = fresh(t.id); x.tips = x.tips.filter(y => y.id !== b.dataset.tdel); saveTrip(x); rerender(); });
}
function addTip(tripId, stopId, done) {
  const t = fresh(tripId);
  const sh = openSheet(`<h3>💡 Add a tip</h3>
    <label>Tip<textarea id="tp-x" rows="3" placeholder="e.g. Book the sunset cruise a day ahead; ask for the window table"></textarea></label>
    <div class="grid2"><label>Who told you<input id="tp-f" list="tp-ppl" placeholder="Name"></label>
      <label>About<select id="tp-s"><option value="">The whole trip</option>${(t.stops || []).map(s => `<option value="${s.id}" ${s.id === stopId ? 'selected' : ''}>${kind(s.kind).e} ${esc(s.name)}</option>`).join('')}</select></label></div>
    <datalist id="tp-ppl">${peopleNames().map(n => `<option>${esc(n)}</option>`).join('')}</datalist>
    <button class="btn primary block" id="tp-ok">Save tip</button>`);
  $('#tp-ok', sh.el).onclick = () => {
    const text = $('#tp-x', sh.el).value.trim(); if (!text) return toast('Write the tip');
    const x = fresh(tripId); x.tips = [...(x.tips || []), { id: uid(), text, from: $('#tp-f', sh.el).value.trim(), stopId: $('#tp-s', sh.el).value || null, at: Date.now() }];
    saveTrip(x); sh.close(); toast('Tip saved'); done?.();
  };
  setTimeout(() => $('#tp-x', sh.el).focus(), 50);
}

/* ---------- journal: updates as you go ---------- */
function journalTab(el, t) {
  const list = [...(t.journal || [])].sort((a, b) => (b.at || 0) - (a.at || 0));
  let lastDay = '';
  el.innerHTML = `<button class="btn primary block" id="jr-add">📝 Add an update</button>
    ${list.map(j => { const d = j.date || ''; const head = d !== lastDay ? `<h3 class="section">${t.start && tripDays(t).includes(d) ? esc(dayLabel(t, d)) : esc(fmtDate(d))}</h3>` : ''; lastDay = d;
      const ups = jobsFor('trips', t.id, j.id);
      return `${head}<div class="card jentry"><div class="row"><small class="muted grow">${new Date(j.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${j.place ? ` · 📍 ${esc(j.place)}` : ''}</small><button class="icon small" data-jdel="${j.id}">✕</button></div>
        ${j.text ? `<p class="pre">${esc(j.text)}</p>` : ''}
        ${(j.photos || []).length || ups.length ? `<div class="photos">${(j.photos || []).map(p => photoImg(p)).join('')}${ups.map(u => `<div class="ph up working"><img class="thumb" src="${u.preview}" alt=""><span class="up-ov"><i class="up-spin"></i></span></div>`).join('')}</div>` : ''}</div>`; }).join('')
    || '<div class="empty">Post short updates as you travel — what you did, a photo, where you were. They show up on the map too.</div>'}`;
  $('#jr-add').onclick = () => addJournal(t.id);
  $$('[data-jdel]', el).forEach(b => b.onclick = async () => { if (!(await confirmDlg('Delete this update and its photos?'))) return; const x = fresh(t.id); const j = x.journal.find(y => y.id === b.dataset.jdel); deletePhotos(j?.photos); x.journal = x.journal.filter(y => y.id !== b.dataset.jdel); saveTrip(x); rerender(); });
  hydrate(el);
}
export function addJournal(tripId, { here = null } = {}) {
  let loc = here, files = [];
  const sh = openSheet(`<h3>📝 Trip update</h3>
    <textarea id="jr-t" rows="4" placeholder="What happened? e.g. Sunset at Chapora fort — worth the climb!"></textarea>
    <div class="photos edit" id="jr-p"></div>
    <div class="row wrap"><label class="btn small">📷 Photo<input type="file" id="jr-cam" accept="image/*" capture="environment" hidden></label><label class="btn small">🖼️ Gallery<input type="file" id="jr-gal" accept="image/*" multiple hidden></label>
      <button class="btn small" id="jr-loc">${loc ? '📍 Location added' : '📍 Add my location'}</button></div>
    <small class="muted" id="jr-ll">${esc(loc?.label || '')}</small>
    <button class="btn primary block" id="jr-ok">Post</button>`);
  const draw = () => { $('#jr-p', sh.el).innerHTML = files.map(f => `<div class="ph"><img class="thumb" src="${f.url}" alt=""></div>`).join(''); };
  const onFiles = async e => { const fs = [...e.target.files]; e.target.value = ''; for (const f of fs) files.push({ file: f, url: URL.createObjectURL(f) }); draw(); };
  $('#jr-cam', sh.el).onchange = onFiles; $('#jr-gal', sh.el).onchange = onFiles;
  const locate = () => navigator.geolocation?.getCurrentPosition(async p => { loc = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }; $('#jr-loc', sh.el).textContent = '📍 Location added'; const n = await reverseGeocode(loc.lat, loc.lng).catch(() => null); loc.label = n; $('#jr-ll', sh.el).textContent = n || ''; }, () => toast('Could not get your location'), { enableHighAccuracy: true, timeout: 15000 });
  $('#jr-loc', sh.el).onclick = locate;
  if (!loc && tripState(fresh(tripId)) === 'ongoing') locate(); // on the trip: tag where you are
  $('#jr-ok', sh.el).onclick = async () => {
    const text = $('#jr-t', sh.el).value.trim(); if (!text && !files.length) return toast('Write something or add a photo');
    const x = fresh(tripId), j = { id: uid(), at: Date.now(), date: today(), text, photos: [], ...(loc ? { lat: loc.lat, lng: loc.lng, place: (loc.label || '').split(',').slice(0, 2).join(',') } : {}) };
    x.journal = [...(x.journal || []), j]; saveTrip(x);
    if (files.length) addUploads(await withSigs(files.map(f => f.file)), { target: { coll: 'trips', id: tripId, key: j.id, attach: (rec, photo) => { const y = rec.journal?.find(z => z.id === j.id); if (y) y.photos = [...(y.photos || []), photo]; } } });
    sh.close(); toast(files.length ? 'Posted — photos uploading' : 'Posted'); rerender();
  };
  setTimeout(() => $('#jr-t', sh.el).focus(), 50);
}

/* ---------- more: packing, expenses, settings ---------- */
function moreTab(el, t) {
  const pk = t.packing || [], ex = t.expenses || [];
  const cur = cfg('currency');
  const byCat = {}; for (const e of ex) byCat[e.cat || 'other'] = (byCat[e.cat || 'other'] || 0) + (+e.amount || 0);
  const total = ex.reduce((s, e) => s + (+e.amount || 0), 0), booked = (t.bookings || []).reduce((s, b) => s + (+b.cost || 0), 0);
  el.innerHTML = `
    <h3 class="section">🧳 Packing <small>${pk.filter(p => p.done).length}/${pk.length}</small></h3>
    <div class="card">${pk.map(p => `<label class="check"><input type="checkbox" data-pk="${p.id}" ${p.done ? 'checked' : ''}> <span class="grow ${p.done ? 'muted' : ''}">${esc(p.text)}</span><button class="icon small" data-pkdel="${p.id}">✕</button></label>`).join('') || '<p class="small muted">Nothing yet.</p>'}
      <form class="row" id="pk-f"><input id="pk-x" class="grow" placeholder="Add an item"><button class="btn small" type="submit">Add</button></form>
      ${pk.length ? '' : '<button class="btn small ghost" id="pk-std">＋ Add the usual essentials</button>'}</div>
    <h3 class="section">💸 Expenses <small>${fmtMoney(total, cur)}${booked ? ` + ${fmtMoney(booked, cur)} booked` : ''}</small></h3>
    <div class="card">${Object.keys(byCat).length ? `<div class="chips">${Object.entries(byCat).map(([k, v]) => `<span class="chip">${EXP[k] || k} ${fmtMoney(v, cur)}</span>`).join('')}</div>` : ''}
      ${[...ex].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(e => `<div class="row small exp"><span class="grow">${(EXP[e.cat] || '📦').split(' ')[0]} ${esc(e.what)} <span class="muted">· ${fmtDate(e.date)}</span></span><b>${fmtMoney(e.amount, cur)}</b><button class="icon small" data-exdel="${e.id}">✕</button></div>`).join('')}
      <form id="ex-f" class="ex-f"><div class="row"><input id="ex-w" class="grow" placeholder="What (e.g. Dinner at Thalassa)"><input id="ex-a" type="number" inputmode="decimal" placeholder="${esc(cur)}" class="ex-amt"></div>
        <div class="row"><select id="ex-c" class="grow">${Object.entries(EXP).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><button class="btn small primary" type="submit">Add</button></div></form></div>
    <h3 class="section">Trip</h3>
    <div class="row wrap"><button class="btn" id="tr-edit">✏️ Trip details & dates</button><button class="btn" id="tr-share">📤 Share itinerary</button></div>`;
  const upd = fn => { const x = fresh(t.id); fn(x); saveTrip(x); rerender(); };
  $$('[data-pk]', el).forEach(c => c.onchange = () => upd(x => { x.packing.find(p => p.id === c.dataset.pk).done = c.checked; }));
  $$('[data-pkdel]', el).forEach(b => b.onclick = e => { e.preventDefault(); upd(x => { x.packing = x.packing.filter(p => p.id !== b.dataset.pkdel); }); });
  $('#pk-f').onsubmit = e => { e.preventDefault(); const v = $('#pk-x').value.trim(); if (v) upd(x => { x.packing = [...(x.packing || []), { id: uid(), text: v, done: false }]; }); };
  $('#pk-std')?.addEventListener('click', () => upd(x => { x.packing = PACK.map(text => ({ id: uid(), text, done: false })); }));
  $('#ex-f').onsubmit = e => { e.preventDefault(); const w = $('#ex-w').value.trim(), a = +$('#ex-a').value; if (!w || !a) return toast('What and how much?'); upd(x => { x.expenses = [...(x.expenses || []), { id: uid(), what: w, amount: a, cat: $('#ex-c').value, date: today() }]; }); };
  $$('[data-exdel]', el).forEach(b => b.onclick = () => upd(x => { x.expenses = x.expenses.filter(y => y.id !== b.dataset.exdel); }));
  $('#tr-edit').onclick = () => editTrip(fresh(t.id), rerender);
  $('#tr-share').onclick = () => shareItinerary(fresh(t.id));
}

function shareItinerary(t) {
  const L = [`✈️ ${t.title}${t.destination ? ` — ${t.destination}` : ''}`, t.start ? `${fmtDate(t.start)}${t.end && t.end !== t.start ? ` – ${fmtDate(t.end)}` : ''}` : '', ''];
  for (const d of tripDays(t)) {
    const stops = stopsOn(t, d), books = bookingsOn(t, d).filter(b => !(b.type === 'hotel' && b.start.slice(0, 10) < d)), stay = stayOn(t, d);
    if (!stops.length && !books.length && !stay) continue;
    L.push(`📅 ${dayLabel(t, d)}${stay ? ` · 🏨 ${stay.title}` : ''}`);
    for (const b of books) L.push(`  ${btype(b.type).e} ${b.title} · ${fmtWhen(b.start).replace(/^\w+, /, '')}${b.from || b.to ? ` (${[b.from, b.to].filter(Boolean).join(' → ')})` : ''}`);
    for (const s of stops) L.push(`  ${kind(s.kind).e} ${s.name}${s.time ? ` — ${s.time}` : ''}${s.lat ? ` · https://maps.google.com/?q=${s.lat},${s.lng}` : ''}`);
    L.push('');
  }
  const ideas = stopsOn(t, ''); if (ideas.length) L.push(`💭 Ideas: ${ideas.map(s => s.name).join(', ')}`);
  const text = L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (navigator.share) navigator.share({ title: t.title, text }).catch(() => {});
  else navigator.clipboard.writeText(text).then(() => toast('Itinerary copied'), () => toast('Could not copy'));
}

/* ---------- Home card ---------- */
export function tripHomeCard() {
  const t = live('trips').filter(x => ['ongoing', 'upcoming'].includes(tripState(x))).sort((a, b) => (a.start || '').localeCompare(b.start || ''))[0];
  if (!t) return '';
  const st = tripState(t);
  if (st === 'upcoming') { const n = Math.round((new Date(t.start + 'T00:00') - new Date(today() + 'T00:00')) / 864e5); if (n > 21) return ''; return `<a class="card row" href="#/t/${t.id}">✈️ <span class="grow"><b>${esc(t.title)}</b><br><small class="muted">in ${n} day${n === 1 ? '' : 's'} · ${(t.bookings || []).length} bookings · ${(t.packing || []).filter(p => !p.done).length ? `${(t.packing || []).filter(p => !p.done).length} things left to pack` : 'packing list ready'}</small></span><span class="muted">›</span></a>`; }
  const todays = stopsOn(t, today()), nextStop = todays.find(s => s.status !== 'visited' && s.status !== 'skipped');
  return `<a class="card row today-card" href="#/t/${t.id}">✈️ <span class="grow"><b>${esc(t.title)} · Day ${tripDays(t).indexOf(today()) + 1}</b><br><small>${nextStop ? `Next: ${kind(nextStop.kind).e} ${esc(nextStop.name)}${nextStop.time ? ` (${esc(nextStop.time)})` : ''}` : todays.length ? 'All done for today 🎉' : 'Tap to plan today'}</small></span><span class="muted">›</span></a>`;
}
