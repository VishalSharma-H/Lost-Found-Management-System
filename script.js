/**
 * Lost & Found Management System - Bennett University (Milestone 2)
 * Course: Computational Thinking and Programming (2026CSAE100)
 *
 * Vanilla JavaScript + localStorage. Matching rules mirror the Python tracker
 * (lost_and_found_v2.py): 11-point score, threshold 6.
 * NOTE: the staff password below is a classroom demo - client-side code
 * cannot provide real security.
 */
const STORAGE_KEY = 'bu_lost_found_records';
const STAFF_KEY = 'bu_lf_staff';
const STAFF_PASSWORD = 'staff@bennett';      // default password
const PASSWORD_KEY = 'bu_lf_staff_password'; // new password saved here after a reset
const SECURITY_ANSWER = 'prashant sir';      // answer to the "Forgot password?" question
const MATCH_THRESHOLD = 6;
const MAX_SCORE = 11;

let items = [];
let messageTarget = null;  // item id the message form is for
let currentFilter = 'all';
let currentCategory = 'all';
let currentSort = 'newest';
let currentSearchQuery = '';
let pendingAction = null;   // { type: 'return' | 'delete', id }
let editing = null;         // { id, prefix }
let isStaff = false;

const $ = (id) => document.getElementById(id);

/* ============================ 1. Storage ============================ */
function normalize(item) {
  return { category: 'other', date: '', photo: '', ...item };
}

function loadRecords() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.map(normalize) : [];
  } catch (error) {
    console.error('Error loading records:', error);
    return [];
  }
}

function saveRecords() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    return true;
  } catch (error) {
    console.error('Error saving records:', error);
    showToast('Could not save (browser storage full?). Try removing photos.', 'error');
    return false;
  }
}

function getStaffPassword() {
  try { return localStorage.getItem(PASSWORD_KEY) || STAFF_PASSWORD; }
  catch (error) { return STAFF_PASSWORD; }
}

function getNextItemId() {
  return items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
}

/* ============================ 2. Helpers ============================ */
function escapeHtml(str) {
  if (str === undefined || str === null) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function todayISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function daysAgoISO(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function formatDate(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('-') : 'n/a';
}

function isValidContact(val) {
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
  const phone = /^\+?[0-9]{7,15}$/.test(val.replace(/[\s\-()]/g, ''));
  return email || phone;
}

/** Public visitors only see a masked contact; staff see everything. */
function contactText(item) {
  if (isStaff) return item.contact;
  const c = item.contact || '';
  if (c.includes('@')) {
    const [user, domain] = c.split('@');
    return `${user[0]}***@${domain}`;
  }
  return c.length > 4 ? `${c.slice(0, 2)}${'*'.repeat(c.length - 4)}${c.slice(-2)}` : '****';
}

function showToast(message, type = 'info') {
  const container = $('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span class="toast-message">${escapeHtml(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(20px)';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function showFieldError(inputId, message) {
  const input = $(inputId);
  if (input) input.classList.add('input-error');
  const err = $(`${inputId}-error`);
  if (err) err.textContent = message;
}

function clearFieldErrors(prefix) {
  ['name', 'colour', 'place', 'contact', 'category', 'date', 'photo'].forEach((f) => {
    const input = $(`${prefix}-${f}`);
    if (input) input.classList.remove('input-error');
    const err = $(`${prefix}-${f}-error`);
    if (err) err.textContent = '';
  });
}

/** Shrinks a photo to <= 240px JPEG so many photos fit in localStorage. */
function resizeImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const scale = Math.min(1, 240 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ========================= 3. Reporting / editing ========================= */
async function reportItem(event, type) {
  event.preventDefault();
  const prefix = type.toLowerCase();
  const isLost = prefix === 'lost';
  const feedback = $(`${prefix}-form-feedback`);
  const val = (f) => $(`${prefix}-${f}`).value.trim();

  clearFieldErrors(prefix);
  feedback.className = 'form-feedback';
  feedback.style.display = 'none';

  const data = {
    name: val('name'), colour: val('colour'), place: val('place'),
    contact: val('contact'), category: val('category'), date: val('date')
  };
  let hasError = false;
  const fail = (field, msg) => { showFieldError(`${prefix}-${field}`, msg); hasError = true; };

  if (!data.name) fail('name', 'Please enter the item name.');
  if (!data.category) fail('category', 'Please choose a category.');
  if (!data.colour) fail('colour', 'Please enter the colour.');
  if (!data.place) fail('place', isLost ? 'Please specify where it was lost.' : 'Please specify where it was found.');
  if (!data.date) fail('date', 'Please pick a date.');
  else if (data.date > todayISO()) fail('date', 'Date cannot be in the future.');
  if (!data.contact) fail('contact', 'Please provide a contact phone number or email.');
  else if (!isValidContact(data.contact)) fail('contact', 'Enter a valid phone number (7+ digits) or email.');

  const file = $(`${prefix}-photo`).files[0];
  if (file && !file.type.startsWith('image/')) fail('photo', 'Please choose an image file.');

  if (hasError) {
    feedback.className = 'form-feedback error';
    feedback.textContent = 'Please correct the highlighted fields before submitting.';
    feedback.style.display = 'block';
    return;
  }

  let photo = '';
  if (file) {
    try { photo = await resizeImage(file); } catch (e) { fail('photo', 'Could not read that image.'); return; }
  }

  let message;
  if (editing && editing.prefix === prefix) {
    const target = items.find((i) => i.id === editing.id);
    if (!target) { cancelEdit(prefix); return; }
    Object.assign(target, data);
    if (photo) target.photo = photo;
    message = `Item #${target.id} updated successfully.`;
    if (!saveRecords()) return;
    cancelEdit(prefix);
  } else {
    const newItem = { id: getNextItemId(), type, ...data, photo, status: 'Open' };
    items.push(newItem);
    if (!saveRecords()) { items.pop(); return; }
    message = `${type} item registered with ID #${newItem.id}.`;
    $(`${prefix}-form`).reset();
  }

  feedback.className = 'form-feedback success';
  feedback.textContent = `Success! ${message}`;
  feedback.style.display = 'block';
  setTimeout(() => { feedback.style.display = 'none'; }, 4500);
  showToast(message, 'success');
  refreshAllViews();
}

function startEdit(id) {
  const item = items.find((i) => i.id === id);
  if (!item || !isStaff) return;
  const prefix = item.type.toLowerCase();
  ['lost', 'found'].forEach((p) => { if (editing && editing.prefix === p) cancelEdit(p); });
  editing = { id, prefix };
  ['name', 'colour', 'place', 'contact', 'category', 'date'].forEach((f) => { $(`${prefix}-${f}`).value = item[f] || ''; });
  $(`${prefix}-submit-label`).textContent = `Save changes to #${id}`;
  $(`${prefix}-cancel-edit`).hidden = false;
  $(`report-${prefix}`).scrollIntoView({ behavior: 'smooth', block: 'center' });
  showToast(`Editing item #${id}. Choose a new photo only if you want to replace it.`, 'info');
}

function cancelEdit(prefix) {
  editing = null;
  $(`${prefix}-form`).reset();
  $(`${prefix}-submit-label`).textContent = `Submit ${prefix === 'lost' ? 'Lost' : 'Found'} Item`;
  $(`${prefix}-cancel-edit`).hidden = true;
  clearFieldErrors(prefix);
}

/* ========================= 4. Browse, search, sort ========================= */
function getFilteredItems() {
  const list = items.filter((item) => {
    if (currentFilter === 'lost' && item.type !== 'Lost') return false;
    if (currentFilter === 'found' && item.type !== 'Found') return false;
    if (currentFilter === 'open' && item.status !== 'Open') return false;
    if (currentFilter === 'returned' && item.status !== 'Returned') return false;
    if (currentCategory !== 'all' && item.category !== currentCategory) return false;
    if (currentSearchQuery) {
      const hay = [item.name, item.colour, item.place, item.category].join(' ').toLowerCase();
      if (!hay.includes(currentSearchQuery)) return false;
    }
    return true;
  });
  const byDate = (a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id;
  if (currentSort === 'oldest') list.sort(byDate);
  else if (currentSort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  else list.sort((a, b) => byDate(b, a));
  return list;
}

function updateFilterCounts() {
  const counts = {
    all: items.length,
    lost: items.filter((i) => i.type === 'Lost').length,
    found: items.filter((i) => i.type === 'Found').length,
    open: items.filter((i) => i.status === 'Open').length,
    returned: items.filter((i) => i.status === 'Returned').length
  };
  Object.entries(counts).forEach(([k, v]) => { const el = $(`filter-count-${k}`); if (el) el.textContent = v; });
}

function setActiveFilterPill(filterName) {
  document.querySelectorAll('.filter-pill').forEach((pill) => {
    const on = pill.getAttribute('data-filter') === filterName;
    pill.classList.toggle('active', on);
    pill.setAttribute('aria-selected', String(on));
  });
}

function emptyState(title, text, button = '') {
  return `<div class="empty-state"><h3 class="empty-title">${title}</h3><p class="empty-subtitle">${text}</p>${button}</div>`;
}

function staffButtons(item) {
  const open = item.status === 'Open';
  return `<div class="card-actions staff-only">
    <button type="button" class="btn btn-sm btn-outline-navy" data-action="message" data-id="${item.id}">Send a Message</button>
    ${open ? `<button type="button" class="btn btn-sm btn-outline-navy" data-action="return" data-id="${item.id}">Mark Returned</button>` : ''}
    <button type="button" class="btn btn-sm btn-outline-navy" data-action="edit" data-id="${item.id}">Edit</button>
    <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${item.id}">Delete</button>
  </div>`;
}

function renderCard(item) {
  const isLost = item.type === 'Lost';
  const open = item.status === 'Open';
  const photo = (item.photo || '').startsWith('data:image/')
    ? `<img class="item-photo" src="${item.photo}" alt="Photo of ${escapeHtml(item.name)}">` : '';
  return `
    <div class="item-card" data-id="${item.id}">
      <div class="item-card-top">
        <span class="item-id-badge">ID #${item.id}</span>
        <div class="card-badges">
          <span class="type-badge ${isLost ? 'type-lost' : 'type-found'}">${escapeHtml(item.type)}</span>
          <span class="status-badge ${open ? 'status-open' : 'status-returned'}">${escapeHtml(item.status)}</span>
        </div>
      </div>
      ${photo}
      <h3 class="item-card-title">${escapeHtml(item.name)}</h3>
      <div class="item-card-details">
        <div class="detail-row"><span class="detail-label">Category:</span><span class="detail-val">${escapeHtml(item.category)}</span></div>
        <div class="detail-row"><span class="detail-label">Colour:</span><span class="detail-val">${escapeHtml(item.colour)}</span></div>
        <div class="detail-row"><span class="detail-label">${isLost ? 'Lost at:' : 'Found at:'}</span><span class="detail-val">${escapeHtml(item.place)}</span></div>
        <div class="detail-row"><span class="detail-label">Date:</span><span class="detail-val">${formatDate(item.date)}</span></div>
        <div class="detail-row"><span class="detail-label">Contact:</span><span class="detail-val contact-val">${escapeHtml(contactText(item))}</span></div>
      </div>
      <div class="item-card-footer">
        ${open ? '' : '<span class="badge-resolved-label">Returned to Owner</span>'}
        ${staffButtons(item)}
      </div>
    </div>`;
}

function displayItems() {
  const container = $('items-grid');
  if (!container) return;
  const list = getFilteredItems();
  $('results-count-text').textContent =
    `Showing ${list.length} of ${items.length} recorded item${items.length === 1 ? '' : 's'}`;
  updateFilterCounts();

  if (items.length === 0) {
    container.innerHTML = emptyState('No Items in Registry',
      'Nothing has been reported yet. Use the forms above, or load demo data to try the system.');
  } else if (list.length === 0) {
    container.innerHTML = emptyState('No Matching Records Found',
      "We couldn't find any items for the current search or filters.");
  } else {
    container.innerHTML = list.map(renderCard).join('');
  }
}

function searchItems() {
  const input = $('search-input');
  currentSearchQuery = input.value.trim().toLowerCase();
  $('search-clear-btn').style.display = currentSearchQuery ? 'block' : 'none';
  displayItems();
}

/* ========================= 5. Matching (mirrors Python) ========================= */
function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/** 0..1 similarity; one text containing the other counts as 0.9. */
function similarity(a, b) {
  a = (a || '').trim().toLowerCase();
  b = (b || '').trim().toLowerCase();
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.9;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

function matchScore(lost, found) {
  let score = 0;
  const reasons = [];
  if (lost.category === found.category) { score += 3; reasons.push('Same category +3'); }

  const nameSim = similarity(lost.name, found.name);
  if (nameSim >= 0.8) { score += 3; reasons.push('Same/similar name +3'); }
  else if (nameSim >= 0.6) { score += 2; reasons.push('Partly similar name +2'); }

  [['colour', 'colour'], ['place', 'place']].forEach(([field, label]) => {
    const s = similarity(lost[field], found[field]);
    if (s >= 0.8) { score += 2; reasons.push(`Same ${label} +2`); }
    else if (s >= 0.6) { score += 1; reasons.push(`Similar ${label} +1`); }
  });

  if (lost.date && found.date) {
    const days = Math.abs(new Date(lost.date) - new Date(found.date)) / 86400000;
    if (days <= 2) { score += 1; reasons.push('Dates within 2 days +1'); }
  }
  return { score, reasons };
}

function computeMatches() {
  const lostItems = items.filter((i) => i.type === 'Lost' && i.status === 'Open');
  const foundItems = items.filter((i) => i.type === 'Found' && i.status === 'Open');
  const matches = [];
  lostItems.forEach((lost) => foundItems.forEach((found) => {
    if (lost.date && found.date && found.date < lost.date) return; // cannot be found before it was lost
    const { score, reasons } = matchScore(lost, found);
    if (score >= MATCH_THRESHOLD) matches.push({ lost, found, score, reasons });
  }));
  return matches.sort((a, b) => b.score - a.score);
}

function matchPanel(item, label, cls) {
  return `<div class="match-side-panel ${cls}">
    <div class="match-panel-head"><span class="type-badge ${item.type === 'Lost' ? 'type-lost' : 'type-found'}">${label}</span>
      <span class="item-id-badge">ID #${item.id}</span></div>
    <h4 class="match-item-name">${escapeHtml(item.name)}</h4>
    <div class="item-card-details">
      <div class="detail-row"><span class="detail-label">Colour:</span><span class="detail-val">${escapeHtml(item.colour)}</span></div>
      <div class="detail-row"><span class="detail-label">Place:</span><span class="detail-val">${escapeHtml(item.place)}</span></div>
      <div class="detail-row"><span class="detail-label">Date:</span><span class="detail-val">${formatDate(item.date)}</span></div>
      <div class="detail-row"><span class="detail-label">Contact:</span><span class="detail-val contact-val">${escapeHtml(contactText(item))}</span></div>
    </div></div>`;
}

function findMatches() {
  const container = $('matches-container');
  if (!container) return;
  const matches = computeMatches();
  if (matches.length === 0) {
    container.innerHTML = emptyState('No possible matches found.',
      'No open Lost and Found records score high enough yet (6 of 11 needed).');
    return;
  }
  container.innerHTML = matches.map(({ lost, found, score, reasons }) => `
    <div class="match-card">
      <div class="match-card-header">
        <div class="match-status-pill">Possible Match &middot; ${score}/${MAX_SCORE}</div>
        <div class="score-bar" title="Match score"><div class="score-fill" style="width:${Math.round(score / MAX_SCORE * 100)}%"></div></div>
      </div>
      <div class="reason-chips">${reasons.map((r) => `<span class="reason-chip">${escapeHtml(r)}</span>`).join('')}</div>
      <div class="match-card-body">
        ${matchPanel(lost, 'Lost Record', 'match-panel-lost')}
        <div class="match-connector"><span>MATCH</span></div>
        ${matchPanel(found, 'Found Record', 'match-panel-found')}
      </div>
      <div class="match-card-actions staff-only">
        <span class="text-muted" style="font-size:0.85rem;">Once the owner has collected the item, reconcile both records:</span>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-outline-navy" data-action="return" data-id="${lost.id}">Mark Lost #${lost.id} Returned</button>
          <button type="button" class="btn btn-sm btn-outline-navy" data-action="return" data-id="${found.id}">Mark Found #${found.id} Returned</button>
        </div>
      </div>
    </div>`).join('');
}

/* ========================= 6. Status changes & deletion ========================= */
function confirmAction(type, id) {
  if (!isStaff) { showToast('Only staff can do that. Please log in.', 'error'); return; }
  const target = items.find((i) => i.id === id);
  if (!id || isNaN(id)) { showToast('Please enter a valid numeric Item ID.', 'error'); return; }
  if (!target) { showToast(`Item #${id} does not exist in registry.`, 'error'); return; }
  if (type === 'return' && target.status === 'Returned') { showToast(`Item #${id} is already Returned.`, 'error'); return; }

  pendingAction = { type, id };
  const isDelete = type === 'delete';
  $('modal-title').textContent = isDelete ? 'Delete this record?' : 'Confirm Status Update';
  $('modal-subtitle').textContent = isDelete ? 'This cannot be undone' : 'Mark item as returned to owner';
  $('modal-confirm-btn').textContent = isDelete ? 'Yes, Delete' : 'Yes, Mark as Returned';
  $('modal-body-content').innerHTML = `
    <div class="modal-summary-box">
      <div><strong>Item ID:</strong> #${target.id} (${escapeHtml(target.type)})</div>
      <div><strong>Item:</strong> ${escapeHtml(target.name)} (${escapeHtml(target.colour)})</div>
      <div><strong>Place:</strong> ${escapeHtml(target.place)}</div>
      <div><strong>Contact:</strong> ${escapeHtml(target.contact)}</div>
    </div>`;
  $('confirm-modal').removeAttribute('hidden');
}

function runPendingAction() {
  if (!pendingAction) return;
  const { type, id } = pendingAction;
  const idx = items.findIndex((i) => i.id === id);
  if (idx === -1) return;
  const backup = JSON.stringify(items);
  if (type === 'delete') {
    const [removed] = items.splice(idx, 1);
    if (editing && editing.id === id) cancelEdit(editing.prefix);
    if (!saveRecords()) { items = JSON.parse(backup); return; }
    showToast(`Item #${id} ("${removed.name}") deleted.`, 'success');
  } else {
    items[idx].status = 'Returned';
    items[idx].returnedOn = todayISO();
    if (!saveRecords()) { items = JSON.parse(backup); return; }
    showToast(`Item #${id} ("${items[idx].name}") marked as Returned.`, 'success');
  }
  refreshAllViews();
}

/* ========================= 7. Dashboard ========================= */
function setText(id, value) { const el = $(id); if (el) el.textContent = value; }

function renderBars(containerId, counts) {
  const el = $(containerId);
  if (!el) return;
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (!rows.length) { el.innerHTML = '<p class="text-muted">No data yet.</p>'; return; }
  const max = rows[0][1];
  el.innerHTML = rows.map(([label, n]) => `
    <div class="bar-row"><span class="bar-label">${escapeHtml(label)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.round(n / max * 100)}%"></div></div>
      <span class="bar-count">${n}</span></div>`).join('');
}

function countBy(field) {
  return items.reduce((acc, i) => { const k = (i[field] || 'n/a').toLowerCase(); acc[k] = (acc[k] || 0) + 1; return acc; }, {});
}

function updateDashboard() {
  const total = items.length;
  const lost = items.filter((i) => i.type === 'Lost').length;
  const found = total - lost;
  const returned = items.filter((i) => i.status === 'Returned').length;
  const open = total - returned;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  [['hero-total-reports', total], ['hero-lost-items', lost], ['hero-found-items', found], ['hero-returned-items', returned],
    ['dash-total-reports', total], ['dash-total-lost', lost], ['dash-total-found', found], ['dash-total-open', open],
    ['dash-total-returned', returned], ['dash-returned-count', returned], ['dash-open-count', open],
    ['dash-lost-count', lost], ['dash-found-count', found]].forEach(([id, v]) => setText(id, v));

  setText('dash-lost-sub', `${pct(lost)}% of total reports`);
  setText('dash-found-sub', `${pct(found)}% of total reports`);
  setText('resolution-rate-badge', `${pct(returned)}% Resolved`);
  setText('composition-badge', `${total} Item${total === 1 ? '' : 's'}`);
  setText('dash-lost-percent', `${pct(lost)}%`);
  setText('dash-found-percent', `${total ? 100 - pct(lost) : 0}%`);
  $('resolution-progress-bar').style.width = `${pct(returned)}%`;
  $('split-lost-fill').style.width = total ? `${pct(lost)}%` : '50%';
  $('split-found-fill').style.width = total ? `${100 - pct(lost)}%` : '50%';

  renderBars('category-bars', countBy('category'));
  renderBars('hotspot-bars', countBy('place'));
}

function refreshAllViews() {
  displayItems();
  findMatches();
  updateDashboard();
}

/* ========================= 8. Staff mode, export, demo data ========================= */
function setStaff(flag) {
  isStaff = flag;
  document.body.classList.toggle('is-staff', flag);
  $('staff-btn').textContent = flag ? 'Staff Logout' : 'Staff Login';
  try { flag ? sessionStorage.setItem(STAFF_KEY, '1') : sessionStorage.removeItem(STAFF_KEY); } catch (e) { /* ignore */ }
  if (!flag && editing) cancelEdit(editing.prefix);
  refreshAllViews();
}

function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
}

function exportCsv() {
  if (!isStaff) return;
  const cols = ['id', 'type', 'category', 'name', 'colour', 'place', 'date', 'contact', 'status'];
  const rows = [cols.join(',')].concat(items.map((i) => cols.map((c) => csvCell(i[c])).join(',')));
  const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'lost_and_found_records.csv' });
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function loadDemoData() {
  if (!window.confirm('Add 9 demo records to the registry?')) return;
  const mk = (type, category, name, colour, place, ago, contact, status = 'Open') =>
    ({ type, category, name, colour, place, date: daysAgoISO(ago), contact, status, photo: '' });
  const demo = [
    mk('Lost', 'bag', 'backpack', 'black', 'library', 3, 'demo1@bennett.edu.in'),
    mk('Found', 'bag', 'black backpack', 'dark black', 'library', 2, '9000000002'),
    mk('Lost', 'electronics', 'iphone 13', 'blue', 'core 1', 2, '9000000003'),
    mk('Found', 'electronics', 'iphone', 'blue', 'core 1', 1, 'demo4@bennett.edu.in'),
    mk('Lost', 'wallet/cards', 'wallet', 'brown', 'cafeteria', 5, '9000000005'),
    mk('Found', 'keys', 'bike key', 'silver', 'gym', 1, '9000000006'),
    mk('Lost', 'accessories', 'water bottle', 'silver', 'football ground', 4, 'demo7@bennett.edu.in'),
    mk('Lost', 'books/stationery', 'notebook', 'red', 'core 2', 6, '9000000008', 'Returned'),
    mk('Found', 'books/stationery', 'notebook', 'red', 'core 2', 5, 'demo9@bennett.edu.in', 'Returned')
  ];
  demo.forEach((d) => items.push({ id: getNextItemId(), ...d }));
  if (saveRecords()) { refreshAllViews(); showToast('Demo data added.', 'success'); }
}

/* ========================= 9. Messages & password reset ========================= */
function openMessageForm(id) {
  if (!isStaff) { showToast('Only staff can send messages. Please log in.', 'error'); return; }
  const item = items.find((i) => i.id === id);
  if (!item) return;
  messageTarget = id;
  $('message-subtitle').textContent = `About ${item.type.toLowerCase()} item #${item.id}: ${item.name} (${item.colour})`;
  $('message-to').innerHTML = `<strong>To:</strong> ${escapeHtml(item.contact)}`;
  $('message-form').reset();
  $('msg-text').classList.remove('input-error');
  $('msg-text-error').textContent = '';
  $('message-modal').removeAttribute('hidden');
  $('msg-text').focus();
}

/** Opens the staff member's email app (or SMS app for a phone number) addressed to the reporter. */
function sendMessage(event) {
  event.preventDefault();
  const item = items.find((i) => i.id === messageTarget);
  const text = $('msg-text').value.trim();
  $('msg-text').classList.remove('input-error');
  $('msg-text-error').textContent = '';
  if (!item || !isStaff) return;
  if (text.length < 5) { showFieldError('msg-text', 'Please write a short message (5+ characters).'); return; }

  const contact = item.contact.trim();
  const full = `Hello, this is the Bennett University Lost & Found desk about your ${item.type.toLowerCase()} report #${item.id} (${item.name}, ${item.colour}).\n\n${text}`;
  if (contact.includes('@')) {
    const subject = `Lost & Found: update on your report #${item.id} (${item.name})`;
    window.location.href = `mailto:${encodeURIComponent(contact)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(full)}`;
  } else {
    window.location.href = `sms:${contact.replace(/[\s\-()]/g, '')}?body=${encodeURIComponent(full)}`;
  }
  $('message-modal').setAttribute('hidden', '');
  showToast(`Message ready to send to ${contact}. Press Send in your ${contact.includes('@') ? 'email' : 'messaging'} app.`, 'success');
}

function resetPassword(event) {
  event.preventDefault();
  const ids = ['recovery-code', 'new-password', 'confirm-password'];
  ids.forEach((f) => { $(f).classList.remove('input-error'); $(`${f}-error`).textContent = ''; });
  const answer = $('recovery-code').value.trim().toLowerCase().replace(/\s+/g, ' ');
  const pw = $('new-password').value;
  let bad = false;
  const fail = (f, msg) => { showFieldError(f, msg); bad = true; };
  if (answer !== SECURITY_ANSWER) fail('recovery-code', 'Incorrect answer.');
  if (pw.length < 6) fail('new-password', 'Use at least 6 characters.');
  if ($('confirm-password').value !== pw) fail('confirm-password', 'Passwords do not match.');
  if (bad) return false;
  try { localStorage.setItem(PASSWORD_KEY, pw); }
  catch (error) { showToast('Could not save the new password.', 'error'); return false; }
  return true;
}

/* ========================= 10. Init ========================= */
function wireModal(modalId, onClose) {
  const modal = $(modalId);
  const close = () => { modal.setAttribute('hidden', ''); if (onClose) onClose(); };
  modal.querySelector('.modal-backdrop').addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hasAttribute('hidden')) close(); });
  return close;
}

document.addEventListener('DOMContentLoaded', () => {
  items = loadRecords();
  try { isStaff = sessionStorage.getItem(STAFF_KEY) === '1'; } catch (e) { isStaff = false; }
  document.body.classList.toggle('is-staff', isStaff);
  $('staff-btn').textContent = isStaff ? 'Staff Logout' : 'Staff Login';

  ['lost', 'found'].forEach((prefix) => {
    $(`${prefix}-form`).addEventListener('submit', (e) => reportItem(e, prefix === 'lost' ? 'Lost' : 'Found'));
    $(`${prefix}-cancel-edit`).addEventListener('click', () => cancelEdit(prefix));
    $(`${prefix}-date`).max = todayISO();
  });

  // search, filters, sort
  $('search-input').addEventListener('input', searchItems);
  $('search-clear-btn').addEventListener('click', () => {
    $('search-input').value = '';
    searchItems();
    $('search-input').focus();
  });
  document.querySelectorAll('.filter-pill').forEach((pill) => pill.addEventListener('click', () => {
    currentFilter = pill.getAttribute('data-filter');
    setActiveFilterPill(currentFilter);
    displayItems();
  }));
  $('category-filter').addEventListener('change', (e) => { currentCategory = e.target.value; displayItems(); });
  $('sort-select').addEventListener('change', (e) => { currentSort = e.target.value; displayItems(); });
  $('export-btn').addEventListener('click', exportCsv);
  $('sample-btn').addEventListener('click', loadDemoData);

  // quick return by ID (staff only)
  $('quick-return-btn').addEventListener('click', () => {
    const id = parseInt($('quick-return-id').value.trim(), 10);
    if (isNaN(id)) { showToast('Please enter a valid Item ID number.', 'error'); return; }
    confirmAction('return', id);
    $('quick-return-id').value = '';
  });

  // one delegated handler for every card / match button
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = parseInt(btn.getAttribute('data-id'), 10);
    const action = btn.getAttribute('data-action');
    if (action === 'edit') startEdit(id);
    else if (action === 'message') openMessageForm(id);
    else confirmAction(action, id);
  });

  // confirm modal
  const closeConfirm = wireModal('confirm-modal', () => { pendingAction = null; });
  $('modal-cancel-btn').addEventListener('click', closeConfirm);
  $('modal-confirm-btn').addEventListener('click', () => {
    const action = pendingAction;
    closeConfirm();
    pendingAction = action;
    runPendingAction();
    pendingAction = null;
  });

  // staff login modal
  const closeLogin = wireModal('login-modal', () => { $('login-form').reset(); $('login-error').textContent = ''; });
  $('login-cancel-btn').addEventListener('click', closeLogin);
  $('staff-btn').addEventListener('click', () => {
    if (isStaff) { setStaff(false); showToast('Logged out of staff mode.', 'info'); return; }
    $('login-modal').removeAttribute('hidden');
    $('staff-password').focus();
  });
  $('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if ($('staff-password').value === getStaffPassword()) {
      closeLogin();
      setStaff(true);
      showToast('Staff mode enabled.', 'success');
    } else {
      $('login-error').textContent = 'Incorrect password.';
    }
  });

  // forgot password
  const closeForgot = wireModal('forgot-modal', () => { $('forgot-form').reset(); ['recovery-code', 'new-password', 'confirm-password'].forEach((f) => { $(f).classList.remove('input-error'); $(`${f}-error`).textContent = ''; }); });
  $('forgot-cancel-btn').addEventListener('click', closeForgot);
  $('forgot-link').addEventListener('click', () => {
    closeLogin();
    $('forgot-modal').removeAttribute('hidden');
    $('recovery-code').focus();
  });
  $('forgot-form').addEventListener('submit', (e) => {
    if (resetPassword(e)) {
      closeForgot();
      showToast('Password reset. Please log in with the new password.', 'success');
      $('login-modal').removeAttribute('hidden');
      $('staff-password').focus();
    }
  });

  // send message to reporter (staff)
  const closeMessage = wireModal('message-modal', () => { messageTarget = null; });
  $('message-cancel-btn').addEventListener('click', closeMessage);
  $('message-form').addEventListener('submit', sendMessage);

  // mobile nav
  const navToggle = $('nav-toggle');
  const mainNav = $('main-nav');
  navToggle.addEventListener('click', () => {
    navToggle.setAttribute('aria-expanded', String(navToggle.getAttribute('aria-expanded') !== 'true'));
    mainNav.classList.toggle('nav-open');
  });
  mainNav.querySelectorAll('.nav-link, .nav-cta a').forEach((link) => link.addEventListener('click', () => {
    navToggle.setAttribute('aria-expanded', 'false');
    mainNav.classList.remove('nav-open');
  }));

  // active nav link on scroll
  const sections = document.querySelectorAll('section[id]');
  const navLinks = document.querySelectorAll('.nav-link');
  window.addEventListener('scroll', () => {
    const pos = window.scrollY + 120;
    let current = '';
    sections.forEach((s) => { if (pos >= s.offsetTop && pos < s.offsetTop + s.offsetHeight) current = s.id; });
    if (!current) return;
    navLinks.forEach((link) => {
      const href = link.getAttribute('href');
      link.classList.toggle('active', href === `#${current}` ||
        (current === 'report-section' && (href === '#report-lost' || href === '#report-found')));
    });
  }, { passive: true });

  refreshAllViews();
});
