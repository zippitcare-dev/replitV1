import { DB, objToArr, nowISO, fmt, colorFor, initials } from './firebase.js';
import { STATE, emit } from './state.js';
import { toast, openModal, closeModal, confirmDialog, setPageTitle, empty, escapeHtml } from './ui.js';
import { getCategory } from './settings.js';
import { logAudit } from './audit.js';

let cFilter = 'all';   // all | pending
let cSort   = 'recent'; // recent | az
let cQuery  = '';

export async function loadClients() {
  const data = await DB.get('clients');
  STATE.clients = objToArr(data);
  return STATE.clients;
}

export function clientPending(clientId) {
  return STATE.sales.filter(s => s.clientId===clientId).reduce((sum,s)=>sum+Number(s.amountPending||0),0);
}
export function clientOrders(clientId) { return STATE.sales.filter(s => s.clientId===clientId).length; }
export function clientRevenue(clientId) { return STATE.sales.filter(s=>s.clientId===clientId).reduce((sum,s)=>sum+Number(s.totalRevenue||0),0); }

export function renderClients() {
  setPageTitle('Clients');
  const c = document.getElementById('content');
  let list = STATE.clients.filter(x => x.active !== false);
  if (cFilter === 'pending') list = list.filter(x => clientPending(x.id) > 0);
  if (cQuery) list = list.filter(x => (x.name||'').toLowerCase().includes(cQuery.toLowerCase()) || (x.location||'').toLowerCase().includes(cQuery.toLowerCase()));
  if (cSort === 'az') list.sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  else list.sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||''));

  c.innerHTML = `
    <div class="chips">
      <button class="chip ${cFilter==='all'?'active':''}" onclick="setCFilter('all')">All</button>
      <button class="chip ${cFilter==='pending'?'active':''}" onclick="setCFilter('pending')">Pending</button>
    </div>
    <div class="searchbar"><input id="cSearch" placeholder="Search name or location" value="${escapeHtml(cQuery)}" /></div>
    <div class="sortbar">
      <select id="cSortSel" onchange="setCSort(this.value)">
        <option value="recent" ${cSort==='recent'?'selected':''}>Recent first</option>
        <option value="az" ${cSort==='az'?'selected':''}>A → Z</option>
      </select>
    </div>
    ${list.length ? list.map(x => {
      const pending = clientPending(x.id);
      const orders = clientOrders(x.id);
      return `<div class="card" onclick="openClientDetail('${x.id}')">
        <div class="card-row">
          <div style="display:flex;gap:10px;align-items:center;min-width:0">
            <div class="user-avatar" style="width:42px;height:42px;font-size:14px;background:${colorFor(x.name)}">${initials(x.name)}</div>
            <div style="min-width:0">
              <div class="t" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(x.name)}</div>
              <div class="s">${escapeHtml(x.location||'—')} · ${orders} orders</div>
            </div>
          </div>
          <span class="pill ${pending>0?'red':'green'}">${pending>0?fmt(pending):'Clear'}</span>
        </div>
      </div>`;
    }).join('') : empty('👥','No clients','Tap + to add a client')}
  `;
  const s = document.getElementById('cSearch');
  s.addEventListener('input', e => { cQuery = e.target.value; renderClients(); s.focus(); });
}
window.setCFilter = (k) => { cFilter = k; renderClients(); };
window.setCSort = (k) => { cSort = k; renderClients(); };

export function openClientForm(id=null) {
  const x = id ? STATE.clients.find(c=>c.id===id) : null;
  const cats = STATE.settings.packCategories;
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">${id?'Edit Client':'New Client'}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <label class="lbl">Name</label><input id="cName" value="${escapeHtml(x?.name||'')}" />
        <label class="lbl">Location</label><input id="cLoc" value="${escapeHtml(x?.location||'')}" />
        <label class="lbl">Phone</label><input id="cPh" type="tel" inputmode="tel" value="${escapeHtml(x?.phone||'')}" />
        <label class="lbl">Notes</label><textarea id="cNotes" rows="2">${escapeHtml(x?.notes||'')}</textarea>
        <div class="section-h"><h3>Selling prices (optional)</h3></div>
        ${cats.map(p => {
          const cur = x?.categories?.[p.id]?.sellingPrice || '';
          return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
            <div style="font-size:13px;font-weight:600">${escapeHtml(p.model+' '+p.size)}</div>
            <input data-cat="${p.id}" type="number" inputmode="numeric" placeholder="₹/pack" value="${cur}" style="max-width:120px" />
          </div>`;
        }).join('')}
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-primary" onclick="submitClient('${id||''}')">${id?'Save':'Add Client'}</button>
      </div>
    </div>
  `);
}
window.submitClient = async (id) => {
  const name = document.getElementById('cName').value.trim();
  if (!name) return toast('Name required','error');
  const location = document.getElementById('cLoc').value.trim();
  const phone = document.getElementById('cPh').value.trim();
  const notes = document.getElementById('cNotes').value.trim();
  const existing = id ? STATE.clients.find(c=>c.id===id) : null;
  const categories = existing?.categories || {};
  const labels = existing?.labels || {};
  document.querySelectorAll('input[data-cat]').forEach(inp => {
    const cid = inp.dataset.cat;
    const price = Number(inp.value)||0;
    if (price > 0) {
      const prev = categories[cid] || { sellingPrice:0, priceHistory:[] };
      if (prev.sellingPrice !== price) {
        prev.priceHistory = (prev.priceHistory||[]);
        prev.priceHistory.push({ price, date: nowISO(), by: STATE.user.name });
      }
      prev.sellingPrice = price;
      categories[cid] = prev;
      if (!labels[cid]) labels[cid] = { totalLabels:0, sheetsAdded:0, labelsUsed:0, labelsWasted:0 };
    }
  });
  const rec = {
    name, location, phone, notes, active:true,
    categories, labels,
    createdAt: existing?.createdAt || nowISO(),
    createdBy: existing?.createdBy || STATE.user.name,
    modifiedAt: nowISO(), modifiedBy: STATE.user.name,
  };
  if (id) await DB.set('clients/'+id, { ...existing, ...rec });
  else { const k = await DB.push('clients', rec); rec.id = k; }
  await logAudit(id?'UPDATE':'CREATE','clients', id||rec.id, name);
  closeModal(); emit('data-changed'); toast('Saved','success');
};

window.openClientDetail = (id) => {
  const x = STATE.clients.find(c=>c.id===id); if (!x) return;
  const orders = clientOrders(id); const rev = clientRevenue(id); const pending = clientPending(id);
  const cats = Object.entries(x.categories||{});
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">${escapeHtml(x.name)}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <div class="kv"><span class="k">Location</span><span class="v">${escapeHtml(x.location||'—')}</span></div>
        <div class="kv"><span class="k">Phone</span><span class="v">${escapeHtml(x.phone||'—')}</span></div>
        <div class="kv"><span class="k">Orders</span><span class="v">${orders}</span></div>
        <div class="kv"><span class="k">Revenue</span><span class="v">${fmt(rev)}</span></div>
        <div class="kv"><span class="k">Pending</span><span class="v" style="color:${pending>0?'var(--red)':'var(--green)'}">${pending>0?fmt(pending):'Clear'}</span></div>
        <div class="section-h"><h3>Selling prices</h3></div>
        ${cats.length ? cats.map(([cid,c]) => {
          const cat = getCategory(cid);
          return `<div class="cat-line">
            <div><div class="name">${cat?escapeHtml(cat.model+' '+cat.size):'(deleted)'}</div><div class="meta">history: ${(c.priceHistory||[]).length} change(s)</div></div>
            <div style="font-weight:800">${fmt(c.sellingPrice)}</div>
          </div>`;
        }).join('') : '<div class="s" style="color:var(--text2);padding:8px 0">No prices set</div>'}
        <div class="section-h"><h3>Update price</h3></div>
        <select id="upCat">${STATE.settings.packCategories.map(p=>`<option value="${p.id}">${escapeHtml(p.model+' '+p.size)}</option>`).join('')}</select>
        <div style="display:flex;gap:8px;margin-top:8px">
          <input id="upPrice" type="number" inputmode="numeric" placeholder="₹ / pack" />
          <button class="btn-primary" style="border-radius:12px;padding:0 18px" onclick="updateClientPrice('${id}')">Save</button>
        </div>
        <div class="row-actions">
          <button class="btn-secondary" onclick="closeModal();openClientForm('${id}')">Edit details</button>
          <button class="btn-danger" onclick="deleteClient('${id}')">Delete</button>
        </div>
      </div>
    </div>
  `);
};
window.updateClientPrice = async (id) => {
  const cid = document.getElementById('upCat').value;
  const price = Number(document.getElementById('upPrice').value)||0;
  if (!price) return toast('Enter a price','error');
  const x = STATE.clients.find(c=>c.id===id); if (!x) return;
  const cats = x.categories || {};
  const prev = cats[cid] || { priceHistory:[] };
  prev.priceHistory = prev.priceHistory || [];
  if (prev.sellingPrice) prev.priceHistory.push({ price: prev.sellingPrice, replacedAt:nowISO(), by:STATE.user.name });
  prev.sellingPrice = price;
  cats[cid] = prev;
  const labels = x.labels || {};
  if (!labels[cid]) labels[cid] = { totalLabels:0, sheetsAdded:0, labelsUsed:0, labelsWasted:0 };
  await DB.update('clients/'+id, { categories:cats, labels, modifiedAt:nowISO(), modifiedBy:STATE.user.name });
  await logAudit('UPDATE','clients/price', id, `${cid} → ${fmt(price)}`);
  closeModal(); emit('data-changed'); toast('Price updated','success');
};
window.deleteClient = async (id) => {
  if (clientOrders(id) > 0) return toast('Has sales — cannot delete','error');
  const r = await confirmDialog({ title:'Delete client?', message:'They will be removed from the list.' });
  if (!r.ok) return;
  await DB.update('clients/'+id, { active:false, deletedAt:nowISO(), deletedBy:STATE.user.name });
  await logAudit('DELETE','clients',id);
  closeModal(); emit('data-changed'); toast('Deleted','success');
};
