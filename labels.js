import { DB, nowISO, fmt } from './firebase.js';
import { STATE, emit } from './state.js';
import { toast, openModal, closeModal, confirmDialog, setPageTitle, empty, escapeHtml } from './ui.js';
import { getCategory, getLabelSheet } from './settings.js';
import { logAudit } from './audit.js';

let lSort = 'low'; // az | low | high

export function packsReady(client, catId) {
  const cat = getCategory(catId); if (!cat) return 0;
  const lab = client.labels?.[catId] || { totalLabels:0, labelsUsed:0, labelsWasted:0 };
  const remaining = Math.max(0, (lab.totalLabels||0) - (lab.labelsUsed||0) - (lab.labelsWasted||0));
  return Math.floor(remaining / Math.max(1, cat.bottlesPerPack));
}
export function lowLabelClients() {
  const limit = STATE.settings.lowLabelAlertPacks ?? 5;
  const list = [];
  STATE.clients.filter(c=>c.active!==false).forEach(c => {
    Object.entries(c.categories||{}).forEach(([cid]) => {
      const ready = packsReady(c, cid);
      if (ready <= limit) list.push({ client:c, catId:cid, ready });
    });
  });
  return list;
}

export function renderLabels() {
  setPageTitle('Labels');
  const c = document.getElementById('content');
  const clients = STATE.clients.filter(x=>x.active!==false && x.categories && Object.keys(x.categories).length);
  const enriched = clients.map(cl => {
    const cats = Object.keys(cl.categories||{});
    const minReady = cats.reduce((m,cid) => Math.min(m, packsReady(cl, cid)), Infinity);
    return { cl, minReady: isFinite(minReady)?minReady:0, cats };
  });
  if (lSort==='az') enriched.sort((a,b)=>a.cl.name.localeCompare(b.cl.name));
  else if (lSort==='low') enriched.sort((a,b)=>a.minReady-b.minReady);
  else enriched.sort((a,b)=>b.minReady-a.minReady);
  const limit = STATE.settings.lowLabelAlertPacks ?? 5;
  c.innerHTML = `
    <div class="chips">
      <button class="chip ${lSort==='az'?'active':''}" onclick="setLSort('az')">A → Z</button>
      <button class="chip ${lSort==='low'?'active':''}" onclick="setLSort('low')">Low → High</button>
      <button class="chip ${lSort==='high'?'active':''}" onclick="setLSort('high')">High → Low</button>
    </div>
    ${enriched.length ? enriched.map(({cl,cats}) => {
      const lines = cats.map(cid => {
        const cat = getCategory(cid); if (!cat) return '';
        const ready = packsReady(cl, cid);
        const warn = ready <= limit;
        return `<span style="color:${warn?'var(--red)':'var(--text2)'}">${escapeHtml(cat.model+' '+cat.size)}: ${ready} packs${warn?' ⚠️':''}</span>`;
      }).filter(Boolean).join(' · ');
      return `<div class="card" onclick="openLabelDetail('${cl.id}')">
        <div class="t">${escapeHtml(cl.name)}</div>
        <div class="s" style="margin-top:4px">${lines}</div>
      </div>`;
    }).join('') : empty('🏷️','No clients with categories yet')}
  `;
}
window.setLSort = (k) => { lSort = k; renderLabels(); };

window.openLabelDetail = (clientId) => {
  const cl = STATE.clients.find(c=>c.id===clientId); if (!cl) return;
  const cats = Object.keys(cl.categories||{});
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">${escapeHtml(cl.name)} — Labels</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        ${cats.map(cid => {
          const cat = getCategory(cid); if (!cat) return '';
          const lab = cl.labels?.[cid] || { totalLabels:0, sheetsAdded:0, labelsUsed:0, labelsWasted:0 };
          const used = lab.labelsUsed||0, wasted = lab.labelsWasted||0, total = lab.totalLabels||0;
          const remain = Math.max(0, total - used - wasted);
          const ready = packsReady(cl, cid);
          const pct = total ? (used+wasted)/total*100 : 0;
          const sheet = getLabelSheet(cid);
          return `<div class="card">
            <div class="card-row"><div class="t">${escapeHtml(cat.model+' '+cat.size)}</div><span class="pill ${ready<=(STATE.settings.lowLabelAlertPacks||5)?'red':'green'}">${ready} packs ready</span></div>
            <div class="kv"><span class="k">Total labels</span><span class="v">${total}</span></div>
            <div class="kv"><span class="k">Used</span><span class="v">${used}</span></div>
            <div class="kv"><span class="k">Wasted</span><span class="v">${wasted}</span></div>
            <div class="kv"><span class="k">Remaining</span><span class="v">${remain}</span></div>
            <div class="kv"><span class="k">Sheets added</span><span class="v">${lab.sheetsAdded||0}${sheet?` × ${sheet.labelsPerSheet}/sheet`:''}</span></div>
            <div class="progress ${pct>80?'danger':pct>60?'warn':''}"><div style="width:${pct}%"></div></div>
            <div class="row-actions">
              <button class="btn-secondary" onclick="addSheets('${clientId}','${cid}')">+ Add sheets</button>
              <button class="btn-danger" onclick="labelWastage('${clientId}','${cid}')">Wastage</button>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>
  `);
};

window.addSheets = (clientId, catId) => {
  const sheet = getLabelSheet(catId);
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">Add label sheets</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <div class="kv"><span class="k">Labels per sheet</span><span class="v">${sheet?.labelsPerSheet||'—'}</span></div>
        <label class="lbl">Number of sheets</label>
        <input id="ashCount" type="number" inputmode="numeric" placeholder="0" />
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-primary" onclick="submitAddSheets('${clientId}','${catId}')">Add</button>
      </div>
    </div>
  `);
};
window.submitAddSheets = async (clientId, catId) => {
  const n = Number(document.getElementById('ashCount').value)||0;
  if (n<=0) return toast('Enter sheet count','error');
  const sheet = getLabelSheet(catId); if (!sheet) return toast('No sheet config','error');
  const cl = STATE.clients.find(c=>c.id===clientId);
  const lab = cl.labels?.[catId] || { totalLabels:0, sheetsAdded:0, labelsUsed:0, labelsWasted:0 };
  lab.sheetsAdded = (lab.sheetsAdded||0) + n;
  lab.totalLabels = (lab.totalLabels||0) + n*Number(sheet.labelsPerSheet||0);
  await DB.update('clients/'+clientId+'/labels/'+catId, lab);
  await logAudit('UPDATE','clients/labels',clientId, `+${n} sheets ${catId}`);
  closeModal(); emit('data-changed'); toast('Sheets added','success');
};
window.labelWastage = (clientId, catId) => {
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">Label wastage</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <label class="lbl">Number of labels wasted</label>
        <input id="lwQty" type="number" inputmode="numeric" placeholder="0" />
        <label class="lbl">Reason</label>
        <textarea id="lwNote" rows="2" placeholder="why?"></textarea>
      </div>
      <div class="modal-actions">
        <button class="btn-ghost" onclick="closeModal()">Cancel</button>
        <button class="btn-danger" onclick="submitLabelWastage('${clientId}','${catId}')">Confirm</button>
      </div>
    </div>
  `);
};
window.submitLabelWastage = async (clientId, catId) => {
  const qty = Number(document.getElementById('lwQty').value)||0;
  const note = document.getElementById('lwNote').value.trim();
  if (!qty || !note) return toast('Qty & reason required','error');
  const r = await confirmDialog({ title:'Confirm wastage?', message:`${qty} labels marked wasted.` });
  if (!r.ok) return;
  const cl = STATE.clients.find(c=>c.id===clientId);
  const lab = cl.labels?.[catId] || { totalLabels:0, sheetsAdded:0, labelsUsed:0, labelsWasted:0 };
  const remain = (lab.totalLabels||0) - (lab.labelsUsed||0) - (lab.labelsWasted||0);
  if (qty > remain) return toast('More than remaining','error');
  lab.labelsWasted = (lab.labelsWasted||0) + qty;
  const sheet = getLabelSheet(catId);
  const cost = sheet ? (sheet.pricePerSheet/Math.max(1,sheet.labelsPerSheet))*qty : 0;
  await DB.update('clients/'+clientId+'/labels/'+catId, lab);
  await DB.push('wastage', { type:'label', clientId, categoryId:catId, qty, note, cost, createdAt:nowISO(), createdBy:STATE.user.name });
  await logAudit('CREATE','wastage', clientId, `${qty} labels (${note})`);
  closeModal(); emit('data-changed'); toast('Wastage logged','success');
};
