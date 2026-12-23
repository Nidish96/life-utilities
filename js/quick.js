// The big ＋ ("add anything", ordered for where you are) and the ⋯ / long-press menu on cards
// (delete with Undo, pin, archive). Deleting is instant; files are only cleaned up once Undo has passed.
import { state, live, get, upsert, remove, emit } from './state.js';
import { $, $$, esc, openSheet, go, undoToast } from './ui.js';
export { moreBtn } from './ui.js';
import { deletePhotos } from './media.js';
import { newNote } from './views/notes.js';
import { newList } from './views/lists.js';
import { addTitle } from './views/watch.js';
import { quickSign } from './sign.js';
import { tripState, editTrip, addJournal, imHere, editStop } from './views/trips.js';

/* ---------- ＋ add anything ---------- */
export function quickAdd() {
  const hash = location.hash || '#/';
  const trip = live('trips').filter(t => tripState(t) === 'ongoing')[0] || null;
  const atTrip = hash.match(/^#\/t\/([^/?]+)/)?.[1];
  const tripFor = atTrip ? get('trips', atTrip) : trip;
  const opts = {
    person: { e: '💛', l: 'Something about a person', s: 'what they like, want, said', go: () => go('#/add') },
    meeting: { e: '🗓️', l: 'Meeting minutes', s: 'starts now', go: () => go('#/n/' + newNote('meeting').id) },
    note: { e: '📝', l: 'Note', go: () => go('#/n/' + newNote('note').id) },
    list: { e: '📋', l: 'New list', s: 'guests, shopping…', go: () => newList() },
    plan: { e: '✨', l: 'Plan something', s: 'ideas from your notes', go: () => go('#/ask') },
    bill: { e: '🧾', l: 'Bill or document', s: 'snap it', go: () => go('#/d/new') },
    sign: { e: '✍️', l: 'Sign a PDF', s: 'letter or form', go: () => quickSign() },
    claim: { e: '💸', l: 'Purchase to claim back', go: () => go('#/d/new?reimb=1') },
    house: { e: '🏠', l: 'House viewing', go: () => go('#/h/new') },
    buy: { e: '🛒', l: 'Something to buy', s: 'for the house', go: () => go('#/buy') },
    watch: { e: '🍿', l: 'Movie or show', go: () => addTitle({}, () => go('#/watch')) },
    trip: { e: '✈️', l: 'New trip', go: () => { go('#/trips'); setTimeout(() => editTrip(null, t => go('#/t/' + t.id)), 150); } },
  };
  const home = live('homes').find(h => h.active);
  if (home) opts.pay = { e: '💰', l: 'Payment to the owner', s: 'advance, deposit, rent', go: () => { go('#/myhome'); setTimeout(() => $('#pay-add')?.click(), 200); } };
  const tripOpts = tripFor ? {
    tupdate: { e: '📝', l: 'Trip update', s: tripFor.title, go: () => { go('#/t/' + tripFor.id); setTimeout(() => addJournal(tripFor.id), 200); } },
    there: { e: '📍', l: "I'm here", s: 'mark a place visited', go: () => { go('#/t/' + tripFor.id); setTimeout(() => imHere(tripFor.id), 200); } },
    tplace: { e: '🗺️', l: 'Add a place to the trip', s: tripFor.title, go: () => { go('#/t/' + tripFor.id); setTimeout(() => editStop(tripFor.id, null, tripState(tripFor) === 'ongoing' ? new Date().toLocaleDateString('en-CA') : ''), 200); } },
  } : {};
  // what to show first, depending on where you are
  const orderBy = [
    [/^#\/t\/|^#\/trips/, ['tupdate', 'there', 'tplace', 'trip']],
    [/^#\/myhome/, ['pay', 'buy']],
    [/^#\/(houses|h\/|buy)/, ['buy', 'house']],
    [/^#\/(docs|d\/|reimb)/, ['bill', 'sign', 'claim']],
    [/^#\/(people|p\/)/, ['person', 'list']],
    [/^#\/(notes|n\/)/, ['meeting', 'note']],
    [/^#\/(lists|l\/)/, ['list']],
    [/^#\/watch/, ['watch']],
  ];
  const first = (orderBy.find(([re]) => re.test(hash)) || [null, []])[1];
  const base = [...(trip && !atTrip ? ['tupdate', 'there'] : []), 'meeting', 'note', 'list', 'person', 'plan', 'bill', 'sign', 'claim', 'pay', 'buy', 'house', 'watch', 'trip'];
  const keys = [...new Set([...first, ...base])].filter(k => opts[k] || tripOpts[k]);
  const all = { ...opts, ...tripOpts };
  const pinned = live('lists').filter(l => l.pinned && !l.archived).slice(0, 6);
  const s = openSheet(`<h3>Add</h3>
    <div class="qa-grid">${keys.map(k => `<button class="qa" data-q="${k}"><span>${all[k].e}</span><b>${esc(all[k].l)}</b>${all[k].s ? `<small>${esc(all[k].s)}</small>` : ''}</button>`).join('')}</div>
    ${pinned.length ? `<div class="small muted">Add to a list</div><div class="chips">${pinned.map(l => `<a class="chip" href="#/l/${l.id}">${l.emoji || '📋'} ${esc(l.title)}</a>`).join('')}</div>` : ''}`);
  $$('[data-q]', s.el).forEach(b => b.onclick = () => { s.close(); all[b.dataset.q].go(); });
  $$('.chip[href]', s.el).forEach(a => a.addEventListener('click', () => { s.close(); setTimeout(() => $('#ls-x')?.focus(), 250); }));
}

/* ---------- delete with Undo ---------- */
// What else goes with a record, and which files to clean up afterwards
const filesOf = {
  trips: t => [...(t.bookings || []).flatMap(b => b.files || []), ...(t.journal || []).flatMap(j => j.photos || [])],
  houses: h => [...(h.photos || []), ...live('inspections').filter(i => i.houseId === h.id).flatMap(i => i.rooms.flatMap(r => r.items.flatMap(it => it.photos || [])))],
  documents: d => [...(d.files || []), ...(Array.isArray(d.signedFiles) ? d.signedFiles : []), ...(d.signedFile ? [d.signedFile] : [])],
};
const cascade = { houses: h => [...live('inspections').filter(i => i.houseId === h.id).map(i => ['inspections', i.id]), ...live('homes').filter(x => x.houseId === h.id).map(x => ['homes', x.id]), ...live('buys').filter(x => x.houseId === h.id).map(x => ['buys', x.id])] };
const label = (c, r) => r.title || r.name || ({ documents: 'Document', buys: 'Item', houses: 'House', trips: 'Trip', lists: 'List', notes: 'Note', watch: 'Title' }[c] || 'Item');

export function deleteWithUndo(coll, id, { after } = {}) {
  const r = get(coll, id); if (!r) return;
  const files = filesOf[coll]?.(r) || [];
  const linked = [[coll, id], ...(cascade[coll]?.(r) || [])];
  linked.forEach(([c, i]) => remove(c, i));
  let undone = false;
  undoToast(`Deleted “${label(coll, r).slice(0, 40)}”`, () => {
    undone = true;
    for (const [c, i] of linked) { const x = state.db[c].find(y => y.id === i); if (x) { x.deleted = false; upsert(c, x); } }
    emit('route');
  }, 7000, () => { if (!undone && files.length) deletePhotos(files); });
  after?.();
}

/* ---------- ⋯ / long-press menu on cards ---------- */
// cards carry data-menu="collection:id"
function openMenu(el) {
  const [coll, id] = el.dataset.menu.split(':');
  const r = get(coll, id); if (!r) return;
  const href = el.getAttribute('href');
  const acts = [];
  acts.push(['open', '↗️ Open']);
  if (coll === 'lists' || coll === 'notes') acts.push(['pin', r.pinned ? '📌 Unpin' : '📌 Pin']);
  if (coll === 'lists') acts.push(['archive', r.archived ? '↩︎ Unarchive' : '🗄️ Archive']);
  acts.push(['delete', '🗑 Delete']);
  const extra = { houses: live('inspections').some(i => i.houseId === id) ? 'Its move-in inspection is deleted too.' : '', trips: 'Places, bookings, tickets and journal go with it.' }[coll] || '';
  const s = openSheet(`<h3>${esc(label(coll, r))}</h3>${acts.map(([k, l]) => `<button class="btn block ${k === 'delete' ? 'danger' : ''}" data-a="${k}">${l}</button>`).join('')}${extra ? `<p class="hint">${esc(extra)} You can undo for a few seconds.</p>` : ''}`);
  const refresh = () => emit('route');
  $$('[data-a]', s.el).forEach(b => b.onclick = () => {
    s.close();
    const a = b.dataset.a;
    if (a === 'open') { if (href) go(href); else el.click(); }
    else if (a === 'pin') { upsert(coll, { ...get(coll, id), pinned: !r.pinned }); refresh(); }
    else if (a === 'archive') { upsert(coll, { ...get(coll, id), archived: !r.archived, pinned: r.archived ? r.pinned : false }); refresh(); }
    else if (a === 'delete') deleteWithUndo(coll, id, { after: refresh });
  });
}

export function initCardMenus() {
  let timer = null, startX = 0, startY = 0, fired = false;
  document.addEventListener('click', e => {
    const more = e.target.closest('[data-more]');
    if (more) { e.preventDefault(); e.stopPropagation(); const el = more.closest('[data-menu]'); if (el) openMenu(el); return; }
    if (fired && e.target.closest('[data-menu]')) { e.preventDefault(); e.stopPropagation(); fired = false; } // the tap that ended a long press
  }, true);
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest('[data-menu]'); fired = false;
    if (!el || e.target.closest('[data-more], input, button:not([data-menu]), select, textarea')) return;
    startX = e.clientX; startY = e.clientY;
    clearTimeout(timer); timer = setTimeout(() => { fired = true; navigator.vibrate?.(15); openMenu(el); }, 550);
  });
  const cancel = e => { if (timer && (e.type !== 'pointermove' || Math.hypot(e.clientX - startX, e.clientY - startY) > 10)) { clearTimeout(timer); timer = null; } };
  ['pointerup', 'pointercancel', 'pointermove', 'scroll'].forEach(t => document.addEventListener(t, cancel, { passive: true, capture: true }));
  document.addEventListener('contextmenu', e => { const el = e.target.closest('[data-menu]'); if (el) { e.preventDefault(); clearTimeout(timer); openMenu(el); } });
}
