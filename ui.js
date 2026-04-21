import { STATE } from './state.js';

let toastTimer = null;
export function toast(msg, kind='') {
  if (!STATE.user) return;
  const el = document.getElementById('toast');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = msg;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

let confirmResolver = null;
let confirmNeedsNote = false;
export function confirmDialog({ title='Are you sure?', message='', okText='Confirm', danger=true, requireNote=false } = {}) {
  return new Promise((resolve) => {
    confirmResolver = resolve;
    confirmNeedsNote = requireNote;
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMsg').textContent = message;
    const ok = document.getElementById('confirmOk');
    ok.textContent = okText;
    ok.className = danger ? 'btn-danger' : 'btn-primary';
    document.getElementById('confirmNoteWrap').classList.toggle('hidden', !requireNote);
    document.getElementById('confirmNote').value = '';
    document.getElementById('confirm').classList.remove('hidden');
  });
}
window.confirmCancel = () => {
  document.getElementById('confirm').classList.add('hidden');
  if (confirmResolver) { confirmResolver({ ok:false }); confirmResolver = null; }
};
window.confirmOk = () => {
  const note = document.getElementById('confirmNote').value.trim();
  if (confirmNeedsNote && !note) { toast('Note required', 'error'); return; }
  document.getElementById('confirm').classList.add('hidden');
  if (confirmResolver) { confirmResolver({ ok:true, note }); confirmResolver = null; }
};

export function openModal(html) {
  const mount = document.getElementById('modalMount');
  mount.innerHTML = `<div class="modal-backdrop" id="curModal" onclick="if(event.target===this)closeModal()">${html}</div>`;
}
export function closeModal() {
  document.getElementById('modalMount').innerHTML = '';
}
window.closeModal = closeModal;

export function setPageTitle(t) { document.getElementById('pageTitle').textContent = t; }

export function skeleton(n=3) {
  return Array.from({length:n}, () => '<div class="skeleton"></div>').join('');
}

export function empty(icon, msg, sub='') {
  return `<div class="empty"><div class="ico">${icon}</div><div class="msg">${msg}</div>${sub?`<div class="sub">${sub}</div>`:''}</div>`;
}

export function escapeHtml(s) {
  return String(s||'').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
