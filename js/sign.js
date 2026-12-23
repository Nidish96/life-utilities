// Signing documents (for reimbursement claims): draw your signature once, then place it on any uploaded
// photo or PDF. It lands where you put it last time, so most of the time you just tap Save.
// Photos get a signed JPEG; PDFs get the signature embedded with pdf-lib (text stays sharp).
import { state, cfg, setShared, get, upsert, live, remove, emit } from './state.js';
import { $, $$, esc, openSheet, toast, today, fmtDate, fmtMoney, docSym, go } from './ui.js';
import { compressImage, uploadRaw, deletePhotos } from './media.js';

/* ---------- libraries (loaded only when needed) ---------- */
const scripts = {};
const loadScript = src => (scripts[src] ??= new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete scripts[src]; rej(new Error('Could not load a component (offline?)')); }; document.head.appendChild(s); }));
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
async function pdfjs() { await loadScript(PDFJS + 'pdf.min.js'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; return window.pdfjsLib; }
async function pdflib() { await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js'); return window.PDFLib; }
const blobBytes = async b => new Uint8Array(await b.arrayBuffer());
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not load the image')); i.src = src; });

/* ---------- your saved signature ---------- */
export const mySignature = () => cfg('signature') || null; // { f, w, h, at } synced via Drive settings
export const signName = () => cfg('signName') || '';
let sigCache = null;
async function signatureImage() {
  const s = mySignature(); if (!s) return null;
  if (sigCache?.f === s.f) return sigCache.img;
  const img = await loadImg(await state.backend.fileUrl(s.f));
  sigCache = { f: s.f, img }; return img;
}

// Big drawing pad. Smooth strokes, thicker when slow. Saved as a trimmed transparent PNG.
export function drawSignature(done) {
  let ink = cfg('signInk') || '#1a2f8a';
  const s = openSheet(`<h3>✍️ Your signature</h3>
    <p class="small muted">Sign with your finger in the box — turning the phone sideways gives you more room.</p>
    <div class="sigpad-wrap"><canvas id="sp"></canvas><div class="sig-line"></div><span class="sig-x">✕</span></div>
    <div class="row wrap"><div class="seg" id="sp-ink"><button data-ink="#1a2f8a" class="${ink === '#1a2f8a' ? 'on' : ''}">🔵 Blue</button><button data-ink="#111111" class="${ink === '#111111' ? 'on' : ''}">⚫ Black</button></div>
      <span class="grow"></span><button class="btn small" id="sp-undo">↶ Undo</button><button class="btn small" id="sp-clear">Clear</button></div>
    <label>Name to print under it <small>(optional)</small><input id="sp-name" value="${esc(signName())}" placeholder="Your full name"></label>
    <button class="btn primary block" id="sp-save">Save signature</button>`, { wide: false });
  const c = $('#sp', s.el), g = c.getContext('2d');
  const strokes = []; let cur = null;
  const fit = () => {
    const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0); redraw();
  };
  const seg = (pts, color) => {
    g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], m = i < pts.length - 1 ? { x: (b.x + pts[i + 1].x) / 2, y: (b.y + pts[i + 1].y) / 2 } : b;
      g.lineWidth = b.w; g.beginPath(); g.moveTo(i === 1 ? a.x : (a.x + b.x) / 2, i === 1 ? a.y : (a.y + b.y) / 2); g.quadraticCurveTo(b.x, b.y, m.x, m.y); g.stroke();
    }
    if (pts.length === 1) { g.fillStyle = color; g.beginPath(); g.arc(pts[0].x, pts[0].y, pts[0].w / 2, 0, 7); g.fill(); }
  };
  const redraw = () => { g.clearRect(0, 0, c.width, c.height); strokes.forEach(st => seg(st, ink)); };
  const pos = e => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp }; };
  c.addEventListener('pointerdown', e => { e.preventDefault(); c.setPointerCapture(e.pointerId); const p = pos(e); cur = [{ ...p, w: 2.6 }]; strokes.push(cur); redraw(); });
  c.addEventListener('pointermove', e => {
    if (!cur) return; e.preventDefault();
    for (const ev of e.getCoalescedEvents?.() || [e]) {
      const p = pos(ev), last = cur[cur.length - 1], d = Math.hypot(p.x - last.x, p.y - last.y);
      if (d < 1.2) continue;
      const v = d / Math.max(1, p.t - last.t); // px per ms: faster = thinner, like a real pen
      cur.push({ ...p, w: Math.max(1.4, Math.min(3.6, 3.8 - v * 1.4)) * 0.6 + last.w * 0.4 });
    }
    redraw();
  });
  const end = () => { cur = null; };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  $$('[data-ink]', s.el).forEach(b => b.onclick = () => { ink = b.dataset.ink; $$('[data-ink]', s.el).forEach(x => x.classList.toggle('on', x === b)); redraw(); });
  $('#sp-undo', s.el).onclick = () => { strokes.pop(); redraw(); };
  $('#sp-clear', s.el).onclick = () => { strokes.length = 0; redraw(); };
  requestAnimationFrame(fit); window.addEventListener('resize', fit);
  $('#sp-save', s.el).onclick = async () => {
    if (!strokes.length || strokes.flat().length < 6) return toast('Draw your signature first');
    // trim to the ink, at 3× for crisp prints
    const xs = strokes.flat().map(p => p.x), ys = strokes.flat().map(p => p.y), pad = 8, k = 3;
    const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad, w = Math.max(...xs) - x0 + pad, h = Math.max(...ys) - y0 + pad;
    const out = document.createElement('canvas'); out.width = Math.round(w * k); out.height = Math.round(h * k);
    const og = out.getContext('2d'); og.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
    const keep = g; // reuse the stroke renderer on the output canvas
    const draw = (gg, pts) => { gg.strokeStyle = ink; gg.fillStyle = ink; gg.lineCap = 'round'; gg.lineJoin = 'round'; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], m = i < pts.length - 1 ? { x: (b.x + pts[i + 1].x) / 2, y: (b.y + pts[i + 1].y) / 2 } : b; gg.lineWidth = b.w; gg.beginPath(); gg.moveTo(i === 1 ? a.x : (a.x + b.x) / 2, i === 1 ? a.y : (a.y + b.y) / 2); gg.quadraticCurveTo(b.x, b.y, m.x, m.y); gg.stroke(); } if (pts.length === 1) { gg.beginPath(); gg.arc(pts[0].x, pts[0].y, pts[0].w / 2, 0, 7); gg.fill(); } };
    strokes.forEach(st => draw(og, st)); void keep;
    const blob = await new Promise(r => out.toBlob(r, 'image/png'));
    const btn = $('#sp-save', s.el); btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const old = mySignature();
      const f = await state.backend.putFile(blob, 'signature.png');
      setShared('signature', { f, w: out.width, h: out.height, at: Date.now() });
      setShared('signName', $('#sp-name', s.el).value.trim()); setShared('signInk', ink);
      if (old?.f) state.backend.deleteFile(old.f).catch(() => {});
      sigCache = null; window.removeEventListener('resize', fit);
      s.close(); toast('Signature saved ✍️'); done?.();
    } catch (e) { btn.disabled = false; btn.textContent = 'Save signature'; toast('Could not save: ' + e.message, 4000); }
  };
}

// Settings card
export async function signatureSettingsHtml() {
  const s = mySignature();
  let preview = '';
  if (s) { try { preview = `<img class="sig-prev" src="${await state.backend.fileUrl(s.f)}" alt="Your signature">`; } catch { preview = ''; } }
  return `${preview || '<p class="small muted">No signature saved yet. Draw it once and use it to sign bills and receipts for claims.</p>'}
    ${signName() ? `<p class="small">Printed name: <b>${esc(signName())}</b></p>` : ''}
    <button class="btn" id="sig-draw">${s ? '✍️ Redraw signature' : '✍️ Draw my signature'}</button>`;
}

/* ---------- placing the signature on a document ---------- */
const POS_KEY = 'lu.signpos';
const defaultPos = { sig: { x: 0.56, y: 0.78, w: 0.32 }, date: { x: 0.56, y: 0.9, w: 0.2 }, name: { x: 0.56, y: 0.94, w: 0.26 } };
const lastPos = () => { try { return { ...defaultPos, ...JSON.parse(localStorage.getItem(POS_KEY) || '{}') }; } catch { return defaultPos; } };
// text stamps are drawn to canvas too, so any script (Hindi, Tamil…) works in PDFs
function textStamp(text, ink) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), size = 64;
  g.font = `500 ${size}px system-ui, sans-serif`; const w = Math.ceil(g.measureText(text).width) + 16;
  c.width = w; c.height = Math.round(size * 1.35);
  g.font = `500 ${size}px system-ui, sans-serif`; g.fillStyle = ink; g.textBaseline = 'middle'; g.fillText(text, 8, c.height / 2);
  return c;
}

/* ---------- making stamps readable on any background ---------- */
const dims = im => [im.naturalWidth || im.width, im.naturalHeight || im.height];
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
// recolour the ink (keeps the stroke shape and smooth edges)
function tint(src, color) {
  const [w, h] = dims(src), c = canvasOf(w, h), g = c.getContext('2d');
  g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, w, h);
  return c;
}
// ink colour + optional contrasting outline ("halo") + optional patch behind it
function styled(src, { color, halo, patch }) {
  const ink = tint(src, color), [w, h] = dims(ink);
  const r = halo ? Math.max(2, Math.round(Math.min(w, h) * 0.04)) : 0, pp = patch ? Math.round(Math.max(8, h * 0.16)) : 0, pad = r + pp;
  const c = canvasOf(w + 2 * pad, h + 2 * pad), g = c.getContext('2d');
  if (patch) {
    g.fillStyle = patch; g.globalAlpha = 0.94; g.beginPath();
    g.roundRect ? g.roundRect(0, 0, c.width, c.height, Math.min(c.height / 4, 24)) : g.rect(0, 0, c.width, c.height); g.fill(); g.globalAlpha = 1;
  }
  if (halo) { const hc = tint(src, halo); for (let a = 0; a < 16; a++) g.drawImage(hc, pad + Math.cos(a * Math.PI / 8) * r, pad + Math.sin(a * Math.PI / 8) * r); }
  g.drawImage(ink, pad, pad);
  return c;
}
// average brightness (0 dark … 1 light) of a region of the page, from a small copy of it
function lumSampler(src) {
  return loadImg(src).then(img => {
    const W = 240, H = Math.round(W * img.naturalHeight / img.naturalWidth), c = canvasOf(W, H), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, W, H);
    const px = g.getImageData(0, 0, W, H).data;
    return (x, y, w, h) => {
      const x0 = Math.max(0, Math.floor(x * W)), y0 = Math.max(0, Math.floor(y * H)), x1 = Math.min(W, Math.ceil((x + w) * W)), y1 = Math.min(H, Math.ceil((y + h) * H));
      let sum = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * W + xx) * 4; sum += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255; n++; }
      return n ? sum / n : null;
    };
  }).catch(() => null);
}
const INKS = { blue: '#1a2f8a', black: '#111111', white: '#ffffff' };

// Pages of a file, as images to show: [{ kind:'image'|'pdf', src, w, h, pageIndex }]
async function pagesOf(file) {
  if (file.mime === 'application/pdf') {
    const lib = await pdfjs();
    const pdf = await lib.getDocument({ data: await blobBytes(await state.backend.fileBlob(file.f)) }).promise;
    const out = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 20); i++) {
      const page = await pdf.getPage(i), vp1 = page.getViewport({ scale: 1 }), scale = Math.min(2.2, 1400 / vp1.width), vp = page.getViewport({ scale });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      out.push({ kind: 'pdf', src: c.toDataURL('image/jpeg', 0.85), w: vp.width, h: vp.height, pageIndex: i - 1 });
    }
    return out;
  }
  const img = await loadImg(await state.backend.fileUrl(file.f));
  return [{ kind: 'image', src: img.src, w: img.naturalWidth, h: img.naturalHeight, pageIndex: 0 }];
}

// Which attachments can be signed, and their signed copies — one per attachment, matched by the original
// file's id (so removing/adding attachments later keeps them straight). Reads the older single signedFile too.
const signable = d => (d.files || []).filter(f => f.mime === 'application/pdf' || (f.mime || 'image/jpeg').startsWith('image/'));
export function signedCopies(d) {
  const files = d.files || [];
  const list = Array.isArray(d.signedFiles) ? d.signedFiles.filter(s => files.some(f => f.f === s.src)) : [];
  if (!list.length && d.signedFile) { const src = files[d.signedFrom?.file ?? 0]?.f; if (src) return [{ ...d.signedFile, src, page: d.signedFrom?.page ?? 0 }]; }
  return list;
}
export const allSignedFiles = d => [...(Array.isArray(d.signedFiles) ? d.signedFiles : []), ...(d.signedFile ? [d.signedFile] : [])]; // for cleanup
export function signState(d) { const files = signable(d), done = signedCopies(d); return { total: files.length, signed: files.filter(f => done.some(s => s.src === f.f)).length }; }
export const isSigned = d => { const s = signState(d); return s.total > 0 && s.signed === s.total; };
// signed copy where there is one, else the original — in attachment order
export const bestFiles = d => (d.files || []).map(f => signedCopies(d).find(s => s.src === f.f) || f);

// Full-screen signer. Goes through each attachment that still needs signing (all of them with { all: true }),
// then on to the next document in queue ("Sign all").
export async function signDoc(docId, { queue = [], onDone, all = false } = {}) {
  if (!mySignature()) return drawSignature(() => signDoc(docId, { queue, onDone, all }));
  const d = get('documents', docId); if (!d) return;
  const files = signable(d);
  if (!files.length) { toast('Add a photo or PDF of the bill first'); return; }
  const doneSrcs = () => signedCopies(get('documents', docId) || d).map(s => s.src);
  let targets = files.map((f, i) => i).filter(i => all || !doneSrcs().includes(files[i].f));
  if (!targets.length) targets = files.map((f, i) => i); // everything signed already: re-sign
  let tIdx = 0, everyPage = !!cfg('signEveryPage');
  const baseInk = cfg('signInk') || '#1a2f8a';
  const sigImg = await signatureImage();
  // the shapes; colour/outline/patch are applied per page so they stay readable on dark receipts
  const srcs = { sig: sigImg, date: textStamp(fmtDate(today()), '#000'), name: signName() ? textStamp(signName(), '#000') : null };
  const stamps = { sig: { on: true, img: sigImg }, date: { on: !!cfg('signDate'), img: srcs.date }, name: { on: !!(cfg('signShowName') && signName()), img: srcs.name } };
  const pos = lastPos();
  let inkMode = cfg('signStampInk') || 'auto', outline = !!cfg('signOutline'), patch = !!cfg('signPatch'), lumAt = null;
  // pick the look for one stamp: in Auto, white ink on dark areas, a light outline on mid tones
  const lookFor = k => {
    if (inkMode !== 'auto') { const color = INKS[inkMode]; return patch ? { color, patch: color === '#ffffff' ? '#222222' : '#ffffff' } : { color, halo: outline ? (color === '#ffffff' ? 'rgba(0,0,0,.85)' : '#ffffff') : null }; }
    if (patch) return { color: baseInk, patch: '#ffffff' };
    const pg = pages[pageIdx], [w, h] = dims(srcs[k]), hFrac = pg ? pos[k].w * (h / w) * pg.w / pg.h : 0.05;
    const L = lumAt ? lumAt(pos[k].x, pos[k].y, pos[k].w, hFrac) : null;
    if (L !== null && L < 0.42) return { color: '#ffffff', halo: 'rgba(0,0,0,.85)', auto: 'white' };
    if (L !== null && L < 0.68) return { color: baseInk, halo: '#ffffff', auto: 'outlined' };
    return { color: baseInk, halo: outline ? '#ffffff' : null, auto: 'normal' };
  };
  const looks = {};
  // rebuild the stamps whose look changed; returns true if anything changed
  const restyle = () => {
    let changed = false;
    for (const k of Object.keys(stamps)) {
      if (!srcs[k]) continue;
      const lk = lookFor(k), key = JSON.stringify(lk);
      if (looks[k] !== key) { looks[k] = key; stamps[k].img = styled(srcs[k], lk); changed = true; }
    }
    const a = $('[data-ink="auto"]', wrap), sl = JSON.parse(looks.sig || '{}');
    if (a) a.textContent = inkMode === 'auto' && !patch ? `Auto${sl.auto === 'white' ? ' · white' : sl.auto === 'outlined' ? ' · outlined' : ''}` : 'Auto';
    return changed;
  };
  let fileIdx = targets[0], pages = [], pageIdx = 0;
  const wrap = document.createElement('div'); wrap.className = 'signer';
  wrap.innerHTML = `<div class="sg-top"><span class="grow"><b>${esc(d.title || 'Document')}</b><br><small id="sg-step"></small></span><button class="gal-btn" id="sg-x" aria-label="Close">✕</button></div>
    <div class="sg-pick" id="sg-pick"></div>
    <div class="sg-body"><div class="sg-page" id="sg-page"><div class="spinner"></div></div></div>
    <div class="sg-hint small">Drag the signature where it should go, or tap the spot. Drag the corner ◢ to resize.</div>
    <div class="sg-bar"><div class="sg-ink"><span class="small muted">Ink</span><div class="seg">${['auto', 'blue', 'black', 'white'].map(k => `<button data-ink="${k}" class="${inkMode === k ? 'on' : ''}">${k === 'auto' ? 'Auto' : k === 'blue' ? '🔵' : k === 'black' ? '⚫' : '⚪'}</button>`).join('')}</div>
        <button class="chip ${outline ? 'on' : ''}" data-opt="outline" title="Contrasting edge">✨ Outline</button><button class="chip ${patch ? 'on' : ''}" data-opt="patch" title="Small white label behind it">▭ White patch</button></div>
      <div class="chips"><button class="chip ${stamps.date.on ? 'on' : ''}" data-st="date">📅 Date</button>${signName() ? `<button class="chip ${stamps.name.on ? 'on' : ''}" data-st="name">🔤 Name</button>` : ''}<button class="chip" id="sg-redraw">✍️ Redraw</button></div>
      <div class="row"><button class="btn" id="sg-skip">Skip</button><button class="btn primary grow" id="sg-save">✓ Save signed copy</button></div>
      <button class="btn block ghost" id="sg-rest" hidden></button></div>`;
  document.body.appendChild(wrap); document.body.classList.add('noscroll');
  const close = () => { wrap.remove(); if (!$('.sheet-wrap')) document.body.classList.remove('noscroll'); };
  const pageEl = $('#sg-page', wrap);
  const remaining = () => targets.slice(tIdx + 1);
  const status = () => {
    const n = targets.length;
    $('#sg-step', wrap).textContent = [n > 1 ? `Attachment ${tIdx + 1} of ${n}` : files.length > 1 ? `Attachment ${fileIdx + 1} of ${files.length}` : '', queue.length ? `${queue.length} more document${queue.length === 1 ? '' : 's'} after this` : ''].filter(Boolean).join(' · ');
    $('#sg-save', wrap).textContent = remaining().length ? `✓ Save · next attachment` : queue.length ? '✓ Save · next document' : '✓ Save signed copy';
    $('#sg-skip', wrap).textContent = remaining().length || queue.length ? 'Skip' : 'Cancel';
    const r = remaining().length;
    $('#sg-rest', wrap).hidden = !r;
    $('#sg-rest', wrap).textContent = `✓ Save and sign the other ${r} attachment${r === 1 ? '' : 's'} the same way`;
  };

  const place = () => {
    const pg = pages[pageIdx]; if (!pg) return;
    restyle();
    pageEl.innerHTML = `<img class="sg-img" src="${pg.src}" alt="">` + Object.entries(stamps).filter(([, s]) => s.on && s.img).map(([k, s]) => {
      const p = pos[k], ar = (s.img.naturalHeight || s.img.height) / (s.img.naturalWidth || s.img.width);
      return `<div class="sg-stamp ${k}" data-k="${k}" style="left:${p.x * 100}%;top:${p.y * 100}%;width:${p.w * 100}%;aspect-ratio:${1 / ar}"><img src="${s.img.src || s.img.toDataURL()}" alt="" draggable="false"><span class="sg-rs" data-rs="${k}">◢</span></div>`;
    }).join('');
    // keep stamps on the page
    const clamp = k => { const s = stamps[k], ar = (s.img.naturalHeight || s.img.height) / (s.img.naturalWidth || s.img.width), hFrac = pos[k].w * ar * pg.w / pg.h; pos[k].x = Math.min(Math.max(0, pos[k].x), 1 - pos[k].w); pos[k].y = Math.min(Math.max(0, pos[k].y), 1 - hFrac); };
    Object.keys(stamps).forEach(k => stamps[k].on && stamps[k].img && clamp(k));
    $$('.sg-stamp', pageEl).forEach(el => { const k = el.dataset.k; el.style.left = pos[k].x * 100 + '%'; el.style.top = pos[k].y * 100 + '%'; });
    let drag = null;
    pageEl.onpointerdown = e => {
      const r = pageEl.getBoundingClientRect(), rs = e.target.closest('[data-rs]'), st = e.target.closest('.sg-stamp');
      if (rs) { const k = rs.dataset.rs; drag = { k, mode: 'resize', sx: e.clientX, w0: pos[k].w, r }; }
      else if (st) { const k = st.dataset.k; drag = { k, mode: 'move', sx: e.clientX, sy: e.clientY, x0: pos[k].x, y0: pos[k].y, r }; }
      else { // tap the page: move the signature there (centred)
        const [sw, sh] = dims(stamps.sig.img), ar = sh / sw;
        pos.sig.x = (e.clientX - r.left) / r.width - pos.sig.w / 2; pos.sig.y = (e.clientY - r.top) / r.height - (pos.sig.w * ar * r.width / r.height) / 2; place(); return;
      }
      pageEl.setPointerCapture(e.pointerId); e.preventDefault();
    };
    pageEl.onpointermove = e => {
      if (!drag) return; const { k, r } = drag;
      if (drag.mode === 'move') { pos[k].x = drag.x0 + (e.clientX - drag.sx) / r.width; pos[k].y = drag.y0 + (e.clientY - drag.sy) / r.height; }
      else pos[k].w = Math.min(0.9, Math.max(0.06, drag.w0 + (e.clientX - drag.sx) / r.width));
      clamp(k);
      const el = $(`.sg-stamp[data-k="${k}"]`, pageEl); el.style.left = pos[k].x * 100 + '%'; el.style.top = pos[k].y * 100 + '%'; el.style.width = pos[k].w * 100 + '%';
    };
    // after a move, re-check the background under the stamp (Auto ink)
    pageEl.onpointerup = pageEl.onpointercancel = () => { if (drag && restyle()) place(); drag = null; };
  };
  const pick = () => {
    const done = doneSrcs();
    $('#sg-pick', wrap).innerHTML = (files.length > 1 ? files.map((f, i) => `<button class="chip ${i === fileIdx ? 'on' : ''}" data-fi="${i}">${done.includes(f.f) ? '✓' : f.mime === 'application/pdf' ? '📄' : '🖼️'} ${esc((f.name || (f.mime === 'application/pdf' ? 'PDF' : 'Photo') + ` ${i + 1}`).slice(0, 18))}</button>`).join('') : '')
      + (pages.length > 1 ? `<button class="chip ${everyPage ? 'on' : ''}" id="sg-every">🗐 Every page</button>${everyPage ? '' : pages.map((p, i) => `<button class="chip ${i === pageIdx ? 'on' : ''}" data-pi="${i}">Page ${i + 1}</button>`).join('')}` : '');
    $$('[data-fi]', wrap).forEach(b => b.onclick = () => { const i = +b.dataset.fi; const t = targets.indexOf(i); if (t >= 0) tIdx = t; else { targets.splice(tIdx + 1, 0, i); tIdx++; } loadFile(i); });
    $$('[data-pi]', wrap).forEach(b => b.onclick = async () => { pageIdx = +b.dataset.pi; lumAt = await lumSampler(pages[pageIdx].src); pick(); place(); });
    $('#sg-every', wrap)?.addEventListener('click', () => { everyPage = !everyPage; setShared('signEveryPage', everyPage); pick(); });
  };
  // page to start on: where you signed this attachment before, else the last page
  const startPage = (fi, n) => { const prev = signedCopies(get('documents', docId) || d).find(s => s.src === files[fi].f); return Math.min(prev ? prev.page || 0 : n - 1, n - 1); };
  const loadFile = async i => {
    fileIdx = i; pageEl.innerHTML = '<div class="spinner"></div>'; status();
    try { pages = await pagesOf(files[i]); pageIdx = startPage(i, pages.length); lumAt = await lumSampler(pages[pageIdx].src); pick(); place(); }
    catch (e) { pageEl.innerHTML = `<p class="warn small">Could not open this file: ${esc(e.message)}</p>`; }
  };
  // store one signed attachment (replacing an earlier signed copy of the same attachment)
  const keep = (fi, rec, page, every) => {
    const x = get('documents', docId), list = signedCopies(x), src = files[fi].f;
    const old = list.find(s => s.src === src);
    x.signedFiles = [...list.filter(s => s.src !== src), { ...rec, src, page, every, at: Date.now() }]
      .sort((a, b) => (x.files || []).findIndex(f => f.f === a.src) - (x.files || []).findIndex(f => f.f === b.src));
    delete x.signedFile; delete x.signedFrom;
    upsert('documents', x);
    if (old?.f && old.f !== rec.f) [old.f, old.t].filter(Boolean).forEach(id => state.backend.deleteFile(id).catch(() => {}));
  };
  const finish = () => {
    close();
    const s = signState(get('documents', docId) || d);
    toast(queue.length ? `Signed ✍️ — next: ${get('documents', queue[0])?.title || 'document'}` : s.total > 1 ? `Signed ${s.signed} of ${s.total} attachments ✍️` : 'Signed copy saved ✍️');
    if (queue.length) signDoc(queue[0], { queue: queue.slice(1), onDone }); else onDone?.();
  };
  const next = () => { if (remaining().length) { tIdx++; loadFile(targets[tIdx]); } else finish(); };
  $$('[data-ink]', wrap).forEach(b => b.onclick = () => { inkMode = b.dataset.ink; $$('[data-ink]', wrap).forEach(x => x.classList.toggle('on', x === b)); setShared('signStampInk', inkMode); place(); });
  $$('[data-opt]', wrap).forEach(b => b.onclick = () => {
    if (b.dataset.opt === 'outline') { outline = !outline; setShared('signOutline', outline); } else { patch = !patch; setShared('signPatch', patch); }
    b.classList.toggle('on'); place();
  });
  $$('[data-st]', wrap).forEach(b => b.onclick = () => { const k = b.dataset.st; stamps[k].on = !stamps[k].on; b.classList.toggle('on', stamps[k].on); setShared(k === 'date' ? 'signDate' : 'signShowName', stamps[k].on); place(); });
  $('#sg-redraw', wrap).onclick = () => { close(); drawSignature(() => signDoc(docId, { queue, onDone, all })); };
  $('#sg-x', wrap).onclick = () => { close(); onDone?.(); };
  $('#sg-skip', wrap).onclick = () => { if (remaining().length) next(); else { close(); if (queue.length) signDoc(queue[0], { queue: queue.slice(1), onDone }); else onDone?.(); } };
  const saveOne = async (fi, pg) => {
    const rec = await flatten(files[fi], pg, stamps, pos, d, { every: everyPage && pages.length > 1, n: files.length > 1 ? fi + 1 : 0 });
    keep(fi, rec, pg.pageIndex, everyPage && pages.length > 1);
  };
  $('#sg-save', wrap).onclick = async () => {
    const btn = $('#sg-save', wrap); btn.disabled = true; btn.textContent = 'Saving…';
    try {
      await saveOne(fileIdx, pages[pageIdx]);
      localStorage.setItem(POS_KEY, JSON.stringify({ sig: pos.sig, date: pos.date, name: pos.name })); // next time it lands here
      btn.disabled = false; next();
    } catch (e) { btn.disabled = false; status(); toast('Could not save: ' + e.message, 5000); }
  };
  // sign the remaining attachments with the same placement (Auto ink still adapts to each one)
  $('#sg-rest', wrap).onclick = async () => {
    const btn = $('#sg-rest', wrap), save = $('#sg-save', wrap); btn.disabled = save.disabled = true;
    try {
      const wasLast = pageIdx === pages.length - 1;
      await saveOne(fileIdx, pages[pageIdx]);
      localStorage.setItem(POS_KEY, JSON.stringify({ sig: pos.sig, date: pos.date, name: pos.name }));
      const rest = remaining();
      for (let i = 0; i < rest.length; i++) {
        btn.textContent = `Signing ${i + 1} of ${rest.length}…`;
        fileIdx = rest[i]; pages = await pagesOf(files[fileIdx]);
        pageIdx = wasLast ? pages.length - 1 : Math.min(pageIdx, pages.length - 1);
        lumAt = await lumSampler(pages[pageIdx].src); restyle();
        await saveOne(fileIdx, pages[pageIdx]);
      }
      tIdx = targets.length - 1; finish();
    } catch (e) { btn.disabled = save.disabled = false; status(); toast('Could not save: ' + e.message, 5000); }
  };
  await loadFile(fileIdx);
}

// Burn the stamps into the document: a new JPEG for photos, a new PDF (original + signature) for PDFs.
// every: put the stamps on every page of a PDF. n: attachment number for the file name.
async function flatten(file, pg, stamps, pos, d, { every = false, n = 0 } = {}) {
  const used = Object.entries(stamps).filter(([, s]) => s.on && s.img);
  const name = `${(d.title || 'document').replace(/[^\w-]+/g, '-').slice(0, 40)}-signed${n ? `-${n}` : ''}`;
  if (file.mime === 'application/pdf') {
    const L = await pdflib();
    const doc = await L.PDFDocument.load(await blobBytes(await state.backend.fileBlob(file.f)));
    const embedded = [];
    for (const [k, s] of used) {
      const src = s.img instanceof HTMLCanvasElement ? s.img : (() => { const c = document.createElement('canvas'); c.width = s.img.naturalWidth; c.height = s.img.naturalHeight; c.getContext('2d').drawImage(s.img, 0, 0); return c; })();
      embedded.push([k, src, await doc.embedPng(await blobBytes(await new Promise(r => src.toBlob(r, 'image/png'))))]);
    }
    const targetPages = every ? doc.getPages() : [doc.getPages()[pg.pageIndex]];
    for (const page of targetPages) {
      const box = page.getCropBox ? page.getCropBox() : { x: 0, y: 0, ...page.getSize() };
      for (const [k, src, png] of embedded) {
        const w = pos[k].w * box.width, h = w * src.height / src.width;
        page.drawImage(png, { x: box.x + pos[k].x * box.width, y: box.y + box.height - pos[k].y * box.height - h, width: w, height: h });
      }
    }
    const blob = new Blob([await doc.save()], { type: 'application/pdf' });
    return { f: await uploadRaw(blob, `${name}.pdf`), mime: 'application/pdf', name: `${name}.pdf` };
  }
  const img = await loadImg(pg.src);
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  for (const [k, s] of used) { const w = pos[k].w * c.width, sw = s.img.naturalWidth || s.img.width, sh = s.img.naturalHeight || s.img.height; g.drawImage(s.img, pos[k].x * c.width, pos[k].y * c.height, w, w * sh / sw); }
  const full = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  const thumb = await compressImage(full, 420, 0.75);
  const [f, t] = await Promise.all([state.backend.putFile(full, `${name}.jpg`), state.backend.putFile(thumb, `${name}_thumb.jpg`)]);
  return { f, t, mime: 'image/jpeg', name: `${name}.jpg` };
}

/* ---------- sharing & the claim pack ---------- */
async function shareFiles(files, title) {
  if (navigator.canShare?.({ files })) { try { await navigator.share({ files, title }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  for (const f of files) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  toast('Saved'); return true;
}
// one signed document, as PDF (photos get wrapped) or the image itself
// all signed attachments: one combined PDF, or the files themselves
export async function shareSigned(d, asPdf = true) {
  const copies = signedCopies(d); if (!copies.length) return;
  const base = (d.title || 'document').replace(/[^\w-]+/g, '-').slice(0, 40) + '-signed';
  if (!asPdf) return shareFiles(await Promise.all(copies.map(async (s, i) => new File([await state.backend.fileBlob(s.f)], s.name || `${base}-${i + 1}`, { type: s.mime }))), d.title);
  if (copies.length === 1 && copies[0].mime === 'application/pdf') return shareFiles([new File([await state.backend.fileBlob(copies[0].f)], copies[0].name || `${base}.pdf`, { type: 'application/pdf' })], d.title);
  const L = await pdflib(), doc = await L.PDFDocument.create();
  for (const s of copies) await addFile(L, doc, s);
  return shareFiles([new File([await doc.save()], `${base}.pdf`, { type: 'application/pdf' })], d.title);
}
async function addFile(L, doc, f) {
  const blob = await state.backend.fileBlob(f.f); if (!blob) return;
  if (f.mime === 'application/pdf') { const src = await L.PDFDocument.load(await blobBytes(blob)); (await doc.copyPages(src, src.getPageIndices())).forEach(p => doc.addPage(p)); }
  else await addImagePage(doc, blob);
}
async function addImagePage(doc, blob) {
  const jpg = await doc.embedJpg(await blobBytes(blob));
  const A4 = [595.28, 841.89], m = 24, k = Math.min((A4[0] - 2 * m) / jpg.width, (A4[1] - 2 * m) / jpg.height);
  const page = doc.addPage(A4); page.drawImage(jpg, { x: (A4[0] - jpg.width * k) / 2, y: (A4[1] - jpg.height * k) / 2, width: jpg.width * k, height: jpg.height * k });
}
// WinAnsi-safe text for the cover page's standard font
const safe = s => String(s ?? '').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

export async function claimPack(docs, { title = 'Reimbursement claim' } = {}) {
  const L = await pdflib(), doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica), bold = await doc.embedFont(L.StandardFonts.HelveticaBold);
  // cover page: one line per receipt + total
  let page = doc.addPage([595.28, 841.89]), y = 790;
  const txt = (s, x, yy, o = {}) => page.drawText(safe(s), { x, y: yy, size: o.size || 10, font: o.bold ? bold : font, color: L.rgb(...(o.c || [0.1, 0.1, 0.1])) });
  txt(title, 48, y, { size: 20, bold: true }); y -= 22;
  txt([signName(), `Prepared ${fmtDate(today())}`, `${docs.length} receipt${docs.length === 1 ? '' : 's'}`].filter(Boolean).join('  ·  '), 48, y, { c: [0.4, 0.4, 0.4] }); y -= 30;
  const cols = [48, 118, 330, 470];
  ['Date', 'Item', 'Vendor', 'Amount'].forEach((h, i) => txt(h.toUpperCase(), cols[i], y, { size: 8, bold: true, c: [0.45, 0.45, 0.45] })); y -= 6;
  page.drawLine({ start: { x: 48, y }, end: { x: 547, y }, thickness: 0.6, color: L.rgb(0.8, 0.8, 0.8) }); y -= 16;
  const totals = {};
  docs.forEach((d, i) => {
    if (y < 80) { page = doc.addPage([595.28, 841.89]); y = 790; }
    const cur = docSym(d), amt = +d.amount || 0; if (amt) totals[cur] = (totals[cur] || 0) + amt;
    txt(fmtDate(d.date), cols[0], y); txt(`${i + 1}. ${d.title || ''}`.slice(0, 40), cols[1], y); txt((d.vendor || '').slice(0, 26), cols[2], y);
    txt(amt ? fmtMoney(amt, cur) : '', cols[3], y, { bold: true });
    { const st = signState(d); if (st.signed < st.total) txt(st.signed ? `(${st.signed}/${st.total} signed)` : '(unsigned)', cols[3] + 70, y, { size: 7, c: [0.6, 0.3, 0.2] }); }
    y -= 18;
  });
  page.drawLine({ start: { x: 48, y: y + 8 }, end: { x: 547, y: y + 8 }, thickness: 0.6, color: L.rgb(0.8, 0.8, 0.8) }); y -= 8;
  txt('Total', cols[2], y, { bold: true, size: 11 }); txt(Object.entries(totals).map(([c, v]) => fmtMoney(v, c)).join(' + '), cols[3], y, { bold: true, size: 11 }); y -= 50;
  const sig = mySignature();
  if (sig) {
    const png = await doc.embedPng(await blobBytes(await state.backend.fileBlob(sig.f)));
    const w = 140, h = w * png.height / png.width; if (y - h < 60) { page = doc.addPage([595.28, 841.89]); y = 790; }
    page.drawImage(png, { x: 48, y: y - h, width: w, height: h }); y -= h + 4;
    page.drawLine({ start: { x: 48, y }, end: { x: 248, y }, thickness: 0.6, color: L.rgb(0.3, 0.3, 0.3) });
    txt([signName(), fmtDate(today())].filter(Boolean).join('  ·  '), 48, y - 12, { size: 9, c: [0.4, 0.4, 0.4] });
  }
  // then every receipt: signed copy if there is one, else the original files
  for (const d of docs) {
    for (const f of bestFiles(d)) await addFile(L, doc, f); // each attachment: signed copy if there is one
  }
  const name = `claim-${today()}.pdf`;
  return shareFiles([new File([await doc.save()], name, { type: 'application/pdf' })], title);
}

// Sheet: choose which claims go into the pack
export function claimPackSheet(candidates, after) {
  const sel = new Set(candidates.filter(d => d.reimbStatus === 'pending').map(d => d.id));
  const s = openSheet(`<h3>📎 Claim pack</h3><p class="small muted">One PDF to submit: a cover page listing each receipt with the total and your signature, then every signed receipt.</p>
    <div class="cp-list">${candidates.map(d => `<label class="check"><input type="checkbox" data-cp="${d.id}" ${sel.has(d.id) ? 'checked' : ''}><span class="grow">${esc(d.title || 'Untitled')}<br><small class="muted">${fmtDate(d.date)}${d.amount ? ' · ' + fmtMoney(d.amount, docSym(d)) : ''} · ${(() => { const st = signState(d); return !st.total ? 'no file' : st.signed === st.total ? '✍️ signed' : st.signed ? `⚠️ ${st.signed}/${st.total} signed` : '⚠️ not signed'; })()}</small></span></label>`).join('')}</div>
    <label>Title<input id="cp-t" value="Reimbursement claim — ${new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}"></label>
    <button class="btn primary block" id="cp-go">Make PDF</button>`);
  $$('[data-cp]', s.el).forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.cp) : sel.delete(c.dataset.cp); });
  $('#cp-go', s.el).onclick = async () => {
    const docs = candidates.filter(d => sel.has(d.id)); if (!docs.length) return toast('Pick at least one');
    const b = $('#cp-go', s.el); b.disabled = true; b.textContent = 'Making PDF…';
    try {
      const ok = await claimPack(docs, { title: $('#cp-t', s.el).value.trim() || 'Reimbursement claim' });
      s.close();
      if (ok && docs.some(d => d.reimbStatus === 'pending')) {
        const m = openSheet(`<h3>Sent it?</h3><p class="small">Mark the ${docs.filter(d => d.reimbStatus === 'pending').length} claim(s) in this pack as submitted today?</p><div class="row"><button class="btn grow" id="cm-no">Not yet</button><button class="btn primary grow" id="cm-yes">📨 Mark submitted</button></div>`);
        $('#cm-no', m.el).onclick = () => m.close();
        $('#cm-yes', m.el).onclick = () => { docs.filter(d => d.reimbStatus === 'pending').forEach(d => upsert('documents', { ...get('documents', d.id), reimbStatus: 'submitted', reimbSubmittedOn: today() })); m.close(); toast('Marked as submitted'); after?.(); };
      }
    } catch (e) { b.disabled = false; b.textContent = 'Make PDF'; toast('Could not make the PDF: ' + e.message, 5000); }
  };
}
export const needsSignature = () => live('documents').filter(d => ['pending', 'submitted'].includes(d.reimbStatus) && (() => { const s = signState(d); return s.total && s.signed < s.total; })());

/* ---------- "Sign a PDF": a letter or form you just want to sign and send back ---------- */
// Pick the PDF (or photos of the pages) → it's saved in Docs as a Letter → the signer opens straight away →
// share the signed PDF. Keep it in Docs for later, or remove it from the app once it's sent.
export function quickSign() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/pdf,image/*'; inp.multiple = true; inp.hidden = true;
  document.body.appendChild(inp);
  inp.onchange = async () => {
    const files = [...inp.files]; inp.remove();
    if (!files.length) return;
    toast(files.length > 1 ? `Opening ${files.length} files…` : 'Opening…', 6000);
    try {
      const recs = [];
      for (const [i, file] of files.entries()) {
        if (file.type === 'application/pdf') recs.push({ f: await uploadRaw(file, file.name), mime: 'application/pdf', name: file.name });
        else {
          const full = await compressImage(file, 2200, 0.85), thumb = await compressImage(file, 420, 0.75);
          const [f, t] = await Promise.all([state.backend.putFile(full, `letter-${today()}-${i + 1}.jpg`), state.backend.putFile(thumb, `letter-${today()}-${i + 1}_thumb.jpg`)]);
          recs.push({ f, t, mime: 'image/jpeg', name: file.name });
        }
      }
      const title = (files[0].name || 'Letter').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Letter';
      const d = upsert('documents', { type: 'letter', title, date: today(), files: recs, items: [], medicines: [], tags: ['signed'] });
      signDoc(d.id, { all: true, onDone: () => afterQuickSign(d.id) });
    } catch (e) { toast('Could not open it: ' + e.message, 5000); }
  };
  inp.click();
}
function afterQuickSign(id) {
  const d = get('documents', id); if (!d) return;
  if (!signedCopies(d).length) { go('#/d/' + id); return; } // closed without signing: it's in Docs to sign later
  const s = openSheet(`<h3>✍️ Signed</h3><p class="small"><b>${esc(d.title)}</b> is signed. Send it back as a PDF, or keep it in Docs.</p>
    <button class="btn primary block" id="qs-share">📤 Share signed PDF</button>
    <div class="row"><button class="btn grow" id="qs-open">Open in Docs</button><button class="btn grow" id="qs-done">Done</button></div>
    <button class="btn ghost danger block" id="qs-del">Remove it from the app</button>`);
  $('#qs-share', s.el).onclick = () => shareSigned(get('documents', id), true).catch(e => toast(e.message, 4000));
  $('#qs-open', s.el).onclick = () => { s.close(); go('#/d/' + id); };
  $('#qs-done', s.el).onclick = () => { s.close(); toast('Kept in Docs → Letters'); emit('route'); };
  $('#qs-del', s.el).onclick = () => {
    const x = get('documents', id); s.close();
    deletePhotos([...(x.files || []), ...allSignedFiles(x)]); remove('documents', id); toast('Removed'); emit('route');
  };
}
