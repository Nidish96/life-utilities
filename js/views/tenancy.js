// Rental agreement & money paid to the owner (advance, deposit, rent, brokerage…), kept on your My home record.
// The signed agreement and payment receipts/screenshots live in Docs and are linked here.
import { state, live, get, upsert } from '../state.js';
import { $, $$, esc, openSheet, confirmDlg, toast, today, addDays, isoDate, fmtDate, fmtMoney, daysFromToday, go } from '../ui.js';
import { uid } from '../storage.js';
import { aiReady, aiName, ask, parseJson } from '../ai.js';
import { blobToBase64 } from '../media.js';

export const KINDS = {
  advance: { e: '🤝', l: 'Token advance', deposit: true },
  deposit: { e: '🔒', l: 'Security deposit', deposit: true },
  rent: { e: '🏠', l: 'Rent' },
  brokerage: { e: '🧑‍💼', l: 'Brokerage' },
  maintenance: { e: '🛠️', l: 'Maintenance' },
  agreement: { e: '📜', l: 'Agreement charges (stamp / registration)' },
  other: { e: '💳', l: 'Other' },
  refund: { e: '↩️', l: 'Deposit returned to me' },
};
const MODES = ['UPI', 'Bank transfer', 'Cash', 'Cheque', 'Card'];
const addMonths = (d, n) => { const [y, m, dd] = d.split('-').map(Number); return isoDate(new Date(y, m - 1 + n, dd)); };
const kindOf = k => KINDS[k] || KINDS.other;
const ownerOf = m => (m.contacts || []).find(c => /owner|landlord/i.test(c.role)) || (m.contacts || []).find(c => c.phone) || null;

// Key dates from the agreement
export function agreementDates(a) {
  if (!a?.start) return {};
  const end = a.end || (a.months ? addDays(addMonths(a.start, +a.months), -1) : null);
  return { end, lockInEnd: a.lockIn ? addMonths(a.start, +a.lockIn) : null, noticeBy: end && a.notice ? addDays(end, -(+a.notice)) : null };
}
// Money paid towards the deposit (advance usually gets adjusted into it), minus what's been returned
export function depositHeld(m) {
  const ps = m.payments || [];
  return ps.filter(p => kindOf(p.kind).deposit).reduce((s, p) => s + (+p.amount || 0), 0) - ps.filter(p => p.kind === 'refund').reduce((s, p) => s + (+p.amount || 0), 0);
}
// Home "Heads up" items
export function tenancyAlerts(m) {
  const out = [], d = agreementDates(m.agreement);
  const nb = daysFromToday(d.noticeBy), ne = daysFromToday(d.end);
  if (nb !== null && nb >= 0 && nb <= 45) out.push({ e: '📜', t: 'Notice deadline if you plan to move out', s: `by ${fmtDate(d.noticeBy)}`, warn: nb <= 14 });
  if (ne !== null && ne >= 0 && ne <= 60) out.push({ e: '📜', t: 'Rental agreement ends', s: fmtDate(d.end), warn: ne <= 21 });
  return out;
}
// Calendar events for the reminders file
export function tenancyEvents(m) {
  const d = agreementDates(m.agreement), ev = [];
  if (d.noticeBy) ev.push({ id: `notice-${m.id}`, date: d.noticeBy, title: '📜 Last day to give notice (if moving out)' });
  if (d.end) ev.push({ id: `agr-end-${m.id}`, date: d.end, title: '📜 Rental agreement ends — renew or move out' });
  if (d.lockInEnd) ev.push({ id: `lockin-${m.id}`, date: d.lockInEnd, title: '📜 Lock-in period ends' });
  return ev;
}

/* ---------- the two sections on the My home page ---------- */
export function tenancyHtml(m, h) {
  const a = m.agreement, d = agreementDates(a), doc = a?.docId && get('documents', a.docId);
  const pays = allPayments(m), held = depositHeld(m);
  const total = pays.filter(p => p.kind !== 'refund').reduce((s, p) => s + (+p.amount || 0), 0);
  const kv = (k, v) => (v ? `<div><small class="muted">${k}</small><div>${v}</div></div>` : '');
  return `
    <h3 class="section">📜 Rental agreement</h3>
    ${a ? `<div class="card agr">
      <div class="row"><b class="grow">${a.signedOn ? `Signed ${fmtDate(a.signedOn)}` : 'Agreement'}</b><button class="btn small ghost" id="ag-edit">Edit</button></div>
      <div class="grid2">${kv('From', fmtDate(a.start))}${kv('Until', d.end ? `${fmtDate(d.end)}${a.months ? ` <small class="muted">(${a.months} months)</small>` : ''}` : '')}
        ${kv('Rent', a.rent ? `${fmtMoney(a.rent)} / month${a.escalation ? ` <small class="muted">+${a.escalation}% yearly</small>` : ''}` : '')}${kv('Security deposit', a.deposit ? fmtMoney(a.deposit) : '')}
        ${kv('Lock-in', a.lockIn ? `${a.lockIn} months <small class="muted">(till ${fmtDate(d.lockInEnd)})</small>` : '')}${kv('Notice period', a.notice ? `${a.notice} days${d.noticeBy ? ` <small class="muted">— by ${fmtDate(d.noticeBy)} to leave at the end</small>` : ''}` : '')}
        ${kv('Maintenance', esc(a.maintenance || ''))}${kv('Owner', esc(a.owner || ''))}</div>
      ${a.notes ? `<p class="small pre">${esc(a.notes)}</p>` : ''}
      ${doc ? `<a class="card row doc-link" href="#/d/${doc.id}">📜 <span class="grow"><b>${esc(doc.title || 'Agreement')}</b><br><small class="muted">${(doc.files || []).length} page${(doc.files || []).length === 1 ? '' : 's'}/file${(doc.files || []).length === 1 ? '' : 's'} in Docs</small></span>›</a>`
        : `<button class="btn block" id="ag-attach">📷 Attach the signed agreement</button>`}
    </div>` : `<div class="card agr-empty"><p class="small">Signing the agreement? Save the key terms — dates, rent, deposit, lock-in and notice period — and the signed copy, so you're reminded before the notice deadline and the end date.</p>
      <div class="row wrap"><button class="btn primary grow" id="ag-new">📜 Add the agreement</button><button class="btn grow" id="ag-attach">📷 Just attach the copy</button></div></div>`}

    <h3 class="section">💰 Paid to the owner <small>${pays.length ? fmtMoney(total) : ''}</small></h3>
    <div class="card pays">
      ${a?.deposit || held ? `<div class="dep"><div class="row"><span class="grow">🔒 Deposit with the owner <b>${fmtMoney(held)}</b>${a?.deposit ? ` of ${fmtMoney(a.deposit)} agreed` : ''}</span></div>
        ${a?.deposit ? `<div class="bar"><span style="width:${Math.min(100, Math.round(held / a.deposit * 100))}%"></span></div>${held < a.deposit ? `<small class="muted">${fmtMoney(a.deposit - held)} still to pay</small>` : '<small class="ok-text">✅ Fully paid — refundable when you move out</small>'}` : ''}</div>` : ''}
      ${pays.map(p => `<div class="pay ${p.kind}" ${p.id ? `data-pay="${p.id}"` : ''}><span class="pay-e">${kindOf(p.kind).e}</span>
        <span class="grow"><b>${esc(p.label || kindOf(p.kind).l)}</b><br><small class="muted">${fmtDate(p.date)}${p.mode ? ` · ${esc(p.mode)}` : ''}${p.ref ? ` · ${esc(p.ref)}` : ''}${(p.docIds || []).length ? ` · 🧾 ${p.docIds.length}` : p.id && p.kind !== 'refund' ? ' · <span class="warn">no receipt</span>' : ''}</small></span>
        <b class="${p.kind === 'refund' ? 'ok-text' : ''}">${p.kind === 'refund' ? '+' : ''}${fmtMoney(p.amount)}</b></div>`).join('') || '<p class="small muted">Nothing recorded yet.</p>'}
      <div class="row wrap"><button class="btn primary grow" id="pay-add">＋ Record a payment</button>${pays.length ? '<button class="btn grow" id="pay-share">📤 Share summary</button>' : ''}</div>
    </div>`;
}
// payments + rent marked paid elsewhere ("Mark paid"), newest first
function allPayments(m) {
  const monthName = k => new Date(k + '-01T00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const own = (m.payments || []).map(p => ({ ...p, ...(p.kind === 'rent' && p.month ? { label: `Rent — ${monthName(p.month)}` } : {}) }));
  const rentDone = Object.entries(m.rent?.payments || {}).filter(([, r]) => !r.payId).map(([month, r]) => ({ kind: 'rent', amount: r.amount, date: r.paidOn, label: `Rent — ${monthName(month)}` }));
  return [...own, ...rentDone].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

export function bindTenancy(view, m, h, rerender) {
  $('#ag-new', view)?.addEventListener('click', () => editAgreement(m.id, rerender));
  $('#ag-edit', view)?.addEventListener('click', () => editAgreement(m.id, rerender));
  $('#ag-attach', view)?.addEventListener('click', () => attachAgreement(m.id));
  $('#pay-add', view)?.addEventListener('click', () => editPayment(m.id, null, rerender));
  $('#pay-share', view)?.addEventListener('click', () => sharePayments(m.id));
  $$('[data-pay]', view).forEach(el => el.onclick = () => editPayment(m.id, el.dataset.pay, rerender));
}
const docLink = (params) => `#/d/new?${new URLSearchParams(params)}`;
function attachAgreement(homeId) {
  const m = get('homes', homeId), h = get('houses', m.houseId), a = m.agreement || {};
  go(docLink({ home: 'agreement', type: 'agreement', title: `Rental agreement — ${h?.title || 'home'}`, ...(a.owner || ownerOf(m)?.name ? { vendor: a.owner || ownerOf(m).name } : {}), date: a.signedOn || today() }));
}

/* ---------- agreement ---------- */
function editAgreement(homeId, done) {
  const m = get('homes', homeId), h = get('houses', m.houseId);
  const a = { signedOn: today(), start: m.movedIn || today(), months: 11, notice: 30, rent: m.rent?.amount || null, owner: ownerOf(m)?.name || '', ...(m.agreement || {}) };
  const doc = a.docId && get('documents', a.docId);
  const s = openSheet(`<h3>📜 Rental agreement</h3>
    ${doc && aiReady() ? `<button class="btn block" id="ag-ai">✨ Fill from the agreement (${esc(aiName())})</button><small class="muted" id="ag-ai-st"></small>` : ''}
    <div class="grid2">
      <label>Signed on<input type="date" id="ag-signed" value="${esc(a.signedOn || '')}"></label>
      <label>Starts<input type="date" id="ag-start" value="${esc(a.start || '')}"></label>
      <label>Length <small>(months)</small><input type="number" id="ag-months" min="1" inputmode="numeric" value="${esc(a.months ?? '')}"></label>
      <label>Ends<input type="date" id="ag-end" value="${esc(agreementDates(a).end || '')}"></label>
      <label>Monthly rent<input type="number" id="ag-rent" inputmode="decimal" value="${esc(a.rent ?? '')}"></label>
      <label>Yearly increase <small>(%)</small><input type="number" id="ag-esc" inputmode="decimal" value="${esc(a.escalation ?? '')}" placeholder="e.g. 5"></label>
      <label>Security deposit<input type="number" id="ag-dep" inputmode="decimal" value="${esc(a.deposit ?? '')}"></label>
      <label>Lock-in <small>(months)</small><input type="number" id="ag-lock" inputmode="numeric" value="${esc(a.lockIn ?? '')}" placeholder="e.g. 6"></label>
      <label>Notice period <small>(days)</small><input type="number" id="ag-notice" inputmode="numeric" value="${esc(a.notice ?? '')}"></label>
      <label>Owner / landlord<input id="ag-owner" value="${esc(a.owner || '')}"></label></div>
    <label>Maintenance<input id="ag-maint" value="${esc(a.maintenance || '')}" placeholder="e.g. ₹2,500/month extra, or included in rent"></label>
    <label>Notes<textarea id="ag-notes" rows="3" placeholder="Painting charges on exit, pets allowed, who pays for repairs, registration done at…">${esc(a.notes || '')}</textarea></label>
    <button class="btn primary block" id="ag-ok">Save</button>
    ${doc ? '' : '<p class="hint">After saving you can attach photos or the PDF of the signed agreement.</p>'}`);
  // ends = start + length − 1 day (editable)
  const syncEnd = () => { const st = $('#ag-start', s.el).value, mo = +$('#ag-months', s.el).value; if (st && mo) $('#ag-end', s.el).value = addDays(addMonths(st, mo), -1); };
  $('#ag-start', s.el).onchange = syncEnd; $('#ag-months', s.el).oninput = syncEnd;
  $('#ag-ai', s.el)?.addEventListener('click', async () => {
    const st = $('#ag-ai-st', s.el); st.textContent = '✨ Reading the agreement…';
    try {
      const content = [];
      for (const f of (doc.files || []).slice(0, 8)) {
        const blob = await state.backend.fileBlob(f.f); if (!blob) continue;
        content.push(f.mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await blobToBase64(blob) } }
          : { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await blobToBase64(blob) } });
      }
      content.push({ type: 'text', text: 'Read this rental agreement.' });
      const j = parseJson(await ask({ tier: 'smart', maxTokens: 1500, content,
        system: 'Extract the key terms of this rental/lease agreement. Return ONLY JSON: {"signedOn":"YYYY-MM-DD or null","start":"YYYY-MM-DD or null","months":number or null,"end":"YYYY-MM-DD or null","rent":number or null,"escalationPercent":number or null,"deposit":number or null,"lockInMonths":number or null,"noticeDays":number or null,"maintenance":"short text or null","owner":"landlord name or null","notes":"other important clauses in 1-4 short lines (painting/exit charges, who pays repairs, restrictions) or null"}' }));
      if (!j) throw new Error('No answer');
      const set = (id, v) => { const e = $(id, s.el); if (v !== null && v !== undefined && v !== '' && !e.value) e.value = v; };
      set('#ag-signed', j.signedOn); set('#ag-start', j.start); set('#ag-months', j.months); set('#ag-end', j.end); set('#ag-rent', j.rent); set('#ag-esc', j.escalationPercent);
      set('#ag-dep', j.deposit); set('#ag-lock', j.lockInMonths); set('#ag-notice', j.noticeDays); set('#ag-maint', j.maintenance); set('#ag-owner', j.owner); set('#ag-notes', j.notes);
      st.textContent = '✅ Filled in the empty fields — please check them.';
    } catch (e) { st.textContent = `Couldn't read it (${e.message.slice(0, 80)}) — fill in what you need.`; }
  });
  $('#ag-ok', s.el).onclick = () => {
    const num = id => { const v = $(id, s.el).value; return v === '' ? null : +v; };
    const x = get('homes', homeId);
    x.agreement = { ...(x.agreement || {}), signedOn: $('#ag-signed', s.el).value || null, start: $('#ag-start', s.el).value || null, months: num('#ag-months'), end: $('#ag-end', s.el).value || null,
      rent: num('#ag-rent'), escalation: num('#ag-esc'), deposit: num('#ag-dep'), lockIn: num('#ag-lock'), notice: num('#ag-notice'),
      owner: $('#ag-owner', s.el).value.trim(), maintenance: $('#ag-maint', s.el).value.trim(), notes: $('#ag-notes', s.el).value.trim() };
    if (x.agreement.rent && x.rent && x.rent.amount !== x.agreement.rent) x.rent.amount = x.agreement.rent; // keep the monthly rent in step
    if (x.agreement.owner && !(x.contacts || []).some(c => c.name.toLowerCase() === x.agreement.owner.toLowerCase())) x.contacts = [...(x.contacts || []), { id: uid(), name: x.agreement.owner, role: 'Owner', phone: '' }];
    upsert('homes', x); s.close(); toast('Agreement saved 📜');
    if (!x.agreement.docId) { const c = openSheet(`<h3>Attach the signed copy?</h3><p class="small">Snap every page (or add the PDF). It's saved in Docs and linked here.</p><div class="row"><button class="btn grow" id="aa-no">Later</button><button class="btn primary grow" id="aa-yes">📷 Attach now</button></div>`); $('#aa-no', c.el).onclick = () => { c.close(); done(); }; $('#aa-yes', c.el).onclick = () => { c.close(); attachAgreement(homeId); }; }
    else done();
  };
}

/* ---------- payments ---------- */
function editPayment(homeId, payId, done) {
  const m = get('homes', homeId), owner = ownerOf(m), p = payId ? (m.payments || []).find(x => x.id === payId) : null;
  const a = m.agreement || {}, held = depositHeld(m);
  const v = p || { kind: !(m.payments || []).length && !held ? 'advance' : 'deposit', amount: null, date: today(), mode: 'UPI', ref: '', to: owner?.name || a.owner || '', notes: '' };
  if (!p && v.kind === 'deposit' && a.deposit && held < a.deposit) v.amount = a.deposit - held;
  const s = openSheet(`<h3>${p ? 'Payment' : '💰 Record a payment'}</h3>
    <div class="chips pay-kinds">${Object.entries(KINDS).map(([k, x]) => `<button class="chip ${v.kind === k ? 'on' : ''}" data-k="${k}">${x.e} ${esc(x.l.replace(' (stamp / registration)', ''))}</button>`).join('')}</div>
    <div class="grid2"><label>Amount<input type="number" id="py-a" inputmode="decimal" value="${esc(v.amount ?? '')}"></label><label>Date<input type="date" id="py-d" value="${esc(v.date || today())}"></label>
      <label>Paid by<select id="py-m">${MODES.map(x => `<option ${v.mode === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label id="py-reflabel">UTR / reference<input id="py-r" value="${esc(v.ref || '')}" autocomplete="off"></label>
      <label>${v.kind === 'refund' ? 'From' : 'To'}<input id="py-to" value="${esc(v.to || '')}"></label>
      <label class="py-month" ${v.kind === 'rent' ? '' : 'hidden'}>For month<input type="month" id="py-mo" value="${esc(v.month || (m.movedIn && m.movedIn > today() ? m.movedIn.slice(0, 7) : today().slice(0, 7)))}"></label></div>
    <label class="py-adj" ${v.kind === 'advance' ? '' : 'hidden'}><span class="small muted">A token advance usually gets adjusted into the deposit — it's counted towards it.</span></label>
    <label>Notes<input id="py-n" value="${esc(v.notes || '')}" placeholder="e.g. paid at the agreement signing"></label>
    ${p ? `<div class="buy-docs"><b class="small">🧾 Proof</b>${(p.docIds || []).map(id => get('documents', id)).filter(Boolean).map(d => `<a class="row doc-link" href="#/d/${d.id}">🧾 <span class="grow">${esc(d.title || 'Receipt')}</span>›</a>`).join('') || '<p class="small muted">No receipt or screenshot yet.</p>'}</div>` : ''}
    <div class="row wrap"><button class="btn primary grow" id="py-ok">${p ? 'Save' : 'Save payment'}</button></div>
    <div class="row wrap"><button class="btn grow" id="py-proof">📷 ${p ? 'Add' : 'Save + add'} receipt / screenshot</button>${owner?.phone ? `<button class="btn grow" id="py-wa">💬 ${p ? 'Send' : 'Save + send'} confirmation to ${esc(owner.name.split(' ')[0])}</button>` : ''}</div>
    ${p ? '<button class="btn danger ghost" id="py-del">Delete</button>' : ''}
    ${!owner?.phone ? '<p class="hint">Add the owner\'s phone in Useful contacts to send a WhatsApp confirmation.</p>' : ''}`);
  let kind = v.kind, auto = p ? null : v.amount;
  const refLabel = () => { $('#py-reflabel', s.el).firstChild.textContent = { UPI: 'UTR / UPI ref', 'Bank transfer': 'UTR / reference', Cheque: 'Cheque no.', Cash: 'Receipt no. (if any)', Card: 'Reference' }[$('#py-m', s.el).value] || 'Reference'; };
  refLabel(); $('#py-m', s.el).onchange = refLabel;
  $$('[data-k]', s.el).forEach(b => b.onclick = () => {
    kind = b.dataset.k; $$('[data-k]', s.el).forEach(x => x.classList.toggle('on', x === b));
    $('.py-month', s.el).hidden = kind !== 'rent'; $('.py-adj', s.el).hidden = kind !== 'advance';
    const amt = $('#py-a', s.el);
    if (!p && amt.value && +amt.value === auto) amt.value = ''; // replace our own suggestion, not what you typed
    if (!amt.value) { if (kind === 'rent' && (a.rent || m.rent?.amount)) amt.value = a.rent || m.rent.amount; if (kind === 'deposit' && a.deposit) amt.value = Math.max(0, a.deposit - depositHeld(get('homes', homeId))) || ''; auto = +amt.value || null; }
  });
  const save = () => {
    const amount = +$('#py-a', s.el).value; if (!amount) { toast('Enter the amount'); return null; }
    const x = get('homes', homeId), id = p?.id || uid();
    const rec = { ...(p || {}), id, kind, amount, date: $('#py-d', s.el).value || today(), mode: $('#py-m', s.el).value, ref: $('#py-r', s.el).value.trim(), to: $('#py-to', s.el).value.trim(), notes: $('#py-n', s.el).value.trim(), docIds: p?.docIds || [] };
    if (kind === 'rent') rec.month = $('#py-mo', s.el).value || rec.date.slice(0, 7); else delete rec.month;
    x.payments = [...(x.payments || []).filter(y => y.id !== id), rec];
    // rent paid here also counts as that month's rent
    for (const [k, r] of Object.entries(x.rent?.payments || {})) if (r.payId === id) delete x.rent.payments[k];
    if (kind === 'rent' && x.rent) x.rent.payments = { ...(x.rent.payments || {}), [rec.month]: { amount, paidOn: rec.date, payId: id } };
    upsert('homes', x); return rec;
  };
  $('#py-ok', s.el).onclick = () => { if (save()) { s.close(); toast('Payment saved'); done(); } };
  $('#py-proof', s.el).onclick = () => {
    const r = save(); if (!r) return; s.close();
    go(docLink({ home: `pay:${r.id}`, type: 'bill', title: `${kindOf(r.kind).l.replace(' (stamp / registration)', '')} — ${get('houses', get('homes', homeId).houseId)?.title || 'home'}`, ...(r.to ? { vendor: r.to } : {}), amount: r.amount, date: r.date }));
  };
  $('#py-wa', s.el)?.addEventListener('click', () => {
    const r = save(); if (!r) return; s.close(); done();
    const h = get('houses', get('homes', homeId).houseId);
    const what = r.kind === 'rent' ? `rent for ${new Date(r.month + '-01T00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : kindOf(r.kind).l.toLowerCase();
    const text = r.kind === 'refund'
      ? `Hi ${owner.name.split(' ')[0]}, confirming I've received ${fmtMoney(r.amount)} back from the security deposit on ${fmtDate(r.date)}${r.ref ? ` (ref ${r.ref})` : ''}. Thanks!`
      : `Hi ${owner.name.split(' ')[0]}, confirming I've paid ${fmtMoney(r.amount)} as ${what} on ${fmtDate(r.date)} by ${r.mode}${r.ref ? ` (${r.mode === 'Cheque' ? 'cheque no.' : 'ref'} ${r.ref})` : ''} for ${h?.title || 'the flat'}. Please confirm when received. Thanks!`;
    window.open(`https://wa.me/${owner.phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });
  $('#py-del', s.el)?.addEventListener('click', async () => {
    if (!(await confirmDlg('Delete this payment record?'))) return;
    const x = get('homes', homeId); x.payments = (x.payments || []).filter(y => y.id !== payId);
    for (const [k, r] of Object.entries(x.rent?.payments || {})) if (r.payId === payId) delete x.rent.payments[k];
    upsert('homes', x); s.close(); done();
  });
}

function sharePayments(homeId) {
  const m = get('homes', homeId), h = get('houses', m.houseId), pays = allPayments(m).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const lines = [`💰 Payments — ${h?.title || 'home'}`, ...pays.map(p => `${fmtDate(p.date)} · ${p.label || kindOf(p.kind).l} · ${p.kind === 'refund' ? '+' : ''}${fmtMoney(p.amount)}${p.mode ? ` · ${p.mode}` : ''}${p.ref ? ` (${p.ref})` : ''}`)];
  const held = depositHeld(m); if (held || m.agreement?.deposit) lines.push('', `Deposit with owner: ${fmtMoney(held)}${m.agreement?.deposit ? ` of ${fmtMoney(m.agreement.deposit)} agreed` : ''}`);
  const text = lines.join('\n');
  if (navigator.share) navigator.share({ title: 'Payments', text }).catch(() => {});
  else navigator.clipboard.writeText(text).then(() => toast('Copied — paste it anywhere'), () => toast('Could not copy'));
}

// Called by the Docs form after saving a new document opened from here; returns where to go back to.
export function linkHomeDoc(link, docId) {
  const m = live('homes').find(h => h.active); if (!m) return null;
  const x = get('homes', m.id);
  if (link === 'agreement') { x.agreement = { ...(x.agreement || {}), docId }; upsert('homes', x); return { back: '#/myhome', msg: 'Agreement saved and linked 📜' }; }
  if (link.startsWith('pay:')) {
    const p = (x.payments || []).find(y => y.id === link.slice(4)); if (!p) return null;
    p.docIds = [...new Set([...(p.docIds || []), docId])]; upsert('homes', x); return { back: '#/myhome', msg: 'Receipt saved with the payment 🧾' };
  }
  return null;
}
