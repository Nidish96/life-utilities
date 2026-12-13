// Shopping list for a house you're setting up: what to buy per room, budget vs spent, and — as you buy —
// receipts and warranty slips linked from Docs. One list per house; items can move or be copied between houses.
import { live, get, upsert, remove, cfg } from '../state.js';
import { $, $$, esc, setTitle, openSheet, confirmDlg, toast, today, fmtDate, fmtMoney, daysFromToday, safeUrl, go, moreBtn } from '../ui.js';
import { inspectionFor } from './inspect.js';

export const STATUS = { todo: { l: 'To buy', e: '🛒' }, ordered: { l: 'Ordered', e: '📦' }, bought: { l: 'Bought', e: '✅' } };
const ROOMS = ['Living room', 'Bedroom', 'Kitchen', 'Bathroom', 'Dining', 'Balcony', 'Utility', 'Study', 'Whole home'];
const ROOM_E = { 'Living room': '🛋️', Bedroom: '🛏️', Kitchen: '🍳', Bathroom: '🚿', Dining: '🍽️', Balcony: '🌿', Utility: '🧺', Study: '📚', 'Whole home': '🏠' };
// Starter list for an unfurnished home. `has`: skip if the move-in inspection found it in the house.
const STARTER = {
  'Living room': ['Sofa', 'TV', 'TV unit', 'Coffee table', 'Curtains', 'Rug', 'Floor lamp', 'Shoe rack'],
  Bedroom: ['Bed', 'Mattress', 'Pillows & bedsheets', 'Wardrobe', 'Curtains', 'Bedside table', 'Mirror'],
  Kitchen: ['Refrigerator', 'Gas stove / hob', 'Gas cylinder connection', 'Cookware set', 'Pressure cooker', 'Mixer grinder', 'Microwave', 'Water purifier', 'Chimney', 'Dinner set', 'Storage containers', 'Kitchen tools'],
  Bathroom: ['Buckets & mugs', 'Towels', 'Bath mat', 'Shower caddy', 'Geyser'],
  Dining: ['Dining table & chairs'],
  Balcony: ['Clothes drying stand', 'Plants & pots', 'Balcony chair'],
  Utility: ['Washing machine', 'Iron & board', 'Mop & bucket', 'Vacuum cleaner', 'Dustbins'],
  'Whole home': ['Wi-Fi router', 'Inverter & battery', 'AC', 'LED bulbs', 'Extension boards', 'Toolkit', 'First-aid kit', 'Door mats', 'Fans'],
};
const items = () => live('buys');
const forHouse = hid => items().filter(i => i.houseId === hid);
const homeHouseId = () => live('homes').find(h => h.active)?.houseId;
const roomIcon = r => ROOM_E[r] || (/bed/i.test(r) ? '🛏️' : /bath/i.test(r) ? '🚿' : /kitchen/i.test(r) ? '🍳' : '📦');
const cost = i => (i.status === 'bought' && i.price != null ? +i.price : +i.budget || 0);
// linked receipts & warranty slips (Docs that point at this item)
export const docsFor = i => live('documents').filter(d => d.buyId === i.id);
const warrantyOf = i => docsFor(i).map(d => d.warrantyUntil).filter(Boolean).sort().pop() || null;
const housesWithLists = () => live('houses').filter(h => forHouse(h.id).length || h.id === homeHouseId() || h.status === 'finalized');

/* ---------- the list for one house ---------- */
let roomFilter = '', statusFilter = 'open';
export function buyPage(view, houseId, q = {}) {
  const h = get('houses', houseId);
  if (q.show) { statusFilter = 'all'; roomFilter = ''; } // coming back from adding a receipt: show that item
  if (!h) { view.innerHTML = '<div class="empty">House not found.</div>'; return; }
  setTitle('Shopping list', true);
  const all = forHouse(houseId);
  const rooms = [...new Set([...all.map(i => i.room || 'Whole home')])].sort((a, b) => ROOMS.indexOf(a) - ROOMS.indexOf(b));
  const budget = all.reduce((s, i) => s + (+i.budget || 0), 0), spent = all.filter(i => i.status === 'bought').reduce((s, i) => s + (+i.price || 0), 0);
  const left = all.filter(i => i.status !== 'bought').reduce((s, i) => s + (+i.budget || 0), 0);
  const nBought = all.filter(i => i.status === 'bought').length;
  const others = housesWithLists().filter(x => x.id !== houseId);
  const shown = all.filter(i => (!roomFilter || (i.room || 'Whole home') === roomFilter) && (statusFilter === 'all' || (statusFilter === 'open' ? i.status !== 'bought' : i.status === statusFilter)));
  view.innerHTML = `
    <div class="row buy-head"><div class="grow"><small class="muted">🛒 Shopping list for</small><h2>${esc(h.title || 'House')}</h2></div><button class="btn small" id="b-menu">⋯</button></div>
    ${others.length ? `<div class="chips house-switch">${[h, ...others].map(x => `<a class="chip ${x.id === houseId ? 'on' : ''}" href="#/h/${x.id}/buy">${x.id === homeHouseId() ? '🏡' : '🏠'} ${esc((x.title || 'House').slice(0, 22))}${forHouse(x.id).length ? ` <small>${forHouse(x.id).filter(i => i.status !== 'bought').length}</small>` : ''}</a>`).join('')}</div>` : ''}
    ${all.length ? `<div class="card buy-sum">
      <div class="row"><span class="grow"><b>${nBought}</b> of ${all.length} bought</span>${budget ? `<span class="small muted">budget ${fmtMoney(budget)}</span>` : ''}</div>
      <div class="bar big"><span style="width:${Math.round(nBought / all.length * 100)}%"></span></div>
      <div class="row small"><span class="grow">💸 Spent <b>${fmtMoney(spent) || fmtMoney(0)}</b></span>${left ? `<span>still to buy ≈ <b>${fmtMoney(left)}</b></span>` : ''}</div></div>` : ''}
    <form class="card quick-buy" id="b-add"><div class="row"><input id="b-x" class="grow" placeholder="Add things to buy — commas or one per line" autocomplete="off"><button class="btn primary" type="submit">Add</button></div>
      <div class="row"><small class="muted">Room</small><select id="b-room" class="grow">${[...new Set([...ROOMS, ...rooms])].map(r => `<option ${r === (roomFilter || 'Whole home') ? 'selected' : ''}>${esc(r)}</option>`).join('')}<option value="__new">＋ Another room…</option></select></div></form>
    ${!all.length ? `<div class="card starter"><b>Starting from scratch?</b><p class="small muted">Pick from a list of the usual things for an unfurnished home, organised by room — tick what you need.</p>
      <div class="row wrap"><button class="btn primary" id="b-starter">📋 Pick from the starter list</button>${others.some(x => forHouse(x.id).length) ? '<button class="btn" id="b-copy">⧉ Copy from another house</button>' : ''}</div></div>` : ''}
    ${all.length ? `<div class="chips">${[['open', 'To buy'], ['ordered', '📦 Ordered'], ['bought', '✅ Bought'], ['all', 'All']].map(([k, l]) => `<button class="chip ${statusFilter === k ? 'on' : ''}" data-sf="${k}">${l}</button>`).join('')}</div>
      ${rooms.length > 1 ? `<div class="chips day-chips"><button class="chip ${!roomFilter ? 'on' : ''}" data-rf="">All rooms</button>${rooms.map(r => { const ri = all.filter(i => (i.room || 'Whole home') === r); return `<button class="chip ${roomFilter === r ? 'on' : ''}" data-rf="${esc(r)}">${roomIcon(r)} ${esc(r)} <small>${ri.filter(i => i.status === 'bought').length}/${ri.length}</small></button>`; }).join('')}</div>` : ''}` : ''}
    <div id="b-list">${rooms.filter(r => !roomFilter || r === roomFilter).map(r => {
      const list = shown.filter(i => (i.room || 'Whole home') === r).sort((a, b) => (a.priority === 'nice') - (b.priority === 'nice') || (a.createdAt || 0) - (b.createdAt || 0));
      if (!list.length) return '';
      return `<h3 class="section">${roomIcon(r)} ${esc(r)}</h3><div class="card buy-room">${list.map(row).join('')}</div>`;
    }).join('') || (all.length ? '<p class="small muted center">Nothing here — try “All”.</p>' : '')}</div>`;
  const rerender = () => buyPage(view, houseId);
  const addMany = raw => {
    let room = $('#b-room').value;
    if (room === '__new') { room = (prompt('Room name, e.g. Guest bedroom') || '').trim(); if (!room) return; }
    const names = raw.split(/\n|,|;/).map(s => s.trim()).filter(Boolean);
    const have = new Set(forHouse(houseId).map(i => i.name.toLowerCase()));
    let n = 0, dupes = [];
    for (const name of names) { if (have.has(name.toLowerCase())) { dupes.push(name); continue; } upsert('buys', { houseId, name, room, status: 'todo', qty: 1 }); have.add(name.toLowerCase()); n++; }
    if (dupes.length) toast(`Already on the list: ${dupes.join(', ')}`, 3500); else if (n > 1) toast(`Added ${n}`);
    roomFilter = roomFilter && roomFilter !== room ? '' : roomFilter; rerender(); setTimeout(() => $('#b-x')?.focus(), 30);
  };
  $('#b-add').onsubmit = e => { e.preventDefault(); addMany($('#b-x').value); };
  $('#b-x').addEventListener('paste', e => { const t = e.clipboardData?.getData('text'); if (t && /\n|,/.test(t)) { e.preventDefault(); addMany(t); } });
  $$('[data-sf]', view).forEach(b => b.onclick = () => { statusFilter = b.dataset.sf; rerender(); });
  $$('[data-rf]', view).forEach(b => b.onclick = () => { roomFilter = b.dataset.rf; rerender(); });
  $$('[data-bi]', view).forEach(el => el.addEventListener('click', e => { if (e.target.closest('[data-more], [data-st], a')) return; editItem(el.dataset.bi, rerender); }));
  $$('[data-st]', view).forEach(b => b.onclick = e => { e.stopPropagation(); const i = get('buys', b.dataset.st); if (i.status === 'bought') editItem(i.id, rerender); else if (i.status === 'ordered') markBought(i.id, rerender); else statusSheet(i.id, rerender); });
  if (q.show) { const el = $(`[data-bi="${q.show}"]`, view); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); } history.replaceState(null, '', `#/h/${houseId}/buy`); }
  $('#b-starter')?.addEventListener('click', () => starterSheet(houseId, rerender));
  $('#b-copy')?.addEventListener('click', () => copySheet(houseId, rerender));
  $('#b-menu').onclick = () => {
    const s = openSheet(`<h3>Shopping list</h3>
      <button class="btn block" id="bm-share">📤 Share what's left to buy</button>
      <button class="btn block" id="bm-starter">📋 Add from the starter list</button>
      ${others.some(x => forHouse(x.id).length) ? '<button class="btn block" id="bm-copy">⧉ Copy items from another house</button>' : ''}
      <button class="btn block" id="bm-csv">⬇ Download as spreadsheet (CSV)</button>`);
    $('#bm-share', s.el).onclick = () => { s.close(); shareList(houseId); };
    $('#bm-starter', s.el).onclick = () => { s.close(); starterSheet(houseId, rerender); };
    $('#bm-copy', s.el)?.addEventListener('click', () => { s.close(); copySheet(houseId, rerender); });
    $('#bm-csv', s.el).onclick = () => { s.close(); csv(houseId); };
  };
}

function row(i) {
  const docs = docsFor(i), w = warrantyOf(i), wd = daysFromToday(w);
  const money = i.status === 'bought' && i.price != null ? fmtMoney(i.price) : i.budget ? `≈ ${fmtMoney(i.budget)}` : '';
  return `<div class="buy-item ${i.status}" data-bi="${i.id}" data-menu="buys:${i.id}" role="button" tabindex="0">
    <button class="buy-st" data-st="${i.id}" title="${STATUS[i.status || 'todo'].l}">${i.status === 'bought' ? '✓' : i.status === 'ordered' ? '📦' : ''}</button>
    <span class="grow"><b>${esc(i.name)}</b>${(i.qty || 1) > 1 ? ` <small>×${i.qty}</small>` : ''}${i.priority === 'nice' ? ' <small class="muted">· nice to have</small>' : ''}
      <small class="muted">${[i.status === 'bought' ? [i.store, i.boughtOn && fmtDate(i.boughtOn)].filter(Boolean).join(' · ') : i.status === 'ordered' ? `ordered${i.store ? ' from ' + esc(i.store) : ''}${i.expected ? ' · arrives ' + fmtDate(i.expected) : ''}` : i.notes || ''].filter(Boolean).map(esc).join('')}
        ${docs.length ? ` · 🧾 ${docs.length}` : i.status === 'bought' ? ' · <span class="warn">no receipt yet</span>' : ''}${w ? ` · <span class="${wd !== null && wd < 60 ? 'warn' : ''}">🛡️ till ${fmtDate(w)}</span>` : ''}</small></span>
    ${money ? `<b class="buy-amt">${money}</b>` : ''}${moreBtn}</div>`;
}

/* ---------- item details ---------- */
function editItem(id, done) {
  const i = get('buys', id); if (!i) return;
  const h = get('houses', i.houseId), docs = docsFor(i);
  const rooms = [...new Set([...ROOMS, ...forHouse(i.houseId).map(x => x.room).filter(Boolean)])];
  const s = openSheet(`<h3>${esc(i.name)}</h3>
    <div class="seg block" id="ei-st">${Object.entries(STATUS).map(([k, v]) => `<button data-s="${k}" class="${(i.status || 'todo') === k ? 'on' : ''}">${v.e} ${v.l}</button>`).join('')}</div>
    <label>Item<input id="ei-n" value="${esc(i.name)}"></label>
    <div class="grid2"><label>Room<select id="ei-r">${rooms.map(r => `<option ${r === (i.room || 'Whole home') ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>
      <label>Quantity<input id="ei-q" type="number" min="1" inputmode="numeric" value="${i.qty || 1}"></label>
      <label>Budget <small>(${esc(cfg('currency'))})</small><input id="ei-b" type="number" inputmode="decimal" value="${i.budget ?? ''}"></label>
      <label>Priority<select id="ei-p"><option value="must" ${i.priority !== 'nice' ? 'selected' : ''}>Must have</option><option value="nice" ${i.priority === 'nice' ? 'selected' : ''}>Nice to have</option></select></label></div>
    <div class="ei-bought" ${i.status === 'bought' || i.status === 'ordered' ? '' : 'hidden'}><div class="grid2">
      <label>Paid <small>(total)</small><input id="ei-pr" type="number" inputmode="decimal" value="${i.price ?? ''}"></label>
      <label>Store / site<input id="ei-s" value="${esc(i.store || '')}" placeholder="Amazon, IKEA, Croma…"></label>
      <label>${i.status === 'ordered' ? 'Ordered on' : 'Bought on'}<input id="ei-d" type="date" value="${esc(i.boughtOn || '')}"></label>
      <label>Arrives <small>(if ordered)</small><input id="ei-e" type="date" value="${esc(i.expected || '')}"></label></div></div>
    <label>Product link <small>(optional)</small><input id="ei-l" type="url" value="${esc(i.link || '')}" placeholder="https://…"></label>
    <label>Notes<input id="ei-no" value="${esc(i.notes || '')}" placeholder="size, colour, model you liked…"></label>
    <div class="buy-docs"><b class="small">🧾 Receipts & warranty</b>
      ${docs.map(d => `<a class="row doc-link" href="#/d/${d.id}">${d.type === 'warranty' ? '🛡️' : '🧾'} <span class="grow">${esc(d.title || 'Document')}${d.warrantyUntil ? `<br><small class="muted">warranty till ${fmtDate(d.warrantyUntil)}</small>` : ''}</span>${d.amount ? `<small>${fmtMoney(d.amount)}</small>` : ''}</a>`).join('') || '<p class="small muted">Nothing yet.</p>'}
      <div class="row wrap"><button class="btn small" id="ei-rc">📷 Add receipt</button><button class="btn small" id="ei-wr">🛡️ Add warranty slip</button><button class="btn small ghost" id="ei-link">🔗 Link a bill from Docs</button></div></div>
    ${safeUrl(i.link) ? `<a class="btn ghost small" target="_blank" rel="noopener" href="${esc(i.link)}">↗ Open product page</a>` : ''}
    <div class="row"><button class="btn danger ghost" id="ei-del">Delete</button><button class="btn ghost" id="ei-move">⇄ Other house</button><span class="grow"></span><button class="btn primary" id="ei-ok">Save</button></div>
    <p class="hint">In ${esc(h?.title || 'this house')}</p>`);
  let st = i.status || 'todo';
  $$('#ei-st [data-s]', s.el).forEach(b => b.onclick = () => { st = b.dataset.s; $$('#ei-st [data-s]', s.el).forEach(x => x.classList.toggle('on', x === b)); $('.ei-bought', s.el).hidden = st === 'todo'; if (st !== 'todo' && !$('#ei-d', s.el).value) $('#ei-d', s.el).value = today(); });
  const collect = () => {
    const num = sel => { const v = $(sel, s.el).value; return v === '' ? null : +v; };
    const x = get('buys', id);
    Object.assign(x, { status: st, name: $('#ei-n', s.el).value.trim() || x.name, room: $('#ei-r', s.el).value, qty: Math.max(1, num('#ei-q') || 1), budget: num('#ei-b'), priority: $('#ei-p', s.el).value,
      price: num('#ei-pr'), store: $('#ei-s', s.el).value.trim(), boughtOn: $('#ei-d', s.el).value || null, expected: $('#ei-e', s.el).value || null, link: $('#ei-l', s.el).value.trim(), notes: $('#ei-no', s.el).value.trim() });
    if (x.status === 'todo') { x.boughtOn = null; x.expected = null; }
    upsert('buys', x); return x;
  };
  $('#ei-ok', s.el).onclick = () => { collect(); s.close(); done(); };
  const addDoc = type => { const x = collect(); s.close(); go(newDocLink(x, type)); };
  $('#ei-rc', s.el).onclick = () => addDoc('bill');
  $('#ei-wr', s.el).onclick = () => addDoc('warranty');
  $('#ei-link', s.el).onclick = () => { collect(); s.close(); linkExisting(id, done); };
  $('#ei-move', s.el).onclick = () => { collect(); s.close(); moveSheet(id, done); };
  $('#ei-del', s.el).onclick = async () => { if (!(await confirmDlg(`Remove “${i.name}” from the list?`, 'Remove'))) return; remove('buys', id); s.close(); done(); };
}
// Docs form pre-filled from the item; saving links the document back to it
const newDocLink = (i, type) => `#/d/new?${new URLSearchParams({ buy: i.id, type, title: `${i.name}${type === 'warranty' ? ' — warranty' : ''}${i.store ? ' — ' + i.store : ''}`, ...(i.store ? { vendor: i.store } : {}), ...(type === 'bill' && i.price != null ? { amount: i.price } : {}), ...(i.boughtOn ? { date: i.boughtOn } : {}) })}`;

function statusSheet(id, done) {
  const i = get('buys', id);
  const s = openSheet(`<h3>${esc(i.name)}</h3><button class="btn block primary" id="ss-b">✅ Bought it</button><button class="btn block" id="ss-o">📦 Ordered it</button><button class="btn block ghost" id="ss-e">✏️ Edit details</button>`);
  $('#ss-b', s.el).onclick = () => { s.close(); markBought(id, done); };
  $('#ss-o', s.el).onclick = () => {
    s.close();
    const o = openSheet(`<h3>📦 Ordered ${esc(i.name)}</h3><div class="grid2"><label>From<input id="so-s" value="${esc(i.store || '')}" placeholder="Amazon, IKEA…"></label><label>Paid<input id="so-p" type="number" inputmode="decimal" value="${i.price ?? i.budget ?? ''}"></label><label>Arrives<input id="so-e" type="date"></label></div><button class="btn primary block" id="so-ok">Save</button>`);
    $('#so-ok', o.el).onclick = () => { const v = $('#so-p', o.el).value; upsert('buys', { ...get('buys', id), status: 'ordered', store: $('#so-s', o.el).value.trim(), price: v === '' ? null : +v, boughtOn: today(), expected: $('#so-e', o.el).value || null }); o.close(); toast('Marked as ordered'); done(); };
  };
  $('#ss-e', s.el).onclick = () => { s.close(); editItem(id, done); };
}
function markBought(id, done) {
  const i = get('buys', id);
  const s = openSheet(`<h3>✅ Bought ${esc(i.name)}</h3>
    <div class="grid2"><label>Paid <small>(total)</small><input id="mb-p" type="number" inputmode="decimal" value="${i.price ?? i.budget ?? ''}"></label><label>Store / site<input id="mb-s" value="${esc(i.store || '')}" placeholder="Amazon, IKEA, Croma…"></label></div>
    <label>On<input id="mb-d" type="date" value="${esc(i.status === 'ordered' && i.expected && i.expected <= today() ? i.expected : today())}"></label>
    <p class="small muted">Keep the receipt and warranty slip with it — they're saved in Docs and you'll be reminded before the warranty ends.</p>
    <div class="row wrap"><button class="btn primary grow" id="mb-rc">📷 Save + add receipt</button><button class="btn grow" id="mb-wr">🛡️ Save + warranty slip</button></div>
    <button class="btn block ghost" id="mb-ok">Just save</button>`);
  const save = () => { const v = $('#mb-p', s.el).value; const x = { ...get('buys', id), status: 'bought', price: v === '' ? null : +v, store: $('#mb-s', s.el).value.trim(), boughtOn: $('#mb-d', s.el).value || today() }; upsert('buys', x); s.close(); return x; };
  $('#mb-ok', s.el).onclick = () => { save(); toast('Bought ✅'); done(); };
  $('#mb-rc', s.el).onclick = () => go(newDocLink(save(), 'bill'));
  $('#mb-wr', s.el).onclick = () => go(newDocLink(save(), 'warranty'));
}
function linkExisting(id, done) {
  const recent = live('documents').filter(d => !d.buyId).sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 30);
  const s = openSheet(`<h3>Link a bill or warranty</h3>${recent.map(d => `<button class="btn block doc-pick" data-d="${d.id}"><span class="grow">${esc(d.title || 'Untitled')}</span><small class="muted">${fmtDate(d.date)}${d.amount ? ' · ' + fmtMoney(d.amount) : ''}</small></button>`).join('') || '<p class="muted">No unlinked documents.</p>'}`);
  $$('[data-d]', s.el).forEach(b => b.onclick = () => { upsert('documents', { ...get('documents', b.dataset.d), buyId: id }); s.close(); toast('Linked'); done(); });
}
function moveSheet(id, done) {
  const i = get('buys', id), hs = live('houses').filter(x => x.id !== i.houseId);
  if (!hs.length) return toast('Add another house first');
  const s = openSheet(`<h3>${esc(i.name)} → another house</h3>${hs.map(x => `<div class="row"><span class="grow">${esc(x.title || 'House')}</span><button class="btn small" data-mv="${x.id}">Move</button><button class="btn small ghost" data-cp="${x.id}">Copy</button></div>`).join('')}`);
  $$('[data-mv]', s.el).forEach(b => b.onclick = () => { upsert('buys', { ...get('buys', id), houseId: b.dataset.mv }); s.close(); toast('Moved'); done(); });
  $$('[data-cp]', s.el).forEach(b => b.onclick = () => { const { id: _, createdAt, updatedAt, ...rest } = get('buys', id); upsert('buys', { ...rest, houseId: b.dataset.cp, status: 'todo', price: null, boughtOn: null, store: '', expected: null }); s.close(); toast('Copied'); done(); });
}

/* ---------- starting a list ---------- */
// Starter items that are fixtures the move-in inspection checks, and the inspection item names that mean "it's there".
// Exact names only — e.g. a "TV point" is a socket, not a TV, so the TV is never assumed.
const IN_HOUSE = {
  'Water purifier': ['water purifier'], Geyser: ['geyser'], Chimney: ['chimney / exhaust'], 'Gas stove / hob': ['hob / stove'],
  AC: ['ac'], Wardrobe: ['wardrobe doors'], Fans: ['fan', 'fans'], 'Inverter & battery': ['inverter / power backup'],
};
function starterSheet(houseId, done) {
  const insp = inspectionFor(houseId);
  // where the inspection says each fixture is present (checked good / fair / damaged)
  const seen = {};
  for (const r of insp?.rooms || []) for (const x of r.items) if (['good', 'fair', 'damaged'].includes(x.cond)) (seen[x.name.toLowerCase()] ??= []).push(r.name);
  const inInspection = name => (IN_HOUSE[name] || []).flatMap(k => seen[k] || []);
  const have = new Set(forHouse(houseId).map(i => i.name.toLowerCase()));
  const s = openSheet(`<h3>📋 Starter list</h3><p class="small muted">Tick everything you need to buy. You can change rooms, add budgets and more later.</p>
    ${Object.values(STARTER).flat().some(n => inInspection(n).length) ? '<p class="small hint-box">Items marked <span class="in-insp">in inspection</span> were recorded as present in your move-in inspection. If that\'s wrong, just tick them too.</p>' : ''}
    ${Object.entries(STARTER).map(([room, names]) => `<div class="starter-room"><b class="small">${roomIcon(room)} ${esc(room)}</b><div class="chips">${names.filter(n => !have.has(n.toLowerCase())).map(n => {
      const where = inInspection(n);
      return `<button class="chip" data-pick="${esc(room)}|${esc(n)}"${where.length ? ` title="Inspection: ${esc([...new Set(where)].join(', '))}"` : ''}>${esc(n)}${where.length ? ' <span class="in-insp">in inspection</span>' : ''}</button>`;
    }).join('')}</div></div>`).join('')}
    <div class="row"><button class="btn ghost" id="st-none">Clear</button><span class="grow"></span><button class="btn primary" id="st-ok">Add 0 items</button></div>`, { wide: false });
  const sel = new Set();
  const upd = () => { $('#st-ok', s.el).textContent = `Add ${sel.size} item${sel.size === 1 ? '' : 's'}`; };
  $$('[data-pick]', s.el).forEach(b => b.onclick = () => { const k = b.dataset.pick; sel.has(k) ? sel.delete(k) : sel.add(k); b.classList.toggle('on', sel.has(k)); upd(); });
  $('#st-none', s.el).onclick = () => { sel.clear(); $$('[data-pick]', s.el).forEach(b => b.classList.remove('on')); upd(); };
  $('#st-ok', s.el).onclick = () => { if (!sel.size) return toast('Tick what you need'); for (const k of sel) { const [room, name] = k.split('|'); upsert('buys', { houseId, name, room, status: 'todo', qty: 1 }); } s.close(); toast(`Added ${sel.size}`); done(); };
}
function copySheet(houseId, done) {
  const srcs = live('houses').filter(x => x.id !== houseId && forHouse(x.id).length);
  const s = openSheet(`<h3>⧉ Copy from another house</h3>${srcs.map(x => `<button class="btn block" data-src="${x.id}"><span class="grow">${esc(x.title || 'House')}</span><small class="muted">${forHouse(x.id).length} items</small></button>`).join('')}
    <label class="check"><input type="checkbox" id="cp-left"> Only what wasn't bought there</label>`);
  $$('[data-src]', s.el).forEach(b => b.onclick = () => {
    const onlyLeft = $('#cp-left', s.el).checked, have = new Set(forHouse(houseId).map(i => i.name.toLowerCase()));
    let n = 0;
    for (const i of forHouse(b.dataset.src)) { if ((onlyLeft && i.status === 'bought') || have.has(i.name.toLowerCase())) continue; upsert('buys', { houseId, name: i.name, room: i.room, qty: i.qty, budget: i.budget, priority: i.priority, link: i.link, notes: i.notes, status: 'todo' }); n++; }
    s.close(); toast(`Copied ${n} item${n === 1 ? '' : 's'}`); done();
  });
}

/* ---------- share / export ---------- */
function shareList(houseId) {
  const h = get('houses', houseId), left = forHouse(houseId).filter(i => i.status !== 'bought');
  const byRoom = {}; for (const i of left) (byRoom[i.room || 'Whole home'] ??= []).push(i);
  const text = [`🛒 To buy for ${h.title || 'the house'}`, ...Object.entries(byRoom).map(([r, l]) => `\n${roomIcon(r)} ${r}\n${l.map(i => `• ${i.name}${(i.qty || 1) > 1 ? ` ×${i.qty}` : ''}${i.status === 'ordered' ? ' (ordered)' : ''}${i.budget ? ` — ≈ ${fmtMoney(i.budget)}` : ''}${i.link ? `\n  ${i.link}` : ''}`).join('\n')}`)].join('\n');
  if (navigator.share) navigator.share({ title: 'Shopping list', text }).catch(() => {});
  else navigator.clipboard.writeText(text).then(() => toast('Copied — paste it anywhere'), () => toast('Could not copy'));
}
function csv(houseId) {
  const h = get('houses', houseId), cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Room', 'Item', 'Qty', 'Status', 'Budget', 'Paid', 'Store', 'Date', 'Warranty until', 'Receipts', 'Link', 'Notes'],
    ...forHouse(houseId).map(i => [i.room, i.name, i.qty || 1, STATUS[i.status || 'todo'].l, i.budget, i.price, i.store, i.boughtOn, warrantyOf(i), docsFor(i).length, i.link, i.notes])];
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `shopping-${(h?.title || 'house').replace(/[^\w-]+/g, '-').slice(0, 30)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

/* ---------- entry points ---------- */
// #/buy: your home's list, or pick a house
export function buyHome(view) {
  const hid = homeHouseId() || live('houses').find(h => h.status === 'finalized')?.id || housesWithLists()[0]?.id;
  if (hid) return go(`#/h/${hid}/buy`);
  setTitle('Shopping list', true);
  const hs = live('houses');
  view.innerHTML = hs.length ? `<p class="small muted">Which house is this for?</p>${hs.map(h => `<a class="card row" href="#/h/${h.id}/buy">🏠 <span class="grow">${esc(h.title || 'House')}</span>›</a>`).join('')}`
    : '<div class="empty">Add the house in Houses first, then make its shopping list.</div>';
}
export function buyCard(h) {
  const all = forHouse(h.id);
  if (!all.length) return h.status === 'finalized' || h.id === homeHouseId() ? `<a class="card row" href="#/h/${h.id}/buy">🛒 <span class="grow"><b>Shopping list</b><br><small class="muted">Furnishing it? List what to buy per room, then keep receipts & warranties with each item.</small></span><span class="muted">›</span></a>` : '';
  const b = all.filter(i => i.status === 'bought').length, spent = all.filter(i => i.status === 'bought').reduce((s, i) => s + (+i.price || 0), 0);
  return `<a class="card row" href="#/h/${h.id}/buy">🛒 <span class="grow"><b>Shopping list</b><br><small class="muted">${b} of ${all.length} bought${spent ? ` · spent ${fmtMoney(spent)}` : ''}</small><span class="bar"><span style="width:${Math.round(b / all.length * 100)}%"></span></span></span><span class="muted">›</span></a>`;
}
// for a document: which item (and house) it belongs to
export const buyFor = d => (d.buyId ? get('buys', d.buyId) : null);
