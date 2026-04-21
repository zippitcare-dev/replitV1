import { DB, objToArr, nowISO } from './firebase.js';
import { STATE } from './state.js';
import { toast, openModal, closeModal, confirmDialog, setPageTitle, escapeHtml } from './ui.js';
import { logAudit } from './audit.js';

const DEFAULT_CATEGORIES = [
  { id:'cat_sq_1l',  model:'Square',  size:'1L',    bottlesPerPack:12 },
  { id:'cat_sq_500', model:'Square',  size:'500ml', bottlesPerPack:24 },
  { id:'cat_sq_250', model:'Square',  size:'250ml', bottlesPerPack:35 },
  { id:'cat_pr_1l',  model:'Premium', size:'1L',    bottlesPerPack:12 },
  { id:'cat_pr_500', model:'Premium', size:'500ml', bottlesPerPack:24 },
  { id:'cat_pr_250', model:'Premium', size:'250ml', bottlesPerPack:35 },
];

export async function loadSettings() {
  const data = await DB.get('settings');
  if (!data || !data.packCategories) {
    const seed = {
      packCategories: DEFAULT_CATEGORIES,
      labelSheets: DEFAULT_CATEGORIES.map(c => ({ id:'ls_'+c.id, catId:c.id, labelsPerSheet:c.bottlesPerPack*2, pricePerSheet:25 })),
      expenseCategories: ['Transport','Salary','Rent','Utilities','Other'],
      lowLabelAlertPacks: 5,
    };
    await DB.set('settings', seed);
    STATE.settings = seed;
  } else {
    STATE.settings = {
      packCategories: data.packCategories || [],
      labelSheets: data.labelSheets || [],
      expenseCategories: data.expenseCategories || [],
      lowLabelAlertPacks: data.lowLabelAlertPacks ?? 5,
    };
  }
  return STATE.settings;
}

export function getCategory(catId) { return STATE.settings.packCategories.find(c => c.id === catId); }
export function getLabelSheet(catId) { return STATE.settings.labelSheets.find(l => l.catId === catId); }
export function labelCostPerPack(catId) {
  const cat = getCategory(catId); const ls = getLabelSheet(catId);
  if (!cat || !ls || !ls.labelsPerSheet) return 0;
  return (Number(ls.pricePerSheet||0) / Number(ls.labelsPerSheet)) * Number(cat.bottlesPerPack||0);
}

export async function renderSettings() {
  setPageTitle('Settings');
  const c = document.getElementById('content');
  const s = STATE.settings;
  c.innerHTML = `
    <div class="card">
      <div class="t">Low Labels Alert</div>
      <div class="s">Show alert when packs ready ≤ this number</div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <input id="lowAlert" type="number" inputmode="numeric" value="${s.lowLabelAlertPacks}" />
        <button class="pill blue" onclick="saveLowAlert()" style="padding:10px 18px">Save</button>
      </div>
    </div>

    <div class="section-h"><h3>Pack categories</h3></div>
    ${s.packCategories.map(p => `
      <div class="cat-line">
        <div>
          <div class="name">${escapeHtml(p.model)} ${escapeHtml(p.size)}</div>
          <div class="meta">${p.bottlesPerPack} bottles / pack</div>
        </div>
        <button onclick="removeCategory('${p.id}')">Remove</button>
      </div>
    `).join('')}
    <div class="add-form">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div><label class="lbl">Model</label><input id="cModel" placeholder="Square" /></div>
        <div><label class="lbl">Size</label><input id="cSize" placeholder="1L" /></div>
      </div>
      <label class="lbl">Bottles per pack</label>
      <input id="cBpp" type="number" inputmode="numeric" placeholder="12" />
      <button class="btn-primary" style="margin-top:10px;height:42px;border-radius:10px;width:100%;font-weight:700" onclick="addCategory()">+ Add category</button>
    </div>

    <div class="section-h"><h3>Label sheets</h3></div>
    ${s.labelSheets.map(l => {
      const cat = getCategory(l.catId);
      return `<div class="cat-line">
        <div>
          <div class="name">${cat?escapeHtml(cat.model+' '+cat.size):'(deleted cat)'}</div>
          <div class="meta">${l.labelsPerSheet} labels/sheet · ₹${l.pricePerSheet}/sheet</div>
        </div>
        <button onclick="removeLabelSheet('${l.id}')">Remove</button>
      </div>`;
    }).join('')}
    <div class="add-form">
      <label class="lbl">Category</label>
      <select id="lsCat">${s.packCategories.map(p=>`<option value="${p.id}">${escapeHtml(p.model+' '+p.size)}</option>`).join('')}</select>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div><label class="lbl">Labels / sheet</label><input id="lsLps" type="number" inputmode="numeric" placeholder="24" /></div>
        <div><label class="lbl">Price / sheet (₹)</label><input id="lsPps" type="number" inputmode="numeric" value="25" /></div>
      </div>
      <button class="btn-primary" style="margin-top:10px;height:42px;border-radius:10px;width:100%;font-weight:700" onclick="addLabelSheet()">+ Add / Update sheet</button>
    </div>

    <div class="section-h"><h3>Expense categories</h3></div>
    ${s.expenseCategories.map(e => `
      <div class="cat-line">
        <div class="name">${escapeHtml(e)}</div>
        <button onclick="removeExpCat('${escapeHtml(e)}')">Remove</button>
      </div>
    `).join('')}
    <div class="add-form">
      <label class="lbl">Name</label>
      <input id="ecName" placeholder="e.g. Marketing" />
      <button class="btn-primary" style="margin-top:10px;height:42px;border-radius:10px;width:100%;font-weight:700" onclick="addExpCat()">+ Add expense category</button>
    </div>
  `;
}

window.saveLowAlert = async () => {
  const v = Math.max(0, Number(document.getElementById('lowAlert').value)||0);
  STATE.settings.lowLabelAlertPacks = v;
  await DB.update('settings', { lowLabelAlertPacks: v });
  toast('Saved','success');
};
window.addCategory = async () => {
  const model = document.getElementById('cModel').value.trim();
  const size = document.getElementById('cSize').value.trim();
  const bpp = Number(document.getElementById('cBpp').value)||0;
  if (!model || !size || !bpp) return toast('Fill all fields','error');
  const id = 'cat_' + Date.now();
  STATE.settings.packCategories.push({ id, model, size, bottlesPerPack:bpp });
  await DB.update('settings', { packCategories: STATE.settings.packCategories });
  await logAudit('CREATE','settings/packCategories',id,`${model} ${size}`);
  renderSettings(); toast('Added','success');
};
window.removeCategory = async (id) => {
  const r = await confirmDialog({ title:'Remove category?', message:'This will not delete past records that use it.' });
  if (!r.ok) return;
  STATE.settings.packCategories = STATE.settings.packCategories.filter(c=>c.id!==id);
  STATE.settings.labelSheets = STATE.settings.labelSheets.filter(l=>l.catId!==id);
  await DB.update('settings', { packCategories: STATE.settings.packCategories, labelSheets: STATE.settings.labelSheets });
  await logAudit('DELETE','settings/packCategories',id);
  renderSettings(); toast('Removed','success');
};
window.addLabelSheet = async () => {
  const catId = document.getElementById('lsCat').value;
  const lps = Number(document.getElementById('lsLps').value)||0;
  const pps = Number(document.getElementById('lsPps').value)||25;
  if (!catId || !lps) return toast('Fill all fields','error');
  let arr = STATE.settings.labelSheets.filter(l=>l.catId!==catId);
  arr.push({ id:'ls_'+catId, catId, labelsPerSheet:lps, pricePerSheet:pps });
  STATE.settings.labelSheets = arr;
  await DB.update('settings', { labelSheets: arr });
  await logAudit('UPDATE','settings/labelSheets',catId,`${lps}/sheet @₹${pps}`);
  renderSettings(); toast('Saved','success');
};
window.removeLabelSheet = async (id) => {
  STATE.settings.labelSheets = STATE.settings.labelSheets.filter(l=>l.id!==id);
  await DB.update('settings', { labelSheets: STATE.settings.labelSheets });
  renderSettings(); toast('Removed','success');
};
window.addExpCat = async () => {
  const v = document.getElementById('ecName').value.trim();
  if (!v) return;
  if (STATE.settings.expenseCategories.includes(v)) return toast('Already exists','error');
  STATE.settings.expenseCategories.push(v);
  await DB.update('settings', { expenseCategories: STATE.settings.expenseCategories });
  renderSettings(); toast('Added','success');
};
window.removeExpCat = async (v) => {
  STATE.settings.expenseCategories = STATE.settings.expenseCategories.filter(x=>x!==v);
  await DB.update('settings', { expenseCategories: STATE.settings.expenseCategories });
  renderSettings();
};
