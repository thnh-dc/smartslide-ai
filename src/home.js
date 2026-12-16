// Homepage controller: handles email registration, login, logout, and navigation to dedicated Profile/Studio pages.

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
const guideModal = $('guide-modal');

let currentUser = null;
let captchaVerified = false;

function resetFunCaptcha() {
  captchaVerified = false;
  $('fun-captcha')?.classList.remove('verified');
  $('fun-captcha-done')?.classList.add('hidden');
  if ($('btn-login-submit')) $('btn-login-submit').disabled = true;
}

$('btn-captcha-verify')?.addEventListener('click', () => {
  captchaVerified = true;
  $('fun-captcha')?.classList.add('verified');
  $('fun-captcha-done')?.classList.remove('hidden');
  if ($('btn-login-submit')) $('btn-login-submit').disabled = false;
  if (window.lucide) window.lucide.createIcons();
});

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
  if (tab === 'login') resetFunCaptcha();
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

// Modal controls
document.querySelectorAll('.modal-close').forEach((btn) => {
  btn.addEventListener('click', () => hideModal($(btn.dataset.close)));
});
[authModal, guideModal].forEach((m) => {
  if (!m) return;
  m.addEventListener('click', (e) => {
    if (e.target === m) hideModal(m);
  });
});
$('btn-open-guide')?.addEventListener('click', () => showModal(guideModal));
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
$('btn-open-profile')?.addEventListener('click', () => {
  window.location.href = 'profile.html';
});

// Login submit
formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!captchaVerified) {
    authError.textContent = 'Vui lòng bấm "Xác nhận" ở mục xác thực không phải Robot trước khi đăng nhập.';
    authError.className = 'form-alert error';
    return;
  }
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
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    if (next && ['profile.html', 'studio.html', 'admin.html'].includes(next)) {
      window.location.href = currentUser.isAdmin && next === 'studio.html' ? 'admin.html' : next;
      return;
    }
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
    formRegister.reset();
    switchAuthTab('login');
    if ($('login-email')) $('login-email').value = email;
    if ($('login-password')) $('login-password').value = '';
    authError.textContent = 'Đăng ký tài khoản thành công! Vui lòng đăng nhập bằng tài khoản vừa tạo.';
    authError.className = 'form-alert success';
  } catch (err) {
    authError.textContent = err.message;
    authError.className = 'form-alert error';
  }
});

// Logout
$('btn-logout').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  currentUser = null;
  renderAuthState();
});

// --- Fun Elastic Rubber-Band Captcha (always snaps back to "Siu đẹp zai") ---
(function initElasticCaptcha() {
  const wrap = $('elastic-wrap');
  const knob = $('elastic-knob');
  const pathBg = $('elastic-track-bg');
  const pathFg = $('elastic-track-fg');
  const note = $('fun-captcha-note');
  if (!wrap || !knob || !pathBg || !pathFg) return;

  const REST_X = 322;
  const REST_Y = 30;
  let kx = REST_X, ky = REST_Y;
  let vx = 0, vy = 0;
  let dragging = false;
  let animId = null;

  function render() {
    // Control point pulls the elastic string while both endpoints (18,30) and (322,30) stay anchored!
    const dx = kx - REST_X;
    const dy = ky - REST_Y;
    const cx = 170 + dx * 0.85;
    const cy = 30 + dy * 1.35;
    const d = `M 18 30 Q ${cx.toFixed(1)} ${cy.toFixed(1)} 322 30`;
    pathBg.setAttribute('d', d);
    pathFg.setAttribute('d', d);

    knob.style.left = `${(kx / 340) * 100}%`;
    knob.style.top = `${(ky / 60) * 100}%`;
  }

  function stepSpring() {
    if (dragging) { animId = null; return; }
    const fx = (REST_X - kx) * 0.24;
    const fy = (REST_Y - ky) * 0.24;
    vx = (vx + fx) * 0.72;
    vy = (vy + fy) * 0.72;
    kx += vx;
    ky += vy;
    render();
    if (Math.abs(REST_X - kx) > 0.3 || Math.abs(REST_Y - ky) > 0.3 || Math.abs(vx) > 0.2 || Math.abs(vy) > 0.2) {
      animId = requestAnimationFrame(stepSpring);
    } else {
      kx = REST_X; ky = REST_Y; vx = 0; vy = 0;
      render();
      animId = null;
    }
  }

  function updateFromPointer(e) {
    const r = wrap.getBoundingClientRect();
    const rawX = ((e.clientX - r.left) / r.width) * 340;
    const rawY = ((e.clientY - r.top) / r.height) * 60;
    // Rubber-band resistance: stretches smoothly toward pointer, never lets go of "Siu đẹp zai"
    const pullX = rawX - REST_X;
    const pullY = rawY - REST_Y;
    kx = REST_X + Math.tanh(pullX / 170) * 135;
    ky = REST_Y + Math.tanh(pullY / 45) * 26;
    render();
    if (note) {
      note.textContent = pullX < -40
        ? 'Đừng cố kéo nữa, sự thật không thể thay đổi!'
        : 'Đã xác nhận: Siu đẹp zai';
    }
  }

  wrap.addEventListener('pointerdown', (e) => {
    dragging = true;
    wrap.classList.add('dragging');
    wrap.setPointerCapture?.(e.pointerId);
    if (animId) { cancelAnimationFrame(animId); animId = null; }
    updateFromPointer(e);
  });

  wrap.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    updateFromPointer(e);
  });

  const release = () => {
    if (!dragging) return;
    dragging = false;
    wrap.classList.remove('dragging');
    if (note) note.textContent = 'Đã xác nhận: Siu đẹp zai';
    if (!animId) animId = requestAnimationFrame(stepSpring);
  };

  wrap.addEventListener('pointerup', release);
  wrap.addEventListener('pointercancel', release);
  render();
})();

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

// --- Repeatable Scroll Reveal (blur -> clear every time user scrolls in/out) ---
(function initScrollReveal() {
  const groups = [
    '.hero-copy, .hero-visual',
    '.trust-item',
    '.section-head',
    '.f-card',
    '.g-pill',
    '.hdmi-card',
    '.footer-inner',
  ];

  const targets = [];
  for (const selector of groups) {
    const nodes = document.querySelectorAll(selector);
    nodes.forEach((node, idx) => {
      node.classList.add('scroll-reveal');
      // Subtle stagger delay for cards inside grids
      const delayMs = selector === '.section-head' || selector === '.footer-inner'
        ? 0
        : (idx % 4) * 75;
      node.style.transitionDelay = `${delayMs}ms`;
      targets.push(node);
    });
  }

  if (!targets.length) return;

  if (!('IntersectionObserver' in window)) {
    targets.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
        } else {
          // Reset when scrolled out of view so the reveal replays on every pass
          entry.target.classList.remove('is-visible');
        }
      }
    },
    {
      threshold: 0.12,
      rootMargin: '0px 0px -36px 0px',
    }
  );

  targets.forEach((el) => observer.observe(el));
})();

init();
