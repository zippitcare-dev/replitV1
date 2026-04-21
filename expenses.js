import { DB, objToArr, nowISO, today, fmt } from './firebase.js';
import { STATE, emit } from './state.js';
import { toast, openModal, closeModal, confirmDialog, setPageTitle, empty, escapeHtml } from './ui.js';
import { logAudit } from './audit.js';

let expPeriod = 'month'; // month | year | all

export async function loadExpenses() {
  const data = await DB.get('expenses');
  STATE.expenses = objToArr(data).filter(e=>!e.deleted);
  return STATE.expenses;
}

function filterByPeriod(items) {
  const now = new Date();
  return items.filter(e => {
    if (expPeriod==='all') return true;
    const d = new Date(e.date); if (isNaN(d)) return false;
    if (expPeriod==='month') return d.getMonth()===now.getMonth() && d.getFullYear()===now.getFullYear();
    if (expPeriod==='year') return d.getFullYear()===now.getFullYear();
    return true;
  });
}

let chartInst = null;
export function renderExpenses() {
  setPageTitle('Expenses');
  const c = document.getElementById('content');
  const list = filterByPeriod(STATE.expenses).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  const total = list.reduce((s,x)=>s+Number(x.amount||0),0);
  const byCat = {};
  list.forEach(e => { byCat[e.category||'Other'] = (byCat[e.category||'Other']||0) + Number(e.amount||0); });
  c.innerHTML = `
    <div class="chips">
      <button class="chip ${expPeriod==='month'?'active':''}" onclick="setExpPeriod('month')">This Month</button>
      <button class="chip ${expPeriod==='year'?'active':''}" onclick="setExpPeriod('year')">This Year</button>
      <button class="chip ${expPeriod==='all'?'active':''}" onclick="setExpPeriod('all')">All Time</button>
    </div>
    <div class="stat-grid">
      <div class="stat"><div class="l">Total</div><div class="v red">${fmt(total)}</div></div>
      <div class="stat"><div class="l">Entries</div><div class="v">${list.length}</div></div>
    </div>
    <div class="card"><canvas id="expChart" height="180"></canvas></div>
    <div class="section-h"><h3>Recent</h3></div>
    ${list.length ? list.map(e => `
      <div class="card">
        <div class="card-row">
          <div><div class="t">${escapeHtml(e.category||'Other')}</div><div class="s">${escapeHtml(e.date)} · ${escapeHtml(e.reason||'—')}</div></div>
          <div style="display:flex;align-items:center;gap:6px">
            <span class="pill red">${fmt(e.amount)}</span>
            <button class="pill" onclick="editExpense('${e.id}')">✎</button>
            <button class="pill red" onclick="deleteExpense('${e.id}')">×</button>
          </div>
        </div>
      </div>
    `).join('') : empty('🧾','No expenses in this period')}
  `;
  if (chartInst) try { chartInst.destroy(); } catch(_){}
  const ctx = document.getElementById('expChart');
  if (ctx && Object.keys(byCat).length) {
    chartInst = new Chart(ctx, {
      type:'doughnut',
      data:{
        labels:Object.keys(byCat),
        datasets:[{ data:Object.values(byCat),
          backgroundColor:['#6c63ff','#00c896','#ff4d6d','#ffaa00','#4da6ff','#ff7ac6','#7ee787','#f78166'],
          borderWidth:0 }]
      },
      options:{ plugins:{ legend:{ position:'bottom', labels:{ color:'#8888aa', boxWidth:10 } } } }
    });
  }
}
window.setExpPeriod = (k) => { expPeriod = k; renderExpenses(); };

export function openExpenseForm(id=null) {
  const e = id ? STATE.expenses.find(x=>x.id===id) : null;
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">${id?'Edit Expense':'New Expense'}</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <label class="lbl">Date</label><input id="eDate" type="date" value="${e?.date||today()}" />
        <label class="lbl">Amount (₹)</label><input id="eAmt" type="number" inputmode="numeric" value="${e?.amount||''}" />
        <label class="lbl">Category</label>
        <select id="eCat">${STATE.settings.expenseCategories.map(c=>`<option value="${escapeHtml(c)}" ${e?.category===c?'selected':''}>${escapeHtml(c)}</option>`).join('')}</select>
        <label class="lbl">Reason</label><textarea id="eReason" rows="2">${escapeHtml(e?.reason||'')}</textarea>
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-primary" onclick="submitExpense('${id||''}')">${id?'Save':'Add'}</button>
      </div>
    </div>
  `);
}
window.submitExpense = async (id) => {
  const date = document.getElementById('eDate').value;
  const amount = Number(document.getElementById('eAmt').value)||0;
  const category = document.getElementById('eCat').value;
  const reason = document.getElementById('eReason').value.trim();
  if (!date || !amount) return toast('Date & amount required','error');
  const existing = id ? STATE.expenses.find(x=>x.id===id) : null;
  const rec = {
    date, amount, category, reason,
    createdAt: existing?.createdAt || nowISO(),
    createdBy: existing?.createdBy || STATE.user.name,
    modifiedAt: nowISO(), modifiedBy: STATE.user.name,
  };
  if (id) await DB.set('expenses/'+id, { ...existing, ...rec });
  else await DB.push('expenses', rec);
  await logAudit(id?'UPDATE':'CREATE','expenses', id||'new', `${fmt(amount)} ${category}`);
  closeModal(); emit('data-changed'); toast('Saved','success');
};
window.editExpense = (id) => openExpenseForm(id);
window.deleteExpense = async (id) => {
  const r = await confirmDialog({ title:'Delete expense?', message:'' });
  if (!r.ok) return;
  await DB.update('expenses/'+id, { deleted:true, deletedAt:nowISO(), deletedBy:STATE.user.name });
  await logAudit('DELETE','expenses',id);
  emit('data-changed'); toast('Deleted','success');
};
