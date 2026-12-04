// Admin System Management Dashboard Controller.

const $ = (id) => document.getElementById(id);

const tbody = $('users-tbody');
const searchInput = $('search-users');
const adminAlert = $('admin-alert');
const createModal = $('create-modal');
const createErr = $('create-err');

let allUsers = [];
let me = null;

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function initials(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  return (parts[0]?.[0] || 'U').toUpperCase() + (parts.length > 1 ? parts[parts.length - 1][0].toUpperCase() : '');
}

function fmtDate(iso) {
  if (!iso) return 'Chưa đăng nhập';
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

    $('admin-welcome').textContent = `Đăng nhập với quyền Quản trị viên: ${me.fullName} (${me.username || me.email})`;
    $('st-total').textContent = String(data.stats.totalUsers);
    $('st-active').textContent = String(data.stats.activeUsers);
    $('st-locked').textContent = String(data.stats.lockedUsers);
    $('st-sessions').textContent = String(data.stats.activeSessions);

    renderTable();
  } catch (err) {
    flash(`Lỗi tải dữ liệu: ${err.message}`, true);
  }
}

function renderTable() {
  const q = searchInput.value.trim().toLowerCase();
  const filtered = allUsers.filter((u) => {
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
      <td>
        <span class="badge ${u.isAdmin ? 'badge-admin' : 'badge-user'}">${u.isAdmin ? 'ADMIN' : 'User'}</span>
      </td>
      <td>
        <span class="badge ${isLocked ? 'badge-locked' : 'badge-active'}">${isLocked ? 'Đã khóa' : 'Hoạt động'}</span>
      </td>
      <td class="u-sub">${esc(fmtDate(u.lastLoginAt))}</td>
      <td>
        <div class="act-group">
          ${!isSelf ? `<button class="btn btn-xs btn-warn" data-act="toggle-lock" data-id="${esc(u.id)}">${isLocked ? '🔓 Mở khóa' : '🔒 Khóa'}</button>` : ''}
          <button class="btn btn-xs btn-ghost" data-act="reset-pw" data-id="${esc(u.id)}">🔑 Đổi MK</button>
          ${!isRootAdmin && !isSelf ? `<button class="btn btn-xs btn-del" data-act="delete" data-id="${esc(u.id)}">🗑 Xóa</button>` : ''}
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  }
}

tbody.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.dataset.id;
  const act = btn.dataset.act;
  const user = allUsers.find((u) => u.id === id);
  if (!user) return;

  if (act === 'toggle-lock') {
    const nextStatus = user.status === 'locked' ? 'active' : 'locked';
    const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    if (!res.ok) return flash(data.error || 'Lỗi cập nhật.', true);
    flash(nextStatus === 'locked' ? `🔒 Đã khóa tài khoản ${user.email}` : `🔓 Đã mở khóa tài khoản ${user.email}`);
    loadOverview();
  } else if (act === 'reset-pw') {
    const newPassword = prompt(`Nhập mật khẩu mới (>= 6 ký tự) cho ${user.fullName} (${user.username || user.email}):`);
    if (!newPassword) return;
    if (newPassword.length < 6) return flash('Mật khẩu mới phải có ít nhất 6 ký tự.', true);
    const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword }),
    });
    const data = await res.json();
    if (!res.ok) return flash(data.error || 'Lỗi đổi mật khẩu.', true);
    flash(`✅ Đã đặt lại mật khẩu cho ${user.fullName}`);
  } else if (act === 'delete') {
    if (!confirm(`Bạn có chắc muốn xóa tài khoản "${user.fullName}" (${user.email})?`)) return;
    const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) return flash(data.error || 'Lỗi xóa tài khoản.', true);
    flash(`🗑 Đã xóa tài khoản ${user.email}`);
    loadOverview();
  }
});

searchInput.addEventListener('input', renderTable);
$('btn-refresh').addEventListener('click', loadOverview);

$('btn-new-user').addEventListener('click', () => {
  createErr.classList.add('hidden');
  $('form-create-user').reset();
  createModal.classList.remove('hidden');
});
$('btn-close-create').addEventListener('click', () => createModal.classList.add('hidden'));
createModal.addEventListener('click', (e) => {
  if (e.target === createModal) createModal.classList.add('hidden');
});

$('form-create-user').addEventListener('submit', async (e) => {
  e.preventDefault();
  createErr.classList.add('hidden');
  const payload = {
    fullName: $('cu-name').value.trim(),
    email: $('cu-email').value.trim(),
    organization: $('cu-org').value.trim(),
    password: $('cu-pw').value,
    isAdmin: $('cu-admin').checked,
  };
  try {
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể tạo tài khoản.');
    createModal.classList.add('hidden');
    flash(`✅ Đã tạo tài khoản ${data.user.email}`);
    loadOverview();
  } catch (err) {
    createErr.textContent = err.message;
    createErr.classList.remove('hidden');
  }
});

$('btn-admin-logout').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/?auth=login';
});

loadOverview();
