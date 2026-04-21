import { fmt } from './firebase.js';
import { STATE } from './state.js';
import { setPageTitle, escapeHtml } from './ui.js';
import { lowLabelClients, packsReady } from './labels.js';
import { getCategory } from './settings.js';

let dMonth = new Date().getMonth();
let dYear = new Date().getFullYear();
let dRange = 'week'; // day|week|month|year
let chartInst = null;

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function inMY(dStr) {
  if (dMonth==='ALL' && dYear==='ALL') return true;
  const d = new Date(dStr); if (isNaN(d)) return false;
  if (dMonth!=='ALL' && d.getMonth() !== dMonth) return false;
  if (dYear!=='ALL' && d.getFullYear() !== dYear) return false;
  return true;
}

export function renderDashboard() {
  setPageTitle('Dashboard');
  const c = document.getElementById('content');
  const isStaff = STATE.user?.role === 'staff';
  const sales = STATE.sales.filter(s => inMY(s.saleDate));
  const expenses = STATE.expenses.filter(e => inMY(e.date));
  const totalRev = sales.reduce((s,x)=>s+Number(x.totalRevenue||0),0);
  const grossProfit = sales.reduce((s,x)=>s+Number(x.grossProfit||0),0);
  const totalPending = sales.reduce((s,x)=>s+Number(x.amountPending||0),0);
  const totalExp = expenses.reduce((s,x)=>s+Number(x.amount||0),0);
  const netProfit = grossProfit - totalExp;
  const lows = lowLabelClients();

  const years = Array.from(new Set([...STATE.sales, ...STATE.expenses].map(x=>{ const d = new Date(x.saleDate||x.date); return isNaN(d)?null:d.getFullYear(); }).filter(Boolean)));
  if (!years.includes(new Date().getFullYear())) years.push(new Date().getFullYear());
  years.sort((a,b)=>b-a);

  // Top clients by revenue in period
  const byClient = {};
  sales.forEach(s => { byClient[s.clientName] = (byClient[s.clientName]||0) + Number(s.totalRevenue||0); });
  const topClients = Object.entries(byClient).sort((a,b)=>b[1]-a[1]).slice(0,5);

  c.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <select id="dMonth" onchange="setDMonth(this.value)">
        <option value="ALL" ${dMonth==='ALL'?'selected':''}>All months</option>
        ${MONTHS.map((m,i) => `<option value="${i}" ${dMonth===i?'selected':''}>${m}</option>`).join('')}
      </select>
      <select id="dYear" onchange="setDYear(this.value)">
        <option value="ALL" ${dYear==='ALL'?'selected':''}>All years</option>
        ${years.map(y => `<option value="${y}" ${dYear===y?'selected':''}>${y}</option>`).join('')}
      </select>
    </div>
    ${lows.length ? `<div class="banner">⚠️ Low labels alert — ${lows.length} client/category combination(s) at or below ${STATE.settings.lowLabelAlertPacks||5} packs ready</div>` : ''}
    <div class="stat-grid">
      <div class="stat"><div class="l">Revenue</div><div class="v">${fmt(totalRev)}</div></div>
      ${!isStaff?`<div class="stat"><div class="l">Gross Profit</div><div class="v green">${fmt(grossProfit)}</div></div>`:''}
      ${!isStaff?`<div class="stat"><div class="l">Net Profit</div><div class="v ${netProfit>=0?'green':'red'}">${fmt(netProfit)}</div></div>`:''}
      <div class="stat"><div class="l">Pending</div><div class="v red">${fmt(totalPending)}</div></div>
      ${!isStaff?`<div class="stat"><div class="l">Expenses</div><div class="v amber">${fmt(totalExp)}</div></div>`:''}
      <div class="stat"><div class="l">Sales</div><div class="v blue">${sales.length}</div></div>
    </div>

    <div class="section-h"><h3>Trend</h3></div>
    <div class="chips">
      ${[['day','Day'],['week','Week'],['month','Month'],['year','Year']].map(([k,t]) => `<button class="chip ${dRange===k?'active':''}" onclick="setDRange('${k}')">${t}</button>`).join('')}
    </div>
    <div class="card"><canvas id="dChart" height="200"></canvas></div>

    <div class="section-h"><h3>Top clients</h3></div>
    ${topClients.length ? topClients.map(([n,v])=>`
      <div class="cat-line"><div class="name">${escapeHtml(n)}</div><div style="font-weight:800">${fmt(v)}</div></div>
    `).join('') : '<div class="empty"><div class="ico">👥</div><div class="msg">No sales in this period</div></div>'}
  `;

  drawTrend();
}
window.setDMonth = (v) => { dMonth = v==='ALL'?'ALL':Number(v); renderDashboard(); };
window.setDYear = (v) => { dYear = v==='ALL'?'ALL':Number(v); renderDashboard(); };
window.setDRange = (k) => { dRange = k; renderDashboard(); };

function drawTrend() {
  if (chartInst) try { chartInst.destroy(); } catch(_){}
  const ctx = document.getElementById('dChart'); if (!ctx) return;
  const buckets = []; const fmtKey = (d) => d.toISOString().slice(0,10);
  const now = new Date(); now.setHours(0,0,0,0);
  let labels = [], pickKey;
  if (dRange==='day') {
    for (let i=6;i>=0;i--) { const d=new Date(now); d.setDate(now.getDate()-i); buckets.push(d); labels.push(d.toLocaleDateString('en-IN',{day:'2-digit',month:'short'})); }
    pickKey = (d) => fmtKey(d);
  } else if (dRange==='week') {
    const day = now.getDay(); const monday = new Date(now); monday.setDate(now.getDate()-((day+6)%7));
    for (let i=0;i<7;i++){ const d=new Date(monday); d.setDate(monday.getDate()+i); buckets.push(d); labels.push(['M','T','W','T','F','S','S'][i]); }
    pickKey = (d) => fmtKey(d);
  } else if (dRange==='month') {
    for (let i=5;i>=0;i--){ const d=new Date(now.getFullYear(), now.getMonth()-i, 1); buckets.push(d); labels.push(MONTHS[d.getMonth()]); }
    pickKey = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  } else {
    for (let i=4;i>=0;i--){ const d=new Date(now.getFullYear()-i, 0, 1); buckets.push(d); labels.push(String(d.getFullYear())); }
    pickKey = (d) => String(d.getFullYear());
  }
  const keyFor = (date) => {
    const d = new Date(date); if (isNaN(d)) return null;
    if (dRange==='day' || dRange==='week') return fmtKey(d);
    if (dRange==='month') return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
    return String(d.getFullYear());
  };
  const bucketKeys = buckets.map(pickKey);
  const revData = bucketKeys.map(()=>0);
  const profData = bucketKeys.map(()=>0);
  STATE.sales.forEach(s => {
    const k = keyFor(s.saleDate); const i = bucketKeys.indexOf(k);
    if (i>=0) { revData[i]+=Number(s.totalRevenue||0); profData[i]+=Number(s.grossProfit||0); }
  });
  const isStaff = STATE.user?.role==='staff';
  const datasets = [{ label:'Revenue', data:revData, borderColor:'#6c63ff', backgroundColor:'rgba(108,99,255,.15)', tension:.35, fill:true }];
  if (!isStaff) datasets.push({ label:'Profit', data:profData, borderColor:'#00c896', backgroundColor:'rgba(0,200,150,.12)', tension:.35, fill:true });
  chartInst = new Chart(ctx, {
    type:'line',
    data:{ labels, datasets },
    options:{
      plugins:{ legend:{ position:'bottom', labels:{ color:'#8888aa' } } },
      scales:{ x:{ ticks:{ color:'#8888aa' }, grid:{ display:false } }, y:{ ticks:{ color:'#8888aa' }, grid:{ color:'rgba(255,255,255,.05)' } } },
      maintainAspectRatio:false,
    }
  });
}
