import { DB, objToArr, nowISO, today, fmt } from './firebase.js';
import { STATE, emit } from './state.js';
import { toast, openModal, closeModal, confirmDialog, setPageTitle, empty, escapeHtml } from './ui.js';
import { activeBatches } from './batches.js';
import { getCategory, labelCostPerPack } from './settings.js';
import { logAudit } from './audit.js';

let salesFilter = 'all'; // all|paid|partial|pending

export async function loadSales() {
  const data = await DB.get('sales');
  STATE.sales = objToArr(data).filter(s => !s.deleted);
  return STATE.sales;
}

export function renderSales() {
  setPageTitle('Sales');
  const c = document.getElementById('content');
  let list = STATE.sales.slice().sort((a,b)=>(b.saleDate||'').localeCompare(a.saleDate||''));
  if (salesFilter!=='all') list = list.filter(s => s.paymentStatus===salesFilter);

  const totalRev = list.reduce((s,x)=>s+Number(x.totalRevenue||0),0);
  const totalPend = list.reduce((s,x)=>s+Number(x.amountPending||0),0);

  c.innerHTML = `
    <div class="chips">
      ${['all','paid','partial','pending'].map(k => `<button class="chip ${salesFilter===k?'active':''}" onclick="setSalesFilter('${k}')">${k[0].toUpperCase()+k.slice(1)}</button>`).join('')}
    </div>
    <div class="stat-grid">
      <div class="stat"><div class="l">Revenue</div><div class="v green">${fmt(totalRev)}</div></div>
      <div class="stat"><div class="l">Pending</div><div class="v red">${fmt(totalPend)}</div></div>
    </div>
    <div class="section-h"><h3>${list.length} sale(s)</h3></div>
    ${list.length ? list.map(s => `
      <div class="card" onclick="openSaleDetail('${s.id}')">
        <div class="card-row">
          <div>
            <div class="t">${escapeHtml(s.clientName)}</div>
            <div class="s">${escapeHtml(s.saleDate)} · ${s.totalPacks} packs · ${fmt(s.totalRevenue)}</div>
          </div>
          <span class="pill ${s.paymentStatus==='paid'?'green':s.paymentStatus==='partial'?'amber':'red'}">${s.paymentStatus}</span>
        </div>
      </div>
    `).join('') : empty('🧾','No sales','Tap + to record a sale')}
  `;
}
window.setSalesFilter = (k) => { salesFilter = k; renderSales(); };

export function openSaleForm(id=null) {
  const s = id ? STATE.sales.find(x=>x.id===id) : null;
  const batches = activeBatches();
  if (!batches.length) return toast('No active batches available','error');
  const clients = STATE.clients.filter(c=>c.active!==false);
  if (!clients.length) return toast('Add a client first','error');
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">${id?'Edit Sale':'New Sale'}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <label class="lbl">Client</label>
        <select id="sCli" onchange="renderSaleLines()">${clients.map(c=>`<option value="${c.id}" ${s?.clientId===c.id?'selected':''}>${escapeHtml(c.name)}</option>`).join('')}</select>
        <label class="lbl">Batch</label>
        <select id="sBat" onchange="renderSaleLines()">${batches.map(b=>`<option value="${b.id}" ${s?.batchId===b.id?'selected':''}>Batch #${escapeHtml(b.batchNo)} (${escapeHtml(b.purchaseDate||'')})</option>`).join('')}</select>
        <label class="lbl">Sale date</label>
        <input id="sDate" type="date" value="${s?.saleDate||today()}" />
        <div id="sLines" class="section-h" style="display:block"><h3>Items</h3></div>
        <div id="saleLines"></div>
        <label class="lbl">Amount paid now (₹)</label>
        <input id="sPaid" type="number" inputmode="numeric" value="${s?.amountPaid||0}" />
        <div class="kv"><span class="k">Total revenue</span><span class="v" id="sRev">₹0</span></div>
        <div class="kv"><span class="k">Pending</span><span class="v" id="sPend">₹0</span></div>
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-primary" onclick="submitSale('${id||''}')">${id?'Save':'Record Sale'}</button>
      </div>
    </div>
  `);
  if (s) window.__editSale = s; else window.__editSale = null;
  window.renderSaleLines();
  document.getElementById('sPaid').addEventListener('input', updateSaleTotals);
}

window.renderSaleLines = () => {
  const cliId = document.getElementById('sCli').value;
  const batId = document.getElementById('sBat').value;
  const cli = STATE.clients.find(c=>c.id===cliId);
  const bat = STATE.batches.find(b=>b.id===batId);
  const s = window.__editSale;
  const cats = bat ? Object.values(bat.items||{}) : [];
  const html = cats.map(it => {
    const cat = getCategory(it.categoryId); if (!cat) return '';
    const cliPrice = cli?.categories?.[it.categoryId]?.sellingPrice || '';
    const editQty = s?.items?.[it.categoryId]?.qty || '';
    const editPrice = s?.items?.[it.categoryId]?.sellingPrice || cliPrice;
    return `<div class="batch-cat">
      <div style="display:flex;justify-content:space-between;align-items:center"><b>${escapeHtml(cat.model+' '+cat.size)}</b><span style="color:var(--text2);font-size:12px">${it.qtyRemaining||0} left · cost ${fmt(it.totalCostPerPack)}</span></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">
        <div><label class="lbl">Qty</label><input data-cat="${it.categoryId}" data-f="qty" type="number" inputmode="numeric" max="${it.qtyRemaining||0}" value="${editQty}" placeholder="0" oninput="updateSaleTotals()" /></div>
        <div><label class="lbl">Price ₹/pack</label><input data-cat="${it.categoryId}" data-f="price" type="number" inputmode="numeric" value="${editPrice}" oninput="updateSaleTotals()" /></div>
      </div>
    </div>`;
  }).join('');
  document.getElementById('saleLines').innerHTML = html || '<div class="s" style="color:var(--text2);padding:8px 0">Batch has no remaining items</div>';
  updateSaleTotals();
};
window.updateSaleTotals = () => {
  let rev = 0;
  document.querySelectorAll('#saleLines input[data-cat]').forEach(()=>{}); // noop
  const groups = {};
  document.querySelectorAll('#saleLines input[data-cat]').forEach(inp => {
    const cid = inp.dataset.cat; groups[cid] = groups[cid]||{};
    groups[cid][inp.dataset.f] = Number(inp.value)||0;
  });
  Object.values(groups).forEach(g => { rev += (g.qty||0)*(g.price||0); });
  const paid = Number(document.getElementById('sPaid').value)||0;
  const pend = Math.max(0, rev - paid);
  document.getElementById('sRev').textContent = fmt(rev);
  document.getElementById('sPend').textContent = fmt(pend);
};

window.submitSale = async (id) => {
  const cliId = document.getElementById('sCli').value;
  const batId = document.getElementById('sBat').value;
  const saleDate = document.getElementById('sDate').value;
  const paidIn = Number(document.getElementById('sPaid').value)||0;
  const cli = STATE.clients.find(c=>c.id===cliId);
  const bat = STATE.batches.find(b=>b.id===batId);
  if (!cli || !bat || !saleDate) return toast('Missing data','error');
  const groups = {};
  document.querySelectorAll('#saleLines input[data-cat]').forEach(inp => {
    const cid = inp.dataset.cat; groups[cid] = groups[cid]||{ categoryId:cid };
    groups[cid][inp.dataset.f] = Number(inp.value)||0;
  });
  const items = {}; let totalPacks=0,totalRev=0,totalCost=0;
  const updates = {};
  const existing = id ? STATE.sales.find(x=>x.id===id) : null;
  for (const cid of Object.keys(groups)) {
    const g = groups[cid];
    const qty = Number(g.qty)||0; const price = Number(g.price)||0;
    if (!qty) continue;
    const batItem = bat.items[cid]; if (!batItem) return toast('Batch missing category','error');
    const prevQty = existing?.items?.[cid]?.qty || 0;
    const delta = qty - prevQty;
    const availForThis = (batItem.qtyRemaining||0) + prevQty;
    if (qty > availForThis) return toast('Qty exceeds remaining','error');
    const cat = getCategory(cid);
    const labelCost = labelCostPerPack(cid);
    const totalCostPerPack = (batItem.totalCostPerPack||0) + labelCost;
    items[cid] = {
      categoryId: cid, categoryName: cat?`${cat.model} ${cat.size}`:'?',
      qty, sellingPrice: price,
      batchCostPerPack: batItem.totalCostPerPack||0,
      labelCostPerPack: labelCost,
      totalCostPerPack,
      lineRevenue: qty*price,
      lineCost: qty*totalCostPerPack,
      lineProfit: qty*price - qty*totalCostPerPack,
    };
    totalPacks += qty; totalRev += items[cid].lineRevenue; totalCost += items[cid].lineCost;
    // Adjust batch counts
    const newSold = (batItem.qtySold||0) + delta;
    const newRem = (batItem.qtyBought||0) - newSold - (batItem.qtyWasted||0);
    updates['batches/'+batId+'/items/'+cid+'/qtySold'] = newSold;
    updates['batches/'+batId+'/items/'+cid+'/qtyRemaining'] = newRem;
    // Adjust client labels
    if (cat) {
      const lab = cli.labels?.[cid] || { totalLabels:0, sheetsAdded:0, labelsUsed:0, labelsWasted:0 };
      const prevLabels = prevQty * cat.bottlesPerPack;
      const newLabels = qty * cat.bottlesPerPack;
      const labelDelta = newLabels - prevLabels;
      const newUsed = (lab.labelsUsed||0) + labelDelta;
      updates['clients/'+cliId+'/labels/'+cid+'/labelsUsed'] = Math.max(0, newUsed);
      // ensure structure exists
      if (!cli.labels?.[cid]) {
        updates['clients/'+cliId+'/labels/'+cid+'/totalLabels'] = lab.totalLabels;
        updates['clients/'+cliId+'/labels/'+cid+'/sheetsAdded'] = lab.sheetsAdded;
        updates['clients/'+cliId+'/labels/'+cid+'/labelsWasted'] = lab.labelsWasted;
      }
    }
  }
  if (!totalPacks) return toast('Add at least one item','error');
  const grossProfit = totalRev - totalCost;
  const amountPending = Math.max(0, totalRev - paidIn);
  const paymentStatus = amountPending===0 ? 'paid' : (paidIn>0 ? 'partial' : 'pending');
  const saleId = id || ('SALE_' + Date.now());
  const rec = {
    clientId:cliId, clientName:cli.name, batchId:batId, batchNo:bat.batchNo, saleDate,
    totalPacks, totalRevenue:totalRev, totalCost, grossProfit,
    paymentStatus, amountPaid: Math.min(paidIn,totalRev), amountPending,
    items,
    createdAt: existing?.createdAt || nowISO(), createdBy: existing?.createdBy || STATE.user.name,
    modifiedAt: nowISO(), modifiedBy: STATE.user.name,
  };
  updates['sales/'+saleId] = id ? { ...existing, ...rec } : rec;
  await DB.multiUpdate(updates);
  await logAudit(id?'UPDATE':'CREATE','sales',saleId,`${cli.name} ${fmt(totalRev)}`);
  closeModal(); emit('data-changed'); toast('Sale recorded','success');
};

window.openSaleDetail = (id) => {
  const s = STATE.sales.find(x=>x.id===id); if (!s) return;
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">Sale · ${escapeHtml(s.clientName)}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <div class="kv"><span class="k">Date</span><span class="v">${escapeHtml(s.saleDate)}</span></div>
        <div class="kv"><span class="k">Batch</span><span class="v">#${escapeHtml(s.batchNo)}</span></div>
        <div class="kv"><span class="k">Packs</span><span class="v">${s.totalPacks}</span></div>
        <div class="kv"><span class="k">Revenue</span><span class="v">${fmt(s.totalRevenue)}</span></div>
        <div class="kv"><span class="k">Cost</span><span class="v">${fmt(s.totalCost)}</span></div>
        <div class="kv"><span class="k">Profit</span><span class="v" style="color:var(--green)">${fmt(s.grossProfit)}</span></div>
        <div class="kv"><span class="k">Paid</span><span class="v">${fmt(s.amountPaid)}</span></div>
        <div class="kv"><span class="k">Pending</span><span class="v" style="color:${s.amountPending>0?'var(--red)':'var(--green)'}">${fmt(s.amountPending)}</span></div>
        <div class="section-h"><h3>Items</h3></div>
        ${Object.values(s.items||{}).map(it => `
          <div class="batch-cat">
            <div style="display:flex;justify-content:space-between"><b>${escapeHtml(it.categoryName)}</b><span>${it.qty} × ${fmt(it.sellingPrice)}</span></div>
            <div class="row"><span>Profit</span><b style="color:var(--green)">${fmt(it.lineProfit)}</b></div>
          </div>
        `).join('')}
        <div class="row-actions">
          <button class="btn-secondary" onclick="closeModal();openSaleForm('${s.id}')">Edit</button>
          <button class="btn-danger" onclick="deleteSale('${s.id}')">Delete</button>
        </div>
      </div>
    </div>
  `);
};
window.deleteSale = async (id) => {
  const r = await confirmDialog({ title:'Delete sale?', message:'Stock and labels will be restored.', requireNote:true });
  if (!r.ok) return;
  const s = STATE.sales.find(x=>x.id===id); if (!s) return;
  const updates = {};
  Object.values(s.items||{}).forEach(it => {
    const bat = STATE.batches.find(b=>b.id===s.batchId); if (!bat) return;
    const bi = bat.items[it.categoryId]; if (!bi) return;
    const newSold = Math.max(0, (bi.qtySold||0) - it.qty);
    updates['batches/'+s.batchId+'/items/'+it.categoryId+'/qtySold'] = newSold;
    updates['batches/'+s.batchId+'/items/'+it.categoryId+'/qtyRemaining'] = (bi.qtyBought||0) - newSold - (bi.qtyWasted||0);
    const cli = STATE.clients.find(c=>c.id===s.clientId);
    const cat = getCategory(it.categoryId);
    if (cli && cat) {
      const lab = cli.labels?.[it.categoryId] || {};
      const newUsed = Math.max(0, (lab.labelsUsed||0) - it.qty * cat.bottlesPerPack);
      updates['clients/'+s.clientId+'/labels/'+it.categoryId+'/labelsUsed'] = newUsed;
    }
  });
  updates['sales/'+id+'/deleted'] = true;
  updates['sales/'+id+'/deletedAt'] = nowISO();
  updates['sales/'+id+'/deletedBy'] = STATE.user.name;
  updates['sales/'+id+'/deletedNote'] = r.note;
  await DB.multiUpdate(updates);
  await logAudit('DELETE','sales',id, r.note);
  closeModal(); emit('data-changed'); toast('Deleted','success');
};
