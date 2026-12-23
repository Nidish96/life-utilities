import { state, live, get, upsert, remove, cfg } from '../state.js';
import { $, $$, esc, setTitle, confirmDlg, toast, hydrate, fmtDate, fmtMoney, daysFromToday, today, go, docSym, moreBtn } from '../ui.js';
import { buyFor } from './buys.js';
import { linkHomeDoc } from './tenancy.js';
import { signDoc, quickSign, shareSigned, signedCopies, signState, allSignedFiles } from '../sign.js';
import { RSTATUS, isClaim, claims, statusBadge, claimActions, wireClaimActions, claimsSummaryCard, deadlineIn } from './reimb.js';
import { compressImage, uploadRaw, deletePhotos } from '../media.js';
import { aiReady, extractDocument } from '../ai.js';

export const DTYPES = {
  bill: { e: '🧾', l: 'Bill / receipt' },
  invoice: { e: '📄', l: 'Invoice' },
  warranty: { e: '🛡️', l: 'Warranty' },
  prescription: { e: '💊', l: 'Prescription' },
  medical_report: { e: '🩺', l: 'Medical report' },
  insurance: { e: '☂️', l: 'Insurance' },
  agreement: { e: '📜', l: 'Agreement / contract' },
  letter: { e: '✉️', l: 'Letter / form' },
  other: { e: '📁', l: 'Other' },
};
const dt = k => DTYPES[k] || DTYPES.other;
const sym = docSym;

/* ---------------- list ---------------- */
let tfilter = 'all';
export function docsList(view) {
  setTitle('Bills & docs');
  const all = live('documents').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const year = String(new Date().getFullYear());
  const spent = all.filter(d => (d.date || '').startsWith(year) && ['bill', 'invoice'].includes(d.type) && d.amount && sym(d) === cfg('currency')).reduce((s, d) => s + +d.amount, 0);
  const expiring = all.filter(d => { const n = daysFromToday(d.warrantyUntil); return n !== null && n >= 0 && n <= 60; });
  view.innerHTML = `
    <input type="search" id="ds" placeholder="Search bills, medicines, doctors, stores…">
    <div class="chips">${[['all', 'All'], ...Object.entries(DTYPES).map(([k, v]) => [k, `${v.e} ${v.l}`])].map(([k, l]) => {
      const n = k === 'all' ? all.length : all.filter(d => d.type === k).length;
      return n || k === 'all' ? `<button class="chip ${tfilter === k ? 'on' : ''}" data-t="${k}">${l} <small>${n}</small></button>` : '';
    }).join('')}</div>
    <button class="card row block-btn sign-cta" id="d-qsign">✍️ <span class="grow"><b>Sign a PDF</b><br><small class="muted">A letter or form: pick it, put your signature on, share it back.</small></span><span class="muted">›</span></button>
    ${claimsSummaryCard(true)}
    ${spent ? `<p class="muted small">Bills & invoices in ${year}: <b>${fmtMoney(spent)}</b></p>` : ''}
    ${expiring.length ? `<div class="card warnbox">🛡️ Warranty ending soon: ${expiring.map(d => `<a href="#/d/${d.id}">${esc(d.title)} (${fmtDate(d.warrantyUntil)})</a>`).join(', ')}</div>` : ''}
    <div id="dlist"></div>
    <a class="fab" href="#/d/new" aria-label="Add document">＋</a>`;
  const draw = () => {
    const q = $('#ds').value.toLowerCase();
    const list = all.filter(d => (tfilter === 'all' || d.type === tfilter) && (!q || JSON.stringify([d.title, d.vendor, d.doctor, d.patient, d.notes, d.tags, d.items, d.medicines, d.forWhom, d.reimbFrom, d.reimbRef]).toLowerCase().includes(q)));
    let lastYear = '';
    $('#dlist').innerHTML = list.map(d => {
      const y = (d.date || '').slice(0, 4) || 'Undated';
      const head = y !== lastYear ? `<h3 class="section">${y}</h3>` : ''; lastYear = y;
      const w = daysFromToday(d.warrantyUntil);
      return `${head}<a class="card dcard" href="#/d/${d.id}" data-menu="documents:${d.id}">${moreBtn}${d.files?.[0]?.t ? `<img class="dthumb" data-fid="${esc(d.files[0].t)}" alt="">` : `<span class="dthumb">${dt(d.type).e}</span>`}
        <div class="grow"><b>${esc(d.title || 'Untitled')}</b><div class="small muted">${dt(d.type).e} ${esc(d.vendor || d.doctor || '')} ${d.date ? '· ' + fmtDate(d.date) : ''}${d.forWhom ? ' · for ' + esc(d.forWhom) : ''}</div>
        ${isClaim(d) ? `<div class="small">${statusBadge(d)}${d.reimbFrom ? ` <span class="muted">${esc(d.reimbFrom)}</span>` : ''}</div>` : ''}
        ${w !== null ? `<div class="small ${w < 0 ? 'muted' : w <= 60 ? 'warn' : ''}">🛡️ ${w < 0 ? 'warranty expired' : 'warranty till ' + fmtDate(d.warrantyUntil)}</div>` : ''}</div>
        ${d.amount ? `<b class="amt">${fmtMoney(d.amount, sym(d))}</b>` : ''}</a>`;
    }).join('') || `<div class="empty">${all.length ? 'No matches.' : 'Nothing here yet. Tap ＋ and snap a bill, invoice or prescription — I\'ll read it and fill in the details.'}</div>`;
    hydrate($('#dlist'));
  };
  draw();
  $('#ds').oninput = draw;
  $('#d-qsign').onclick = () => quickSign();
  $$('[data-t]', view).forEach(b => b.onclick = () => { tfilter = b.dataset.t; docsList(view); });
}

/* ---------------- detail ---------------- */
export function docDetail(view, id) {
  const d = get('documents', id);
  if (!d) { view.innerHTML = '<div class="empty">Not found.</div>'; return; }
  setTitle(d.title || 'Document', true);
  const w = daysFromToday(d.warrantyUntil);
  view.innerHTML = `
    <div class="files">${(d.files || []).map((f, i) => f.mime === 'application/pdf'
      ? `<button class="card pdf" data-open="${esc(f.f)}">📄 ${esc(f.name || 'PDF ' + (i + 1))}<br><small>Tap to open</small></button>`
      : `<img class="docimg" data-fid="${esc(f.f)}" data-full="${esc(f.f)}" alt="">`).join('')}</div>
    ${d.homeLink ? `<a class="card row" href="#/myhome">🏡 <span class="grow">${d.homeLink === 'agreement' ? 'Rental agreement' : 'Payment to the owner'}<br><small class="muted">My home</small></span>›</a>` : ''}
    ${buyFor(d) ? `<a class="card row" href="#/h/${buyFor(d).houseId}/buy">🛒 <span class="grow">For <b>${esc(buyFor(d).name)}</b><br><small class="muted">${esc(get('houses', buyFor(d).houseId)?.title || 'house')} shopping list</small></span>›</a>` : ''}
    <div class="row"><h2 class="grow">${dt(d.type).e} ${esc(d.title || 'Untitled')}</h2><a class="btn" href="#/d/${id}/edit">✏️ Edit</a></div>
    <div class="grid2 card">
      ${kv('Type', dt(d.type).l)} ${kv('Date', fmtDate(d.date))} ${kv(d.type === 'prescription' || d.type === 'medical_report' ? 'Clinic / hospital' : 'Vendor', d.vendor)}
      ${kv('Amount', d.amount ? fmtMoney(d.amount, sym(d)) : '')} ${kv('For', d.forWhom)} ${kv('Doctor', d.doctor)} ${kv('Patient', d.patient)}
      ${kv('Warranty until', d.warrantyUntil ? `${fmtDate(d.warrantyUntil)}${w !== null ? (w < 0 ? ' (expired)' : ` (${w} days left)`) : ''}` : '')}
      ${kv('Follow-up', fmtDate(d.followUp))} ${kv('Serial no.', d.serialNumber)} ${kv('Policy no.', d.policyNumber)}
    </div>
    ${isClaim(d) ? `<div class="card" id="d-claim"><div class="row"><b class="grow">💸 Reimbursement</b>${statusBadge(d)}</div>
      <div class="grid2">${kv('Claim from', d.reimbFrom)} ${kv('Claim by', d.reimbDeadline ? fmtDate(d.reimbDeadline) + (deadlineIn(d) !== null && deadlineIn(d) < 0 ? ' (passed)' : '') : '')}
      ${kv('Submitted on', fmtDate(d.reimbSubmittedOn))} ${kv('Reference no.', d.reimbRef)}
      ${kv('Received on', fmtDate(d.reimbPaidOn))} ${kv('Amount received', d.reimbPaidAmount != null ? fmtMoney(d.reimbPaidAmount, sym(d)) : '')}</div>
      <div class="row ractions">${claimActions(d)}</div></div>` : ''}
    ${signBlock(d)}
    ${d.medicines?.length ? `<div class="card"><b>💊 Medicines</b><div class="tablewrap"><table><tr><th>Medicine</th><th>Dose</th><th>When</th><th>For</th></tr>${d.medicines.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.dosage || '')}</td><td>${esc(m.frequency || '')}</td><td>${esc(m.duration || '')}</td></tr>`).join('')}</table></div></div>` : ''}
    ${d.items?.length ? `<div class="card"><b>🧾 Items</b><div class="tablewrap"><table><tr><th>Item</th><th>Qty</th><th>Price</th></tr>${d.items.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.qty ?? '')}</td><td>${m.price ? fmtMoney(m.price, sym(d)) : ''}</td></tr>`).join('')}</table></div></div>` : ''}
    ${d.notes ? `<div class="card"><b>📝 Notes</b><p class="pre">${esc(d.notes)}</p></div>` : ''}
    ${d.tags?.length ? `<div class="chips">${d.tags.map(t => `<span class="chip">#${esc(t)}</span>`).join('')}</div>` : ''}
    <button class="btn danger" id="d-del">Delete</button>`;
  $$('[data-open]', view).forEach(b => b.onclick = async () => {
    const win = window.open('', '_blank');
    try { const url = await state.backend.fileUrl(b.dataset.open); if (win) win.location = url; else location.href = url; }
    catch (e) { win?.close(); toast('Could not open: ' + e.message); }
  });
  $('#d-del').onclick = async () => {
    if (!(await confirmDlg('Delete this document and its files?'))) return;
    deletePhotos([...(d.files || []), ...allSignedFiles(d)]); remove('documents', id); go(isClaim(d) ? '#/reimb' : '#/docs');
  };
  $('#d-sign')?.addEventListener('click', () => signDoc(id, { onDone: () => docDetail(view, id) }));
  $('#d-resign')?.addEventListener('click', () => signDoc(id, { all: true, onDone: () => docDetail(view, id) }));
  $('#d-sshare')?.addEventListener('click', () => shareSigned(get('documents', id), true).catch(e => toast(e.message, 4000)));
  $('#d-simg')?.addEventListener('click', () => shareSigned(get('documents', id), false).catch(e => toast(e.message, 4000)));
  wireClaimActions(view, () => docDetail(view, id));
  hydrate(view);
}
// Signing: one signed copy per attachment
function signBlock(d) {
  const st = signState(d); if (!st.total) return '';
  const copies = signedCopies(d), many = st.total > 1;
  if (!copies.length) return `<button class="btn ${isClaim(d) ? 'primary' : ''} block" id="d-sign">✍️ Sign ${many ? `all ${st.total} attachments` : d.files.some(f => f.mime === 'application/pdf') ? 'this document' : 'this bill'}</button>`;
  const images = copies.filter(c => c.mime !== 'application/pdf').length;
  return `<div class="card signed-card"><div class="row"><b class="grow">✍️ ${many ? `Signed ${st.signed} of ${st.total} attachments` : 'Signed copy'}</b><small class="muted">${fmtDate(new Date(Math.max(...copies.map(c => c.at || 0))).toLocaleDateString('en-CA'))}</small></div>
    <div class="files ${copies.length > 1 ? 'signed-grid' : ''}" data-gallery>${copies.map(c => c.mime === 'application/pdf'
      ? `<button class="card pdf" data-open="${esc(c.f)}">📄 ${esc(c.name || 'Signed PDF')}${c.every ? '<br><small>signed on every page</small>' : ''}<br><small>Tap to open</small></button>`
      : `<img class="docimg" data-fid="${esc(c.t || c.f)}" data-full="${esc(c.f)}" alt="Signed copy">`).join('')}</div>
    ${st.signed < st.total ? `<button class="btn primary block" id="d-sign">✍️ Sign the remaining ${st.total - st.signed}</button>` : ''}
    <div class="row wrap"><button class="btn ${st.signed < st.total ? '' : 'primary'}" id="d-sshare">📤 Share signed ${copies.length > 1 || images ? '(one PDF)' : 'PDF'}</button>${images ? `<button class="btn" id="d-simg">🖼️ Share ${images > 1 ? 'images' : 'image'}</button>` : ''}<button class="btn ghost" id="d-resign">✍️ Re-sign${many ? ' all' : ''}</button></div></div>`;
}
const kv = (k, v) => (v ? `<div><small class="muted">${k}</small><div>${esc(v)}</div></div>` : '');

/* ---------------- add / edit ---------------- */
export function docEdit(view, id, q = {}) {
  const existing = id && id !== 'new' ? get('documents', id) : null;
  const d = existing ? structuredClone(existing) : { type: DTYPES[q.type] ? q.type : 'bill', date: q.date || today(), files: [], items: [], medicines: [], tags: [], reimbStatus: q.reimb ? 'pending' : null, ...(q.buy ? { buyId: q.buy, title: q.title || '', vendor: q.vendor || '', amount: q.amount ? +q.amount : null, tags: ['home'] } : {}), ...(q.home ? { homeLink: q.home, title: q.title || '', vendor: q.vendor || '', amount: q.amount ? +q.amount : null, tags: ['home'] } : {}) };
  const fresh = []; // files uploaded in this session, with blobs for AI reading
  let saved = false;
  d.tagsStr = (d.tags || []).join(', ');
  setTitle(existing ? 'Edit document' : 'Add bill or document', true);
  const people = live('people').map(p => p.name);
  const froms = [...new Set(['Employer', 'Health insurance', ...claims().map(c => c.reimbFrom).filter(Boolean)])];
  const f = (k, label, type = 'text', extra = '') => `<label>${label}<input data-k="${k}" type="${type}" value="${esc(d[k] ?? '')}" ${extra}></label>`;
  view.innerHTML = `
    <div class="card">
      <div class="files edit" id="df"></div>
      <div class="row"><label class="btn grow">📷 Snap<input type="file" id="df-cam" accept="image/*" capture="environment" hidden></label>
      <label class="btn grow">📎 Photos / PDF<input type="file" id="df-gal" accept="image/*,application/pdf" multiple hidden></label></div>
      <div class="row"><small class="muted grow" id="df-status">${aiReady() ? 'Add a photo or PDF and I\'ll fill in the form.' : 'Add a Claude or Gemini API key in Settings to auto-read documents.'}</small>
      ${existing && aiReady() ? '<button class="btn ghost" id="df-reread">✨ Re-read</button>' : ''}</div>
    </div>
    <div class="card">
      <label>Type<select data-k="type">${Object.entries(DTYPES).map(([k, v]) => `<option value="${k}" ${d.type === k ? 'selected' : ''}>${v.e} ${v.l}</option>`).join('')}</select></label>
      ${f('title', 'Title', 'text', 'placeholder="LG washing machine — Reliance Digital"')}
      <div class="grid2">${f('vendor', 'Vendor / clinic')}${f('date', 'Date', 'date')}
      ${f('amount', 'Amount', 'number', 'inputmode="decimal" step="0.01"')}${f('currency', 'Currency', 'text', 'placeholder="INR"')}
      ${f('forWhom', 'For whom', 'text', 'list="dpeople" placeholder="Me"')}${f('warrantyUntil', 'Warranty until', 'date')}
      ${f('doctor', 'Doctor')}${f('patient', 'Patient')}
      ${f('followUp', 'Follow-up date', 'date')}${f('serialNumber', 'Serial number')}${f('policyNumber', 'Policy number')}</div>
      <datalist id="dpeople"><option>Me</option>${people.map(n => `<option>${esc(n)}</option>`).join('')}</datalist>
      <label>💊 Medicines <small>(one per line: name | dose | when | how long)</small><textarea data-list="medicines" rows="3">${esc((d.medicines || []).map(m => [m.name, m.dosage, m.frequency, m.duration].map(x => x || '').join(' | ')).join('\n'))}</textarea></label>
      <label>🧾 Items <small>(one per line: name | qty | price)</small><textarea data-list="items" rows="3">${esc((d.items || []).map(m => [m.name, m.qty, m.price].map(x => x ?? '').join(' | ')).join('\n'))}</textarea></label>
      <label>Notes<textarea data-k="notes" rows="3">${esc(d.notes || '')}</textarea></label>
      ${f('tagsStr', 'Tags <small>(comma separated)</small>')}
    </div>
    <div class="card">
      <label class="check"><input type="checkbox" id="d-reimb" ${isClaim(d) ? 'checked' : ''}> 💸 I need to claim this back (reimbursement)</label>
      <div id="d-reimb-f" ${isClaim(d) ? '' : 'hidden'}>
        <div class="grid2">${f('reimbFrom', 'Claim from', 'text', 'list="dfroms" placeholder="Employer"')}${f('reimbDeadline', 'Claim by <small>(deadline)</small>', 'date')}
        <label>Status<select data-k="reimbStatus">${Object.entries(RSTATUS).map(([k, v]) => `<option value="${k}" ${(d.reimbStatus || 'pending') === k ? 'selected' : ''}>${v.e} ${v.l}</option>`).join('')}</select></label>
        ${f('reimbRef', 'Reference no.')}${f('reimbSubmittedOn', 'Submitted on', 'date')}${f('reimbPaidOn', 'Received on', 'date')}
        ${f('reimbPaidAmount', 'Amount received', 'number', 'inputmode="decimal" step="0.01"')}</div>
        <datalist id="dfroms">${froms.map(n => `<option>${esc(n)}</option>`).join('')}</datalist>
      </div>
    </div>
    <button class="btn primary block big" id="d-save">Save</button>`;

  const drawFiles = () => {
    $('#df').innerHTML = d.files.map((x, i) => `<div class="ph">${x.mime === 'application/pdf' ? '<span class="pdfthumb">📄 PDF</span>' : `<img class="thumb" data-fid="${esc(x.t || x.f)}" data-full="${esc(x.f)}" alt="">`}<button class="icon ph-x" data-i="${i}">✕</button></div>`).join('');
    $$('#df .ph-x').forEach(b => b.onclick = () => { d.files.splice(+b.dataset.i, 1); drawFiles(); });
    hydrate($('#df'));
  };
  drawFiles();
  $('#d-reimb').onchange = e => { $('#d-reimb-f').hidden = !e.target.checked; };

  const fill = x => {
    const map = { type: x.type, title: x.title, vendor: x.vendor, date: x.date, amount: x.amount, currency: x.currency, warrantyUntil: x.warranty_until, doctor: x.doctor, patient: x.patient, followUp: x.follow_up, serialNumber: x.serial_number, policyNumber: x.policy_number, notes: x.notes };
    for (const [k, v] of Object.entries(map)) {
      const el = $(`[data-k="${k}"]`, view);
      if (el && v !== null && v !== undefined && v !== '' && (!el.value || (k === 'type' && !d.homeLink && DTYPES[v]) || el.value === today())) el.value = v;
    }
    if (x.medicines?.length) $('[data-list="medicines"]').value = x.medicines.map(m => [m.name, m.dosage, m.frequency, m.duration].map(v => v || '').join(' | ')).join('\n');
    if (x.items?.length) $('[data-list="items"]').value = x.items.map(m => [m.name, m.qty, m.price].map(v => v ?? '').join(' | ')).join('\n');
    if (x.tags?.length) $('[data-k="tagsStr"]').value = x.tags.join(', ');
  };
  const read = async files => {
    if (!aiReady() || !files.length) return;
    const st = $('#df-status'); st.textContent = '✨ Reading the document…';
    try { fill(await extractDocument(files)); st.textContent = '✅ Filled in — please check the details.'; }
    catch (e) { st.textContent = 'Could not read it: ' + e.message; }
  };
  const onFiles = async e => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    const st = $('#df-status'); const save = $('#d-save'); save.disabled = true;
    const forAi = [];
    try {
      let i = 0;
      for (const file of files) {
        st.textContent = `Uploading ${++i}/${files.length}…`;
        if (file.type === 'application/pdf') {
          const fid = await uploadRaw(file, file.name);
          const rec = { f: fid, mime: 'application/pdf', name: file.name };
          d.files.push(rec); fresh.push(rec); forAi.push({ blob: file, mime: 'application/pdf' });
        } else {
          const full = await compressImage(file, 2200, 0.85); // keep text legible
          const thumb = await compressImage(file, 420, 0.75);
          const [fid, tid] = await Promise.all([state.backend.putFile(full, `doc-${today()}-${i}.jpg`), state.backend.putFile(thumb, `doc-${today()}-${i}_thumb.jpg`)]);
          const rec = { f: fid, t: tid, mime: 'image/jpeg' };
          d.files.push(rec); fresh.push(rec); forAi.push({ blob: full, mime: 'image/jpeg' });
        }
      }
      drawFiles();
      st.textContent = `${d.files.length} file(s) attached.`;
      await read(forAi);
    } catch (err) { st.textContent = 'Upload failed: ' + err.message; }
    save.disabled = false;
  };
  $('#df-cam').onchange = onFiles; $('#df-gal').onchange = onFiles;
  $('#df-reread')?.addEventListener('click', async () => {
    const st = $('#df-status'); st.textContent = 'Fetching files…';
    const files = [];
    for (const x of d.files.slice(0, 5)) files.push({ blob: await state.backend.fileBlob(x.f), mime: x.mime || 'image/jpeg' });
    await read(files);
  });

  $('#d-save').onclick = () => {
    $$('[data-k]', view).forEach(i => { const k = i.dataset.k; let v = i.value.trim(); if (i.type === 'number') v = v === '' ? null : +v; d[k] = v || (v === 0 ? 0 : null); });
    d.tags = (d.tagsStr || '').split(',').map(x => x.trim()).filter(Boolean); delete d.tagsStr;
    d.medicines = $('[data-list="medicines"]').value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(a => a[0]).map(([name, dosage, frequency, duration]) => ({ name, dosage, frequency, duration }));
    d.items = $('[data-list="items"]').value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(a => a[0]).map(([name, qty, price]) => ({ name, qty: qty ? +qty || qty : null, price: price ? +price.replace(/[^\d.]/g, '') || null : null }));
    if (!$('#d-reimb').checked) for (const k of Object.keys(d)) { if (k.startsWith('reimb')) d[k] = null; }
    else {
      d.reimbStatus ||= 'pending';
      if (d.reimbStatus === 'submitted' && !d.reimbSubmittedOn) d.reimbSubmittedOn = today();
      if (d.reimbStatus === 'paid' && !d.reimbPaidOn) d.reimbPaidOn = today();
    }
    if (!d.title) d.title = [dt(d.type).l, d.vendor].filter(Boolean).join(' — ');
    saved = true;
    const r = upsert('documents', d);
    const bi = r.buyId && !existing ? get('buys', r.buyId) : null;
    const hl = r.homeLink && !existing ? linkHomeDoc(r.homeLink, r.id) : null;
    if (bi) { toast(`Saved with ${bi.name} 🧾`); go(`#/h/${bi.houseId}/buy?show=${bi.id}`); } else if (hl) { toast(hl.msg); go(hl.back); } else { toast('Saved'); go('#/d/' + r.id); }
  };
  const leave = () => { if (!saved) deletePhotos(fresh); window.removeEventListener('hashchange', leave); };
  window.addEventListener('hashchange', leave);
}
