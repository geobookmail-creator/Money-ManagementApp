/**
 * Family Expense & Contribution Tracker — Google Apps Script API
 * Deploy as a Web App: Execute as Me; access: Anyone.
 *
 * IMPORTANT:
 * 1. Set SPREADSHEET_ID in Script Properties (or leave blank to auto-create).
 * 2. Run setupFamilyTracker() once from the Apps Script editor.
 * 3. Set the four brother names and initial passwords in BROTHERS below before setup.
 * 4. Change passwords after first login using the app's Users panel (admin only).
 */

const APP = {
  spreadsheetProperty: 'SPREADSHEET_ID',
  sessionTtlSeconds: 21600,
  sheets: {
    expenses: 'Expenses',
    users: 'Users'
  }
};

// EDIT THESE FOUR NAMES AND TEMPORARY PASSWORDS BEFORE FIRST RUN.
// Passwords are stored as salted SHA-256 hashes, never as plain text.
const BROTHERS = [
  { username: 'brother1', name: 'Brother 1', password: 'ChangeMe-1!' },
  { username: 'brother2', name: 'Brother 2', password: 'ChangeMe-2!' },
  { username: 'brother3', name: 'Brother 3', password: 'ChangeMe-3!' },
  { username: 'brother4', name: 'Brother 4', password: 'ChangeMe-4!' }
];

const EXPENSE_HEADERS = [
  'ID', 'Purpose', 'Amount', 'Date', 'PaidBy', 'Category', 'Note',
  'CreatedAt', 'UpdatedAt'
];
const USER_HEADERS = [
  'Username', 'Name', 'PasswordHash', 'Salt', 'Role', 'Active', 'CreatedAt'
];

function doGet() {
  return json_({ ok: true, service: 'Family Expense Tracker API', version: '1.0' });
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const request = JSON.parse(raw);
    const action = String(request.action || '');
    let result;

    if (action === 'login') {
      result = login_(request.username, request.password);
    } else if (action === 'logout') {
      result = logout_(request.token);
    } else {
      const user = authenticate_(request.token);
      if (action === 'bootstrap') result = bootstrap_(user);
      else if (action === 'addExpense') result = addExpense_(user, request.expense || {});
      else if (action === 'updateExpense') result = updateExpense_(user, request.expense || {});
      else if (action === 'deleteExpense') result = deleteExpense_(user, request.id);
      else if (action === 'changePassword') result = changePassword_(user, request.currentPassword, request.newPassword);
      else if (action === 'listUsers') result = listUsers_(user);
      else if (action === 'updateUser') result = updateUser_(user, request.user || {});
      else throw new Error('Unknown action.');
    }
    return json_({ ok: true, data: result });
  } catch (err) {
    return json_({ ok: false, error: safeMessage_(err) });
  }
}

function setupFamilyTracker() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty(APP.spreadsheetProperty);
  let ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create('Family Expense & Contribution Tracker');
    id = ss.getId();
    props.setProperty(APP.spreadsheetProperty, id);
  }

  ensureSheet_(ss, APP.sheets.expenses, EXPENSE_HEADERS);
  const usersSheet = ensureSheet_(ss, APP.sheets.users, USER_HEADERS);

  const existing = usersSheet.getLastRow() > 1
    ? usersSheet.getRange(2, 1, usersSheet.getLastRow() - 1, USER_HEADERS.length).getValues()
    : [];
  const existingNames = new Set(existing.map(r => String(r[0]).toLowerCase()));

  BROTHERS.forEach((brother, index) => {
    if (!existingNames.has(brother.username.toLowerCase())) {
      const salt = Utilities.getUuid().replace(/-/g, '');
      usersSheet.appendRow([
        brother.username, brother.name, hashPassword_(brother.password, salt),
        salt, index === 0 ? 'admin' : 'brother', true, new Date().toISOString()
      ]);
    }
  });

  [APP.sheets.expenses, APP.sheets.users].forEach(name => {
    const sh = ss.getSheetByName(name);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#eaf0f7');
    sh.autoResizeColumns(1, sh.getLastColumn());
  });

  Logger.log('Setup complete. Spreadsheet: ' + ss.getUrl());
  Logger.log('Spreadsheet ID saved in Script Properties.');
  Logger.log('Initial usernames: brother1, brother2, brother3, brother4. Change temporary passwords immediately.');
  return ss.getUrl();
}

function login_(username, password) {
  username = String(username || '').trim().toLowerCase();
  password = String(password || '');
  if (!username || !password) throw new Error('Enter username and password.');

  const user = findUser_(username);
  if (!user || !user.active || hashPassword_(password, user.salt) !== user.passwordHash) {
    Utilities.sleep(500);
    throw new Error('Invalid username or password.');
  }

  const token = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('session:' + token, JSON.stringify({
    username: user.username, issuedAt: Date.now()
  }), APP.sessionTtlSeconds);

  return {
    token: token,
    user: { username: user.username, name: user.name, role: user.role }
  };
}

function authenticate_(token) {
  token = String(token || '');
  if (!token || token.length < 40) throw new Error('Session expired. Please log in again.');
  const cached = CacheService.getScriptCache().get('session:' + token);
  if (!cached) throw new Error('Session expired. Please log in again.');
  const session = JSON.parse(cached);
  const user = findUser_(session.username);
  if (!user || !user.active) throw new Error('Account is inactive.');
  return user;
}

function logout_(token) {
  if (token) CacheService.getScriptCache().remove('session:' + String(token));
  return { loggedOut: true };
}

function bootstrap_(user) {
  const expenses = readExpenses_();
  const users = readUsers_().filter(u => u.active);
  return {
    currentUser: { username: user.username, name: user.name, role: user.role },
    users: users.map(u => ({ username: u.username, name: u.name, role: u.role })),
    expenses: expenses
  };
}

function addExpense_(user, data) {
  const purpose = cleanText_(data.purpose, 120);
  const amount = Number(data.amount);
  const date = String(data.date || '');
  const category = cleanText_(data.category || 'Other', 60);
  const note = cleanText_(data.note || '', 500);
  if (!purpose) throw new Error('Expense purpose is required.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) throw new Error('Enter a valid amount greater than zero.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T00:00:00').getTime())) throw new Error('Select a valid expense date.');

  const now = new Date().toISOString();
  const id = Utilities.getUuid();
  const sheet = getSheet_(APP.sheets.expenses);
  sheet.appendRow([id, purpose, amount, date, user.username, category, note, now, now]);
  return { id: id };
}

function updateExpense_(user, data) {
  const id = String(data.id || '');
  const record = findExpenseRow_(id);
  if (!record) throw new Error('Transaction not found.');
  if (user.role !== 'admin' && record.values[4] !== user.username) {
    throw new Error('You can only edit transactions you recorded.');
  }

  const purpose = cleanText_(data.purpose, 120);
  const amount = Number(data.amount);
  const date = String(data.date || '');
  const category = cleanText_(data.category || 'Other', 60);
  const note = cleanText_(data.note || '', 500);
  if (!purpose) throw new Error('Expense purpose is required.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) throw new Error('Enter a valid amount greater than zero.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T00:00:00').getTime())) throw new Error('Select a valid expense date.');

  const row = record.row;
  const originalPaidBy = record.values[4]; // Never allow client to change the actual payer.
  getSheet_(APP.sheets.expenses).getRange(row, 2, 1, 8).setValues([[
    purpose, amount, date, originalPaidBy, category, note,
    record.values[7], new Date().toISOString()
  ]]);
  return { updated: true };
}

function deleteExpense_(user, id) {
  const record = findExpenseRow_(String(id || ''));
  if (!record) throw new Error('Transaction not found.');
  if (user.role !== 'admin' && record.values[4] !== user.username) {
    throw new Error('You can only delete transactions you recorded.');
  }
  getSheet_(APP.sheets.expenses).deleteRow(record.row);
  return { deleted: true };
}

function changePassword_(user, currentPassword, newPassword) {
  const sh = getSheet_(APP.sheets.users);
  const record = findUserRow_(user.username);
  if (!record) throw new Error('User not found.');
  if (hashPassword_(String(currentPassword || ''), record.values[3]) !== record.values[2]) {
    throw new Error('Current password is incorrect.');
  }
  validatePassword_(newPassword);
  const salt = Utilities.getUuid().replace(/-/g, '');
  sh.getRange(record.row, 3, 1, 2).setValues([[hashPassword_(newPassword, salt), salt]]);
  return { changed: true };
}

function listUsers_(user) {
  requireAdmin_(user);
  return readUsers_().map(u => ({
    username: u.username, name: u.name, role: u.role, active: u.active
  }));
}

function updateUser_(admin, data) {
  requireAdmin_(admin);
  const username = String(data.username || '').trim().toLowerCase();
  const record = findUserRow_(username);
  if (!record) throw new Error('User not found.');
  const name = cleanText_(data.name, 80);
  if (!name) throw new Error('Name is required.');
  const active = data.active === true;
  const role = data.role === 'admin' ? 'admin' : 'brother';
  if (username === admin.username && !active) throw new Error('You cannot deactivate your own account.');
  getSheet_(APP.sheets.users).getRange(record.row, 2, 1, 5).setValues([[
    name, record.values[2], record.values[3], role, active
  ]]);
  if (data.newPassword) {
    validatePassword_(data.newPassword);
    const salt = Utilities.getUuid().replace(/-/g, '');
    getSheet_(APP.sheets.users).getRange(record.row, 3, 1, 2)
      .setValues([[hashPassword_(data.newPassword, salt), salt]]);
  }
  return { updated: true };
}

function readExpenses_() {
  const sh = getSheet_(APP.sheets.expenses);
  if (sh.getLastRow() < 2) return [];
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, EXPENSE_HEADERS.length).getValues();
  const users = new Map(readUsers_().map(u => [u.username, u.name]));
  return values.filter(r => r[0]).map(r => ({
    id: String(r[0]), purpose: String(r[1]), amount: Number(r[2]),
    date: normalizeDate_(r[3]), paidBy: String(r[4]),
    paidByName: users.get(String(r[4])) || String(r[4]),
    category: String(r[5] || 'Other'), note: String(r[6] || ''),
    createdAt: String(r[7] || ''), updatedAt: String(r[8] || '')
  })).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

function readUsers_() {
  const sh = getSheet_(APP.sheets.users);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, USER_HEADERS.length).getValues()
    .filter(r => r[0]).map(r => ({
      username: String(r[0]), name: String(r[1]), passwordHash: String(r[2]),
      salt: String(r[3]), role: String(r[4]), active: r[5] === true || String(r[5]).toLowerCase() === 'true'
    }));
}

function findUser_(username) {
  return readUsers_().find(u => u.username.toLowerCase() === String(username).toLowerCase()) || null;
}
function findUserRow_(username) {
  const sh = getSheet_(APP.sheets.users);
  if (sh.getLastRow() < 2) return null;
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, USER_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]).toLowerCase() === username.toLowerCase()) return { row: i + 2, values: values[i] };
  }
  return null;
}
function findExpenseRow_(id) {
  const sh = getSheet_(APP.sheets.expenses);
  if (sh.getLastRow() < 2) return null;
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === id) {
      return { row: i + 2, values: sh.getRange(i + 2, 1, 1, EXPENSE_HEADERS.length).getValues()[0] };
    }
  }
  return null;
}

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(headers);
  else {
    const current = sh.getRange(1, 1, 1, headers.length).getValues()[0];
    if (headers.some((h, i) => current[i] !== h)) throw new Error('Unexpected header structure in ' + name + ' sheet.');
  }
  return sh;
}
function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(APP.spreadsheetProperty);
  if (!id) throw new Error('Run setupFamilyTracker() in Apps Script first.');
  return SpreadsheetApp.openById(id);
}
function getSheet_(name) {
  const sh = getSpreadsheet_().getSheetByName(name);
  if (!sh) throw new Error('Missing sheet: ' + name + '. Run setupFamilyTracker().');
  return sh;
}
function hashPassword_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}
function validatePassword_(password) {
  password = String(password || '');
  if (password.length < 10) throw new Error('Password must be at least 10 characters.');
  if (password.length > 128) throw new Error('Password is too long.');
}
function cleanText_(value, max) {
  return String(value == null ? '' : value).replace(/[<>]/g, '').trim().slice(0, max);
}
function normalizeDate_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(value || '').slice(0, 10);
}
function requireAdmin_(user) {
  if (user.role !== 'admin') throw new Error('Administrator permission required.');
}
function safeMessage_(err) {
  const msg = err && err.message ? err.message : 'Something went wrong.';
  return String(msg).slice(0, 240);
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
