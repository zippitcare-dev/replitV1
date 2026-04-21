import { DB, hashPin, nowISO, objToArr, initials, colorFor } from './firebase.js';
import { STATE, emit } from './state.js';
import { toast, openModal, closeModal, confirmDialog, setPageTitle, escapeHtml } from './ui.js';
import { logAudit } from './audit.js';

const SEED = {
  id: 'USR001', name: 'Owner', initials: 'OW', role: 'owner',
  pin: hashPin('1234'), color: '#6c63ff', active: true, createdAt: nowISO(),
};

export async function loadUsers() {
  const data = await DB.get('users');
  let arr = objToArr(data);
  // Detect old hash format → reseed
  const bad = arr.some(u => typeof u.pin === 'string' && u.pin.startsWith('H'));
  if (!arr.length || bad) {
    await DB.set('users', { USR001: SEED });
    arr = [{ ...SEED }];
  }
  STATE.users = arr.filter(u => u.active);
  return STATE.users;
}

let pinUserId = null;
let pinValue = '';

export function renderLogin() {
  const grid = document.getElementById('userPicker');
  grid.innerHTML = STATE.users.map(u => `
    <button class="user-card" onclick="pickUser('${u.id}')">
      <div class="user-avatar" style="background:${u.color || colorFor(u.name)}">${escapeHtml(u.initials || initials(u.name))}</div>
      <div class="user-name">${escapeHtml(u.name)}</div>
      <div class="user-role">${escapeHtml(u.role)}</div>
    </button>
  `).join('');
  document.getElementById('userPicker').classList.remove('hidden');
  document.getElementById('pinPad').classList.add('hidden');
}

window.pickUser = (id) => {
  const u = STATE.users.find(x => x.id === id);
  if (!u) return;
  pinUserId = id; pinValue = '';
  document.getElementById('pinUser').textContent = u.name;
  document.getElementById('userPicker').classList.add('hidden');
  document.getElementById('pinPad').classList.remove('hidden');
  updateDots();
};
window.backToUserPicker = () => { pinUserId=null; pinValue=''; renderLogin(); };
window.pinTap = (d) => { if (pinValue.length<4){ pinValue+=d; updateDots(); } };
window.pinBack = () => { pinValue = pinValue.slice(0,-1); updateDots(); };
window.pinSubmit = () => {
  const u = STATE.users.find(x => x.id === pinUserId);
  if (!u) return;
  if (u.pin !== hashPin(pinValue)) {
    pinValue = ''; updateDots();
    document.getElementById('pinPad').animate([{transform:'translateX(0)'},{transform:'translateX(-8px)'},{transform:'translateX(8px)'},{transform:'translateX(0)'}], {duration:260});
    return;
  }
  STATE.user = { ...u };
  document.getElementById('login').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  emit('login-success');
};

function updateDots() {
  const dots = document.querySelectorAll('#pinDots span');
  dots.forEach((d,i) => d.classList.toggle('filled', i < pinValue.length));
  document.getElementById('pinGo').disabled = pinValue.length !== 4;
}

export async function logout() {
  STATE.user = null;
  document.getElementById('app').classList.add('hidden');
  document.getElementById('login').classList.remove('hidden');
  await loadUsers();
  renderLogin();
}

/* ───── User Mgmt page (owner only) ───── */
export async function renderUsersPage() {
  setPageTitle('Users & PINs');
  const c = document.getElementById('content');
  const data = await DB.get('users');
  const all = objToArr(data);
  c.innerHTML = `
    <div class="section-h"><h3>Active users</h3></div>
    ${all.filter(u=>u.active).map(u => `
      <div class="card">
        <div class="card-row">
          <div style="display:flex;gap:10px;align-items:center">
            <div class="user-avatar" style="width:42px;height:42px;font-size:14px;background:${u.color||colorFor(u.name)}">${escapeHtml(u.initials||initials(u.name))}</div>
            <div>
              <div class="t">${escapeHtml(u.name)}</div>
              <div class="s">${escapeHtml(u.role)} · ${escapeHtml(u.id)}</div>
            </div>
          </div>
          <div style="display:flex;gap:6px">
            <button class="pill blue" onclick="editUser('${u.id}')">Edit</button>
            ${u.id!=='USR001'?`<button class="pill red" onclick="deleteUser('${u.id}')">Remove</button>`:''}
          </div>
        </div>
      </div>
    `).join('')}
  `;
}
window.openUserForm = (id=null) => {
  const u = id ? STATE.users.find(x=>x.id===id) || (window.__allUsers||[]).find(x=>x.id===id) : null;
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">${id?'Edit User':'Add User'}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <label class="lbl">Name</label><input id="uName" value="${escapeHtml(u?.name||'')}" />
        <label class="lbl">Role</label>
        <select id="uRole">
          <option value="owner" ${u?.role==='owner'?'selected':''}>Owner</option>
          <option value="partner" ${u?.role==='partner'?'selected':''}>Partner</option>
          <option value="staff" ${u?.role==='staff'||!u?'selected':''}>Staff</option>
        </select>
        <label class="lbl">4-digit PIN</label>
        <input id="uPin" type="number" inputmode="numeric" maxlength="4" placeholder="1234" />
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-primary" onclick="saveUser('${id||''}')">Save</button>
      </div>
    </div>
  `);
};
window.editUser = (id) => window.openUserForm(id);
window.saveUser = async (id) => {
  const name = document.getElementById('uName').value.trim();
  const role = document.getElementById('uRole').value;
  const pin = document.getElementById('uPin').value.trim();
  if (!name) return toast('Name required','error');
  if (pin && (pin.length!==4 || !/^\d{4}$/.test(pin))) return toast('PIN must be 4 digits','error');
  if (!id && !pin) return toast('PIN required','error');
  const existing = id ? (await DB.get('users/'+id)) || {} : {};
  const newId = id || 'USR' + String(Date.now()).slice(-6);
  const u = {
    ...existing,
    id: newId, name, role,
    initials: initials(name), color: existing.color || colorFor(name),
    active: true,
    pin: pin ? hashPin(pin) : existing.pin,
    createdAt: existing.createdAt || nowISO(),
    modifiedAt: nowISO(), modifiedBy: STATE.user?.name || 'system',
  };
  await DB.set('users/'+newId, u);
  await logAudit(id?'UPDATE':'CREATE', 'users', newId, name);
  closeModal(); toast('Saved','success');
  await loadUsers(); renderUsersPage();
};
window.deleteUser = async (id) => {
  if (id==='USR001') return toast('Cannot remove primary owner','error');
  const r = await confirmDialog({ title:'Remove user?', message:'They will lose access. This is reversible by re-adding.' });
  if (!r.ok) return;
  await DB.update('users/'+id, { active:false });
  await logAudit('DELETE','users',id,'deactivated');
  await loadUsers(); renderUsersPage(); toast('Removed','success');
};

/* User menu (top-right avatar) */
window.showUserMenu = () => {
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">${escapeHtml(STATE.user.name)}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <div class="menu-item" onclick="closeModal();toggleTheme()"><span>🎨 Toggle theme</span><span class="arr">›</span></div>
        <div class="menu-item" onclick="closeModal();window.dispatchEvent(new CustomEvent('logout'))"><span>🚪 Logout</span><span class="arr">›</span></div>
      </div>
    </div>
  `);
};
window.toggleTheme = () => {
  document.body.classList.toggle('light');
  localStorage.setItem('zippit_theme', document.body.classList.contains('light') ? 'light' : 'dark');
};
