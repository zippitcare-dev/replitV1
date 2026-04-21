import { STATE, emit } from './state.js';
import { toast, setPageTitle, openModal, closeModal, escapeHtml } from './ui.js';
import { loadUsers, renderLogin, logout, renderUsersPage } from './users.js';
import { loadSettings, renderSettings } from './settings.js';
import { loadBatches, renderStock, openBatchForm } from './batches.js';
import { loadClients, renderClients, openClientForm } from './clients.js';
import { renderLabels } from './labels.js';
import { loadSales, renderSales, openSaleForm } from './sales.js';
import { loadPayments, renderPayments } from './payments.js';
import { loadExpenses, renderExpenses, openExpenseForm } from './expenses.js';
import { renderProfit } from './profit.js';
import { renderDashboard } from './dashboard.js';
import { renderAudit } from './audit.js';

let currentPage = 'dashboard';

async function boot() {
  const theme = localStorage.getItem('zippit_theme');
  if (theme === 'light') document.body.classList.add('light');

  const splashTimer = new Promise(res => setTimeout(res, 1400));
  await Promise.all([loadSettings(), loadUsers(), splashTimer]);

  document.getElementById('splash').classList.add('hidden');
  document.getElementById('login').classList.remove('hidden');
  renderLogin();
}

async function loadAll() {
  await Promise.all([loadBatches(), loadClients(), loadSales(), loadExpenses(), loadPayments()]);
}

function setActiveNav(page) {
  document.querySelectorAll('.bottom-nav button').forEach(b => {
    b.classList.toggle('active', b.dataset.page === page);
  });
}

function setUserAvatar() {
  const el = document.getElementById('topbarUser');
  if (!STATE.user) return;
  el.style.background = STATE.user.color || '#6c63ff';
  el.textContent = STATE.user.initials || (STATE.user.name||'?').slice(0,2).toUpperCase();
}

window.showPage = function(page) {
  currentPage = page;
  setActiveNav(page);
  const fab = document.getElementById('fab');
  fab.classList.remove('hidden');
  switch (page) {
    case 'dashboard': renderDashboard(); fab.classList.add('hidden'); break;
    case 'stock':     renderStock(); break;
    case 'clients':   renderClients(); break;
    case 'sales':     renderSales(); break;
    case 'labels':    renderLabels(); fab.classList.add('hidden'); break;
    case 'more':      renderMore(); fab.classList.add('hidden'); break;
    case 'payments':  renderPayments(); fab.classList.add('hidden'); break;
    case 'expenses':  renderExpenses(); break;
    case 'profit':    renderProfit(); fab.classList.add('hidden'); break;
    case 'settings':  renderSettings(); fab.classList.add('hidden'); break;
    case 'users':     renderUsersPage(); break;
    case 'audit':     renderAudit(); fab.classList.add('hidden'); break;
  }
};

window.onFabClick = () => {
  switch (currentPage) {
    case 'stock':    openBatchForm(); break;
    case 'clients':  openClientForm(); break;
    case 'sales':    openSaleForm(); break;
    case 'expenses': openExpenseForm(); break;
    case 'users':    window.openUserForm(); break;
    default: openContextAdd();
  }
};
function openContextAdd(){
  openModal(`
    <div class="modal">
      <div class="modal-header"><div class="modal-title">Add new</div><button class="modal-close" onclick="closeModal()">×</button></div>
      <div class="modal-body">
        <div class="menu-item" onclick="closeModal();showPage('stock');setTimeout(()=>openBatchFormPub(),50)"><span>📦 Batch</span><span class="arr">›</span></div>
        <div class="menu-item" onclick="closeModal();showPage('clients');setTimeout(()=>openClientFormPub(),50)"><span>👥 Client</span><span class="arr">›</span></div>
        <div class="menu-item" onclick="closeModal();showPage('sales');setTimeout(()=>openSaleFormPub(),50)"><span>🧾 Sale</span><span class="arr">›</span></div>
        <div class="menu-item" onclick="closeModal();showPage('expenses');setTimeout(()=>openExpenseFormPub(),50)"><span>💸 Expense</span><span class="arr">›</span></div>
      </div>
    </div>
  `);
}
window.openBatchFormPub = openBatchForm;
window.openClientFormPub = openClientForm;
window.openSaleFormPub = openSaleForm;
window.openExpenseFormPub = openExpenseForm;

function renderMore() {
  setPageTitle('More');
  const role = STATE.user.role;
  const c = document.getElementById('content');
  const isOwner = role==='owner';
  const isStaff = role==='staff';
  c.innerHTML = `
    ${!isStaff ? `
      <div class="menu-item" onclick="showPage('payments')"><span>💰 Pending Payments</span><span class="arr">›</span></div>
      <div class="menu-item" onclick="showPage('expenses')"><span>💸 Expenses</span><span class="arr">›</span></div>
      <div class="menu-item" onclick="showPage('profit')"><span>📊 Profit Report</span><span class="arr">›</span></div>
    ` : ''}
    ${isOwner ? `
      <div class="section-h"><h3>Owner</h3></div>
      <div class="menu-item" onclick="showPage('settings')"><span>⚙️ Settings</span><span class="arr">›</span></div>
      <div class="menu-item" onclick="showPage('users')"><span>👤 Users & PINs</span><span class="arr">›</span></div>
      <div class="menu-item" onclick="showPage('audit')"><span>📜 Audit Log</span><span class="arr">›</span></div>
    ` : ''}
    <div class="section-h"><h3>Account</h3></div>
    <div class="menu-item" onclick="window.toggleTheme()"><span>🎨 Toggle theme</span><span class="arr">›</span></div>
    <div class="menu-item" onclick="window.dispatchEvent(new CustomEvent('logout'))"><span>🚪 Logout</span><span class="arr">›</span></div>
  `;
}

window.addEventListener('login-success', async () => {
  setUserAvatar();
  await loadAll();
  window.showPage('dashboard');
  // Live sync: refresh on any change
  ['batches','clients','sales','expenses','payments','settings','users'].forEach(path => {
    let first = true;
    import('./firebase.js').then(({ DB }) => {
      DB.listen(path, () => {
        if (first) { first = false; return; }
        loadAll().then(() => {
          if (currentPage) window.showPage(currentPage);
        });
      });
    });
  });
});
window.addEventListener('data-changed', async () => {
  await loadAll();
  window.showPage(currentPage);
});
window.addEventListener('logout', () => logout());

document.addEventListener('DOMContentLoaded', boot);
