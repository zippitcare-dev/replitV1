import { fmt } from './firebase.js';
import { STATE } from './state.js';
import { setPageTitle, escapeHtml } from './ui.js';
import { getCategory } from './settings.js';

let pPeriod = 'month'; // week|month|year|all
let pGroup  = 'client'; // client|category
let chartInst = null;

function inPeriod(dateStr) {
  if (pPeriod==='all') return true;
  const d = new Date(dateStr); if (isNaN(d)) return false;
  const now = new Date();
  if (pPeriod==='week') {
    const day = now.getDay(); const monday = new Date(now); monday.setDate(now.getDate()-((day+6)%7)); monday.setHours(0,0,0,0);
    const sunday = new Date(monday); sunday.setDate(monday.getDate()+7);
    return d >= monday && d < sunday;
  }
  if (pPeriod==='month') return d.getMonth()===now.getMonth() && d.getFullYear()===now.getFullYear();
  if (pPeriod==='year') return d.getFullYear()===now.getFullYear();
  return true;
}

export function renderProfit() {
  setPageTitle('Profit Report');
  const c = document.getElementById('content');
  const sales = STATE.sales.filter(s => inPeriod(s.saleDate));
  const expenses = STATE.expenses.filter(e => inPeriod(e.date));
  const totalRev = sales.reduce((s,x)=>s+Number(x.totalRevenue||0),0);
  const grossProfit = sales.reduce((s,x)=>s+Number(x.grossProfit||0),0);
  const totalExp = expenses.reduce((s,x)=>s+Number(x.amount||0),0);
  const netProfit = grossProfit - totalExp;

  const groups = {};
  if (pGroup==='client') {
    sales.forEach(s => { groups[s.clientName] = (groups[s.clientName]||0) + Number(s.grossProfit||0); });
  } else {
    sales.forEach(s => Object.values(s.items||{}).forEach(it => {
      groups[it.categoryName] = (groups[it.categoryName]||0) + Number(it.lineProfit||0);
    }));
  }
  const sorted = Object.entries(groups).sort((a,b)=>b[1]-a[1]);

  c.innerHTML = `
    <div class="chips">
      ${[['week','Week'],['month','Month'],['year','Year'],['all','All Time']].map(([k,t]) => `<button class="chip ${pPeriod===k?'active':''}" onclick="setPPeriod('${k}')">${t}</button>`).join('')}
    </div>
    <div class="chips">
      <button class="chip ${pGroup==='client'?'active':''}" onclick="setPGroup('client')">By Client</button>
      <button class="chip ${pGroup==='category'?'active':''}" onclick="setPGroup('category')">By Category</button>
    </div>
    <div class="stat-grid">
      <div class="stat"><div class="l">Revenue</div><div class="v">${fmt(totalRev)}</div></div>
      <div class="stat"><div class="l">Gross Profit</div><div class="v green">${fmt(grossProfit)}</div></div>
      <div class="stat"><div class="l">Expenses</div><div class="v red">${fmt(totalExp)}</div></div>
      <div class="stat"><div class="l">Net Profit</div><div class="v ${netProfit>=0?'green':'red'}">${fmt(netProfit)}</div></div>
    </div>
    <div class="card"><canvas id="profChart" height="180"></canvas></div>
    <div class="section-h"><h3>Breakdown</h3></div>
    ${sorted.length ? sorted.map(([k,v]) => `
      <div class="cat-line"><div class="name">${escapeHtml(k)}</div><div style="font-weight:800;color:${v>=0?'var(--green)':'var(--red)'}">${fmt(v)}</div></div>
    `).join('') : '<div class="empty"><div class="ico">📊</div><div class="msg">No data for this period</div></div>'}
  `;

  if (chartInst) try { chartInst.destroy(); } catch(_){}
  const ctx = document.getElementById('profChart');
  if (ctx && sorted.length) {
    chartInst = new Chart(ctx, {
      type:'bar',
      data:{ labels:sorted.slice(0,8).map(x=>x[0]),
        datasets:[{ label:'Profit', data:sorted.slice(0,8).map(x=>x[1]), backgroundColor:'#6c63ff', borderRadius:8 }] },
      options:{ plugins:{ legend:{ display:false } }, scales:{ x:{ ticks:{ color:'#8888aa' }, grid:{ display:false } }, y:{ ticks:{ color:'#8888aa' }, grid:{ color:'rgba(255,255,255,.05)' } } } }
    });
  }
}
window.setPPeriod = (k) => { pPeriod = k; renderProfit(); };
window.setPGroup  = (k) => { pGroup = k; renderProfit(); };
