// Quick lists: checklists (tick things off) and guest lists (who you invited, RSVPs, headcount).
// Names added to a guest list are linked to your People (by name or nickname).
import { live, get, upsert, remove } from '../state.js';
import { $, $$, esc, setTitle, openSheet, confirmDlg, toast, today, fmtDate, go, moreBtn } from '../ui.js';
import { uid } from '../storage.js';

export const RSVP = {
  todo: { l: 'To invite', e: '📝', c: '#786f64' },
  invited: { l: 'Invited', e: '✉️', c: '#3b7dd8' },
  yes: { l: 'Coming', e: '✅', c: '#1d5e3f' },
  maybe: { l: 'Maybe', e: '🤔', c: '#9a6b00' },
  no: { l: "Can't come", e: '❌', c: '#8a2c22' },
};
const RORDER = ['todo', 'invited', 'yes', 'maybe', 'no'];
const KINDS = { check: { e: '☑️', l: 'Checklist', hint: 'Shopping, to-dos, things to bring…' }, guests: { e: '💌', l: 'Guest list', hint: 'Who you invited, RSVPs and headcount' } };
const EMOJIS = ['📋', '🛒', '✅', '🎉', '🎂', '💍', '🏡', '🎁', '✈️', '📚', '🍿', '💡', '🧺', '🍽️', '🎄', '⭐'];
const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const lists = () => live('lists');
const fresh = id => get('lists', id);
const save = l => upsert('lists', l);

// Match a typed name to someone in People (full name, first name or nickname)
function personFor(name) {
  const n = norm(name);
  if (!n) return null;
  return live('people').find(p => norm(p.name) === n || (p.aliases || []).some(a => norm(a) === n))
    || live('people').find(p => norm(p.name.split(' ')[0]) === n);
}
const guestCount = items => items.reduce((s, i) => s + (i.party || 1), 0);
export function summary(l) {
  const its = l.items || [];
  if (l.kind !== 'guests') return `${its.filter(i => i.done).length}/${its.length} done`;
  const by = k => its.filter(i => (i.status || 'invited') === k);
  const yes = guestCount(by('yes'));
  return [`${its.filter(i => (i.status || 'invited') !== 'todo').length} invited`, yes && `${yes} coming`, by('maybe').length && `${guestCount(by('maybe'))} maybe`, by('todo').length && `${by('todo').length} to invite`].filter(Boolean).join(' · ');
}

/* ---------- all lists ---------- */
export function listsPage(view) {
  setTitle('Lists', true);
  const all = lists().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
  const live_ = all.filter(l => !l.archived), old = all.filter(l => l.archived);
  view.innerHTML = `
    ${live_.map(card).join('') || '<div class="empty">No lists yet. Tap ＋ to make one — a guest list for a party, a shopping list, things to bring…</div>'}
    ${old.length ? `<details><summary class="small muted">Archived (${old.length})</summary>${old.map(card).join('')}</details>` : ''}
    <button class="fab" id="ls-new" aria-label="New list">＋</button>`;
  $('#ls-new').onclick = () => newList();
}
const card = l => `<a class="card row list-card ${l.archived ? 'archived' : ''}" href="#/l/${l.id}" data-menu="lists:${l.id}">${moreBtn}<span class="list-e">${l.emoji || KINDS[l.kind]?.e || '📋'}</span>
  <span class="grow"><b>${esc(l.title)}</b>${l.pinned ? ' <small>📌</small>' : ''}<br><small class="muted">${esc(summary(l))}${l.date ? ` · ${fmtDate(l.date)}` : ''}</small></span><span class="muted">›</span></a>`;

export function newList(preset = {}) {
  let kind = preset.kind || 'guests', emoji = preset.emoji || '';
  const s = openSheet(`<h3>New list</h3>
    <div class="kind-pick">${Object.entries(KINDS).map(([k, v]) => `<button class="card ${kind === k ? 'on' : ''}" data-k="${k}"><b>${v.e} ${v.l}</b><small class="muted">${v.hint}</small></button>`).join('')}</div>
    <label>Name<input id="nl-t" placeholder="e.g. Housewarming guests, Groceries" value="${esc(preset.title || '')}"></label>
    <div class="emoji-pick">${EMOJIS.map(e => `<button class="${emoji === e ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
    <div class="grid2 nl-event"><label>Date <small>(optional)</small><input type="date" id="nl-d"></label><label>Where <small>(optional)</small><input id="nl-w" placeholder="e.g. Home"></label></div>
    <button class="btn primary block" id="nl-ok">Create list</button>`);
  const setKind = k => { kind = k; $$('[data-k]', s.el).forEach(b => b.classList.toggle('on', b.dataset.k === k)); $('.nl-event', s.el).hidden = k !== 'guests'; };
  setKind(kind);
  $$('[data-k]', s.el).forEach(b => b.onclick = () => setKind(b.dataset.k));
  $$('[data-e]', s.el).forEach(b => b.onclick = () => { emoji = emoji === b.dataset.e ? '' : b.dataset.e; $$('[data-e]', s.el).forEach(x => x.classList.toggle('on', x.dataset.e === emoji)); });
  $('#nl-ok', s.el).onclick = () => {
    const title = $('#nl-t', s.el).value.trim(); if (!title) return toast('Give the list a name');
    const l = save({ title, kind, emoji: emoji || (kind === 'guests' ? '🎉' : '📋'), items: [], pinned: true, ...(kind === 'guests' ? { date: $('#nl-d', s.el).value || null, place: $('#nl-w', s.el).value.trim() } : {}) });
    s.close(); go('#/l/' + l.id);
  };
  setTimeout(() => $('#nl-t', s.el).focus(), 50);
}

/* ---------- one list ---------- */
let filter = 'all';
export function listPage(view, id) {
  const l = fresh(id);
  if (!l) { view.innerHTML = '<div class="empty">List not found.</div>'; return; }
  setTitle(l.title, true);
  const guests = l.kind === 'guests';
  const items = l.items || [];
  const rerender = () => listPage(view, id);
  const st = i => i.status || 'invited';
  const shown = guests ? items.filter(i => filter === 'all' || st(i) === filter) : [...items.filter(i => !i.done), ...items.filter(i => i.done)];
  const counts = Object.fromEntries(RORDER.map(k => [k, items.filter(i => st(i) === k)]));
  view.innerHTML = `
    <div class="row list-head"><span class="list-e big">${l.emoji || '📋'}</span><div class="grow"><h2>${esc(l.title)}</h2>
      <small class="muted">${esc(summary(l))}${l.date ? ` · 📅 ${fmtDate(l.date)}` : ''}${l.place ? ` · 📍 ${esc(l.place)}` : ''}</small></div><button class="btn small" id="ls-menu">⋯</button></div>
    ${guests ? `<div class="card rsvp-sum">${['yes', 'maybe', 'invited', 'no', 'todo'].map(k => `<button class="rsvp-box ${filter === k ? 'on' : ''}" data-f="${k}" style="--rc:${RSVP[k].c}"><b>${k === 'yes' || k === 'maybe' ? guestCount(counts[k]) : counts[k].length}</b><small>${RSVP[k].e} ${k === 'invited' ? 'No reply' : RSVP[k].l}</small></button>`).join('')}</div>
      <p class="small muted">${counts.yes.length ? `Headcount: <b>${guestCount(counts.yes)}</b> coming${counts.maybe.length ? ` (up to ${guestCount(counts.yes) + guestCount(counts.maybe)} with maybes)` : ''}. ` : ''}${filter !== 'all' ? `Showing ${(filter === 'invited' ? 'no reply yet' : RSVP[filter].l).toLowerCase()} · <a href="#" id="ls-all">show all</a>` : 'Tap a box to filter · tap a guest\'s status to change it.'}</p>` : ''}
    <form class="row quick-add" id="ls-add"><input id="ls-x" class="grow" placeholder="${guests ? 'Add guests — e.g. Meera, Arjun +1, Varshu' : 'Add items — commas or one per line'}" autocomplete="off" list="${guests ? 'ls-ppl' : ''}"><button class="btn primary" type="submit">Add</button></form>
    ${guests ? `<datalist id="ls-ppl">${live('people').filter(p => !items.some(i => i.personId === p.id)).map(p => `<option>${esc(p.name)}</option>`).join('')}</datalist>` : ''}
    ${guests && live('people').length ? `<div class="chips ppl-quick">${live('people').filter(p => !items.some(i => i.personId === p.id)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 10).map(p => `<button class="chip" data-addp="${p.id}">＋ ${esc(p.name.split(' ')[0])}</button>`).join('')}</div>` : ''}
    <div class="card list-items">${shown.map(i => guests ? guestRow(i) : checkRow(i)).join('') || `<p class="small muted center">${items.length ? 'Nobody here.' : guests ? 'Add the people you\'re inviting above.' : 'Add the first item above.'}</p>`}</div>
    ${!guests && items.some(i => i.done) ? `<div class="row"><button class="btn small ghost" id="ls-clear">🧹 Clear ticked (${items.filter(i => i.done).length})</button><button class="btn small ghost" id="ls-untick">↺ Untick all</button></div>` : ''}`;

  const upd = fn => { const x = fresh(id); fn(x); save(x); rerender(); };
  const addMany = raw => {
    // "Meera, Arjun +1\nVarshu (2)" → separate entries; "+1" / "(3)" / "x2" set the party size
    const parts = raw.split(/\n|,|;/).map(s => s.trim()).filter(Boolean);
    if (!parts.length) return;
    let added = 0; const dupes = [];
    upd(x => {
      for (const p of parts) {
        let text = p, party = 1;
        const m = text.match(/\s*(?:\+\s*(\d+)|\((\d+)\)|[x×]\s*(\d+))\s*$/i);
        if (guests && m) { party = m[1] ? 1 + +m[1] : +(m[2] || m[3]); text = text.slice(0, m.index).trim(); }
        if (!text) continue;
        const person = guests ? personFor(text) : null;
        if (x.items.some(i => (person && i.personId === person.id) || norm(i.text) === norm(person?.name || text))) { dupes.push(text); continue; }
        x.items.push(guests ? { id: uid(), text: person?.name || text, personId: person?.id || null, status: 'invited', party, at: Date.now() } : { id: uid(), text, done: false, at: Date.now() });
        added++;
      }
    });
    if (dupes.length) toast(`Already on the list: ${dupes.join(', ')}`, 3500);
    else if (added > 1) toast(`Added ${added}`);
    setTimeout(() => $('#ls-x')?.focus(), 30);
  };
  $('#ls-add').onsubmit = e => { e.preventDefault(); addMany($('#ls-x').value); };
  $('#ls-x').addEventListener('paste', e => { const t = e.clipboardData?.getData('text'); if (t && /\n|,/.test(t)) { e.preventDefault(); addMany(t); } });
  $$('[data-addp]', view).forEach(b => b.onclick = () => addMany(get('people', b.dataset.addp).name));
  $$('[data-f]', view).forEach(b => b.onclick = () => { filter = filter === b.dataset.f ? 'all' : b.dataset.f; rerender(); });
  $('#ls-all')?.addEventListener('click', e => { e.preventDefault(); filter = 'all'; rerender(); });
  $$('[data-tick]', view).forEach(c => c.onchange = () => upd(x => { x.items.find(i => i.id === c.dataset.tick).done = c.checked; }));
  $$('[data-rs]', view).forEach(b => b.onclick = () => {
    const s = openSheet(`<h3>${esc(b.dataset.name)}</h3><div class="rsvp-pick">${RORDER.map(k => `<button class="btn block" data-set="${k}" style="color:${RSVP[k].c}">${RSVP[k].e} ${RSVP[k].l}</button>`).join('')}</div>`);
    $$('[data-set]', s.el).forEach(x => x.onclick = () => { s.close(); upd(y => { y.items.find(i => i.id === b.dataset.rs).status = x.dataset.set; }); });
  });
  $$('[data-party]', view).forEach(b => b.onclick = () => upd(x => { const i = x.items.find(i => i.id === b.dataset.party); i.party = Math.max(1, Math.min(20, (i.party || 1) + +b.dataset.d)); }));
  $$('[data-edit]', view).forEach(b => b.onclick = () => editItem(id, b.dataset.edit, rerender));
  $('#ls-clear')?.addEventListener('click', () => upd(x => { x.items = x.items.filter(i => !i.done); }));
  $('#ls-untick')?.addEventListener('click', () => upd(x => { x.items.forEach(i => { i.done = false; }); }));
  $('#ls-menu').onclick = () => listMenu(id, rerender);
}
const guestRow = i => `<div class="li guest"><span class="grow li-t" data-edit="${i.id}">${i.personId ? `<a href="#/p/${i.personId}" class="plain">${esc(i.text)}</a>` : esc(i.text)}${i.note ? `<br><small class="muted">${esc(i.note)}</small>` : ''}</span>
  <span class="party"><button data-party="${i.id}" data-d="-1" ${(i.party || 1) <= 1 ? 'disabled' : ''}>−</button><small>${(i.party || 1) > 1 ? `👥 ${i.party}` : '1'}</small><button data-party="${i.id}" data-d="1">＋</button></span>
  <button class="rsvp" data-rs="${i.id}" data-name="${esc(i.text)}" style="--rc:${RSVP[i.status || 'invited'].c}">${RSVP[i.status || 'invited'].e} ${RSVP[i.status || 'invited'].l}</button></div>`;
const checkRow = i => `<div class="li ${i.done ? 'done' : ''}"><label class="check grow"><input type="checkbox" data-tick="${i.id}" ${i.done ? 'checked' : ''}><span>${esc(i.text)}${i.note ? `<br><small class="muted">${esc(i.note)}</small>` : ''}</span></label><button class="icon small" data-edit="${i.id}">⋯</button></div>`;

function editItem(listId, itemId, done) {
  const l = fresh(listId), i = l.items.find(x => x.id === itemId);
  const s = openSheet(`<h3>${l.kind === 'guests' ? 'Guest' : 'Item'}</h3>
    <label>${l.kind === 'guests' ? 'Name' : 'Item'}<input id="ei-t" value="${esc(i.text)}"></label>
    <label>Note<input id="ei-n" value="${esc(i.note || '')}" placeholder="${l.kind === 'guests' ? 'e.g. vegetarian, coming late' : 'e.g. 2 packets, the blue one'}"></label>
    <div class="row"><button class="btn danger ghost" id="ei-del">Remove</button><span class="grow"></span><button class="btn primary" id="ei-ok">Save</button></div>`);
  $('#ei-ok', s.el).onclick = () => {
    const x = fresh(listId), y = x.items.find(z => z.id === itemId), text = $('#ei-t', s.el).value.trim() || y.text;
    y.text = text; y.note = $('#ei-n', s.el).value.trim();
    if (x.kind === 'guests') y.personId = personFor(text)?.id || null;
    save(x); s.close(); done();
  };
  $('#ei-del', s.el).onclick = () => { const x = fresh(listId); x.items = x.items.filter(z => z.id !== itemId); save(x); s.close(); toast('Removed'); done(); };
}

function listMenu(id, done) {
  const l = fresh(id);
  const s = openSheet(`<h3>${esc(l.title)}</h3>
    <button class="btn block" id="lm-share">📤 Share as text</button>
    <button class="btn block" id="lm-edit">✏️ Rename / details</button>
    <button class="btn block" id="lm-pin">${l.pinned ? '📌 Unpin from Home' : '📌 Pin to Home'}</button>
    <button class="btn block" id="lm-dup">⧉ Duplicate (e.g. reuse for the next event)</button>
    <button class="btn block" id="lm-arch">${l.archived ? '↩︎ Unarchive' : '🗄️ Archive'}</button>
    <button class="btn block danger" id="lm-del">🗑 Delete list</button>`);
  const upd = fn => { const x = fresh(id); fn(x); save(x); s.close(); done(); };
  $('#lm-share', s.el).onclick = () => { s.close(); shareList(fresh(id)); };
  $('#lm-pin', s.el).onclick = () => upd(x => { x.pinned = !x.pinned; });
  $('#lm-arch', s.el).onclick = () => upd(x => { x.archived = !x.archived; if (x.archived) x.pinned = false; });
  $('#lm-dup', s.el).onclick = () => {
    const x = fresh(id);
    const c = save({ title: `${x.title} (copy)`, kind: x.kind, emoji: x.emoji, pinned: true, items: x.items.map(i => ({ ...i, id: uid(), done: false, status: x.kind === 'guests' ? 'todo' : undefined })) });
    s.close(); toast(x.kind === 'guests' ? 'Copied — everyone starts as “to invite”' : 'Copied'); go('#/l/' + c.id);
  };
  $('#lm-edit', s.el).onclick = () => {
    s.close();
    const e = openSheet(`<h3>List details</h3><label>Name<input id="le-t" value="${esc(l.title)}"></label>
      <div class="emoji-pick">${EMOJIS.map(x => `<button class="${l.emoji === x ? 'on' : ''}" data-e="${x}">${x}</button>`).join('')}</div>
      ${l.kind === 'guests' ? `<div class="grid2"><label>Date<input type="date" id="le-d" value="${esc(l.date || '')}"></label><label>Where<input id="le-w" value="${esc(l.place || '')}"></label></div>` : ''}
      <button class="btn primary block" id="le-ok">Save</button>`);
    let emoji = l.emoji;
    $$('[data-e]', e.el).forEach(b => b.onclick = () => { emoji = b.dataset.e; $$('[data-e]', e.el).forEach(x => x.classList.toggle('on', x === b)); });
    $('#le-ok', e.el).onclick = () => { const x = fresh(id); x.title = $('#le-t', e.el).value.trim() || x.title; x.emoji = emoji; if (x.kind === 'guests') { x.date = $('#le-d', e.el).value || null; x.place = $('#le-w', e.el).value.trim(); } save(x); e.close(); done(); };
  };
  $('#lm-del', s.el).onclick = async () => { if (!(await confirmDlg(`Delete “${l.title}”?`))) return; remove('lists', id); s.close(); go('#/lists'); };
}

function shareList(l) {
  const items = l.items || [];
  let text;
  if (l.kind === 'guests') {
    const sec = k => { const g = items.filter(i => (i.status || 'invited') === k); return g.length ? `${RSVP[k].e} ${k === 'invited' ? 'No reply yet' : RSVP[k].l} (${k === 'yes' || k === 'maybe' ? guestCount(g) : g.length})\n${g.map(i => `• ${i.text}${(i.party || 1) > 1 ? ` +${i.party - 1}` : ''}${i.note ? ` — ${i.note}` : ''}`).join('\n')}` : ''; };
    text = [`${l.emoji || '🎉'} ${l.title}${l.date ? ` — ${fmtDate(l.date)}` : ''}${l.place ? ` · ${l.place}` : ''}`, summary(l), ...['yes', 'maybe', 'invited', 'no', 'todo'].map(sec)].filter(Boolean).join('\n\n');
  } else text = [`${l.emoji || '📋'} ${l.title}`, ...items.map(i => `${i.done ? '☑' : '☐'} ${i.text}${i.note ? ` — ${i.note}` : ''}`)].join('\n');
  if (navigator.share) navigator.share({ title: l.title, text }).catch(() => {});
  else navigator.clipboard.writeText(text).then(() => toast('Copied — paste it anywhere'), () => toast('Could not copy'));
}

/* ---------- Home section & person page ---------- */
export function listsHomeSection() {
  const pinned = lists().filter(l => l.pinned && !l.archived).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 4);
  return `<div class="row lists-h"><h3 class="section grow">Lists</h3><a class="small" href="#/lists">All lists ›</a></div>
    <div class="lists-home">${pinned.map(l => `<a class="card list-mini" href="#/l/${l.id}" data-menu="lists:${l.id}"><span class="list-e">${l.emoji || '📋'}</span><b>${esc(l.title)}</b><small class="muted">${esc(summary(l))}</small></a>`).join('')}
      <button class="card list-mini new" id="lh-new"><span class="list-e">＋</span><b>New list</b><small class="muted">guests, shopping…</small></button></div>`;
}
export function bindListsHome(root) { $('#lh-new', root)?.addEventListener('click', () => newList()); }
// "On guest lists: Housewarming (✅ Coming)"
export function guestListsFor(pid) {
  return lists().filter(l => l.kind === 'guests' && !l.archived).flatMap(l => (l.items || []).filter(i => i.personId === pid).map(i => ({ l, i })));
}
