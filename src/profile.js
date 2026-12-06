// Dedicated User Profile & Presentation Evaluation History Page Controller.

import { FaceAuthEngine } from './faceAuth.js';
import { clearUserDeckHistory } from './deckHistory.js';
import { formatDurationShort } from './sessionAnalytics.js';
import { renderEvaluationHtml, scoreColor } from './evaluationView.js';

const $ = (id) => document.getElementById(id);
const faceAuth = new FaceAuthEngine();

let currentUser = null;
let selectedAvatarColor = '#3b82f6';
let evaluations = [];

const profileMsg = $('profile-msg');
const formProfile = $('form-profile');

function initials(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  return (parts[0]?.[0] || 'U').toUpperCase() + (parts.length > 1 ? parts[parts.length - 1][0].toUpperCase() : '');
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function showAlert(text, type = 'success') {
  if (!profileMsg) return;
  if (!text) { profileMsg.classList.add('hidden'); return; }
  profileMsg.textContent = text;
  profileMsg.className = `form-alert ${type}`;
}

function showModal(el) {
  if (!el) return;
  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
}

function hideModal(el) {
  if (!el) return;
  el.classList.add('hidden');
  el.setAttribute('aria-hidden', 'true');
}

// Tabs
function activateTab(paneId) {
  document.querySelectorAll('.pp-tab').forEach((t) => t.classList.toggle('active', t.dataset.pane === paneId));
  document.querySelectorAll('.pp-pane').forEach((p) => p.classList.toggle('active', p.id === `pane-${paneId}`));
}

document.querySelectorAll('.pp-tab').forEach((tab) => {
  tab.addEventListener('click', () => activateTab(tab.dataset.pane));
});

function renderProfile() {
  if (!currentUser) return;
  selectedAvatarColor = currentUser.avatarColor || '#3b82f6';
  $('prof-avatar-preview').textContent = initials(currentUser.fullName);
  $('prof-avatar-preview').style.background = selectedAvatarColor;
  $('prof-title-name').textContent = currentUser.fullName;
  $('prof-title-email').textContent = currentUser.email;

  $('prof-name').value = currentUser.fullName || '';
  $('prof-role').value = currentUser.role || '';
  $('prof-org').value = currentUser.organization || '';
  $('prof-bio').value = currentUser.bio || '';
  $('prof-cur-pw').value = '';
  $('prof-new-pw').value = '';

  document.querySelectorAll('#prof-colors .c-dot').forEach((d) => {
    d.classList.toggle('active', d.dataset.color === selectedAvatarColor);
  });

  const isAdmin = Boolean(currentUser.isAdmin);
  $('nav-studio-link')?.classList.toggle('hidden', isAdmin);
  $('hero-studio-btn')?.classList.toggle('hidden', isAdmin);
  $('home-face-box')?.classList.toggle('hidden', isAdmin);
  $('home-delete-account-card')?.classList.toggle('hidden', isAdmin);
  updateHomeFaceUI();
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

// Color picker
document.querySelectorAll('#prof-colors .c-dot').forEach((dot) => {
  dot.addEventListener('click', () => {
    selectedAvatarColor = dot.dataset.color;
    document.querySelectorAll('#prof-colors .c-dot').forEach((d) => d.classList.toggle('active', d === dot));
    $('prof-avatar-preview').style.background = selectedAvatarColor;
  });
});

// Profile update
formProfile?.addEventListener('submit', async (e) => {
  e.preventDefault();
  showAlert('');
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
    renderProfile();
    showAlert('Đã lưu thông tin cá nhân thành công!', 'success');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

// Logout
$('btn-page-logout')?.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = 'index.html';
});

// --- Facial Authentication Enrollment Modal (3-5 photos + Consent) ---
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
$('btn-close-home-face')?.addEventListener('click', closeHomeFaceModal);
$('btn-cancel-home-face')?.addEventListener('click', closeHomeFaceModal);
homeFaceModal?.addEventListener('click', (e) => { if (e.target === homeFaceModal) closeHomeFaceModal(); });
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
    updateHomeFaceUI();
    showAlert('Đã lưu dữ liệu gương mặt vào tài khoản thành công.', 'success');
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
    showAlert('Vui lòng nhập mật khẩu tài khoản để xóa dữ liệu gương mặt.', 'error');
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
    showAlert('Đã xóa dữ liệu gương mặt.', 'success');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

$('btn-home-delete-account')?.addEventListener('click', async () => {
  const currentPassword = $('home-delete-pw')?.value || '';
  if (!currentPassword) {
    showAlert('Vui lòng nhập mật khẩu tài khoản để xác nhận xóa tài khoản.', 'error');
    return;
  }
  const ok = confirm(
    'Bạn có chắc chắn muốn XÓA VĨNH VIỄN tài khoản này?\n\nToàn bộ thông tin cá nhân, dữ liệu sinh trắc học gương mặt, lịch sử đánh giá và bài thuyết trình sẽ bị xóa và không thể khôi phục.'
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
    alert('Tài khoản và toàn bộ dữ liệu cá nhân liên quan đã được xóa vĩnh viễn khỏi hệ thống.');
    window.location.href = 'index.html';
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
});

// --- Evaluation History List & Detail Modal ---
const evalListEl = $('eval-history-list');
const evalDetailModal = $('eval-detail-modal');
const evalDetailBody = $('eval-detail-body');

async function loadEvaluations() {
  try {
    const res = await fetch('/api/auth/evaluations');
    if (!res.ok) return;
    const data = await res.json();
    evaluations = Array.isArray(data.evaluations) ? data.evaluations : [];
    renderEvaluationsList();
  } catch { /* ignore */ }
}

function renderEvaluationsList() {
  if ($('eval-count-badge')) $('eval-count-badge').textContent = String(evaluations.length);
  if (!evalListEl) return;
  if (!evaluations.length) {
    evalListEl.innerHTML = `
      <div class="eval-empty-state">
        <strong>Chưa có bài đánh giá buổi thuyết trình nào được lưu.</strong><br>
        Trong phòng trình chiếu, hãy bấm <strong>Bắt đầu trình chiếu</strong> → trình bày bài → bấm <strong>Kết thúc</strong> → <strong>Lưu lại đánh giá</strong> để lưu kết quả vào đây.
      </div>
    `;
    return;
  }

  evalListEl.innerHTML = '';
  for (const ev of evaluations) {
    const col = scoreColor(ev.overallScore);
    const dateStr = ev.savedAt ? new Date(ev.savedAt).toLocaleString('vi-VN', { hour12: false }) : '';
    const c = ev.criteria || {};
    const row = document.createElement('div');
    row.className = 'eval-list-item';
    row.innerHTML = `
      <div class="eval-item-left">
        <div class="eval-score-pill" style="color:${col}">
          <span>${ev.overallScore}</span>
          <small>/100</small>
        </div>
        <div style="min-width:0">
          <div class="eval-item-title">${esc(ev.deckName)}</div>
          <div class="eval-item-meta">${esc(dateStr)} · Thời lượng ${formatDurationShort(ev.durationSec)} · ${ev.visitedSlides}/${ev.totalSlides} slide · <strong>${esc(ev.grade || '')}</strong></div>
          <div class="eval-mini-chips">
            <span class="eval-chip">Thời gian: ${c.pacing ?? 0}</span>
            <span class="eval-chip">Khán giả: ${c.audience ?? 0}</span>
            <span class="eval-chip">Trực quan: ${c.engagement ?? 0}</span>
            <span class="eval-chip">Nội dung: ${c.content ?? 0}</span>
          </div>
        </div>
      </div>
      <div class="eval-item-actions">
        <button type="button" class="btn btn-primary btn-sm" data-view="${esc(ev.id)}">Xem chi tiết</button>
        <button type="button" class="btn btn-ghost btn-sm" data-del="${esc(ev.id)}" title="Xóa bản đánh giá">Xóa</button>
      </div>
    `;

    row.addEventListener('click', async (e) => {
      const delBtn = e.target.closest('button[data-del]');
      if (delBtn) {
        e.stopPropagation();
        if (!confirm(`Xóa bản đánh giá cho "${ev.deckName}"?`)) return;
        const res = await fetch(`/api/auth/evaluations/${encodeURIComponent(ev.id)}`, { method: 'DELETE' });
        if (res.ok) {
          evaluations = evaluations.filter((x) => x.id !== ev.id);
          renderEvaluationsList();
          showAlert('Đã xóa bản đánh giá.', 'success');
        }
        return;
      }
      openEvaluationDetail(ev);
    });

    evalListEl.appendChild(row);
  }
}

function openEvaluationDetail(ev) {
  if ($('eval-detail-title')) $('eval-detail-title').textContent = `Đánh giá: ${ev.deckName}`;
  if ($('eval-detail-sub')) {
    const dt = ev.savedAt ? new Date(ev.savedAt).toLocaleString('vi-VN', { hour12: false }) : '';
    $('eval-detail-sub').textContent = `Lưu lúc ${dt} · Xếp loại: ${ev.grade || ''}`;
  }
  if (evalDetailBody) evalDetailBody.innerHTML = renderEvaluationHtml(ev);
  showModal(evalDetailModal);
}

$('btn-close-eval-detail')?.addEventListener('click', () => hideModal(evalDetailModal));
$('btn-done-eval-detail')?.addEventListener('click', () => hideModal(evalDetailModal));
evalDetailModal?.addEventListener('click', (e) => { if (e.target === evalDetailModal) hideModal(evalDetailModal); });
$('btn-refresh-evals')?.addEventListener('click', loadEvaluations);

// Boot
async function boot() {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) {
      window.location.replace('/?auth=login&next=profile.html');
      return;
    }
    const data = await res.json();
    currentUser = data.user;
    renderProfile();
    await loadEvaluations();

    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'evaluations') activateTab('evaluations');
  } catch {
    window.location.replace('/?auth=login&next=profile.html');
  }
}

boot();
