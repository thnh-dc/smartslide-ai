// Admin System Management Dashboard Controller.
// Supports User CRUD, Facial Authentication reset, Status/Role filtering, CSV Export, System Settings, and Audit Logs.

const $ = (id) => document.getElementById(id);

const tbody = $('users-tbody');
const logsTbody = $('logs-tbody');
const searchInput = $('search-users');
const filterStatus = $('filter-status');
const adminAlert = $('admin-alert');
const createModal = $('create-modal');
const createErr = $('create-err');
const editModal = $('edit-modal');
const editErr = $('edit-err');

let allUsers = [];
let allLogs = [];
let me = null;

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function initials(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  return (parts[0]?.[0] || 'U').toUpperCase() + (parts.length > 1 ? parts[parts.length - 1][0].toUpperCase() : '');
}

function fmtDate(iso) {
  if (!iso) return 'Chưa có';
  try {
    return new Date(iso).toLocaleString('vi-VN', { hour12: false });
  } catch {
    return iso;
  }
}

function flash(msg, isError = false) {
  adminAlert.textContent = msg;
  adminAlert.className = `form-alert ${isError ? 'error' : 'success'}`;
  setTimeout(() => adminAlert.classList.add('hidden'), 3200);
}

// Tabs
document.querySelectorAll('.admin-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const id = tab.dataset.pane;
    document.querySelectorAll('.admin-tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.admin-pane').forEach((p) => p.classList.toggle('active', p.id === `pane-${id}`));
  });
});

async function loadOverview() {
  try {
    const res = await fetch('/api/admin/overview');
    if (res.status === 401 || res.status === 403) {
      window.location.replace('/?auth=login&next=admin.html');
      return;
    }
    const data = await res.json();
    me = data.me;
    allUsers = data.users || [];
    allLogs = data.logs || [];

    $('admin-welcome').textContent = `Quản trị viên: ${me.fullName} (${me.username || me.email})`;
    $('st-total').textContent = String(data.stats.totalUsers);
    $('st-active').textContent = String(data.stats.activeUsers);
    $('st-locked').textContent = String(data.stats.lockedUsers);
    $('st-face').textContent = String(data.stats.faceEnrolledUsers ?? 0);
    $('st-storage').textContent =
      data.stats.storageMode === 'upstash-redis' ? 'Upstash Redis' :
      data.stats.storageMode === 'tmp-ephemeral' ? 'Tạm thời (Chưa gắn DB)' : 'Local JSON';

    if (data.settings) {
      $('set-allow-reg').checked = Boolean(data.settings.allowRegistration);
      $('set-maintenance').checked = Boolean(data.settings.maintenanceMode);
      $('set-announcement').value = data.settings.announcement || '';
    }

    renderTable();
    renderLogs();
  } catch (err) {
    flash(`Lỗi tải dữ liệu: ${err.message}`, true);
  }
}

function renderTable() {
  const q = searchInput.value.trim().toLowerCase();
  const mode = filterStatus.value;
  const filtered = allUsers.filter((u) => {
    if (mode === 'active' && u.status === 'locked') return false;
    if (mode === 'locked' && u.status !== 'locked') return false;
    if (mode === 'face' && !u.hasFaceData) return false;
    if (mode === 'consent' && !u.faceConsentAt) return false;
    if (mode === 'admin' && !u.isAdmin) return false;
    if (!q) return true;
    return (
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q) ||
      (u.organization || '').toLowerCase().includes(q)
    );
  });

  $('table-count').textContent = `${filtered.length} / ${allUsers.length} tài khoản`;
  tbody.innerHTML = '';

  for (const u of filtered) {
    const isRootAdmin = u.username === 'ADMIN';
    const isSelf = me && u.id === me.id;
    const isLocked = u.status === 'locked';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div class="u-cell">
          <span class="avatar" style="background:${esc(u.avatarColor)}">${esc(initials(u.fullName))}</span>
          <div>
            <div class="u-name">${esc(u.fullName)} ${u.username ? `<small style="color:#38bdf8">(${esc(u.username)})</small>` : ''}</div>
            <div class="u-sub">${esc(u.email)}</div>
          </div>
        </div>
      </td>
      <td>
        <div>${esc(u.organization || '—')}</div>
        <div class="u-sub">${esc(u.role || '')}</div>
      </td>
      <td><span class="badge ${u.isAdmin ? 'badge-admin' : 'badge-user'}">${u.isAdmin ? 'ADMIN' : 'User'}</span></td>
      <td>${u.hasFaceData ? `<span class="badge badge-face">Đã đăng ký (${u.faceDescriptors?.length || 0} mẫu)</span>` : '<span class="u-sub">Chưa</span>'}</td>
      <td>${
        u.faceConsentAt
          ? `<span class="badge badge-consent">Đã đồng ý</span><div class="u-sub" style="margin-top:3px">${esc(fmtDate(u.faceConsentAt))}</div>`
          : u.hasFaceData
            ? '<span class="badge badge-legacy" title="Đăng ký trước khi áp dụng xác nhận đồng ý">Trước cập nhật</span>'
            : '<span class="u-sub">Chưa</span>'
      }</td>
      <td><span class="badge ${isLocked ? 'badge-locked' : 'badge-active'}">${isLocked ? 'Đã khóa' : 'Hoạt động'}</span></td>
      <td class="u-sub">${esc(fmtDate(u.lastLoginAt))}</td>
      <td>
        <div class="act-group">
          <button class="btn btn-xs btn-ghost" data-act="edit" data-id="${esc(u.id)}">Sửa</button>
          ${!isSelf ? `<button class="btn btn-xs btn-warn" data-act="toggle-lock" data-id="${esc(u.id)}">${isLocked ? 'Mở khóa' : 'Khóa'}</button>` : ''}
          ${u.hasFaceData ? `<button class="btn btn-xs btn-ghost" data-act="clear-face" data-id="${esc(u.id)}">Xóa Face</button>` : ''}
          <button class="btn btn-xs btn-ghost" data-act="reset-pw" data-id="${esc(u.id)}">Đổi MK</button>
          ${!isRootAdmin && !isSelf ? `<button class="btn btn-xs btn-del" data-act="delete" data-id="${esc(u.id)}">Xóa</button>` : ''}
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  }
}

function renderLogs() {
  logsTbody.innerHTML = '';
  if (!allLogs.length) {
    logsTbody.innerHTML = '<tr><td colspan="4" class="u-sub" style="text-align:center;padding:24px;">Chưa có nhật ký hoạt động nào.</td></tr>';
    return;
  }
  for (const log of allLogs) {
    const tr = document.createElement('tr');
    const actBadge =
      log.action === 'FACE_CONSENT_ENROLL' ? 'badge-consent' :
      log.action === 'ACCOUNT_SELF_DELETED' || log.action === 'ADMIN_DELETE_USER' ? 'badge-admin' :
      log.action === 'FACE_DATA_DELETED' || log.action === 'LOGIN_RATE_LIMITED' ? 'badge-locked' :
      'badge-user';
    tr.innerHTML = `
      <td class="u-sub">${esc(fmtDate(log.at))}</td>
      <td><span class="badge ${actBadge}">${esc(log.action)}</span></td>
      <td>${esc(log.actor)}</td>
      <td class="u-sub">${esc(log.detail)}</td>
    `;
    logsTbody.appendChild(tr);
  }
}

tbody.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.dataset.id;
  const act = btn.dataset.act;
  const user = allUsers.find((u) => u.id === id);
  if (!user) return;

  if (act === 'edit') {
    editErr.classList.add('hidden');
    $('eu-id').value = user.id;
    $('eu-name').value = user.fullName || '';
    $('eu-org').value = user.organization || '';
    $('eu-role').value = user.role || '';
    $('eu-admin').checked = Boolean(user.isAdmin);
    $('eu-admin').disabled = user.username === 'ADMIN';
    editModal.classList.remove('hidden');
  } else if (act === 'toggle-lock') {
    const nextStatus = user.status === 'locked' ? 'active' : 'locked';
    const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    if (!res.ok) return flash(data.error || 'Lỗi cập nhật.', true);
    flash(nextStatus === 'locked' ? `Đã khóa tài khoản ${user.email}` : `Đã mở khóa tài khoản ${user.email}`);
    loadOverview();
  } else if (act === 'clear-face') {
    if (!confirm(`Xóa dữ liệu Facial Authentication của "${user.fullName}"?`)) return;
    const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clearFace: true }),
    });
    const data = await res.json();
    if (!res.ok) return flash(data.error || 'Lỗi xóa Facial Authentication.', true);
    flash(`Đã xóa dữ liệu Facial Authentication của ${user.fullName}`);
    loadOverview();
  } else if (act === 'reset-pw') {
    const newPassword = prompt(`Nhập mật khẩu mới (>= 6 ký tự) cho ${user.fullName}:`);
    if (!newPassword) return;
    if (newPassword.length < 6) return flash('Mật khẩu mới phải có ít nhất 6 ký tự.', true);
    const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword }),
    });
    const data = await res.json();
    if (!res.ok) return flash(data.error || 'Lỗi đổi mật khẩu.', true);
    flash(`Đã đặt lại mật khẩu cho ${user.fullName}`);
  } else if (act === 'delete') {
    if (!confirm(`Bạn có chắc muốn xóa tài khoản "${user.fullName}" (${user.email})?`)) return;
    const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) return flash(data.error || 'Lỗi xóa tài khoản.', true);
    flash(`Đã xóa tài khoản ${user.email}`);
    loadOverview();
  }
});

// Export CSV
$('btn-export-csv').addEventListener('click', () => {
  const headers = ['ID', 'Họ tên', 'Email', 'Đơn vị', 'Vai trò', 'Quyền', 'Facial Authentication', 'Đồng ý thu thập dữ liệu mặt', 'Thời điểm đồng ý', 'Trạng thái', 'Ngày tạo', 'Đăng nhập gần nhất'];
  const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [headers.join(',')];
  for (const u of allUsers) {
    rows.push([
      u.id, u.fullName, u.email, u.organization, u.role,
      u.isAdmin ? 'ADMIN' : 'User',
      u.hasFaceData ? `Có (${u.faceDescriptors?.length || 0} mẫu)` : 'Chưa',
      u.faceConsentAt ? 'Đã đồng ý' : (u.hasFaceData ? 'Trước cập nhật' : 'Chưa'),
      u.faceConsentAt || '',
      u.status, u.createdAt, u.lastLoginAt || '',
    ].map(csvEsc).join(','));
  }
  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `smartslide-users-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

// System settings submit
$('form-settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allowRegistration: $('set-allow-reg').checked,
        maintenanceMode: $('set-maintenance').checked,
        announcement: $('set-announcement').value.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể lưu cài đặt.');
    flash('Đã lưu cài đặt hệ thống.');
    loadOverview();
  } catch (err) {
    flash(err.message, true);
  }
});

searchInput.addEventListener('input', renderTable);
filterStatus.addEventListener('change', renderTable);
$('btn-refresh').addEventListener('click', loadOverview);

// Create modal
$('btn-new-user').addEventListener('click', () => {
  createErr.classList.add('hidden');
  $('form-create-user').reset();
  createModal.classList.remove('hidden');
});
$('btn-close-create').addEventListener('click', () => createModal.classList.add('hidden'));
createModal.addEventListener('click', (e) => { if (e.target === createModal) createModal.classList.add('hidden'); });

$('form-create-user').addEventListener('submit', async (e) => {
  e.preventDefault();
  createErr.classList.add('hidden');
  try {
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: $('cu-name').value.trim(),
        email: $('cu-email').value.trim(),
        organization: $('cu-org').value.trim(),
        password: $('cu-pw').value,
        isAdmin: $('cu-admin').checked,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể tạo tài khoản.');
    createModal.classList.add('hidden');
    flash(`Đã tạo tài khoản ${data.user.email}`);
    loadOverview();
  } catch (err) {
    createErr.textContent = err.message;
    createErr.classList.remove('hidden');
  }
});

// Edit modal
$('btn-close-edit').addEventListener('click', () => editModal.classList.add('hidden'));
editModal.addEventListener('click', (e) => { if (e.target === editModal) editModal.classList.add('hidden'); });

$('form-edit-user').addEventListener('submit', async (e) => {
  e.preventDefault();
  editErr.classList.add('hidden');
  const id = $('eu-id').value;
  try {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: $('eu-name').value.trim(),
        organization: $('eu-org').value.trim(),
        role: $('eu-role').value.trim(),
        isAdmin: $('eu-admin').checked,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể cập nhật.');
    editModal.classList.add('hidden');
    flash(`Đã cập nhật tài khoản ${data.user.fullName}`);
    loadOverview();
  } catch (err) {
    editErr.textContent = err.message;
    editErr.classList.remove('hidden');
  }
});

$('btn-admin-logout').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/?auth=login';
});

loadOverview();
