// Homepage controller: handles email registration, login, logout, profile management,
// and interactive 3-5 photo Facial Authentication enrollment.

import { FaceAuthEngine } from './faceAuth.js';
import { clearUserDeckHistory } from './deckHistory.js';

const $ = (id) => document.getElementById(id);
const faceAuth = new FaceAuthEngine();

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

const profileModal = $('profile-modal');
const profileMsg = $('profile-msg');
const formProfile = $('form-profile');
const profAvatarPreview = $('prof-avatar-preview');
const profTitleName = $('prof-title-name');
const profTitleEmail = $('prof-title-email');

let currentUser = null;
let selectedAvatarColor = '#3b82f6';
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
  $('prof-studio-link')?.classList.toggle('hidden', Boolean(currentUser.isAdmin));
  $('home-face-box')?.classList.toggle('hidden', Boolean(currentUser.isAdmin));
  const delBox = $('home-delete-account-box');
  if (delBox) {
    delBox.classList.toggle('hidden', Boolean(currentUser.isAdmin));
    delBox.open = false;
  }
  if ($('home-delete-pw')) $('home-delete-pw').value = '';
  updateHomeFaceUI();
  showModal(profileModal);
}

function updateHomeFaceUI() {
  const has = Boolean(currentUser?.hasFaceData);
  const tag = $('home-face-status');
  if (tag) {
    tag.textContent = has ? `Đã đăng ký (${currentUser.faceDescriptors.length} mẫu)` : 'Chưa đăng ký';
    tag.classList.toggle('ready', has);
  }
  $('btn-home-face-delete')?.classList.toggle('hidden', !has);
  $('home-face-pw-wrap')?.classList.toggle('hidden', !has);
  if ($('btn-home-face-enroll')) {
    $('btn-home-face-enroll').textContent = has ? 'Cập nhật gương mặt' : 'Đăng ký gương mặt';
  }
}

// Modal controls
document.querySelectorAll('.modal-close').forEach((btn) => {
  btn.addEventListener('click', () => hideModal($(btn.dataset.close)));
});
[authModal, profileModal, guideModal].forEach((m) => {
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

// --- Interactive Face Enrollment Modal on Homepage (3-5 photos) ---
const homeFaceModal = $('home-face-modal');
const homeFaceVideo = $('home-face-video');
const homeFaceMsg = $('home-face-msg');
const homeFaceCounter = $('home-face-counter');
const homeFaceThumbs = $('home-face-thumbs');
const btnHomeFaceCapture = $('btn-home-face-capture');
const btnHomeFaceConfirm = $('btn-home-face-confirm');
const homeFaceConsent = $('home-face-consent');
const FACE_MIN_SHOTS = 3;
const FACE_MAX_SHOTS = 5;
let homeFaceStream = null;
let homeFaceShots = [];

function updateHomeFaceConfirmState() {
  if (!btnHomeFaceConfirm) return;
  const enoughShots = homeFaceShots.length >= FACE_MIN_SHOTS;
  const consented = Boolean(homeFaceConsent?.checked);
  btnHomeFaceConfirm.disabled = !(enoughShots && consented);
}

homeFaceConsent?.addEventListener('change', updateHomeFaceConfirmState);

function setHomeFaceAlert(text, type = 'error') {
  if (!homeFaceMsg) return;
  if (!text) { homeFaceMsg.classList.add('hidden'); return; }
  homeFaceMsg.textContent = text;
  homeFaceMsg.className = `form-alert ${type}`;
}

function renderHomeFaceSlots() {
  const count = homeFaceShots.length;
  const missing = Math.max(0, FACE_MIN_SHOTS - count);
  if (homeFaceCounter) {
    homeFaceCounter.textContent = missing > 0
      ? `Đã chụp: ${count} / ${FACE_MAX_SHOTS} ảnh (còn thiếu ${missing} ảnh)`
      : `Đã chụp: ${count} / ${FACE_MAX_SHOTS} ảnh (đủ ảnh — hãy đánh dấu đồng ý bên dưới)`;
  }
  if (btnHomeFaceCapture) btnHomeFaceCapture.disabled = count >= FACE_MAX_SHOTS;
  updateHomeFaceConfirmState();

  if (!homeFaceThumbs) return;
  homeFaceThumbs.innerHTML = '';
  for (let i = 0; i < FACE_MAX_SHOTS; i++) {
    const slot = document.createElement('div');
    const shot = homeFaceShots[i];
    slot.className = 'face-thumb-slot' + (shot ? ' filled' : '');
    if (shot) {
      slot.innerHTML = `<img src="${shot.dataUrl}" alt="Ảnh ${i + 1}"><button type="button" class="face-thumb-del" title="Xóa ảnh">×</button>`;
      slot.querySelector('.face-thumb-del').addEventListener('click', () => {
        homeFaceShots.splice(i, 1);
        renderHomeFaceSlots();
      });
    } else {
      slot.textContent = i < FACE_MIN_SHOTS ? `Ảnh ${i + 1}*` : `Ảnh ${i + 1}`;
    }
    homeFaceThumbs.appendChild(slot);
  }
}

async function openHomeFaceModal() {
  hideModal(profileModal);
  homeFaceShots = [];
  setHomeFaceAlert('');
  const alreadyHas = Boolean(currentUser?.hasFaceData);
  if ($('home-face-title')) $('home-face-title').textContent = alreadyHas ? 'Cập nhật dữ liệu gương mặt' : 'Đăng ký dữ liệu gương mặt';
  if (btnHomeFaceConfirm) {
    btnHomeFaceConfirm.textContent = alreadyHas
      ? 'Xác nhận cập nhật dữ liệu gương mặt'
      : 'Xác nhận đăng ký dữ liệu gương mặt';
  }
  $('home-face-modal-pw-wrap')?.classList.toggle('hidden', !alreadyHas);
  if ($('home-face-modal-pw')) $('home-face-modal-pw').value = $('home-face-pw')?.value || '';
  if (homeFaceConsent) homeFaceConsent.checked = false;

  renderHomeFaceSlots();
  showModal(homeFaceModal);

  try {
    homeFaceStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    homeFaceVideo.srcObject = homeFaceStream;
    await homeFaceVideo.play();
    setHomeFaceAlert('Đang chuẩn bị mô hình nhận diện gương mặt...', 'success');
    await faceAuth.init();
    setHomeFaceAlert('');
  } catch (err) {
    setHomeFaceAlert(`Không thể mở camera/mô hình: ${err.message || err}`, 'error');
  }
}

function closeHomeFaceModal() {
  if (homeFaceStream) {
    homeFaceStream.getTracks().forEach((t) => t.stop());
    homeFaceStream = null;
  }
  if (homeFaceVideo) homeFaceVideo.srcObject = null;
  hideModal(homeFaceModal);
}

$('btn-home-face-enroll')?.addEventListener('click', openHomeFaceModal);
$('btn-close-home-face')?.addEventListener('click', () => { closeHomeFaceModal(); openProfileModal(); });
$('btn-cancel-home-face')?.addEventListener('click', () => { closeHomeFaceModal(); openProfileModal(); });
homeFaceModal?.addEventListener('click', (e) => {
  if (e.target === homeFaceModal) { closeHomeFaceModal(); openProfileModal(); }
});
$('btn-home-face-reset')?.addEventListener('click', () => {
  homeFaceShots = [];
  setHomeFaceAlert('');
  renderHomeFaceSlots();
});

btnHomeFaceCapture?.addEventListener('click', async () => {
  if (homeFaceShots.length >= FACE_MAX_SHOTS) return;
  setHomeFaceAlert('');
  btnHomeFaceCapture.disabled = true;
  const prev = btnHomeFaceCapture.textContent;
  btnHomeFaceCapture.textContent = 'Đang xử lý...';
  try {
    if (!faceAuth.ready) await faceAuth.init();
    const box = await faceAuth.detectFace(homeFaceVideo);
    if (!box) throw new Error('Không phát hiện rõ gương mặt. Hãy nhìn thẳng vào khung tròn.');
    const descriptor = await faceAuth.extractEmbedding(homeFaceVideo, box);
    if (!descriptor) throw new Error('Không thể trích xuất đặc trưng gương mặt.');

    const c = document.createElement('canvas');
    c.width = 160; c.height = 160;
    const ctx = c.getContext('2d');
    const vw = homeFaceVideo.videoWidth || 640;
    const vh = homeFaceVideo.videoHeight || 480;
    const side = Math.min(vw, vh);
    ctx.translate(160, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(homeFaceVideo, (vw - side) * 0.5, (vh - side) * 0.5, side, side, 0, 0, 160, 160);

    homeFaceShots.push({ dataUrl: c.toDataURL('image/jpeg', 0.8), descriptor });
    renderHomeFaceSlots();
  } catch (err) {
    setHomeFaceAlert(err.message || String(err), 'error');
  } finally {
    btnHomeFaceCapture.textContent = prev;
    btnHomeFaceCapture.disabled = homeFaceShots.length >= FACE_MAX_SHOTS;
  }
});

btnHomeFaceConfirm?.addEventListener('click', async () => {
  if (homeFaceShots.length < FACE_MIN_SHOTS) return;
  if (!homeFaceConsent?.checked) {
    setHomeFaceAlert('Vui lòng đánh dấu đồng ý cho phép hệ thống thu thập dữ liệu gương mặt trước khi xác nhận.', 'error');
    return;
  }
  const alreadyHas = Boolean(currentUser?.hasFaceData);
  const currentPassword = $('home-face-modal-pw')?.value || '';
  if (alreadyHas && !currentPassword) {
    setHomeFaceAlert('Vui lòng nhập mật khẩu tài khoản để xác nhận cập nhật dữ liệu gương mặt.', 'error');
    return;
  }
  btnHomeFaceConfirm.disabled = true;
  const prev = btnHomeFaceConfirm.textContent;
  btnHomeFaceConfirm.textContent = 'Đang lưu...';
  try {
    const res = await fetch('/api/auth/face', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        descriptors: homeFaceShots.map((s) => s.descriptor),
        currentPassword,
        consentAccepted: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể lưu dữ liệu gương mặt.');
    currentUser = data.user;
    closeHomeFaceModal();
    openProfileModal();
    profileMsg.textContent = 'Đã lưu dữ liệu gương mặt vào tài khoản thành công.';
    profileMsg.className = 'form-alert success';
  } catch (err) {
    setHomeFaceAlert(err.message || String(err), 'error');
    updateHomeFaceConfirmState();
  } finally {
    btnHomeFaceConfirm.textContent = prev;
  }
});

$('btn-home-face-delete')?.addEventListener('click', async () => {
  const currentPassword = $('home-face-pw')?.value || '';
  if (!currentPassword) {
    profileMsg.textContent = 'Vui lòng nhập mật khẩu tài khoản để xóa dữ liệu gương mặt.';
    profileMsg.className = 'form-alert error';
    return;
  }
  if (!confirm('Xóa dữ liệu gương mặt đã đăng ký của tài khoản này?')) return;
  try {
    const res = await fetch('/api/auth/face', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể xóa.');
    currentUser = data.user;
    if ($('home-face-pw')) $('home-face-pw').value = '';
    updateHomeFaceUI();
    profileMsg.textContent = 'Đã xóa dữ liệu gương mặt.';
    profileMsg.className = 'form-alert success';
  } catch (err) {
    profileMsg.textContent = err.message;
    profileMsg.className = 'form-alert error';
  }
});

$('btn-home-delete-account')?.addEventListener('click', async () => {
  const currentPassword = $('home-delete-pw')?.value || '';
  if (!currentPassword) {
    profileMsg.textContent = 'Vui lòng nhập mật khẩu tài khoản để xác nhận xóa tài khoản.';
    profileMsg.className = 'form-alert error';
    return;
  }
  const ok = confirm(
    'Bạn có chắc chắn muốn XÓA VĨNH VIỄN tài khoản này?\n\nToàn bộ thông tin cá nhân, dữ liệu sinh trắc học gương mặt và lịch sử thuyết trình sẽ bị xóa và không thể khôi phục.'
  );
  if (!ok) return;

  const btn = $('btn-home-delete-account');
  btn.disabled = true;
  const prevText = btn.textContent;
  btn.textContent = 'Đang xóa...';
  try {
    const deletedUserId = currentUser?.id;
    const res = await fetch('/api/auth/delete-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể xóa tài khoản.');
    if (deletedUserId) await clearUserDeckHistory(deletedUserId);
    currentUser = null;
    hideModal(profileModal);
    renderAuthState();
    alert('Tài khoản và toàn bộ dữ liệu cá nhân liên quan đã được xóa vĩnh viễn khỏi hệ thống.');
  } catch (err) {
    profileMsg.textContent = err.message;
    profileMsg.className = 'form-alert error';
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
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

init();
