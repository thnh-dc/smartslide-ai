// Homepage controller: handles email registration, login, logout, profile management,
// and redirects authenticated users straight into studio.html.

const $ = (id) => document.getElementById(id);

const navGuest = $('nav-auth-guest');
const navUser = $('nav-auth-user');
const navAvatar = $('nav-avatar');
const navUsername = $('nav-username');
const heroStart = $('btn-hero-start');
const heroRegister = $('btn-hero-register');
const heroNote = $('hero-auth-note');

const authModal = $('auth-modal');
const authError = $('auth-error');
const formLogin = $('form-login');
const formRegister = $('form-register');

const profileModal = $('profile-modal');
const profileMsg = $('profile-msg');
const formProfile = $('form-profile');
const profAvatarPreview = $('prof-avatar-preview');
const profTitleName = $('prof-title-name');
const profTitleEmail = $('prof-title-email');

let currentUser = null;
let selectedAvatarColor = '#3b82f6';

function initials(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  return (parts[0]?.[0] || 'U').toUpperCase() + (parts.length > 1 ? parts[parts.length - 1][0].toUpperCase() : '');
}

function showModal(el) {
  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
}

function hideModal(el) {
  el.classList.add('hidden');
  el.setAttribute('aria-hidden', 'true');
}

function switchAuthTab(tab) {
  authError.classList.add('hidden');
  document.querySelectorAll('.m-tab').forEach((b) => b.classList.toggle('active', b.dataset.authTab === tab));
  formLogin.classList.toggle('hidden', tab !== 'login');
  formRegister.classList.toggle('hidden', tab !== 'register');
}

function renderAuthState() {
  if (currentUser) {
    navGuest.classList.add('hidden');
    navUser.classList.remove('hidden');
    navAvatar.textContent = initials(currentUser.fullName);
    navAvatar.style.background = currentUser.avatarColor || '#3b82f6';
    navUsername.textContent = currentUser.fullName;
    const isAdmin = Boolean(currentUser.isAdmin);
    $('nav-admin-link')?.classList.toggle('hidden', !isAdmin);
    $('nav-studio-link')?.classList.toggle('hidden', isAdmin);
    heroRegister.classList.add('hidden');
    if (isAdmin) {
      heroStart.textContent = 'Vào trang Quản trị';
      heroNote.textContent = `Đang đăng nhập với quyền Quản trị viên (${currentUser.username || currentUser.email}) — Chỉ sử dụng khu vực quản trị & thống kê.`;
    } else {
      heroStart.textContent = 'Bắt đầu trình chiếu ngay';
      heroNote.textContent = `Xin chào ${currentUser.fullName} (${currentUser.email}) — Bạn đã sẵn sàng trình chiếu!`;
    }
  } else {
    navGuest.classList.remove('hidden');
    navUser.classList.add('hidden');
    $('nav-admin-link')?.classList.add('hidden');
    $('nav-studio-link')?.classList.remove('hidden');
    heroRegister.classList.remove('hidden');
    heroStart.textContent = 'Bắt đầu trình chiếu ngay';
    heroNote.textContent = 'Vui lòng đăng ký tài khoản bằng email và đăng nhập để sử dụng hệ thống trình chiếu.';
  }
}

function openProfileModal() {
  if (!currentUser) return;
  profileMsg.classList.add('hidden');
  profTitleName.textContent = currentUser.fullName;
  profTitleEmail.textContent = currentUser.email;
  selectedAvatarColor = currentUser.avatarColor || '#3b82f6';
  profAvatarPreview.textContent = initials(currentUser.fullName);
  profAvatarPreview.style.background = selectedAvatarColor;

  $('prof-name').value = currentUser.fullName || '';
  $('prof-role').value = currentUser.role || '';
  $('prof-org').value = currentUser.organization || '';
  $('prof-bio').value = currentUser.bio || '';
  $('prof-cur-pw').value = '';
  $('prof-new-pw').value = '';

  document.querySelectorAll('#prof-colors .c-dot').forEach((d) => {
    d.classList.toggle('active', d.dataset.color === selectedAvatarColor);
  });
  showModal(profileModal);
}

// Modal controls
document.querySelectorAll('.modal-close').forEach((btn) => {
  btn.addEventListener('click', () => hideModal($(btn.dataset.close)));
});
[authModal, profileModal].forEach((m) => {
  m.addEventListener('click', (e) => {
    if (e.target === m) hideModal(m);
  });
});
document.querySelectorAll('.m-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
});

$('btn-open-login').addEventListener('click', () => {
  switchAuthTab('login');
  showModal(authModal);
});
$('btn-open-register').addEventListener('click', () => {
  switchAuthTab('register');
  showModal(authModal);
});
heroRegister.addEventListener('click', () => {
  switchAuthTab('register');
  showModal(authModal);
});
heroStart.addEventListener('click', () => {
  if (currentUser) {
    window.location.href = currentUser.isAdmin ? 'admin.html' : 'studio.html';
  } else {
    switchAuthTab('login');
    showModal(authModal);
  }
});
$('btn-open-profile').addEventListener('click', openProfileModal);

// Avatar color picker
document.querySelectorAll('#prof-colors .c-dot').forEach((dot) => {
  dot.addEventListener('click', () => {
    selectedAvatarColor = dot.dataset.color;
    profAvatarPreview.style.background = selectedAvatarColor;
    document.querySelectorAll('#prof-colors .c-dot').forEach((d) => d.classList.toggle('active', d === dot));
  });
});

// Login submit
formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.classList.add('hidden');
  const email = $('login-email').value.trim();
  const password = $('login-password').value;

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Đăng nhập thất bại.');
    currentUser = data.user;
    hideModal(authModal);
    formLogin.reset();
    renderAuthState();
    if (location.search) history.replaceState(null, '', '/');
  } catch (err) {
    authError.textContent = err.message;
    authError.classList.remove('hidden');
  }
});

// Register submit
formRegister.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.classList.add('hidden');
  const fullName = $('reg-name').value.trim();
  const email = $('reg-email').value.trim();
  const organization = $('reg-org').value.trim();
  const password = $('reg-password').value;
  const confirm = $('reg-confirm').value;

  if (password !== confirm) {
    authError.textContent = 'Mật khẩu nhập lại không khớp.';
    authError.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName, email, organization, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Đăng ký thất bại.');
    currentUser = data.user;
    hideModal(authModal);
    formRegister.reset();
    renderAuthState();
    if (location.search) history.replaceState(null, '', '/');
  } catch (err) {
    authError.textContent = err.message;
    authError.classList.remove('hidden');
  }
});

// Logout
$('btn-logout').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  currentUser = null;
  renderAuthState();
});

// Profile update
formProfile.addEventListener('submit', async (e) => {
  e.preventDefault();
  profileMsg.classList.add('hidden');
  const payload = {
    fullName: $('prof-name').value.trim(),
    role: $('prof-role').value.trim(),
    organization: $('prof-org').value.trim(),
    bio: $('prof-bio').value.trim(),
    avatarColor: selectedAvatarColor,
  };
  const newPassword = $('prof-new-pw').value;
  if (newPassword) {
    payload.currentPassword = $('prof-cur-pw').value;
    payload.newPassword = newPassword;
  }

  try {
    const res = await fetch('/api/auth/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể cập nhật hồ sơ.');
    currentUser = data.user;
    renderAuthState();
    profTitleName.textContent = currentUser.fullName;
    profAvatarPreview.textContent = initials(currentUser.fullName);
    $('prof-cur-pw').value = '';
    $('prof-new-pw').value = '';
    profileMsg.textContent = '✅ Đã lưu thông tin cá nhân thành công!';
    profileMsg.className = 'form-alert success';
  } catch (err) {
    profileMsg.textContent = err.message;
    profileMsg.className = 'form-alert error';
  }
});

// Boot: check session & handle ?auth=login redirect from studio.html
async function init() {
  try {
    const res = await fetch('/api/auth/me');
    if (res.ok) {
      const data = await res.json();
      currentUser = data.user;
    }
  } catch {
    // ignore
  }
  renderAuthState();

  const params = new URLSearchParams(location.search);
  const authParam = params.get('auth');
  if (!currentUser && (authParam === 'login' || authParam === 'register')) {
    switchAuthTab(authParam);
    showModal(authModal);
  }
}

init();
