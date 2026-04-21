import { DB, objToArr, nowISO, today, fmt } from './firebase.js';
import { STATE, emit } from './state.js';
import { toast, openModal, closeModal, setPageTitle, empty, escapeHtml } from './ui.js';
import { logAudit } from './audit.js';

export async function loadPayments() {
  const data = await DB.get('payments');
  STATE.payments = objToArr(data);
  return STATE.payments;
}

export function clientPendingSales(clientId) {
  return STATE.sales
    .filter(s => s.clientId===clientId && Number(s.amountPending||0) > 0)
    .sort((a,b)=>(a.saleDate||'').localeCompare(b.saleDate||''));
}

export function renderPayments() {
  setPageTitle('Pending Payments');
  const c = document.getElementById('content');
  const owe = STATE.clients.filter(cl => cl.active!==false)
    .map(cl => ({ cl, due: clientPendingSales(cl.id).reduce((s,x)=>s+Number(x.amountPending||0),0) }))
    .filter(x => x.due > 0)
    .sort((a,b)=>b.due-a.due);
  const total = owe.reduce((s,x)=>s+x.due,0);
  c.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><div class="l">Total outstanding</div><div class="v red">${fmt(total)}</div></div>
      <div class="stat"><div class="l">Clients</div><div class="v">${owe.length}</div></div>
    </div>
    <div class="section-h"><h3>Clients with pending</h3></div>
    ${owe.length ? owe.map(({cl,due}) => `
      <div class="card" onclick="collectPayment('${cl.id}')">
        <div class="card-row">
          <div><div class="t">${escapeHtml(cl.name)}</div><div class="s">${escapeHtml(cl.location||'—')}</div></div>
          <span class="pill red">${fmt(due)}</span>
        </div>
      </div>
    `).join('') : empty('💰','Nothing pending','All clients are clear')}
  `;
}

window.collectPayment = (clientId) => {
  const cl = STATE.clients.find(c=>c.id===clientId); if (!cl) return;
  const sales = clientPendingSales(clientId);
  const total = sales.reduce((s,x)=>s+Number(x.amountPending||0),0);
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">Collect — ${escapeHtml(cl.name)}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <div class="kv"><span class="k">Outstanding</span><span class="v" style="color:var(--red)">${fmt(total)}</span></div>
        <label class="lbl">Amount received (₹)</label>
        <input id="payAmt" type="number" inputmode="numeric" max="${total}" oninput="previewPayment('${clientId}')" />
        <label class="lbl">Date</label>
        <input id="payDate" type="date" value="${today()}" />
        <label class="lbl">Notes</label>
        <input id="payNote" placeholder="optional" />
        <div class="section-h"><h3>FIFO preview</h3></div>
        <div id="payPreview"></div>
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-primary" onclick="submitPayment('${clientId}')">Save Payment</button>
      </div>
    </div>
  `);
};

window.previewPayment = (clientId) => {
  const inp = document.getElementById('payAmt');
  const sales = clientPendingSales(clientId);
  const total = sales.reduce((s,x)=>s+Number(x.amountPending||0),0);
  let amt = Number(inp.value)||0;
  if (amt > total) { amt = total; inp.value = total; }
  let left = amt;
  const lines = sales.map(s => {
    if (left<=0) return `<div class="kv"><span class="k">${escapeHtml(s.saleDate)} · ${fmt(s.amountPending)} due</span><span class="v">—</span></div>`;
    const apply = Math.min(left, Number(s.amountPending||0));
    left -= apply;
    return `<div class="kv"><span class="k">${escapeHtml(s.saleDate)} · ${fmt(s.amountPending)} due</span><span class="v" style="color:var(--green)">${fmt(apply)} applied</span></div>`;
  }).join('');
  document.getElementById('payPreview').innerHTML = lines || '<div class="s" style="color:var(--text2)">Enter amount</div>';
};

window.submitPayment = async (clientId) => {
  const amt = Number(document.getElementById('payAmt').value)||0;
  const date = document.getElementById('payDate').value || today();
  const note = document.getElementById('payNote').value.trim();
  if (amt<=0) return toast('Enter amount','error');
  const sales = clientPendingSales(clientId);
  const total = sales.reduce((s,x)=>s+Number(x.amountPending||0),0);
  if (amt > total) return toast('More than outstanding','error');
  let left = amt;
  const updates = {};
  for (const s of sales) {
    if (left<=0) break;
    const apply = Math.min(left, Number(s.amountPending||0));
    const newPaid = Number(s.amountPaid||0) + apply;
    const newPend = Math.max(0, Number(s.totalRevenue||0) - newPaid);
    const newStatus = newPend===0 ? 'paid' : (newPaid>0?'partial':'pending');
    updates['sales/'+s.id+'/amountPaid'] = newPaid;
    updates['sales/'+s.id+'/amountPending'] = newPend;
    updates['sales/'+s.id+'/paymentStatus'] = newStatus;
    updates['sales/'+s.id+'/modifiedAt'] = nowISO();
    updates['sales/'+s.id+'/modifiedBy'] = STATE.user.name;
    left -= apply;
  }
  const payId = 'PAY_' + Date.now();
  updates['payments/'+payId] = { clientId, date, amount:amt, notes:note, createdAt:nowISO(), createdBy:STATE.user.name };
  await DB.multiUpdate(updates);
  await logAudit('CREATE','payments',payId,`${fmt(amt)} from ${clientId}`);
  closeModal(); emit('data-changed'); toast('Payment recorded','success');
};
