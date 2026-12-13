const API_ENDPOINT = '/api/proxy';
const CATEGORIES = ['Groceries','Utilities','Rent','Medical','Education','Transport','Home maintenance','Family event','Other'];
const state = { token: sessionStorage.getItem('familyToken') || '', user: null, users: [], expenses: [], events: [], charts: {}, deleteId: null, currentPage: 'dashboard' };

const $ = id => document.getElementById(id);
const money = n => new Intl.NumberFormat('en-PK',{style:'currency',currency:'PKR',maximumFractionDigits:0}).format(Number(n)||0);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials = name => String(name||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
const today = () => new Date().toISOString().slice(0,10);
const contributorUsers = () => state.users.filter(u => u.role !== 'viewer');
const isViewer = () => state.user?.role === 'viewer';

async function api(action, payload={}) {
  const response = await fetch(API_ENDPOINT, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action, token:state.token, ...payload})
  });
  let result;
  try { result = await response.json(); } catch { throw new Error('The server returned an unreadable response. Check your deployment settings.'); }
  if (!response.ok || !result.ok) {
    if (String(result.error||'').toLowerCase().includes('session expired')) logout(false);
    throw new Error(result.error || 'Request failed.');
  }
  return result.data;
}
function toast(message, error=false) {
  const el=$('toast'); el.textContent=message; el.className='toast show'+(error?' error':'');
  clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.className='toast',3000);
}
function showModal(id){$(id).classList.remove('hidden')}
function hideModal(id){$(id).classList.add('hidden')}
function setBusy(button,busy,label){button.disabled=busy;if(busy){button.dataset.old=button.textContent;button.textContent=label||'Please wait…'}else if(button.dataset.old){button.textContent=button.dataset.old;delete button.dataset.old}}

async function startApp() {
  try {
    const data=await api('bootstrap');
    state.user=data.currentUser; state.users=data.users; state.expenses=data.expenses; state.events=data.events||[];
    $('loginView').classList.add('hidden'); $('appView').classList.remove('hidden');
    $('userName').textContent=state.user.name; $('userRole').textContent=state.user.role==='admin'?'Administrator':state.user.role==='viewer'?'View only':'Family member';
    $('userAvatar').textContent=initials(state.user.name);
    $('createEventBtn').classList.toggle('hidden',state.user.role!=='admin');
    ['quickAddBtn','historyAddBtn'].forEach(id=>$(id).classList.toggle('hidden',state.user.role==='viewer'));
    $('paidByInputWrap').classList.toggle('hidden',state.user.role==='admin'); $('paidBySelectWrap').classList.toggle('hidden',state.user.role!=='admin');
    $('expensePaidBy').value=state.user.name;
    $('todayLabel').textContent=new Date().toLocaleDateString('en-PK',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
    fillFilters(); renderAll(); navigate('dashboard');
  } catch(err) { sessionStorage.removeItem('familyToken');state.token='';$('loginView').classList.remove('hidden');$('appView').classList.add('hidden'); }
}
$('loginForm').addEventListener('submit',async e=>{
  e.preventDefault();const btn=e.submitter;setBusy(btn,true,'Signing in…');
  try {
    const data=await apiWithoutToken('login',{username:$('loginUsername').value,password:$('loginPassword').value});
    state.token=data.token;sessionStorage.setItem('familyToken',state.token);$('loginPassword').value='';
    await startApp();toast('Welcome back, '+data.user.name+'.');
  } catch(err){toast(err.message,true)} finally{setBusy(btn,false)}
});
async function apiWithoutToken(action,payload={}) {
  const response=await fetch(API_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...payload})});
  const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Request failed.');return result.data;
}
async function logout(callServer=true) {
  if(callServer&&state.token){try{await api('logout')}catch{}}
  state.token='';state.user=null;sessionStorage.removeItem('familyToken');$('appView').classList.add('hidden');$('loginView').classList.remove('hidden');
}
$('logoutBtn').addEventListener('click',()=>logout());
$('menuBtn').addEventListener('click',()=>$('sidebar').classList.toggle('open'));
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.page)));
document.querySelectorAll('[data-goto]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.goto)));
function navigate(page){
  state.currentPage=page;
  document.querySelectorAll('.page').forEach(p=>p.classList.add('hidden'));
  $(page+'Page').classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  $('pageTitle').textContent=({dashboard:'Dashboard',history:'Expense history',events:'Family events',brothers:'Brother contributions',reports:'Reports & exports'})[page];
  $('sidebar').classList.remove('open');
  if(page==='reports')generateReport(); if(page==='events')renderEvents();
}
function totals(){return state.expenses.reduce((a,e)=>{a.total+=Number(e.amount)||0;a.count++;a.by[e.paidBy]=(a.by[e.paidBy]||0)+(Number(e.amount)||0);return a},{total:0,count:0,by:{}})}
function renderAll(){renderDashboard();renderHistory();renderBrothers();fillReportUsers();fillExpenseEventOptions();renderEvents()}
function renderDashboard(){
  const contributors=contributorUsers();
  const t=totals(), top=contributors.map(u=>({...u,total:t.by[u.username]||0})).sort((a,b)=>b.total-a.total)[0] || {name:'—',total:0};
  const stats=[
    ['Total contributions',money(t.total),'Sum of recorded payments','◈'],
    ['Transactions',t.count.toLocaleString('en-PK'),'All family entries','▤'],
    ...contributors.map(u=>[u.name,money(t.by[u.username]||0),'Actual recorded contribution','♧'])
  ];
  $('statsGrid').innerHTML=stats.map(s=>`<div class="stat-card"><div class="stat-top"><span>${s[0]}</span><span class="stat-icon">${s[3]}</span></div><div class="stat-value">${s[1]}</div><div class="stat-sub">${s[2]}</div></div>`).join('');
  const labels=contributors.map(u=>u.name), values=contributors.map(u=>t.by[u.username]||0);
  drawChart('brotherChart','bar',labels,values,'Contribution (PKR)');
  const months=[];const now=new Date();for(let i=5;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);months.push({key:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'),label:d.toLocaleDateString('en-PK',{month:'short'})+' '+String(d.getFullYear()).slice(-2)})}
  const monthly=months.map(m=>state.expenses.filter(e=>e.date.startsWith(m.key)).reduce((s,e)=>s+Number(e.amount),0));
  drawChart('monthlyChart','line',months.map(m=>m.label),monthly,'Monthly total (PKR)');
  const currentMonth=today().slice(0,7), selectedType=$('dashboardExpenseType').value;
  const monthItems=state.expenses.filter(e=>e.date.startsWith(currentMonth)&&(e.expenseType||'General')===selectedType);
  const typeLabel=selectedType==='Event'?'family event':'general expense';
  $('monthlyPeopleLabel').textContent=`${selectedType==='Event'?'Family event':'General expense'} payments recorded in ${new Date().toLocaleDateString('en-PK',{month:'long',year:'numeric'})}`;
  $('monthlyPeopleTable').innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>Person</th><th>Transactions</th><th>Monthly contribution</th><th>Share of ${typeLabel}</th></tr></thead><tbody>${contributors.map(u=>{const own=monthItems.filter(e=>e.paidBy===u.username),sum=own.reduce((s,e)=>s+Number(e.amount||0),0),monthTotal=monthItems.reduce((s,e)=>s+Number(e.amount||0),0);return `<tr><td><div class="person-cell"><span class="tiny-avatar">${initials(u.name)}</span>${escapeHtml(u.name)}</div></td><td>${own.length}</td><td class="amount">${money(sum)}</td><td>${monthTotal?(sum/monthTotal*100).toFixed(1):'0.0'}%</td></tr>`}).join('')}</tbody></table></div>`;
  $('recentTable').innerHTML=tableHTML(state.expenses.slice(0,6),false);
  const max=t.total?Math.max(...values):0;
  $('contributionSnapshot').innerHTML=contributors.map((u,i)=>{const v=values[i],pct=t.total?v/t.total*100:0;return `<div class="snapshot-item"><span class="snapshot-name">${escapeHtml(u.name)}</span><span class="snapshot-value">${money(v)} · ${pct.toFixed(1)}%</span><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div></div>`}).join('');
  $('topContributor').textContent=max>0?'★ Highest contribution: '+top.name+' · '+money(max):'No contributions recorded yet.';
  const categories={};state.expenses.forEach(e=>{const k=e.category||'Other';categories[k]=(categories[k]||0)+Number(e.amount||0)});
  const categoryTotal=Object.values(categories).reduce((a,b)=>a+b,0);
  $('categoryBreakdown').innerHTML=Object.entries(categories).sort((a,b)=>b[1]-a[1]).map(([name,value])=>{
    const pct=categoryTotal?value/categoryTotal*100:0;
    return `<div class="snapshot-item"><span class="snapshot-name">${escapeHtml(name)}</span><span class="snapshot-value">${money(value)}</span><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div></div>`;
  }).join('')||'<div class="empty-state">No category data yet.</div>';
}
$('dashboardExpenseType').addEventListener('change',renderDashboard);
function drawChart(id,type,labels,values,label){
  if(state.charts[id])state.charts[id].destroy();
  const ctx=$(id).getContext('2d');
  state.charts[id]=new Chart(ctx,{type,data:{labels,datasets:[{label,data:values,backgroundColor:type==='line'?'rgba(21,150,106,.12)':'rgba(21,150,106,.78)',borderColor:'#15966a',borderWidth:2,borderRadius:type==='bar'?6:0,tension:.35,fill:type==='line',pointRadius:3}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>money(c.raw)}}},scales:{x:{grid:{display:false},ticks:{font:{size:10}}},y:{beginAtZero:true,grid:{color:'#edf1f4'},ticks:{font:{size:9},callback:v=>new Intl.NumberFormat('en-PK',{notation:'compact'}).format(v)}}}}});
}
function tableHTML(items,actions=true){
  if(!items.length)return '<div class="empty-state">No transactions found.</div>';
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Purpose</th><th>Paid by</th><th>Category</th><th>Amount</th>${actions?'<th>Actions</th>':''}</tr></thead><tbody>${items.map(e=>`<tr><td>${escapeHtml(e.date)}</td><td><strong>${escapeHtml(e.purpose)}</strong>${e.note?`<div class="text-xs text-slate-400 mt-1">${escapeHtml(e.note)}</div>`:''}</td><td><div class="person-cell"><span class="tiny-avatar">${initials(e.paidByName)}</span>${escapeHtml(e.paidByName)}</div></td><td><span class="pill">${escapeHtml(e.expenseType==='Event'?'Event: '+(e.eventName||'Event'): 'General')}</span><div class="text-xs text-slate-400">${escapeHtml(e.category)}</div></td><td class="amount">${money(e.amount)}</td>${actions?`<td><div class="table-actions">${canManage(e)?`<button class="icon-btn" data-edit="${escapeHtml(e.id)}">Edit</button><button class="icon-btn" data-delete="${escapeHtml(e.id)}">Delete</button>`:'—'}</div></td>`:''}</tr>`).join('')}</tbody></table></div>`;
}
function canManage(e){return state.user&&(state.user.role==='admin'||(state.user.role==='brother'&&state.user.username===e.paidBy))}
function fillFilters(){
  $('brotherFilter').innerHTML='<option value="">All brothers</option>'+contributorUsers().map(u=>`<option value="${escapeHtml(u.username)}">${escapeHtml(u.name)}</option>`).join('');
  $('categoryFilter').innerHTML='<option value="">All categories</option>'+CATEGORIES.map(c=>`<option>${c}</option>`).join('');
  const years=[...new Set([today().slice(0,4),...state.expenses.map(e=>e.date.slice(0,4)).filter(Boolean)])].sort().reverse();
  $('yearFilter').innerHTML='<option value="">Select year</option>'+years.map(y=>`<option>${y}</option>`).join('');
  $('monthFilter').value=today().slice(0,7);
  $('yearFilter').value=years.includes(today().slice(0,4))?today().slice(0,4):'';
}
function filteredExpenses(){
  const q=$('searchInput').value.toLowerCase(),from=$('fromDate').value,to=$('toDate').value,brother=$('brotherFilter').value,cat=$('categoryFilter').value,period=$('periodFilter').value,month=$('monthFilter').value,year=$('yearFilter').value;
  return state.expenses.filter(e=>(!q||(e.purpose+' '+e.note).toLowerCase().includes(q))&&(!from||e.date>=from)&&(!to||e.date<=to)&&(!brother||e.paidBy===brother)&&(!cat||e.category===cat)&&(!period||period==='monthly'&&!month||period==='yearly'&&!year||(period==='monthly'&&e.date.startsWith(month))||(period==='yearly'&&e.date.startsWith(year))));
}
function renderHistory(){$('historyTable').innerHTML=tableHTML(filteredExpenses(),true);bindTableActions()}
function updatePeriodFilters(){const p=$('periodFilter').value;$('monthFilter').classList.toggle('hidden',p!=='monthly');$('yearFilter').classList.toggle('hidden',p!=='yearly');renderHistory()}
['searchInput','fromDate','toDate','monthFilter'].forEach(id=>$(id).addEventListener('input',renderHistory));
['brotherFilter','categoryFilter','yearFilter'].forEach(id=>$(id).addEventListener('change',renderHistory));
$('periodFilter').addEventListener('change',updatePeriodFilters);
$('clearFilters').addEventListener('click',()=>{['searchInput','fromDate','toDate','brotherFilter','categoryFilter'].forEach(id=>$(id).value='');$('periodFilter').value='';$('monthFilter').value=today().slice(0,7);updatePeriodFilters()});
function bindTableActions(){
  document.querySelectorAll('[data-edit]').forEach(b=>b.addEventListener('click',()=>openEdit(b.dataset.edit)));
  document.querySelectorAll('[data-delete]').forEach(b=>b.addEventListener('click',()=>{state.deleteId=b.dataset.delete;showModal('confirmModal')}));
}
function renderBrothers(){
  const t=totals();
  $('brotherCards').innerHTML=contributorUsers().map(u=>{
    const own=state.expenses.filter(e=>e.paidBy===u.username),sum=t.by[u.username]||0;
    const currentMonth=t.by[u.username]||0;
    const month=own.filter(e=>e.date.slice(0,7)===today().slice(0,7)).reduce((s,e)=>s+e.amount,0);
    return `<article class="brother-card"><div class="brother-card-head"><div class="avatar">${initials(u.name)}</div><div><h3>${escapeHtml(u.name)}</h3><p>${escapeHtml(u.username)}</p></div></div><div class="brother-total">${money(sum)}</div><div class="brother-metrics"><div><div class="metric-label">Transactions</div><div class="metric-value">${own.length}</div></div><div><div class="metric-label">Share of total</div><div class="metric-value">${t.total?(sum/t.total*100).toFixed(1):'0.0'}%</div></div><div><div class="metric-label">This month</div><div class="metric-value">${money(month)}</div></div><div><div class="metric-label">Average payment</div><div class="metric-value">${money(own.length?sum/own.length:0)}</div></div></div></article>`;
  }).join('');
}
function fillReportUsers(){$('reportBrother').innerHTML=contributorUsers().map(u=>`<option value="${escapeHtml(u.username)}">${escapeHtml(u.name)}</option>`).join('')}
function reportControls(){
  const type=$('reportType').value;
  $('reportPeriodWrap').classList.toggle('hidden',type!=='monthly');
  $('reportYearWrap').classList.toggle('hidden',type!=='yearly');
  $('reportBrotherWrap').classList.toggle('hidden',type!=='brother');
}
$('reportType').addEventListener('change',()=>{reportControls();generateReport()});
$('reportPeriod').value=today().slice(0,7);$('reportYear').value=new Date().getFullYear();
$('runReportBtn').addEventListener('click',generateReport);
function generateReport(){
  if(!$('reportType'))return;
  reportControls();
  const type=$('reportType').value;let items=state.expenses.slice(),title='',subtitle='';
  if(type==='monthly'){const p=$('reportPeriod').value||today().slice(0,7);items=items.filter(e=>e.date.startsWith(p));title='Monthly contribution report';subtitle=p}
  if(type==='yearly'){const y=$('reportYear').value||new Date().getFullYear();items=items.filter(e=>e.date.startsWith(String(y)));title='Yearly contribution report';subtitle=String(y)}
  if(type==='brother'){const id=$('reportBrother').value;items=items.filter(e=>e.paidBy===id);title='Individual brother report';subtitle=(state.users.find(u=>u.username===id)||{}).name||''}
  if(type==='purpose'){title='Purpose and category report';subtitle='Grouped by category'}
  const total=items.reduce((s,e)=>s+e.amount,0);
  $('reportTitle').textContent=title;$('reportSubtitle').textContent=subtitle;
  $('reportSummary').innerHTML=[['Total contributions',money(total)],['Transactions',items.length],['Average transaction',money(items.length?total/items.length:0)]].map(x=>`<div class="stat-card"><div class="stat-top">${x[0]}</div><div class="stat-value">${x[1]}</div></div>`).join('');
  if(type==='purpose'){
    const groups={};items.forEach(e=>{const key=e.purpose||'Unspecified';groups[key]=(groups[key]||0)+e.amount});
    $('reportTable').innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>Expense purpose</th><th>Total contributions</th><th>Share</th></tr></thead><tbody>${Object.entries(groups).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`<tr><td>${escapeHtml(k)}</td><td class="amount">${money(v)}</td><td>${total?(v/total*100).toFixed(1):0}%</td></tr>`).join('')||'<tr><td colspan="3">No data</td></tr>'}</tbody></table></div>`;
  }else $('reportTable').innerHTML=tableHTML(items,false);
  state.reportItems=items;
}
$('exportBtn').addEventListener('click',()=>{
  const items=state.reportItems||state.expenses;const rows=[['ID','Purpose','Amount PKR','Date','Paid By','Category','Note'],...items.map(e=>[e.id,e.purpose,e.amount,e.date,e.paidByName,e.category,e.note])];
  const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
  const blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='family-contributions-'+today()+'.csv';a.click();URL.revokeObjectURL(url);
});
function openAdd(){
  if(isViewer()){toast('This account is view-only.',true);return;}
  $('expenseForm').reset();$('expenseId').value='';$('expenseDate').value=today();$('expensePaidBy').value=state.user.name; $('expenseType').value='General'; $('expenseEventWrap').classList.add('hidden'); $('expenseEvent').required=false; $('paidByInputWrap').classList.toggle('hidden',state.user.role==='admin'); $('paidBySelectWrap').classList.toggle('hidden',state.user.role!=='admin');
  $('expenseModalTitle').textContent='Add an expense';$('saveExpenseBtn').textContent='Save transaction';showModal('expenseModal');
}
function openEdit(id){
  if(isViewer())return;
  const e=state.expenses.find(x=>x.id===id);if(!e||!canManage(e))return;
  $('expenseId').value=e.id;$('expensePurpose').value=e.purpose;$('expenseAmount').value=e.amount;$('expenseDate').value=e.date;
  $('expensePaidBy').value=e.paidByName;$('expenseCategory').value=e.category;$('expenseNote').value=e.note; $('expenseType').value=e.expenseType||'General'; $('expenseEvent').value=e.eventId||''; $('expenseEventWrap').classList.toggle('hidden',e.expenseType!=='Event'); $('expenseEvent').required=e.expenseType==='Event'; if(state.user.role==='admin')$('expensePaidBySelect').value=e.paidBy;
  $('expenseModalTitle').textContent='Edit transaction';$('saveExpenseBtn').textContent='Save changes';showModal('expenseModal');
}
$('quickAddBtn').addEventListener('click',openAdd);$('historyAddBtn').addEventListener('click',openAdd);
$('expenseForm').addEventListener('submit',async e=>{
  e.preventDefault();const btn=$('saveExpenseBtn');setBusy(btn,true,'Saving…');
  const data={id:$('expenseId').value,purpose:$('expensePurpose').value,amount:$('expenseAmount').value,date:$('expenseDate').value,category:$('expenseCategory').value,note:$('expenseNote').value,expenseType:$('expenseType').value,eventId:$('expenseType').value==='Event' ? $('expenseEvent').value : ''}; if(state.user.role==='admin')data.paidBy=$('expensePaidBySelect').value;
  try{await api(data.id?'updateExpense':'addExpense',{expense:data});await refreshData();hideModal('expenseModal');toast(data.id?'Transaction updated.':'Contribution recorded.')}
  catch(err){toast(err.message,true)}finally{setBusy(btn,false)}
});
$('confirmDeleteBtn').addEventListener('click',async()=>{
  try{await api('deleteExpense',{id:state.deleteId});await refreshData();hideModal('confirmModal');toast('Transaction deleted.')}
  catch(err){toast(err.message,true)}
});
async function refreshData(){const data=await api('bootstrap');state.users=data.users;state.expenses=data.expenses;state.events=data.events||[];fillFilters();renderAll()}
$('passwordBtn').addEventListener('click',()=>showModal('passwordModal'));
$('passwordForm').addEventListener('submit',async e=>{
  e.preventDefault();try{await api('changePassword',{currentPassword:$('currentPassword').value,newPassword:$('newPassword').value});hideModal('passwordModal');$('passwordForm').reset();toast('Password changed successfully.')}
  catch(err){toast(err.message,true)}
});
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>hideModal(b.dataset.close)));
document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.modal').forEach(m=>m.classList.add('hidden'))});
if(state.token)startApp();


// Family events: event creation/editing is shown only to admins; backend checks permissions again.
function fillExpenseEventOptions(){
  const select=$('expenseEvent'); if(!select)return;
  const available=state.events.filter(ev=>ev.status==='Active'||state.user?.role==='admin');
  select.innerHTML='<option value="">Select an event</option>'+available.map(ev=>`<option value="${escapeHtml(ev.eventId)}">${escapeHtml(ev.eventName)} · ${escapeHtml(ev.status)}</option>`).join('');
  if(state.user?.role==='admin')$('expensePaidBySelect').innerHTML=contributorUsers().map(u=>`<option value="${escapeHtml(u.username)}">${escapeHtml(u.name)}</option>`).join('');
}
function renderEvents(){
  const grid=$('eventsGrid'); if(!grid)return;
  const selectedYear=$('eventYearFilter').value;
  const eventYears=[...new Set(state.events.map(ev=>String(ev.eventDate||'').slice(0,4)).filter(Boolean))].sort().reverse();
  $('eventYearFilter').innerHTML='<option value="">All years</option>'+eventYears.map(y=>`<option>${y}</option>`).join('');
  $('eventYearFilter').value=eventYears.includes(selectedYear)?selectedYear:'';
  const q=$('eventSearch').value.trim().toLowerCase(),status=$('eventStatusFilter').value,year=$('eventYearFilter').value;
  const visible=state.events.filter(ev=>(!q||(ev.eventName+' '+ev.description+' '+ev.location).toLowerCase().includes(q))&&(!status||ev.status===status)&&(!year||String(ev.eventDate).startsWith(year)));
  if(!visible.length){grid.innerHTML=`<div class="empty-state">${state.events.length?'No events match these filters.':'No family events have been created yet.'}</div>`;return;}
  grid.innerHTML=visible.map(ev=>{const items=state.expenses.filter(e=>e.eventId===ev.eventId),total=items.reduce((a,e)=>a+Number(e.amount||0),0);const contributors={};items.forEach(e=>contributors[e.paidByName]=(contributors[e.paidByName]||0)+Number(e.amount||0));
    return `<article class="brother-card"><div class="brother-card-head"><div class="avatar">✦</div><div><h3>${escapeHtml(ev.eventName)}</h3><p>${escapeHtml(ev.eventDate)} · ${escapeHtml(ev.location||'Location not set')}</p></div></div><span class="pill">${escapeHtml(ev.status)}</span><p class="text-sm text-slate-500 mt-3">${escapeHtml(ev.description||'')}</p><div class="brother-total">${money(total)}</div><div class="metric-label">${items.length} contributions recorded</div><div class="snapshot-list mt-3">${Object.entries(contributors).map(([n,v])=>`<div class="snapshot-item"><span>${escapeHtml(n)}</span><strong>${money(v)}</strong></div>`).join('')||'<div class="text-xs text-slate-400">No contributions yet.</div>'}</div><div class="modal-actions mt-4">${state.user.role!=='viewer'?`<button class="btn-light" data-event-contribute="${escapeHtml(ev.eventId)}" ${ev.status!=='Active'&&state.user.role!=='admin'?'disabled':''}>Add contribution</button>`:''}${state.user.role==='admin'?`<button class="btn-light" data-event-edit="${escapeHtml(ev.eventId)}">Edit</button><button class="btn-light" data-event-archive="${escapeHtml(ev.eventId)}">Archive</button>`:''}</div><div class="mt-3">${tableHTML(items,false)}</div></article>`;
  }).join('');
  document.querySelectorAll('[data-event-contribute]').forEach(btn=>btn.addEventListener('click',()=>{openAdd();$('expenseType').value='Event';$('expenseEventWrap').classList.remove('hidden');$('expenseEvent').required=true;$('expenseEvent').value=btn.dataset.eventContribute;}));
  document.querySelectorAll('[data-event-edit]').forEach(btn=>btn.addEventListener('click',()=>openEventEdit(btn.dataset.eventEdit)));
  document.querySelectorAll('[data-event-archive]').forEach(btn=>btn.addEventListener('click',async()=>{if(!confirm('Archive this event? Its history will remain in the expense ledger.'))return;try{await api('archiveEvent',{eventId:btn.dataset.eventArchive});await refreshData();toast('Event archived.')}catch(err){toast(err.message,true)}}));
}
$('eventSearch')?.addEventListener('input',renderEvents);
['eventStatusFilter','eventYearFilter'].forEach(id=>$(id)?.addEventListener('change',renderEvents));
$('clearEventFilters')?.addEventListener('click',()=>{$('eventSearch').value='';$('eventStatusFilter').value='';$('eventYearFilter').value='';renderEvents()});
$('expenseType')?.addEventListener('change',()=>{const isEvent=$('expenseType').value==='Event';$('expenseEventWrap').classList.toggle('hidden',!isEvent);$('expenseEvent').required=isEvent;});
$('createEventBtn')?.addEventListener('click',()=>{ if(state.user?.role!=='admin')return; $('eventForm').reset();$('eventId').value='';$('eventDate').value=today();$('eventStatus').value='Upcoming';$('eventModalTitle').textContent='Create family event';showModal('eventModal'); });
function openEventEdit(id){const ev=state.events.find(x=>x.eventId===id);if(!ev)return;$('eventId').value=ev.eventId;$('eventName').value=ev.eventName;$('eventDescription').value=ev.description;$('eventDate').value=ev.eventDate;$('eventLocation').value=ev.location;$('eventStatus').value=ev.status;$('eventModalTitle').textContent='Edit family event';showModal('eventModal');}
$('eventForm')?.addEventListener('submit',async e=>{e.preventDefault();const data={eventId:$('eventId').value,eventName:$('eventName').value,description:$('eventDescription').value,eventDate:$('eventDate').value,location:$('eventLocation').value,status:$('eventStatus').value};try{await api(data.eventId?'updateEvent':'createEvent',{event:data});hideModal('eventModal');await refreshData();toast(data.eventId?'Event updated.':'Event created.');}catch(err){toast(err.message,true)}});
