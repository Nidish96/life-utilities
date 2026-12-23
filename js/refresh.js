// "Clear cache & reload": get the newest version of the app and a fresh copy of your data.
// Keeps your settings, Drive sign-in, API keys, signature and lock. Unsaved changes are saved first;
// if they can't be (offline), the phone's copy is kept so nothing is lost.
import { flush, isDirty } from './state.js';

export async function clearCacheAndReload(onStep = () => {}) {
  onStep('Saving changes…');
  try { await flush(); } catch { /* handled below */ }
  const keepData = isDirty(); // still unsaved: keep the phone's copy
  onStep('Clearing cache…');
  try { if (!keepData) localStorage.removeItem('lu.cache'); } catch { /* ignore */ }
  try { if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k); } catch { /* ignore */ }
  try { for (const r of (await navigator.serviceWorker?.getRegistrations?.()) || []) await r.unregister(); } catch { /* ignore */ }
  // Re-download the app's own files past the browser cache, so the reload picks up the new versions
  // (a plain reload can keep using cached scripts for a while on GitHub Pages).
  onStep('Downloading the latest version…');
  const here = location.origin + location.pathname;
  const urls = new Set([here, ...performance.getEntriesByType('resource').map(e => e.name)
    .filter(u => u.startsWith(location.origin) && /\.(js|css|html|webmanifest|png|svg)(\?|$)/.test(u))]);
  await Promise.allSettled([...urls].map(u => fetch(u, { cache: 'reload' })));
  onStep(keepData ? 'Reloading… (unsaved changes are kept on this device)' : 'Reloading…');
  location.replace(`${location.pathname}?r=${Date.now()}${location.hash}`);
  return keepData;
}
