import { DB, nowISO, objToArr } from './firebase.js';
import { STATE } from './state.js';
import { setPageTitle, skeleton, empty, escapeHtml } from './ui.js';

export async function logAudit(action, section, recordId, detail='') {
  if (!STATE.user) return;
  try {
    await DB.push('audit', {
      action, section, recordId,
      detail: String(detail).slice(0, 300),
      user: STATE.user.name,
      userId: STATE.user.id,
      timestamp: nowISO(),
    });
  } catch (e) { console.warn('audit fail', e); }
}

export async function renderAudit() {
  setPageTitle('Audit Log');
  const c = document.getElementById('content');
  c.innerHTML = skeleton(5);
  const data = await DB.get('audit');
  const list = objToArr(data).sort((a,b) => (b.timestamp||'').localeCompare(a.timestamp||'')).slice(0,200);
  if (!list.length) { c.innerHTML = empty('📜', 'No audit entries yet'); return; }
  c.innerHTML = list.map(a => {
    const t = new Date(a.timestamp);
    const time = isNaN(t) ? '' : t.toLocaleString('en-IN', { dateStyle:'short', timeStyle:'short' });
    return `<div class="audit-row">
      <div class="top"><span>${escapeHtml(a.action)} · ${escapeHtml(a.section)}</span><span style="color:var(--text2);font-weight:500">${time}</span></div>
      <div class="det">by ${escapeHtml(a.user||'?')} ${a.detail?'· '+escapeHtml(a.detail):''}</div>
    </div>`;
  }).join('');
}
