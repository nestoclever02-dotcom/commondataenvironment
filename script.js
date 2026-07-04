/* =====================================================
   Local storage shim
   -----------------------------------------------------
   The original version of this app was built inside a
   Claude.ai artifact, which provides a special
   window.storage API (get/set/delete/list) that only
   exists in that sandbox. On a real deployment (Vercel,
   Netlify, your own server, etc.) that API doesn't exist,
   so we recreate the same interface here using the
   browser's built-in localStorage.

   Behavior matches the original spec:
   - get() throws if the key doesn't exist (so existing
     try/catch blocks in the code below work unchanged)
   - set()/delete()/list() behave the same way
   - The "shared" flag is accepted for API compatibility
     but has no special effect here (there's no multi-user
     server backing this version — everything is stored
     only in the current browser).
===================================================== */
window.storage = {
  async get(key /*, shared */){
    const raw = localStorage.getItem(key);
    if(raw === null){
      throw new Error('Key not found: ' + key);
    }
    return { key, value: raw, shared: false };
  },
  async set(key, value /*, shared */){
    localStorage.setItem(key, value);
    return { key, value, shared: false };
  },
  async delete(key /*, shared */){
    localStorage.removeItem(key);
    return { key, deleted: true, shared: false };
  },
  async list(prefix = '' /*, shared */){
    const keys = Object.keys(localStorage).filter(k => k.startsWith(prefix));
    return { keys, prefix, shared: false };
  }
};

/* ===================== Data layer ===================== */
const DISCIPLINE_CODE = {
  'Structural':'STR','Architectural':'ARC','Civil':'CIV',
  'MEP':'MEP','Geotechnical':'GEO','Quantity Surveying':'QS'
};
const STATUS_ORDER = ['WIP','SHARED','PUBLISHED','ARCHIVED'];
const STATUS_LABEL = {WIP:'Work in progress', SHARED:'Shared', PUBLISHED:'Published', ARCHIVED:'Archived'};
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const now = new Date();
const CURRENT_YEAR = now.getFullYear();
const CURRENT_MONTH = now.getMonth(); // 0-indexed

let currentYear = CURRENT_YEAR;
let docs = [];
let activeView = 'dashboard';
let team = [];
let currentUser = null;

const TEAM_KEY = 'royals-cde-team';

function defaultTeam(){
  return [
    {id:'u-admin', name:'Project Director', role:'Admin', discipline:'ALL', pin:'0000'},
    {id:'u1', name:'E. Wanjiru', role:'Member', discipline:'Structural', pin:'1234'},
    {id:'u2', name:'J. Otieno', role:'Member', discipline:'Architectural', pin:'1234'},
    {id:'u3', name:'P. Mwangi', role:'Member', discipline:'Civil', pin:'1234'},
    {id:'u4', name:'S. Kimani', role:'Member', discipline:'MEP', pin:'1234'},
    {id:'u5', name:'F. Njoroge', role:'Member', discipline:'Geotechnical', pin:'1234'},
    {id:'u6', name:'L. Achieng', role:'Member', discipline:'Quantity Surveying', pin:'1234'}
  ];
}

async function loadTeam(){
  try{
    const res = await window.storage.get(TEAM_KEY, false);
    team = res && res.value ? JSON.parse(res.value) : defaultTeam();
  }catch(e){
    team = defaultTeam();
    await saveTeam();
  }
  populateLoginSelect();
}
async function saveTeam(){
  try{ await window.storage.set(TEAM_KEY, JSON.stringify(team), false); }
  catch(e){ console.error('Team storage error', e); }
}

function populateLoginSelect(){
  const sel = document.getElementById('login-user');
  sel.innerHTML = team.map(u => `<option value="${u.id}">${escapeHtml(u.name)} — ${u.role==='Admin' ? 'Admin' : u.discipline}</option>`).join('');
}

function doLogin(e){
  e.preventDefault();
  const id = document.getElementById('login-user').value;
  const pin = document.getElementById('login-pin').value.trim();
  const user = team.find(u => u.id === id);
  const errEl = document.getElementById('loginError');
  if(!user || user.pin !== pin){
    errEl.textContent = 'That PIN doesn\'t match this team member. Try again.';
    return false;
  }
  errEl.textContent = '';
  currentUser = user;
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('userChip').style.display = 'flex';
  document.getElementById('userChipName').textContent = user.name;
  document.getElementById('userChipRole').textContent = user.role === 'Admin' ? 'Admin' : user.discipline;
  document.getElementById('navTeam').style.display = isAdmin() ? '' : 'none';
  document.getElementById('loginForm').reset();
  renderAll();
  showToast('Signed in as ' + user.name + '.');
  return false;
}

function logout(){
  currentUser = null;
  document.getElementById('userChip').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'flex';
  document.getElementById('navTeam').style.display = 'none';
  setView('dashboard');
}

function isAdmin(){ return !!currentUser && currentUser.role === 'Admin'; }
function canEditDiscipline(discipline){ return !!currentUser && (isAdmin() || currentUser.discipline === discipline); }
function canEditDoc(doc){ return canEditDiscipline(doc.discipline); }

async function addTeamMember(e){
  e.preventDefault();
  if(!isAdmin()) return false;
  const name = document.getElementById('t-name').value.trim();
  const pin = document.getElementById('t-pin').value.trim();
  const role = document.getElementById('t-role').value;
  const discipline = role === 'Admin' ? 'ALL' : document.getElementById('t-discipline').value;
  if(!/^\d{4}$/.test(pin)){ showToast('PIN must be exactly 4 digits.'); return false; }
  team.push({id: cryptoId(), name, role, discipline, pin});
  await saveTeam();
  populateLoginSelect();
  renderTeam();
  document.getElementById('teamForm').reset();
  document.getElementById('t-discipline-field').style.display = 'block';
  showToast(name + ' added to the team.');
  return false;
}

async function removeTeamMember(id){
  if(currentUser && id === currentUser.id){ showToast('You can\'t remove yourself while signed in.'); return; }
  if(!confirm('Remove this team member? They will no longer be able to sign in.')) return;
  team = team.filter(u => u.id !== id);
  await saveTeam();
  populateLoginSelect();
  renderTeam();
}

function renderTeam(){
  const list = document.getElementById('teamList');
  if(!list) return;
  list.innerHTML = team.map(u => `
    <div class="team-row">
      <div class="who">
        <span class="n">${escapeHtml(u.name)}</span>
        <span class="r">${u.role === 'Admin' ? 'Admin — full access to every discipline' : escapeHtml(u.discipline) + ' — can edit this discipline only'}</span>
      </div>
      <button class="btn btn-sm btn-danger" onclick="removeTeamMember('${u.id}')">Remove</button>
    </div>
  `).join('');
}

function storageKey(year){ return 'royals-cde-documents-' + year; }

function seedData(year){
  const d = (m, day) => new Date(year, m, day).toISOString().slice(0,10);
  return [
    {id: cryptoId(), code:'RC-STR-0001', title:'Foundation Plan — Block A', discipline:'Structural', revision:'P02', status:'PUBLISHED', date:d(0,14), author:'E. Wanjiru', notes:'Issued for construction after client sign-off.'},
    {id: cryptoId(), code:'RC-ARC-0001', title:'Ground Floor General Arrangement', discipline:'Architectural', revision:'P03', status:'PUBLISHED', date:d(1,3), author:'J. Otieno', notes:''},
    {id: cryptoId(), code:'RC-GEO-0001', title:'Geotechnical Site Investigation Report', discipline:'Geotechnical', revision:'P01', status:'PUBLISHED', date:d(0,22), author:'F. Njoroge', notes:'Bearing capacity confirmed at 180 kPa.'},
    {id: cryptoId(), code:'RC-STR-0002', title:'Column & Beam Schedule', discipline:'Structural', revision:'P02', status:'SHARED', date:d(2,10), author:'E. Wanjiru', notes:'With architecture for clash check.'},
    {id: cryptoId(), code:'RC-MEP-0001', title:'Electrical Layout — Level 1', discipline:'MEP', revision:'P01', status:'SHARED', date:d(3,5), author:'S. Kimani', notes:''},
    {id: cryptoId(), code:'RC-CIV-0001', title:'Site Drainage & Stormwater Plan', discipline:'Civil', revision:'P01', status:'PUBLISHED', date:d(3,18), author:'P. Mwangi', notes:''},
    {id: cryptoId(), code:'RC-QS-0001', title:'Bill of Quantities — Substructure', discipline:'Quantity Surveying', revision:'P01', status:'ARCHIVED', date:d(1,20), author:'L. Achieng', notes:'Superseded by revised BOQ after design change.'},
    {id: cryptoId(), code:'RC-QS-0002', title:'Bill of Quantities — Substructure (Rev)', discipline:'Quantity Surveying', revision:'P02', status:'PUBLISHED', date:d(4,2), author:'L. Achieng', notes:''},
    {id: cryptoId(), code:'RC-ARC-0002', title:'Roof Plan & Details', discipline:'Architectural', revision:'P01', status:'WIP', date:d(5,12), author:'J. Otieno', notes:''},
    {id: cryptoId(), code:'RC-STR-0003', title:'Retaining Wall Design — East Boundary', discipline:'Structural', revision:'P01', status:'WIP', date:d(6,1), author:'E. Wanjiru', notes:''},
    {id: cryptoId(), code:'RC-MEP-0002', title:'Plumbing & Drainage Layout', discipline:'MEP', revision:'P01', status:'SHARED', date:d(6,3), author:'S. Kimani', notes:''},
  ].filter(x => new Date(x.date) <= now || year !== CURRENT_YEAR);
}

function cryptoId(){ return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2,8); }

async function loadYear(year){
  currentYear = year;
  try{
    const res = await window.storage.get(storageKey(year), false);
    docs = res && res.value ? JSON.parse(res.value) : [];
  }catch(e){
    // no record yet for this year
    if(year === CURRENT_YEAR){
      docs = seedData(year);
      await saveDocs();
      showToast('Started your ' + year + ' register with a few sample entries — edit or delete freely.');
    } else {
      docs = [];
    }
  }
  renderAll();
}

async function saveDocs(){
  try{
    await window.storage.set(storageKey(currentYear), JSON.stringify(docs), false);
  }catch(e){
    showToast('Could not save — your changes may be lost if you close this tab.');
    console.error('Storage error', e);
  }
}

/* ===================== Init ===================== */
function initYearSelect(){
  const sel = document.getElementById('yearSelect');
  sel.innerHTML = '';
  for(let y = CURRENT_YEAR - 2; y <= CURRENT_YEAR + 1; y++){
    const opt = document.createElement('option');
    opt.value = y; opt.textContent = y;
    if(y === CURRENT_YEAR) opt.selected = true;
    sel.appendChild(opt);
  }
}
function onYearChange(){
  const y = parseInt(document.getElementById('yearSelect').value, 10);
  loadYear(y);
}

function setView(view){
  activeView = view;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + view).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  closeSidebar();
  window.scrollTo({top:0, behavior:'instant' in window ? 'instant' : 'auto'});
}

function toggleSidebar(){
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarScrim').classList.toggle('open');
}
function closeSidebar(){
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarScrim').classList.remove('open');
}

/* ===================== Rendering ===================== */
function renderAll(){
  document.getElementById('dashYear').textContent = currentYear;
  document.getElementById('regYear').textContent = currentYear;
  document.getElementById('yearlyYear').textContent = currentYear;

  renderCounts();
  renderLedger();
  renderRecent();
  STATUS_ORDER.slice(0,4).forEach(renderStatusGrid);
  populateDisciplineFilter();
  renderRegister();
  renderYearly();
  renderTeam();
}

function renderCounts(){
  STATUS_ORDER.forEach(s => {
    const n = docs.filter(d => d.status === s).length;
    const statEl = document.getElementById('stat-' + s);
    if(statEl) statEl.textContent = n;
    const cntEl = document.getElementById('cnt-' + s);
    if(cntEl) cntEl.textContent = n;
  });
}

function renderLedger(){
  const row = document.getElementById('ledgerRow');
  const labels = document.getElementById('ledgerLabels');
  row.innerHTML = ''; labels.innerHTML = '';

  const monthly = MONTHS.map((_,i) => ({WIP:0,SHARED:0,PUBLISHED:0,ARCHIVED:0}));
  docs.forEach(d => {
    const m = new Date(d.date).getMonth();
    if(monthly[m] && monthly[m][d.status] !== undefined) monthly[m][d.status]++;
  });
  const totals = monthly.map(m => m.WIP + m.SHARED + m.PUBLISHED + m.ARCHIVED);
  const max = Math.max(1, ...totals);
  const scale = 140 / max;

  monthly.forEach((m, i) => {
    const col = document.createElement('div');
    col.className = 'ledger-col';
    ['ARCHIVED','WIP','SHARED','PUBLISHED'].forEach(s => {
      if(m[s] > 0){
        const seg = document.createElement('div');
        seg.className = 'seg ' + s.toLowerCase();
        seg.style.height = Math.max(4, m[s] * scale) + 'px';
        seg.title = STATUS_LABEL[s] + ': ' + m[s];
        col.appendChild(seg);
      }
    });
    if(currentYear === CURRENT_YEAR && i === CURRENT_MONTH){
      const line = document.createElement('div');
      line.className = 'today-line';
      line.style.left = '50%';
      const flag = document.createElement('div');
      flag.className = 'today-flag';
      flag.style.left = '50%';
      flag.textContent = 'TODAY';
      col.appendChild(line);
      col.appendChild(flag);
    }
    row.appendChild(col);

    const lab = document.createElement('span');
    lab.textContent = MONTHS[i];
    if(currentYear === CURRENT_YEAR && i === CURRENT_MONTH) lab.classList.add('current');
    labels.appendChild(lab);
  });
}

function renderRecent(){
  const el = document.getElementById('recentList');
  const items = [...docs].sort((a,b) => new Date(b.date) - new Date(a.date)).slice(0,6);
  if(items.length === 0){
    el.innerHTML = '<div class="empty"><strong>Nothing logged yet</strong>Add your first document to start this year\'s register.</div>';
    return;
  }
  el.innerHTML = '<table><tbody>' + items.map(d => `
    <tr>
      <td class="code">${d.code}</td>
      <td>${escapeHtml(d.title)}</td>
      <td>${badge(d.status)}</td>
      <td class="mono" style="color:var(--ink-soft)">${d.date}</td>
    </tr>`).join('') + '</tbody></table>';
}

function badge(status){
  return `<span class="badge ${status.toLowerCase()}"><span class="dot"></span>${STATUS_LABEL[status]}</span>`;
}

function renderStatusGrid(status){
  const grid = document.getElementById('grid-' + status);
  const items = docs.filter(d => d.status === status).sort((a,b) => new Date(b.date) - new Date(a.date));
  if(items.length === 0){
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1;"><strong>No documents here</strong>Nothing currently sits in "${STATUS_LABEL[status]}" for ${currentYear}.</div>`;
    return;
  }
  grid.innerHTML = items.map(d => `
    <div class="doc-card">
      <div class="top-row">
        <span class="code">${d.code}</span>
        <span class="rev">${escapeHtml(d.revision)}</span>
      </div>
      <h3>${escapeHtml(d.title)}</h3>
      <div class="meta">${escapeHtml(d.discipline)} · ${d.date} · ${escapeHtml(d.author)}</div>
      ${d.notes ? `<div class="meta" style="font-style:italic;">${escapeHtml(d.notes)}</div>` : ''}
      ${canEditDoc(d) ? `
      <div class="row-actions">
        ${nextStatus(d.status) ? `<button class="btn btn-sm btn-primary" onclick="advance('${d.id}')">Advance to ${STATUS_LABEL[nextStatus(d.status)]} →</button>` : ''}
        ${d.status !== 'ARCHIVED' ? `<button class="btn btn-sm" onclick="archiveDoc('${d.id}')">Archive</button>` : ''}
        <button class="btn btn-sm btn-danger" onclick="deleteDoc('${d.id}')">Delete</button>
      </div>` : `<div class="view-only-tag">View only — ${escapeHtml(d.discipline)} team edits this</div>`}
    </div>
  `).join('');
}

function nextStatus(s){
  const i = STATUS_ORDER.indexOf(s);
  return i >= 0 && i < STATUS_ORDER.length - 2 ? STATUS_ORDER[i+1] : (s === 'SHARED' ? 'PUBLISHED' : null);
}

function populateDisciplineFilter(){
  const sel = document.getElementById('disciplineFilter');
  const current = sel.value;
  const disciplines = [...new Set(docs.map(d => d.discipline))].sort();
  sel.innerHTML = '<option value="ALL">All disciplines</option>' + disciplines.map(d => `<option value="${d}">${d}</option>`).join('');
  if(disciplines.includes(current)) sel.value = current;
}

function renderRegister(){
  const search = (document.getElementById('searchInput')?.value || '').toLowerCase();
  const statusF = document.getElementById('statusFilter')?.value || 'ALL';
  const discF = document.getElementById('disciplineFilter')?.value || 'ALL';

  let items = [...docs];
  if(search) items = items.filter(d => d.title.toLowerCase().includes(search) || d.code.toLowerCase().includes(search));
  if(statusF !== 'ALL') items = items.filter(d => d.status === statusF);
  if(discF !== 'ALL') items = items.filter(d => d.discipline === discF);
  items.sort((a,b) => new Date(b.date) - new Date(a.date));

  const body = document.getElementById('registerBody');
  document.getElementById('registerEmpty').style.display = items.length ? 'none' : 'block';
  body.innerHTML = items.map(d => `
    <tr>
      <td class="code">${d.code}</td>
      <td>${escapeHtml(d.title)}</td>
      <td>${escapeHtml(d.discipline)}</td>
      <td class="mono">${escapeHtml(d.revision)}</td>
      <td>${badge(d.status)}</td>
      <td class="mono" style="color:var(--ink-soft)">${d.date}</td>
      <td>${escapeHtml(d.author)}</td>
      <td>
        ${canEditDoc(d) ? `
        <div class="row-actions">
          ${nextStatus(d.status) ? `<button class="btn btn-sm" onclick="advance('${d.id}')">Advance</button>` : ''}
          <button class="btn btn-sm btn-danger" onclick="deleteDoc('${d.id}')">Delete</button>
        </div>` : `<span class="view-only-tag">View only</span>`}
      </td>
    </tr>
  `).join('');
}

function renderYearly(){
  const bars = document.getElementById('yearlyBars');
  const monthlyPublished = new Array(12).fill(0);
  docs.forEach(d => { if(d.status === 'PUBLISHED' || d.status === 'ARCHIVED') monthlyPublished[new Date(d.date).getMonth()]++; });
  const max = Math.max(1, ...monthlyPublished);
  bars.innerHTML = monthlyPublished.map((n,i) => `
    <div class="yearly-bar-col">
      <div class="n">${n || ''}</div>
      <div class="yearly-bar" style="height:${Math.max(2, (n/max)*140)}px"></div>
      <div class="m">${MONTHS[i]}</div>
    </div>
  `).join('');

  document.getElementById('sumTotal').textContent = docs.length;
  document.getElementById('sumPublished').textContent = docs.filter(d => d.status === 'PUBLISHED' || d.status === 'ARCHIVED').length;
  document.getElementById('sumArchived').textContent = docs.filter(d => d.status === 'ARCHIVED').length;
}

/* ===================== Actions ===================== */
function openAddModal(){
  if(!currentUser){ showToast('Sign in first to log a document.'); return; }
  const discSel = document.getElementById('f-discipline');
  const allDisciplines = Object.keys(DISCIPLINE_CODE);
  const allowed = isAdmin() ? allDisciplines : [currentUser.discipline];
  discSel.innerHTML = allowed.map(d => `<option>${d}</option>`).join('');
  discSel.disabled = !isAdmin();

  document.getElementById('f-date').value = new Date().toISOString().slice(0,10);
  document.getElementById('f-author').value = currentUser.name;
  document.getElementById('addOverlay').classList.add('open');
  document.getElementById('f-title').focus();
}
function closeAddModal(){
  document.getElementById('addOverlay').classList.remove('open');
  document.getElementById('addForm').reset();
}
document.addEventListener('keydown', e => { if(e.key === 'Escape') closeAddModal(); });

async function submitDocument(e){
  e.preventDefault();
  const discipline = document.getElementById('f-discipline').value;
  if(!canEditDiscipline(discipline)){ showToast('You can only log documents for your own discipline.'); return false; }
  const prefix = DISCIPLINE_CODE[discipline] || 'GEN';
  const seq = docs.filter(d => d.discipline === discipline).length + 1;
  const code = `RC-${prefix}-${String(seq).padStart(4,'0')}`;

  const doc = {
    id: cryptoId(),
    code,
    title: document.getElementById('f-title').value.trim(),
    discipline,
    revision: document.getElementById('f-revision').value.trim() || 'P01',
    status: document.getElementById('f-status').value,
    date: document.getElementById('f-date').value,
    author: document.getElementById('f-author').value.trim(),
    notes: document.getElementById('f-notes').value.trim()
  };
  docs.push(doc);
  await saveDocs();
  closeAddModal();
  renderAll();
  showToast(code + ' added to the ' + currentYear + ' register.');
  return false;
}

async function advance(id){
  const d = docs.find(x => x.id === id);
  if(!d || !canEditDoc(d)){ showToast('You don\'t have edit rights for this discipline.'); return; }
  const ns = nextStatus(d.status);
  if(ns){ d.status = ns; await saveDocs(); renderAll(); showToast(d.code + ' moved to ' + STATUS_LABEL[ns] + '.'); }
}
async function archiveDoc(id){
  const d = docs.find(x => x.id === id);
  if(!d || !canEditDoc(d)){ showToast('You don\'t have edit rights for this discipline.'); return; }
  d.status = 'ARCHIVED';
  await saveDocs(); renderAll();
  showToast(d.code + ' archived.');
}
async function deleteDoc(id){
  const d = docs.find(x => x.id === id);
  if(!d || !canEditDoc(d)){ showToast('You don\'t have edit rights for this discipline.'); return; }
  if(!confirm('Remove ' + d.code + ' — "' + d.title + '" — from the register? This cannot be undone.')) return;
  docs = docs.filter(x => x.id !== id);
  await saveDocs(); renderAll();
  showToast('Removed from register.');
}

function exportCSV(){
  const header = ['Code','Title','Discipline','Revision','Status','Date','Author','Notes'];
  const rows = docs.map(d => [d.code, d.title, d.discipline, d.revision, STATUS_LABEL[d.status], d.date, d.author, d.notes || '']);
  const csv = [header, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], {type:'text/csv;charset=utf-8;'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `royals-cde-register-${currentYear}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
}

function showToast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 3200);
}

function escapeHtml(s){
  return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* ===================== Boot ===================== */
initYearSelect();
setView('dashboard');
loadTeam();
loadYear(CURRENT_YEAR);