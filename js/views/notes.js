// Notes & meeting minutes: type (or dictate) during the meeting; it autosaves. Decisions and action items
// can be pulled out of your notes from simple shorthand (offline), or tidied by AI. Open action items
// roll up across meetings, show on Home when due, and on each person's page.
import { live, get, upsert, remove } from '../state.js';
import { $, $$, esc, setTitle, openSheet, confirmDlg, toast, today, addDays, fmtDate, go, moreBtn } from '../ui.js';
import { uid } from '../storage.js';
import { aiReady, aiName, ask, parseJson, parseDate } from '../ai.js';

const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const notes = () => live('notes');
const fresh = id => get('notes', id);
const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const listJoin = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
function personFor(name) {
  const n = norm(name); if (!n) return null;
  return live('people').find(p => norm(p.name) === n || (p.aliases || []).some(a => norm(a) === n)) || live('people').find(p => norm(p.name.split(' ')[0]) === n);
}
const dueLabel = d => { if (!d) return ''; const n = Math.round((new Date(d + 'T00:00') - new Date(today() + 'T00:00')) / 864e5); return n < 0 ? `${-n}d overdue` : n === 0 ? 'due today' : n === 1 ? 'due tomorrow' : `due ${fmtDate(d)}`; };

/* ---------- shorthand → decisions & action items ---------- */
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// "by Friday", "tomorrow", "next week", "12 Dec", "2026-12-20" → YYYY-MM-DD
export function parseDue(s) {
  const t = s.toLowerCase();
  let m;
  if ((m = t.match(/\b(\d{4}-\d{2}-\d{2})\b/))) return m[1];
  if (/\b(today|eod|end of day|tonight)\b/.test(t)) return today();
  if (/\btomorrow\b/.test(t)) return addDays(today(), 1);
  if (/\b(next week)\b/.test(t)) return addDays(today(), 7);
  if (/\b(end of (the )?week|eow|this week)\b/.test(t)) return addDays(today(), (5 - new Date().getDay() + 7) % 7);
  if (/\b(end of (the )?month|eom)\b/.test(t)) { const d = new Date(); return addDays(today(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate()); }
  if ((m = t.match(/\bin (\d+) (day|week)s?\b/))) return addDays(today(), +m[1] * (m[2] === 'week' ? 7 : 1));
  const wd = DAYS.findIndex(d => new RegExp(`\\b${d.slice(0, 3)}(${d.slice(3)})?\\b`).test(t));
  if (wd >= 0) { const diff = (wd - new Date().getDay() + 7) % 7 || 7; return addDays(today(), diff); }
  const d = parseDate(s);
  if (d) { if (!d.startsWith('--')) return d; const y = new Date().getFullYear(); const c = `${y}-${d.slice(2)}`; return c < today() ? `${y + 1}-${d.slice(2)}` : c; }
  return null;
}
const ACTION_RE = /^\s*(?:[-*•]\s*)?(?:\[\s?\]|action(?: item)?s?\s*[:\-]|todo\s*[:\-]?|to ?do\s*[:\-]|ai\s*[:\-]|follow[- ]?up\s*[:\-]|task\s*[:\-])\s*(.+)$/i;
const DECISION_RE = /^\s*(?:[-*•]\s*)?(?:decision|decided|agreed|resolved|conclusion)\s*[:\-]\s*(.+)$/i;
// names: people/attendees — a plain line like "Varshu to share the shades" (known name + to/will) is an action too
export function extractFromText(body, names = []) {
  const actions = [], decisions = [];
  const known = new Set(names.flatMap(n => [norm(n), norm(n.split(' ')[0])]).filter(Boolean));
  for (const line of (body || '').split('\n')) {
    let m;
    if ((m = line.match(DECISION_RE))) { decisions.push(m[1].trim()); continue; }
    const byName = !line.match(ACTION_RE) && line.match(/^\s*(?:[-*•]\s*)?([\p{Lu}][\p{L}'-]+)\s+(?:to|will|needs to|should|must)\s+\S/u);
    if (byName && known.has(norm(byName[1]))) m = [line, line.replace(/^\s*(?:[-*•]\s*)?/, '')];
    else m = line.match(ACTION_RE);
    if (m) {
      let text = m[1].trim(), owner = '', due = null;
      const om = text.match(/@([\p{L}][\p{L}.'-]*(?:\s[\p{Lu}][\p{L}'-]*)?)/u) || text.match(/\(([\p{L}][\p{L} .'-]{1,30})\)\s*$/u);
      if (om) { owner = om[1].trim(); text = text.replace(om[0], '').trim(); }
      else { const nm = text.match(/^([\p{Lu}][\p{L}'-]+)\s+(?:to|will|should|must)\s+(.+)$/u); if (nm && !/^(we|i|they|team|someone|everyone)$/i.test(nm[1])) { owner = nm[1]; text = nm[2].replace(/^\p{Ll}/u, c => c.toUpperCase()); } } // "Varshu to share…"
      const dm = text.match(/\s*(?:[-–,]\s*)?\b(?:by|before|due|on)\s+(.+?)\s*$/i) || text.match(/\s*(?:[-–,]\s*)?\b(today|tomorrow|next week|this week|end of (?:the )?week|eod|eow)\s*$/i);
      if (dm) { const d = parseDue(dm[1]); if (d) { due = d; text = text.slice(0, dm.index).trim(); } }
      actions.push({ text: text.replace(/[\s,.;:-]+$/, ''), owner, due });
    }
  }
  return { actions, decisions };
}
// merge new decisions/actions into a note, skipping ones already there
function mergeInto(n, { actions = [], decisions = [] }) {
  let a = 0, d = 0;
  n.decisions = n.decisions || []; n.actions = n.actions || [];
  for (const t of decisions) if (t && !n.decisions.some(x => norm(x.text) === norm(t))) { n.decisions.push({ id: uid(), text: t }); d++; }
  for (const x of actions) {
    if (!x.text || n.actions.some(y => norm(y.text) === norm(x.text))) continue;
    const p = x.owner && personFor(x.owner);
    n.actions.push({ id: uid(), text: x.text, owner: p ? p.name : x.owner || '', ownerId: p?.id || null, due: x.due || null, done: false }); a++;
  }
  return { a, d };
}

/* ---------- list of notes / all action items ---------- */
let tab = 'all', q = '';
export function notesPage(view, query = {}) {
  setTitle('Notes', true);
  if (query.tab) tab = query.tab;
  const all = notes().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.updatedAt || 0) - (a.updatedAt || 0));
  const acts = all.flatMap(n => (n.actions || []).filter(a => !a.movedTo).map(a => ({ n, a })));
  const openActs = acts.filter(x => !x.a.done);
  view.innerHTML = `
    <div class="row wrap"><button class="btn primary grow" id="nt-meet">＋ Meeting minutes</button><button class="btn grow" id="nt-note">＋ Note</button></div>
    <input type="search" id="nt-q" placeholder="Search notes, people, decisions…" value="${esc(q)}">
    <div class="chips">${[['all', 'All'], ['meeting', '🗓️ Meetings'], ['note', '📝 Notes'], ['actions', `✅ Action items <small>${openActs.length}</small>`]].map(([k, l]) => `<button class="chip ${tab === k ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
    <div id="nt-list"></div>`;
  const draw = () => {
    q = $('#nt-q').value.trim().toLowerCase();
    const match = n => !q || `${n.title} ${n.body || ''} ${n.summary || ''} ${(n.attendees || []).map(a => a.name).join(' ')} ${(n.decisions || []).map(d => d.text).join(' ')} ${(n.actions || []).map(a => `${a.text} ${a.owner}`).join(' ')}`.toLowerCase().includes(q);
    if (tab === 'actions') {
      const list = acts.filter(x => match(x.n) || `${x.a.text} ${x.a.owner}`.toLowerCase().includes(q));
      const open = list.filter(x => !x.a.done).sort((a, b) => (a.a.due || '9').localeCompare(b.a.due || '9')), done = list.filter(x => x.a.done);
      $('#nt-list').innerHTML = `<div class="card">${open.map(actRow).join('') || '<p class="small muted">No open action items 🎉</p>'}</div>
        ${done.length ? `<details class="small"><summary>Done (${done.length})</summary><div class="card">${done.map(actRow).join('')}</div></details>` : ''}`;
      $$('[data-adone]', view).forEach(c => c.onchange = () => { const [nid, aid] = c.dataset.adone.split('|'); const n = fresh(nid); n.actions.find(a => a.id === aid).done = c.checked; upsert('notes', n); setTimeout(() => notesPage(view), 250); });
      return;
    }
    const list = all.filter(n => (tab === 'all' || (n.kind || 'note') === tab) && match(n));
    $('#nt-list').innerHTML = list.map(n => {
      const open = (n.actions || []).filter(a => !a.done && !a.movedTo).length;
      return `<a class="card note-card" href="#/n/${n.id}" data-menu="notes:${n.id}">${moreBtn}<span class="note-e">${n.kind === 'meeting' ? '🗓️' : '📝'}</span><span class="grow"><b>${esc(n.title || 'Untitled')}</b>${n.pinned ? ' 📌' : ''}
        <small class="muted">${fmtDate(n.date)}${n.kind === 'meeting' && n.attendees?.length ? ` · ${esc(listJoin(n.attendees.slice(0, 4).map(a => a.name.split(' ')[0])))}${n.attendees.length > 4 ? '…' : ''}` : ''}${open ? ` · ✅ ${open} open` : ''}</small>
        <small class="note-snip">${esc((n.summary || n.body || '').replace(/\s+/g, ' ').slice(0, 110))}</small></span></a>`;
    }).join('') || `<div class="empty">${all.length ? 'Nothing matches.' : 'No notes yet. Start meeting minutes while you\'re in a meeting — it saves as you type.'}</div>`;
  };
  draw();
  $('#nt-q').oninput = draw;
  $$('[data-t]', view).forEach(b => b.onclick = () => { tab = b.dataset.t; notesPage(view); });
  $('#nt-meet').onclick = () => go('#/n/' + newNote('meeting').id);
  $('#nt-note').onclick = () => go('#/n/' + newNote('note').id);
}
const actRow = ({ n, a }) => `<label class="check act ${a.done ? 'done' : ''}"><input type="checkbox" data-adone="${n.id}|${a.id}" ${a.done ? 'checked' : ''}>
  <span class="grow"><span>${esc(a.text)}</span><br><small class="muted">${a.owner ? `👤 ${esc(a.owner)} · ` : ''}<span class="${a.due && a.due <= today() && !a.done ? 'warn' : ''}">${esc(dueLabel(a.due))}</span>${a.due ? ' · ' : ''}<a href="#/n/${n.id}">${esc(n.title || 'note')}</a></small></span></label>`;

export function newNote(kind = 'meeting', from = null) {
  const open = from ? (from.actions || []).filter(a => !a.done && !a.movedTo) : [];
  const created = upsert('notes', {
    kind, title: from ? `${from.title.replace(/\s*\(follow-up\)$/i, '')} (follow-up)` : '', date: today(), time: kind === 'meeting' ? nowTime() : '', where: from?.where || '',
    attendees: from ? structuredClone(from.attendees || []) : [], agenda: '', body: '', summary: '', decisions: [],
    actions: open.map(a => ({ ...a, id: uid(), carried: true })),
    followsUp: from?.id || null,
  });
  if (open.length) { // the open items now live in the follow-up; the original keeps a pointer
    const src = get('notes', from.id);
    src.actions.forEach(a => { if (open.some(o => o.id === a.id)) a.movedTo = created.id; });
    upsert('notes', src);
  }
  return created;
}

/* ---------- the editor ---------- */
export function notePage(view, id) {
  const n = fresh(id);
  if (!n) { view.innerHTML = '<div class="empty">Note not found.</div>'; return; }
  const meeting = n.kind === 'meeting';
  setTitle(meeting ? 'Meeting minutes' : 'Note', true);
  const prev = n.followsUp && fresh(n.followsUp);
  view.innerHTML = `
    <div class="card note-ed">
      <input id="ne-title" class="note-title" value="${esc(n.title)}" placeholder="${meeting ? 'Meeting title, e.g. Site visit with builder' : 'Title'}">
      ${meeting ? `<div class="grid2"><label>Date<input type="date" id="ne-date" value="${esc(n.date || '')}"></label><label>Time<input type="time" id="ne-time" value="${esc(n.time || '')}"></label></div>
        <label>Where<input id="ne-where" value="${esc(n.where || '')}" placeholder="Office, Zoom, site…"></label>
        <div class="small muted">Attendees</div>
        <div class="chips" id="ne-att"></div>
        <form class="row" id="ne-attf"><input id="ne-attx" class="grow" list="ne-ppl" placeholder="Add attendees — names, commas OK" autocomplete="off"><button class="btn small" type="submit">Add</button></form>
        <datalist id="ne-ppl">${live('people').map(p => `<option>${esc(p.name)}</option>`).join('')}</datalist>
        ${prev ? `<p class="small muted">↪︎ Follow-up to <a href="#/n/${prev.id}">${esc(prev.title)}</a> (${fmtDate(prev.date)})</p>` : ''}
        <details ${n.agenda ? 'open' : ''}><summary class="small muted">Agenda</summary><textarea id="ne-agenda" rows="3" placeholder="1. …">${esc(n.agenda || '')}</textarea></details>` : ''}
      <div class="row note-tools"><span class="small muted grow" id="ne-saved">${n.updatedAt ? 'Saved' : ''}</span>${window.SpeechRecognition || window.webkitSpeechRecognition ? '<button class="btn small" id="ne-mic" title="Dictate">🎤 Dictate</button>' : ''}</div>
      <textarea id="ne-body" rows="${meeting ? 12 : 16}" placeholder="${meeting ? 'Type as the meeting goes. Shorthand that gets pulled out:\nAction: send the quote @Ramesh by Friday\n[ ] book the plumber\nDecision: go with the white tiles' : 'Write anything…'}">${esc(n.body || '')}</textarea>
      ${meeting ? `<div class="row wrap"><button class="btn small" id="ne-extract">⇣ Pull out actions & decisions</button>${aiReady() ? `<button class="btn small" id="ne-ai">✨ Tidy into minutes</button>` : ''}</div>` : ''}
    </div>
    ${meeting ? `<div id="ne-summary"></div>
      <h3 class="section">✔️ Decisions</h3><div class="card" id="ne-dec"></div>
      <h3 class="section">✅ Action items</h3><div class="card" id="ne-act"></div>` : ''}
    <div class="row wrap"><button class="btn" id="ne-share">📤 Share</button>${meeting ? '<button class="btn" id="ne-follow">↪︎ Follow-up meeting</button>' : ''}<button class="btn ghost" id="ne-pin">${n.pinned ? '📌 Unpin' : '📌 Pin'}</button><span class="grow"></span><button class="btn danger ghost" id="ne-del">Delete</button></div>`;

  // autosave: typing never re-renders the page
  let timer, pending = [];
  const runPending = () => { clearTimeout(timer); if (!pending.length) return; const fns = pending; pending = []; const x = fresh(id); if (!x) return; fns.forEach(f => f(x)); upsert('notes', x); };
  const patch = (fn, now = false) => {
    pending.push(fn);
    const mark = t => { const el = $('#ne-saved'); if (el) el.textContent = t; };
    if (now) { runPending(); mark(`Saved ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`); return; }
    mark('Saving…'); clearTimeout(timer);
    timer = setTimeout(() => { runPending(); mark(`Saved ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`); }, 600);
  };
  // values are captured when typed, so leaving the page (or the app) mid-sentence still saves everything
  const field = (sel, k) => $(sel)?.addEventListener('input', e => { const v = e.target.value; patch(x => { x[k] = v; }); });
  field('#ne-title', 'title'); field('#ne-date', 'date'); field('#ne-time', 'time'); field('#ne-where', 'where'); field('#ne-agenda', 'agenda'); field('#ne-body', 'body');
  const onLeave = () => {
    runPending(); window.removeEventListener('hashchange', onLeave); document.removeEventListener('visibilitychange', onHide);
    const x = fresh(id); // opened by mistake and left blank? don't keep an empty "Untitled"
    if (x && !x.title?.trim() && !x.body?.trim() && !x.agenda?.trim() && !(x.attendees || []).length && !(x.actions || []).length && !(x.decisions || []).length) remove('notes', id);
  };
  const onHide = () => { if (document.visibilityState === 'hidden') runPending(); };
  window.addEventListener('hashchange', onLeave); document.addEventListener('visibilitychange', onHide);
  const flushNow = () => { const b = $('#ne-body'), t = $('#ne-title'); if (b) patch(x => { x.body = b.value; x.title = t.value; }, true); };
  setTimeout(() => { if (!n.title && !n.body) $('#ne-title').focus(); }, 60);

  // attendees
  const drawAtt = () => {
    const x = fresh(id); if (!$('#ne-att')) return;
    $('#ne-att').innerHTML = (x.attendees || []).map((a, i) => `<span class="chip on att">${esc(a.name)}<button data-adel="${i}" aria-label="Remove">✕</button></span>`).join('') || '<span class="small muted">Nobody yet</span>';
    $$('[data-adel]').forEach(b => b.onclick = () => { patch(y => { y.attendees.splice(+b.dataset.adel, 1); }, true); drawAtt(); });
  };
  if (meeting) {
    drawAtt();
    $('#ne-attf').onsubmit = e => {
      e.preventDefault();
      const names = $('#ne-attx').value.split(/,|\n/).map(s => s.trim()).filter(Boolean);
      patch(x => { for (const nm of names) { const p = personFor(nm); const name = p?.name || nm; if (!x.attendees.some(a => norm(a.name) === norm(name))) x.attendees.push({ name, personId: p?.id || null }); } }, true);
      $('#ne-attx').value = ''; drawAtt();
    };
  }

  // decisions & actions
  const drawLists = () => {
    if (!meeting) return;
    const x = fresh(id);
    $('#ne-summary').innerHTML = x.summary ? `<div class="card summary"><b>Summary</b><p class="pre">${esc(x.summary)}</p></div>` : '';
    $('#ne-dec').innerHTML = (x.decisions || []).map(d => `<div class="li"><span class="grow">${esc(d.text)}</span><button class="icon small" data-ddel="${d.id}">✕</button></div>`).join('')
      + `<form class="row" id="ne-decf"><input id="ne-decx" class="grow" placeholder="Add a decision"><button class="btn small" type="submit">Add</button></form>`;
    const attendeeNames = (x.attendees || []).map(a => a.name);
    $('#ne-act').innerHTML = (x.actions || []).map(a => a.movedTo ? `<div class="li act moved"><span class="grow"><span>${esc(a.text)}</span><br><small class="muted">↪︎ moved to the <a href="#/n/${a.movedTo}">follow-up meeting</a></small></span></div>` : `<div class="li act ${a.done ? 'done' : ''}"><input type="checkbox" data-ad="${a.id}" ${a.done ? 'checked' : ''}>
        <span class="grow" data-aedit="${a.id}"><span>${esc(a.text)}</span>${a.carried ? ' <small class="muted">↪︎ carried over</small>' : ''}<br><small class="muted">${a.owner ? `👤 ${esc(a.owner)}` : '👤 nobody yet'}${a.due ? ` · <span class="${a.due <= today() && !a.done ? 'warn' : ''}">${esc(dueLabel(a.due))}</span>` : ''}</small></span>
        <button class="icon small" data-aedit="${a.id}">⋯</button></div>`).join('')
      + `<form class="ne-actf" id="ne-actf"><input id="ne-actx" placeholder="Add an action item"><div class="row"><input id="ne-acto" class="grow" list="ne-own" placeholder="Who"><input id="ne-actd" type="date"><button class="btn small" type="submit">Add</button></div></form>
        <datalist id="ne-own">${[...new Set([...attendeeNames, 'Me', ...live('people').map(p => p.name)])].map(nm => `<option>${esc(nm)}</option>`).join('')}</datalist>`;
    $$('[data-ddel]').forEach(b => b.onclick = () => { patch(y => { y.decisions = y.decisions.filter(d => d.id !== b.dataset.ddel); }, true); drawLists(); });
    $('#ne-decf').onsubmit = e => { e.preventDefault(); const t = $('#ne-decx').value.trim(); if (t) { patch(y => mergeInto(y, { decisions: [t] }), true); drawLists(); } };
    $('#ne-actf').onsubmit = e => { e.preventDefault(); const t = $('#ne-actx').value.trim(); if (!t) return; patch(y => mergeInto(y, { actions: [{ text: t, owner: $('#ne-acto').value.trim(), due: $('#ne-actd').value || null }] }), true); drawLists(); setTimeout(() => $('#ne-actx').focus(), 30); };
    $$('[data-ad]').forEach(c => c.onchange = () => { patch(y => { y.actions.find(a => a.id === c.dataset.ad).done = c.checked; }, true); drawLists(); });
    $$('[data-aedit]').forEach(b => b.onclick = e => { if (e.target.closest('a')) return; editAction(id, b.dataset.aedit, drawLists); });
  };
  drawLists();

  const knownNames = () => [...(fresh(id).attendees || []).map(a => a.name), ...live('people').flatMap(p => [p.name, ...(p.aliases || [])])];
  $('#ne-extract')?.addEventListener('click', () => {
    const r = extractFromText($('#ne-body').value, knownNames());
    let res; patch(y => { y.body = $('#ne-body').value; res = mergeInto(y, r); }, true); drawLists();
    toast(res.a || res.d ? `Pulled out ${res.a} action item${res.a === 1 ? '' : 's'} and ${res.d} decision${res.d === 1 ? '' : 's'}` : 'Nothing new found — start a line with “Action:”, “[ ]”, “Decision:” or a name (“Varshu to …”)', 4000);
  });
  $('#ne-ai')?.addEventListener('click', async () => {
    const b = $('#ne-ai'); b.disabled = true; b.textContent = '✨ Tidying…';
    const x = fresh(id);
    try {
      const txt = await ask({ tier: 'smart', maxTokens: 2500,
        system: 'You turn rough meeting notes into clear minutes. Return ONLY JSON: {"summary":"3-6 sentence summary of what was discussed","decisions":["…"],"actions":[{"text":"what needs doing, starting with a verb","owner":"person name or empty","due":"YYYY-MM-DD or empty"}]}. Only include decisions and actions actually in the notes. Resolve relative dates like "Friday" against today\'s date.',
        content: `Today: ${today()}\nMeeting: ${x.title}\nAttendees: ${(x.attendees || []).map(a => a.name).join(', ') || 'not listed'}\nAgenda: ${x.agenda || '—'}\n\nNotes:\n${$('#ne-body').value}` });
      const j = parseJson(txt);
      if (!j) throw new Error('No answer came back');
      let res; patch(y => { y.body = $('#ne-body').value; if (j.summary) y.summary = j.summary; res = mergeInto(y, { decisions: j.decisions || [], actions: (j.actions || []).map(a => ({ ...a, due: /^\d{4}-\d{2}-\d{2}$/.test(a.due || '') ? a.due : null })) }); }, true);
      drawLists(); toast(`Summary added · ${res.a} action item${res.a === 1 ? '' : 's'}, ${res.d} decision${res.d === 1 ? '' : 's'}`);
    } catch (e) {
      const r = extractFromText($('#ne-body').value, knownNames()); let res; patch(y => { res = mergeInto(y, r); }, true); drawLists();
      toast(`${aiName()} couldn't do it (${e.message.slice(0, 60)}) — pulled out ${res.a} action item(s) from your shorthand instead`, 5000);
    }
    b.disabled = false; b.textContent = '✨ Tidy into minutes';
  });

  // dictation into the notes box
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR && $('#ne-mic')) {
    let rec = null; const mic = $('#ne-mic');
    mic.onclick = () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = navigator.language || 'en-IN'; rec.interimResults = false; rec.continuous = true;
      rec.onresult = e => {
        const ta = $('#ne-body'); if (!ta) return;
        for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) { const t = e.results[i][0].transcript.trim(); ta.value += (ta.value && !/\n$/.test(ta.value) ? ' ' : '') + t; }
        const v = ta.value; patch(x => { x.body = v; });
      };
      rec.onend = () => { rec = null; mic.classList.remove('rec'); mic.textContent = '🎤 Dictate'; };
      rec.start(); mic.classList.add('rec'); mic.textContent = '⏹ Stop';
    };
  }

  $('#ne-share').onclick = () => { flushNow(); shareNote(fresh(id)); };
  $('#ne-follow')?.addEventListener('click', () => { flushNow(); const f = newNote('meeting', fresh(id)); toast(`Follow-up created${f.actions.length ? ` with ${f.actions.length} open action item${f.actions.length === 1 ? '' : 's'}` : ''}`); go('#/n/' + f.id); });
  $('#ne-pin').onclick = () => { patch(x => { x.pinned = !x.pinned; }, true); $('#ne-pin').textContent = fresh(id).pinned ? '📌 Unpin' : '📌 Pin'; };
  $('#ne-del').onclick = async () => { if (!(await confirmDlg('Delete this note?'))) return; clearTimeout(timer); pending = []; remove('notes', id); go('#/notes'); };
}

function editAction(noteId, actId, done) {
  const n = fresh(noteId), a = n.actions.find(x => x.id === actId);
  const s = openSheet(`<h3>Action item</h3><label>What<input id="ea-t" value="${esc(a.text)}"></label>
    <div class="grid2"><label>Who<input id="ea-o" value="${esc(a.owner || '')}" list="ea-ppl"></label><label>Due<input type="date" id="ea-d" value="${esc(a.due || '')}"></label></div>
    <datalist id="ea-ppl">${[...new Set(['Me', ...(n.attendees || []).map(x => x.name), ...live('people').map(p => p.name)])].map(x => `<option>${esc(x)}</option>`).join('')}</datalist>
    <div class="row"><button class="btn danger ghost" id="ea-del">Remove</button><span class="grow"></span><button class="btn primary" id="ea-ok">Save</button></div>`);
  $('#ea-ok', s.el).onclick = () => {
    const x = fresh(noteId), y = x.actions.find(z => z.id === actId), owner = $('#ea-o', s.el).value.trim(), p = owner && personFor(owner);
    Object.assign(y, { text: $('#ea-t', s.el).value.trim() || y.text, owner: p ? p.name : owner, ownerId: p?.id || null, due: $('#ea-d', s.el).value || null });
    upsert('notes', x); s.close(); done();
  };
  $('#ea-del', s.el).onclick = () => { const x = fresh(noteId); x.actions = x.actions.filter(z => z.id !== actId); upsert('notes', x); s.close(); done(); };
}

function shareNote(n) {
  const L = [];
  if (n.kind === 'meeting') {
    L.push(`📝 ${n.title || 'Meeting'}`, [fmtDate(n.date), n.time, n.where].filter(Boolean).join(' · '));
    if (n.attendees?.length) L.push(`Attendees: ${n.attendees.map(a => a.name).join(', ')}`);
    if (n.agenda) L.push('', 'Agenda', n.agenda);
    if (n.summary) L.push('', 'Summary', n.summary);
    if (n.decisions?.length) L.push('', 'Decisions', ...n.decisions.map(d => `• ${d.text}`));
    if (n.actions?.length) L.push('', 'Action items', ...n.actions.map(a => `${a.done ? '☑' : '☐'} ${a.text}${a.owner ? ` — ${a.owner}` : ''}${a.due ? ` (by ${fmtDate(a.due)})` : ''}`));
    if (n.body && !n.summary) L.push('', 'Notes', n.body);
  } else L.push(n.title || 'Note', '', n.body || '');
  const text = L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (navigator.share) navigator.share({ title: n.title || 'Notes', text }).catch(() => {});
  else navigator.clipboard.writeText(text).then(() => toast('Copied — paste it anywhere'), () => toast('Could not copy'));
}

/* ---------- Home, Heads up, people ---------- */
export function notesHomeSection() {
  const recent = notes().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 3);
  return `<div class="row lists-h"><h3 class="section grow">Notes</h3><a class="small" href="#/notes">All notes ›</a></div>
    <div class="row wrap"><button class="btn grow" id="nh-meet">🗓️ Meeting minutes</button><button class="btn grow" id="nh-note">📝 Note</button></div>
    ${recent.map(n => `<a class="card row note-mini" href="#/n/${n.id}" data-menu="notes:${n.id}">${n.kind === 'meeting' ? '🗓️' : '📝'} <span class="grow"><b>${esc(n.title || 'Untitled')}</b><br><small class="muted">${fmtDate(n.date)}${(n.actions || []).filter(a => !a.done && !a.movedTo).length ? ` · ✅ ${(n.actions || []).filter(a => !a.done && !a.movedTo).length} open` : ''}</small></span><span class="muted">›</span></a>`).join('')}`;
}
export function bindNotesHome(root) {
  $('#nh-meet', root)?.addEventListener('click', () => go('#/n/' + newNote('meeting').id));
  $('#nh-note', root)?.addEventListener('click', () => go('#/n/' + newNote('note').id));
}
export function notesAlerts() {
  const due = notes().flatMap(n => (n.actions || []).filter(a => !a.done && !a.movedTo && a.due && a.due <= addDays(today(), 1)).map(a => ({ n, a })));
  return due.sort((x, y) => x.a.due.localeCompare(y.a.due)).slice(0, 4);
}
export const actionsFor = pid => notes().flatMap(n => (n.actions || []).filter(a => !a.done && !a.movedTo && a.ownerId === pid).map(a => ({ n, a })));
