import { DB, objToArr, nowISO, today, fmt, fmtN } from './firebase.js';
import { STATE, emit } from './state.js';
import { toast, openModal, closeModal, confirmDialog, setPageTitle, skeleton, empty, escapeHtml } from './ui.js';
import { getCategory } from './settings.js';
import { logAudit } from './audit.js';

let stockFilter = 'active'; // active | sold | all

export async function loadBatches() {
  const data = await DB.get('batches');
  STATE.batches = objToArr(data).filter(b => !b.deleted);
  return STATE.batches;
}

export function batchTotalRemaining(b) {
  return Object.values(b.items||{}).reduce((s, it) => s + Number(it.qtyRemaining||0), 0);
}
export function batchIsSoldOut(b) {
  if (b.markedSoldOut) return true;
  return batchTotalRemaining(b) <= 0;
}
export function activeBatches() {
  return STATE.batches.filter(b => !batchIsSoldOut(b));
}

export function renderStock() {
  setPageTitle('Stock');
  const c = document.getElementById('content');
  let list = STATE.batches.slice().sort((a,b) => (b.purchaseDate||'').localeCompare(a.purchaseDate||''));
  if (stockFilter==='active') list = list.filter(b=>!batchIsSoldOut(b));
  else if (stockFilter==='sold') list = list.filter(b=>batchIsSoldOut(b));

  // Per-category remaining summary
  const catSum = {};
  STATE.batches.forEach(b => {
    if (batchIsSoldOut(b)) return;
    Object.values(b.items||{}).forEach(it => {
      catSum[it.categoryId] = (catSum[it.categoryId]||0) + Number(it.qtyRemaining||0);
    });
  });

  c.innerHTML = `
    <div class="chips">
      ${['active','sold','all'].map(k => `<button class="chip ${stockFilter===k?'active':''}" onclick="setStockFilter('${k}')">${k==='active'?'Active':k==='sold'?'Sold Out':'All'}</button>`).join('')}
    </div>

    <div class="section-h"><h3>Remaining by category</h3></div>
    <div class="stat-grid three">
      ${STATE.settings.packCategories.map(p => {
        const v = catSum[p.id]||0;
        return `<div class="stat"><div class="l">${escapeHtml(p.model+' '+p.size)}</div><div class="v ${v<20?'red':''}">${v}</div></div>`;
      }).join('')}
    </div>

    <div class="section-h"><h3>Batches</h3></div>
    ${list.length ? list.map(b => {
      const rem = batchTotalRemaining(b);
      const tot = Object.values(b.items||{}).reduce((s,it)=>s+Number(it.qtyBought||0),0);
      const so = batchIsSoldOut(b);
      return `<div class="card" onclick="openBatchDetail('${b.id}')">
        <div class="card-row">
          <div>
            <div class="t">Batch #${escapeHtml(b.batchNo||b.id.slice(-5))}</div>
            <div class="s">${escapeHtml(b.purchaseDate||'')} · ${tot} packs</div>
          </div>
          <span class="pill ${so?'red':'green'}">${so?'Sold out':rem+' left'}</span>
        </div>
      </div>`;
    }).join('') : empty('📦','No batches', 'Tap + to add a new batch')}
  `;
}
window.setStockFilter = (k) => { stockFilter = k; renderStock(); };

export function openBatchForm(id=null) {
  const b = id ? STATE.batches.find(x=>x.id===id) : null;
  const cats = STATE.settings.packCategories;
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">${id?'Edit Batch':'New Batch'}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <label class="lbl">Batch No.</label>
        <input id="bNo" value="${escapeHtml(b?.batchNo||('B'+(STATE.batches.length+1).toString().padStart(3,'0')))}" />
        <label class="lbl">Purchase date</label>
        <input id="bDate" type="date" value="${b?.purchaseDate||today()}" />
        <label class="lbl">Total delivery charge (₹)</label>
        <input id="bDel" type="number" inputmode="numeric" value="${b?.deliveryCharge||0}" />
        <div class="section-h"><h3>Categories in this batch</h3></div>
        ${cats.map(c => {
          const it = b?.items?.[c.id];
          return `<div class="batch-cat">
            <div style="display:flex;justify-content:space-between;align-items:center"><b>${escapeHtml(c.model+' '+c.size)}</b><span class="meta" style="color:var(--text2);font-size:12px">${c.bottlesPerPack} btl/pack</span></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">
              <div><label class="lbl">Qty (packs)</label><input data-cat="${c.id}" data-f="qty" type="number" inputmode="numeric" value="${it?.qtyBought||''}" placeholder="0" /></div>
              <div><label class="lbl">Cost / pack (₹)</label><input data-cat="${c.id}" data-f="cost" type="number" inputmode="numeric" value="${it?.buyingCostPerPack||''}" placeholder="0" /></div>
            </div>
          </div>`;
        }).join('')}
        <label class="lbl">Notes</label>
        <textarea id="bNotes" rows="2" placeholder="optional">${escapeHtml(b?.notes||'')}</textarea>
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-primary" onclick="submitBatch('${id||''}')">${id?'Save':'Add Batch'}</button>
      </div>
    </div>
  `);
}

window.submitBatch = async (id) => {
  const batchNo = document.getElementById('bNo').value.trim();
  const purchaseDate = document.getElementById('bDate').value;
  const deliveryCharge = Number(document.getElementById('bDel').value)||0;
  const notes = document.getElementById('bNotes').value.trim();
  const items = {};
  let totalPacks = 0;
  document.querySelectorAll('input[data-cat]').forEach(inp => {
    const cid = inp.dataset.cat, f = inp.dataset.f;
    items[cid] = items[cid] || { categoryId:cid, qtyBought:0, buyingCostPerPack:0 };
    items[cid][f==='qty'?'qtyBought':'buyingCostPerPack'] = Number(inp.value)||0;
  });
  Object.keys(items).forEach(cid => {
    if (!items[cid].qtyBought) delete items[cid];
    else totalPacks += items[cid].qtyBought;
  });
  if (!batchNo || !purchaseDate || !totalPacks) return toast('Add at least one category & qty','error');
  const deliveryShare = totalPacks ? deliveryCharge / totalPacks : 0;
  const existing = id ? STATE.batches.find(x=>x.id===id) : null;
  Object.values(items).forEach(it => {
    const prev = existing?.items?.[it.categoryId] || {};
    it.qtySold = prev.qtySold || 0;
    it.qtyWasted = prev.qtyWasted || 0;
    it.qtyRemaining = it.qtyBought - it.qtySold - it.qtyWasted;
    it.deliveryShare = deliveryShare;
    it.totalCostPerPack = it.buyingCostPerPack + deliveryShare;
  });
  const rec = {
    batchNo, purchaseDate, deliveryCharge, totalPacks, notes, items,
    deleted:false,
    createdAt: existing?.createdAt || nowISO(),
    createdBy: existing?.createdBy || STATE.user.name,
    modifiedAt: nowISO(), modifiedBy: STATE.user.name,
    markedSoldOut: existing?.markedSoldOut || false,
  };
  if (id) await DB.set('batches/'+id, { ...existing, ...rec });
  else { const k = await DB.push('batches', rec); rec.id = k; }
  await logAudit(id?'UPDATE':'CREATE','batches', id||rec.id, `Batch ${batchNo} (${totalPacks} packs)`);
  closeModal(); toast('Saved','success');
  emit('data-changed');
};

window.openBatchDetail = (id) => {
  const b = STATE.batches.find(x=>x.id===id); if (!b) return;
  const items = Object.values(b.items||{});
  const hasSales = STATE.sales.some(s => s.batchId === id);
  const so = batchIsSoldOut(b);
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">Batch #${escapeHtml(b.batchNo)}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <div class="kv"><span class="k">Date</span><span class="v">${escapeHtml(b.purchaseDate)}</span></div>
        <div class="kv"><span class="k">Total packs</span><span class="v">${b.totalPacks}</span></div>
        <div class="kv"><span class="k">Delivery</span><span class="v">${fmt(b.deliveryCharge)} (${fmt((b.totalPacks?b.deliveryCharge/b.totalPacks:0))} / pack)</span></div>
        <div class="section-h"><h3>Pack types</h3></div>
        ${items.map(it => {
          const c = getCategory(it.categoryId);
          return `<div class="batch-cat">
            <div style="display:flex;justify-content:space-between;align-items:center"><b>${c?escapeHtml(c.model+' '+c.size):'(deleted)'}</b><span style="color:var(--text2);font-size:12px">${fmt(it.totalCostPerPack)}/pack</span></div>
            <div class="row"><span>Bought</span><b>${it.qtyBought}</b></div>
            <div class="row"><span>Sold</span><b>${it.qtySold||0}</b></div>
            <div class="row"><span>Wasted</span><b>${it.qtyWasted||0}</b></div>
            <div class="row"><span>Remaining</span><b style="color:${(it.qtyRemaining||0)<5?'var(--red)':'var(--green)'}">${it.qtyRemaining||0}</b></div>
          </div>`;
        }).join('')}
        ${b.notes?`<div class="kv"><span class="k">Notes</span><span class="v">${escapeHtml(b.notes)}</span></div>`:''}
        <div class="row-actions">
          <button class="btn-secondary" onclick="closeModal();openBatchForm('${b.id}')">Edit</button>
          <button class="btn-secondary" onclick="markBatchWastage('${b.id}')">Wastage</button>
        </div>
        <div class="row-actions">
          <button class="btn-secondary" onclick="toggleSoldOut('${b.id}')">${so?'Mark Active':'Mark Sold Out'}</button>
          ${!hasSales ? `<button class="btn-danger" onclick="deleteBatch('${b.id}')">Delete</button>` : ''}
        </div>
      </div>
    </div>
  `);
};

window.toggleSoldOut = async (id) => {
  const b = STATE.batches.find(x=>x.id===id); if (!b) return;
  await DB.update('batches/'+id, { markedSoldOut: !b.markedSoldOut, modifiedAt:nowISO(), modifiedBy:STATE.user.name });
  await logAudit('UPDATE','batches',id, b.markedSoldOut?'reactivated':'sold-out');
  closeModal(); emit('data-changed'); toast('Updated','success');
};
window.deleteBatch = async (id) => {
  const r = await confirmDialog({ title:'Delete batch?', message:'This cannot be undone.', requireNote:true });
  if (!r.ok) return;
  await DB.update('batches/'+id, { deleted:true, deletedNote:r.note, deletedAt:nowISO(), deletedBy:STATE.user.name });
  await logAudit('DELETE','batches',id, r.note);
  closeModal(); emit('data-changed'); toast('Deleted','success');
};

window.markBatchWastage = (id) => {
  const b = STATE.batches.find(x=>x.id===id); if (!b) return;
  const items = Object.values(b.items||{}).filter(it=>(it.qtyRemaining||0)>0);
  if (!items.length) return toast('Nothing remaining','error');
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">Mark Wastage</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <label class="lbl">Category</label>
        <select id="wCat">${items.map(it => { const c=getCategory(it.categoryId); return `<option value="${it.categoryId}">${c?escapeHtml(c.model+' '+c.size):'?'} (${it.qtyRemaining} left)</option>`; }).join('')}</select>
        <label class="lbl">Qty (packs)</label>
        <input id="wQty" type="number" inputmode="numeric" placeholder="0" />
        <label class="lbl">Reason</label>
        <textarea id="wNote" rows="2" placeholder="why?"></textarea>
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-danger" onclick="submitBatchWastage('${id}')">Confirm wastage</button>
      </div>
    </div>
  `);
};
window.submitBatchWastage = async (batchId) => {
  const catId = document.getElementById('wCat').value;
  const qty = Number(document.getElementById('wQty').value)||0;
  const note = document.getElementById('wNote').value.trim();
  if (!qty || !note) return toast('Qty & reason required','error');
  const b = STATE.batches.find(x=>x.id===batchId); const it = b.items[catId];
  if (qty > (it.qtyRemaining||0)) return toast('More than remaining','error');
  const r = await confirmDialog({ title:'Confirm wastage?', message:`${qty} packs from this batch will be marked wasted.` });
  if (!r.ok) return;
  it.qtyWasted = (it.qtyWasted||0) + qty;
  it.qtyRemaining = (it.qtyBought||0) - (it.qtySold||0) - it.qtyWasted;
  await DB.update('batches/'+batchId+'/items/'+catId, it);
  await DB.push('wastage', { type:'pack', batchId, categoryId:catId, qty, note, cost:qty*(it.totalCostPerPack||0), createdAt:nowISO(), createdBy:STATE.user.name });
  await logAudit('CREATE','wastage', batchId, `${qty} packs (${note})`);
  closeModal(); emit('data-changed'); toast('Wastage logged','success');
};
