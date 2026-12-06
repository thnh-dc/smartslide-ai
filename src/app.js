// Main Presenter Dashboard Controller for SmartSlide.
// Coordinates PPTX import, SlideEngine, HandCamera + SlideGestureController,
// Webcam skeleton overlay, HDMI BroadcastChannel sync, keyboard shortcuts, and timer.

import { HandCamera } from './hands.js';
import { SlideGestureController } from './logic/slideGestures.js';
import { drawHandSkeleton } from './webcamOverlay.js';
import { parsePptxFile } from './pptxParser.js';
import { parsePdfFile } from './pdfParser.js';
import { SlideEngine, TRANSITIONS } from './slideEngine.js';
import { saveDeckToHistory, listDeckHistory, deleteDeckHistory, clearUserDeckHistory } from './deckHistory.js';
import { FaceAuthEngine } from './faceAuth.js';

// DOM refs
const el = (id) => document.getElementById(id);
const videoEl = el('webcam-video');
const canvasEl = el('webcam-canvas');
const camPlaceholder = el('webcam-placeholder');
const camStatusText = el('webcam-status-text');
const camDot = el('cam-dot');
const camFps = el('cam-fps');
const btnCam = el('btn-cam');
const gestureBadge = el('gesture-badge');
const gestureProgressBar = el('gesture-progress-bar');

const btnImport = el('btn-import');
const pptxInput = el('pptx-input');
const deckNameEl = el('deck-name');
const deckCountEl = el('deck-count');
const slideListEl = el('slide-list');
const speakerNotesEl = el('speaker-notes');
const chkGestureEnabled = el('chk-gesture-enabled');
const selSensitivity = el('sel-sensitivity');

const stagePanel = el('stage-panel');
const stageEl = el('slide-stage');
const toastEl = el('action-toast');
const hdmiPill = el('hdmi-status-pill');
const hdmiText = el('hdmi-status-text');
const dropOverlay = el('drop-overlay');

const btnPrev = el('btn-prev');
const btnNext = el('btn-next');
const curSlideNum = el('cur-slide-num');
const totalSlideNum = el('total-slide-num');
const selTransition = el('sel-transition');
const btnSorter = el('btn-sorter');
const btnBoard = el('btn-board');
const btnLaser = el('btn-laser');
const btnZoomOut = el('btn-zoom-out');
const btnZoomReset = el('btn-zoom-reset');
const btnZoomIn = el('btn-zoom-in');
const btnBlackout = el('btn-blackout');
const btnFullscreen = el('btn-fullscreen');
const btnHdmi = el('btn-hdmi');
const timerDisplay = el('timer-display');
const btnTimer = el('btn-timer');
const btnTimerReset = el('btn-timer-reset');

// Core instances
const engine = new SlideEngine(stageEl);
const camera = new HandCamera(videoEl);
const gestures = new SlideGestureController();
const faceAuth = new FaceAuthEngine();
const channel = new BroadcastChannel('smartslide-hdmi-sync');

// Facial Authentication live verification + tracking lock state
const FACE_VERIFY_THRESHOLD = 65; // >= 65% locks the verified face until they leave the frame
const FACE_LOST_GRACE_S = 1.8;    // unlock only when person truly leaves frame (not occluded by hand)
let faceScorePct = 0;
let faceVerified = false;
let faceLocked = false;
let lockedFaceRawBox = null;      // unmirrored YuNet box of the locked owner face
let faceLockedLostSince = null;
let lastDetectedHands = [];       // latest mirrored hands for hand-over-face occlusion check
let faceLastCheckAt = 0;
let faceCheckBusy = false;
let lastFacesInfo = []; // [{ box, scorePct, verified, label }]
let lastOwnerMirroredBox = null;
let lastOtherMirroredBoxes = [];

// App state
let deck = null;
let currentIndex = 0;
let currentTransition = 'cube';
let currentZoom = 1;
let currentPanX = 0;
let currentPanY = 0;
let blackout = false;
let sorterOpen = false;
let boardOpen = false;
let pinkyWasDrawing = false;
let mouseLaserMode = false;
let gestureEnabled = true;
let hdmiWindow = null;
let hdmiConnected = false;
let rafId = null;
let toastTimer = null;

// Peace dwell-select / zoom-pan state (0.7s dwell)
const PEACE_DWELL_S = 0.7;
let peaceHoverSlide = -1;
let peaceHoverSince = null;
let peaceHoverBoardBtn = null;
let peaceHoverBoardSince = null;
let peaceBoardFired = false;
let peacePanSince = null;
let peacePanGrabbed = false;
let peacePanStartHandX = 0;
let peacePanStartHandY = 0;
let peacePanBaseX = 0;
let peacePanBaseY = 0;

// Timer state
let timerRunning = false;
let timerSeconds = 0;
let timerInterval = null;

// Populate transition selector
for (const t of TRANSITIONS) {
  const opt = document.createElement('option');
  opt.value = t.id;
  opt.textContent = t.label;
  selTransition.appendChild(opt);
}
selTransition.value = currentTransition;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1700);
}

function setHdmiStatus(connected) {
  hdmiConnected = connected;
  hdmiPill.classList.toggle('connected', connected);
  hdmiText.textContent = connected ? 'HDMI: Đang đồng bộ' : 'HDMI: Chưa mở';
}

function broadcastFullState() {
  if (!deck) return;
  channel.postMessage({
    type: 'sync-full',
    deck,
    index: currentIndex,
    transition: currentTransition,
    zoom: currentZoom,
    panX: currentPanX,
    panY: currentPanY,
    blackout,
    sorterOpen,
    boardOpen,
    boardStrokes: engine.boardStrokes,
  });
}

function loadDeck(newDeck) {
  deck = newDeck;
  currentIndex = 0;
  currentZoom = 1;
  currentPanX = 0;
  currentPanY = 0;
  blackout = false;
  sorterOpen = false;

  engine.setTransition(currentTransition);
  engine.setDeck(deck, 0);
  engine.setZoom(1);
  engine.setPan(0, 0);
  engine.setBlackout(false);
  engine.setSorter(false);
  btnBlackout.classList.remove('active');
  btnSorter.classList.remove('active');
  btnZoomReset.textContent = '100%';

  deckNameEl.textContent = deck.name;
  deckNameEl.title = deck.name;
  deckCountEl.textContent = `${deck.slides.length} slides`;
  totalSlideNum.textContent = String(deck.slides.length);

  renderSlideList();
  updateSlideUI();
  broadcastFullState();
}

function renderSlideList() {
  slideListEl.innerHTML = '';
  if (!deck) return;

  const thumbW = 104;
  const thumbH = Math.round((thumbW * deck.height) / deck.width);
  const thumbScale = thumbW / deck.width;

  deck.slides.forEach((s, idx) => {
    const item = document.createElement('button');
    item.className = 'slide-thumb-item' + (idx === currentIndex ? ' active' : '');
    item.dataset.index = String(idx);
    item.innerHTML = `
      <span class="thumb-num">${idx + 1}</span>
      <div class="thumb-preview" style="width:${thumbW}px;height:${thumbH}px">
        <div class="thumb-scale" style="width:${deck.width}px;height:${deck.height}px;transform:scale(${thumbScale.toFixed(4)})">${s.html}</div>
      </div>
      <div class="thumb-info">
        <div class="thumb-title">${escapeText(s.title)}</div>
        ${s.notes ? '<span class="thumb-has-notes">📝 Có ghi chú</span>' : ''}
      </div>
    `;
    item.addEventListener('click', () => goToSlide(idx));
    slideListEl.appendChild(item);
  });
}

function escapeText(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function updateSlideUI() {
  curSlideNum.textContent = String(currentIndex + 1);
  btnPrev.disabled = currentIndex <= 0;
  btnNext.disabled = !deck || currentIndex >= deck.slides.length - 1;

  const items = slideListEl.querySelectorAll('.slide-thumb-item');
  items.forEach((el, idx) => {
    const active = idx === currentIndex;
    el.classList.toggle('active', active);
    if (active) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  const slide = deck?.slides?.[currentIndex];
  speakerNotesEl.textContent = slide?.notes?.trim() || 'Không có ghi chú cho slide này.';
}

function goToSlide(idx, { animate = true, burst = false, toast = '' } = {}) {
  if (!deck) return;
  const clamped = Math.max(0, Math.min(idx, deck.slides.length - 1));
  if (clamped === currentIndex) {
    if (toast) showToast(toast);
    return;
  }
  currentIndex = engine.goTo(clamped, { animate });
  if (burst) engine.triggerBurst();
  updateSlideUI();
  channel.postMessage({
    type: 'slide',
    index: currentIndex,
    transition: currentTransition,
    animate,
    burst,
  });
  if (toast) showToast(toast);
}

function nextSlide(opts = {}) {
  if (!deck) return;
  if (currentIndex < deck.slides.length - 1) goToSlide(currentIndex + 1, opts);
  else showToast('Đã đến slide cuối cùng');
}

function prevSlide(opts = {}) {
  if (!deck) return;
  if (currentIndex > 0) goToSlide(currentIndex - 1, opts);
  else showToast('Đang ở slide đầu tiên');
}

function setZoomLevel(z) {
  currentZoom = Math.max(1, Math.min(2.5, z));
  if (currentZoom <= 1.001) {
    currentPanX = 0;
    currentPanY = 0;
  }
  engine.setZoom(currentZoom);
  engine.setPan(currentPanX, currentPanY);
  btnZoomReset.textContent = `${Math.round(currentZoom * 100)}%`;
  channel.postMessage({ type: 'zoom', zoom: currentZoom, panX: currentPanX, panY: currentPanY });
}

function setPanPosition(px, py) {
  engine.setPan(px, py);
  currentPanX = engine.panX;
  currentPanY = engine.panY;
  channel.postMessage({ type: 'pan', panX: currentPanX, panY: currentPanY });
}

function setSorterState(open) {
  sorterOpen = Boolean(open);
  if (sorterOpen && boardOpen) setBoardState(false);
  engine.setSorter(sorterOpen, (selectedIdx) => {
    setSorterState(false);
    goToSlide(selectedIdx, { toast: `✅ Đã chọn Slide ${selectedIdx + 1}` });
  });
  btnSorter.classList.toggle('active', sorterOpen);
  channel.postMessage({ type: 'sorter', open: sorterOpen });
  showToast(sorterOpen ? '⊞ Slide Sorter (4 slide/hàng)' : '✕ Đã đóng Slide Sorter');
}

function setBoardState(open) {
  boardOpen = Boolean(open);
  if (boardOpen && sorterOpen) setSorterState(false);
  pinkyWasDrawing = false;
  engine.setBoard(boardOpen);
  btnBoard.classList.toggle('active', boardOpen);
  channel.postMessage({ type: 'board', open: boardOpen });
  if (boardOpen) {
    channel.postMessage({ type: 'board-strokes', strokes: engine.boardStrokes });
  }
  showToast(boardOpen ? '📝 Đã mở Bảng vẽ (🤙 1 ngón út để vẽ)' : '✕ Đã đóng Bảng vẽ');
}

engine.setBoardCallbacks(
  (strokes) => channel.postMessage({ type: 'board-strokes', strokes }),
  () => setBoardState(false)
);

function setPeaceCursorState(active, x = 0.5, y = 0.5, progress = 0, grabbed = false) {
  engine.setPeaceCursor(active, x, y, progress, grabbed);
  channel.postMessage({ type: 'peace', active, x, y, progress, grabbed });
}

function resetPeaceInteraction() {
  peaceHoverSlide = -1;
  peaceHoverSince = null;
  peaceHoverBoardBtn = null;
  peaceHoverBoardSince = null;
  peaceBoardFired = false;
  peacePanSince = null;
  peacePanGrabbed = false;
  setPeaceCursorState(false);
}

function setBlackoutState(on) {
  blackout = Boolean(on);
  engine.setBlackout(blackout);
  btnBlackout.classList.toggle('active', blackout);
  channel.postMessage({ type: 'blackout', blackout });
  showToast(blackout ? '⬛ Màn hình tạm nghỉ' : '☀️ Đã bật lại màn hình');
}

function setLaserState(active, x = 0.5, y = 0.5) {
  engine.setLaser(active, x, y);
  channel.postMessage({ type: 'laser', active, x, y });
}

// --- PPTX / PDF Import (Button + Drag & Drop) ---
async function handlePptxFile(file) {
  if (!file) return;
  const lower = file.name.toLowerCase();
  const isPptx = lower.endsWith('.pptx');
  const isPdf = lower.endsWith('.pdf');
  if (!isPptx && !isPdf) {
    showToast('Vui lòng chọn file định dạng .pptx hoặc .pdf');
    return;
  }
  try {
    showToast(`Đang đọc "${file.name}"...`);
    const parsed = isPdf
      ? await parsePdfFile(file, file.name, (pg, total) => showToast(`Đang xử lý PDF: trang ${pg} / ${total}...`))
      : await parsePptxFile(file, file.name);
    loadDeck(parsed);
    if (currentUser?.id) {
      saveDeckToHistory(currentUser.id, parsed).catch((e) => console.warn('History save failed:', e));
    }
    showToast(`Đã tải ${parsed.slides.length} slides từ "${file.name}"`);
  } catch (err) {
    console.error(err);
    showToast(`Lỗi đọc file: ${err.message || err}`);
  }
}

btnImport.addEventListener('click', () => pptxInput.click());
pptxInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  pptxInput.value = '';
  handlePptxFile(file);
});

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  dropOverlay.classList.add('active');
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.classList.remove('active');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.classList.remove('active');
  const file = e.dataTransfer?.files?.[0];
  if (file) handlePptxFile(file);
});

// --- Tabs ---
document.querySelectorAll('.tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    const id = tabBtn.dataset.tab;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b === tabBtn));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.toggle('active', c.id === `tab-${id}`));
  });
});

// --- Controls ---
btnPrev.addEventListener('click', () => prevSlide());
btnNext.addEventListener('click', () => nextSlide());

selTransition.addEventListener('change', () => {
  currentTransition = selTransition.value;
  engine.setTransition(currentTransition);
  channel.postMessage({ type: 'transition', transition: currentTransition });
  showToast(`🎬 Hiệu ứng: ${selTransition.options[selTransition.selectedIndex].text}`);
});

btnSorter.addEventListener('click', () => setSorterState(!sorterOpen));
btnBoard.addEventListener('click', () => setBoardState(!boardOpen));
btnZoomIn.addEventListener('click', () => setZoomLevel(currentZoom + 0.2));
btnZoomOut.addEventListener('click', () => setZoomLevel(currentZoom - 0.2));
btnZoomReset.addEventListener('click', () => setZoomLevel(1));
btnBlackout.addEventListener('click', () => setBlackoutState(!blackout));

btnLaser.addEventListener('click', () => {
  mouseLaserMode = !mouseLaserMode;
  btnLaser.classList.toggle('active', mouseLaserMode);
  stageEl.classList.toggle('laser-cursor', mouseLaserMode);
  if (!mouseLaserMode) setLaserState(false);
  showToast(mouseLaserMode ? '🔴 Bút Laser chuột: BẬT' : '🔴 Bút Laser chuột: TẮT');
});

stageEl.addEventListener('mousemove', (e) => {
  if (!mouseLaserMode) return;
  const vp = stageEl.querySelector('.slide-viewport');
  if (!vp) return;
  const r = vp.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1) setLaserState(true, x, y);
  else setLaserState(false);
});
stageEl.addEventListener('mouseleave', () => {
  if (mouseLaserMode) setLaserState(false);
});

chkGestureEnabled.addEventListener('change', () => {
  gestureEnabled = chkGestureEnabled.checked;
  if (!gestureEnabled) {
    gestures.reset();
    if (!mouseLaserMode) setLaserState(false);
    gestureBadge.textContent = '⏸️ Cử chỉ đang tạm tắt';
  }
});

selSensitivity.addEventListener('change', () => {
  gestures.setSensitivity(selSensitivity.value);
});

// --- Fullscreen (Slide Stage ONLY) ---
btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    stagePanel.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

document.addEventListener('fullscreenchange', () => {
  const isFs = document.fullscreenElement === stagePanel;
  stageEl.classList.toggle('hdmi-fullscreen', isFs);
  btnFullscreen.classList.toggle('active', isFs);
  engine.fit();
});

// --- External HDMI Display Window ---
async function openHdmiWindow() {
  if (hdmiWindow && !hdmiWindow.closed) {
    hdmiWindow.focus();
    broadcastFullState();
    return;
  }

  let features = 'popup=yes,width=1280,height=720,menubar=no,toolbar=no,location=no,status=no';
  // If browser supports Multi-Screen Window Placement API, auto-place on secondary (HDMI) screen!
  try {
    if ('getScreenDetails' in window) {
      const details = await window.getScreenDetails();
      const external = details.screens.find((s) => !s.isPrimary) || details.screens[0];
      if (external) {
        features = `popup=yes,left=${external.availLeft},top=${external.availTop},width=${external.availWidth},height=${external.availHeight},menubar=no,toolbar=no,location=no,status=no`;
      }
    }
  } catch {
    // Permission denied or unsupported — fall back to standard popup window
  }

  hdmiWindow = window.open('display.html', 'SmartSlideHDMI', features);
  if (!hdmiWindow) {
    showToast('⚠️ Trình duyệt đã chặn popup. Hãy cho phép popup để mở màn hình HDMI!');
    return;
  }
  showToast('📺 Đã mở màn hình HDMI — kéo sang máy chiếu và bấm Toàn màn hình!');
}

btnHdmi.addEventListener('click', openHdmiWindow);

channel.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg) return;
  if (msg.type === 'hdmi-ready') {
    setHdmiStatus(true);
    broadcastFullState();
  } else if (msg.type === 'hdmi-pong') {
    setHdmiStatus(true);
  } else if (msg.type === 'hdmi-closed') {
    setHdmiStatus(false);
  } else if (msg.type === 'remote-nav') {
    if (msg.dir === 'next') nextSlide();
    else if (msg.dir === 'prev') prevSlide();
  }
};

// Check if an HDMI window is already open (e.g. after main tab reload)
channel.postMessage({ type: 'ping' });

// --- Presentation Timer ---
function renderTimer() {
  const m = String(Math.floor(timerSeconds / 60)).padStart(2, '0');
  const s = String(timerSeconds % 60).padStart(2, '0');
  timerDisplay.textContent = `${m}:${s}`;
}

btnTimer.addEventListener('click', () => {
  timerRunning = !timerRunning;
  btnTimer.textContent = timerRunning ? '⏸' : '▶';
  if (timerRunning) {
    timerInterval = setInterval(() => {
      timerSeconds++;
      renderTimer();
    }, 1000);
  } else {
    clearInterval(timerInterval);
  }
});

btnTimerReset.addEventListener('click', () => {
  timerRunning = false;
  clearInterval(timerInterval);
  timerSeconds = 0;
  btnTimer.textContent = '▶';
  renderTimer();
});

// --- Webcam + MediaPipe Hand Tracking Loop ---
async function toggleCamera() {
  if (camera.running) {
    camera.stop();
    cancelAnimationFrame(rafId);
    camPlaceholder.classList.remove('hidden');
    camStatusText.innerHTML = 'Nhấn <strong>Bật Camera</strong> để điều khiển bằng tay';
    camDot.classList.remove('on');
    camFps.textContent = 'OFF';
    btnCam.textContent = 'Bật Camera';
    btnCam.classList.remove('btn-danger');
    btnCam.classList.add('btn-primary');
    gestureBadge.textContent = 'Chưa bật camera';
    gestureProgressBar.style.width = '0%';
    drawHandSkeleton(canvasEl, []);
    if (!mouseLaserMode) setLaserState(false);
    gestures.reset();
    return;
  }

  btnCam.disabled = true;
  btnCam.textContent = 'Đang tải...';
  try {
    await camera.start((status) => {
      if (status) camStatusText.textContent = status;
    });
    camPlaceholder.classList.add('hidden');
    camDot.classList.add('on');
    btnCam.textContent = 'Tắt Camera';
    btnCam.classList.remove('btn-primary');
    btnCam.classList.add('btn-danger');
    gestureBadge.textContent = '🔒 Giơ 3 ngón (trỏ-giữa-áp út) 0.35s để xác nhận';
    runTrackingLoop();
  } catch (err) {
    console.error(err);
    camStatusText.textContent = `Không thể bật camera: ${err.message || err}`;
    showToast(`❌ Lỗi camera: ${err.message || err}`);
    btnCam.textContent = 'Bật Camera';
  } finally {
    btnCam.disabled = false;
  }
}

function runTrackingLoop() {
  if (!camera.running) return;
  const hands = camera.poll();
  if (hands !== undefined) {
    lastDetectedHands = hands;
    camFps.textContent = `${Math.round(camera.fps || 30)} FPS · ${camera.delegate || ''}`;

    if (gestureEnabled) {
      const t = performance.now() / 1000;

      // Periodic Facial Authentication check:
      // - When NOT locked: run YuNet + SFace to find & verify owner (>= 65%), then LOCK onto that face.
      // - When LOCKED: ONLY run lightweight YuNet tracking on the locked face (NO SFace on other people!)
      //   until the locked person leaves the webcam frame (> 1.0s).
      if (currentUser?.hasFaceData && currentUser.faceDescriptors?.length) {
        const checkInterval = faceLocked ? 0.25 : 0.45;
        if (!faceAuth.ready && !faceAuth.loading) {
          faceAuth.init((st) => {
            if (st && el('face-id-pill')) el('face-id-pill').textContent = st;
          }).catch((e) => console.warn('FaceAuth init error:', e));
        } else if (faceAuth.ready && !faceCheckBusy && t - faceLastCheckAt >= checkInterval) {
          faceLastCheckAt = t;
          faceCheckBusy = true;
          (async () => {
            try {
              const nowS = performance.now() / 1000;
              const boxes = await faceAuth.detectFaces(videoEl, 4);

              if (faceLocked && lockedFaceRawBox) {
                // Track locked face by nearest center distance (no SFace needed!)
                const lcx = lockedFaceRawBox.x + lockedFaceRawBox.w * 0.5;
                const lcy = lockedFaceRawBox.y + lockedFaceRawBox.h * 0.5;
                let matchIdx = -1;
                let minD = 0.28;
                for (let i = 0; i < boxes.length; i++) {
                  const b = boxes[i];
                  const d = Math.hypot((b.x + b.w * 0.5) - lcx, (b.y + b.h * 0.5) - lcy);
                  if (d < minD) { minD = d; matchIdx = i; }
                }

                if (matchIdx !== -1) {
                  lockedFaceRawBox = boxes[matchIdx];
                  faceLockedLostSince = null;
                  faceVerified = true;
                  lastFacesInfo = boxes.map((b, i) => ({
                    box: b,
                    scorePct: i === matchIdx ? faceScorePct : 0,
                    verified: i === matchIdx,
                    label: i === matchIdx ? (currentUser?.fullName || 'CHỦ TK') : 'Người khác',
                  }));
                  const ob = lockedFaceRawBox;
                  lastOwnerMirroredBox = { x: 1 - (ob.x + ob.w), y: ob.y, w: ob.w, h: ob.h };
                  lastOtherMirroredBoxes = boxes
                    .filter((_, i) => i !== matchIdx)
                    .map((b) => ({ x: 1 - (b.x + b.w), y: b.y, w: b.w, h: b.h }));
                } else {
                  // Check if a hand is passing in front of / occluding the locked face!
                  const ob = lockedFaceRawBox;
                  const mFace = { x: 1 - (ob.x + ob.w), y: ob.y, w: ob.w, h: ob.h };
                  const handOccluding = (lastDetectedHands || []).some((lm) => {
                    const hx = (lm[0][0] + lm[9][0]) * 0.5;
                    const hy = (lm[0][1] + lm[9][1]) * 0.5;
                    const pad = 0.14;
                    return (
                      hx >= mFace.x - pad && hx <= mFace.x + mFace.w + pad &&
                      hy >= mFace.y - pad && hy <= mFace.y + mFace.h + pad
                    );
                  });

                  if (handOccluding) {
                    // Hand is overlapping the face (e.g., swiping left across face):
                    // Keep face box fixed in place & maintain lock without resetting!
                    faceLockedLostSince = null;
                    faceVerified = true;
                    lastFacesInfo = [{
                      box: lockedFaceRawBox,
                      scorePct: faceScorePct,
                      verified: true,
                      label: currentUser?.fullName || 'CHỦ TK',
                    }];
                    lastOwnerMirroredBox = mFace;
                  } else {
                    if (faceLockedLostSince === null) faceLockedLostSince = nowS;
                    if (nowS - faceLockedLostSince >= FACE_LOST_GRACE_S) {
                      // Verified owner truly left the frame -> unlock & require re-verification
                      faceLocked = false;
                      faceVerified = false;
                      lockedFaceRawBox = null;
                      faceLockedLostSince = null;
                      faceScorePct = 0;
                      lastFacesInfo = [];
                      lastOwnerMirroredBox = null;
                      lastOtherMirroredBoxes = [];
                    }
                  }
                }
              } else {
                // Not locked yet: run SFace to identify owner (>= 65%)
                const results = [];
                let bestOwner = null;
                let bestScore = 0;
                for (const box of boxes) {
                  const emb = await faceAuth.extractEmbedding(videoEl, box);
                  const pct = faceAuth.matchScorePct(emb, currentUser.faceDescriptors);
                  const isMatch = pct >= FACE_VERIFY_THRESHOLD;
                  const entry = { box, scorePct: pct, verified: isMatch, label: currentUser?.fullName || 'CHỦ TK' };
                  results.push(entry);
                  if (pct > bestScore) bestScore = pct;
                  if (isMatch && (!bestOwner || pct > bestOwner.scorePct)) bestOwner = entry;
                }
                for (const r of results) {
                  if (r !== bestOwner) r.verified = false;
                }

                lastFacesInfo = results;
                faceScorePct = bestOwner ? bestOwner.scorePct : bestScore;
                if (bestOwner) {
                  faceLocked = true;
                  faceVerified = true;
                  lockedFaceRawBox = bestOwner.box;
                  faceLockedLostSince = null;
                  const b = bestOwner.box;
                  lastOwnerMirroredBox = { x: 1 - (b.x + b.w), y: b.y, w: b.w, h: b.h };
                } else {
                  faceVerified = false;
                  lastOwnerMirroredBox = null;
                }
                lastOtherMirroredBoxes = results
                  .filter((r) => !r.verified)
                  .map((r) => ({ x: 1 - (r.box.x + r.box.w), y: r.box.y, w: r.box.w, h: r.box.h }));
              }
            } catch {
              // ignore single frame error
            } finally {
              faceCheckBusy = false;
            }
          })();
        }

        const pill = el('face-id-pill');
        if (pill && faceAuth.ready) {
          const distLabel = `~${(gestures.distanceM || 0.8).toFixed(1)}m`;
          pill.classList.toggle('verified', faceVerified);
          pill.textContent = faceVerified
            ? `Facial Authentication: ${faceScorePct}% (Đã khóa · ${distLabel})`
            : `Facial Authentication: ${faceScorePct}% (< 65% · ${distLabel})`;
        }
      } else {
        faceVerified = false;
        faceLocked = false;
        lockedFaceRawBox = null;
        lastFacesInfo = [];
        lastOwnerMirroredBox = null;
        lastOtherMirroredBoxes = [];
      }

      const faceContext = {
        verified: faceVerified,
        ownerFace: faceVerified ? lastOwnerMirroredBox : null,
        otherFaces: lastOtherMirroredBoxes,
      };
      const res = gestures.update(hands, t, currentZoom, boardOpen, faceContext);
      drawHandSkeleton(canvasEl, hands, res.pose, res.confirmedIndices, res.armingIndex, lastFacesInfo);

      gestureBadge.textContent = res.badge;
      gestureProgressBar.style.width = `${Math.round((res.holdProgress || 0) * 100)}%`;

      // Whiteboard drawing with 1 pinky finger
      if (boardOpen && res.pinky.active) {
        engine.boardDrawPoint(res.pinky.x, res.pinky.y, !pinkyWasDrawing);
        engine.setBoardPenCursor(true, res.pinky.x, res.pinky.y);
        channel.postMessage({ type: 'board-pen', active: true, x: res.pinky.x, y: res.pinky.y });
        pinkyWasDrawing = true;
      } else {
        if (pinkyWasDrawing) {
          engine.boardEndStroke();
          pinkyWasDrawing = false;
        }
        engine.setBoardPenCursor(false);
        channel.postMessage({ type: 'board-pen', active: false });
      }

      // Whiteboard palm eraser with open hand (5 fingers)
      if (boardOpen && res.eraser?.active) {
        engine.setBoardEraserCursor(true, res.eraser.x, res.eraser.y);
        engine.boardEraseAt(res.eraser.x, res.eraser.y);
        channel.postMessage({ type: 'board-eraser', active: true, x: res.eraser.x, y: res.eraser.y });
      } else {
        engine.setBoardEraserCursor(false);
        channel.postMessage({ type: 'board-eraser', active: false });
      }

      // Laser pointer from pointing finger (works on both slides and Whiteboard)
      if (res.laser.active) {
        setLaserState(true, res.laser.x, res.laser.y);
      } else if (!mouseLaserMode) {
        setLaserState(false);
      }

      // Peace aim / select / drag cursor (0.7s dwell)
      if (res.peace.active) {
        const px = res.peace.x;
        const py = res.peace.y;

        if (boardOpen) {
          // Mode 0: Select pen color, brush size, or action in Whiteboard toolbar (0.7s dwell)
          peaceHoverSlide = -1;
          peaceHoverSince = null;
          peacePanSince = null;
          peacePanGrabbed = false;
          const hitBtn = engine.hitTestBoardToolbar(px, py);
          if (hitBtn) {
            if (hitBtn !== peaceHoverBoardBtn) {
              peaceHoverBoardBtn = hitBtn;
              peaceHoverBoardSince = t;
              peaceBoardFired = false;
            }
            const progress = peaceBoardFired ? 1 : Math.min(1, (t - peaceHoverBoardSince) / PEACE_DWELL_S);
            setPeaceCursorState(true, px, py, progress, peaceBoardFired);
            const btnLabel = hitBtn.title || hitBtn.textContent.trim();
            gestureBadge.textContent = peaceBoardFired
              ? `✅ Đã chọn: ${btnLabel}`
              : `✌️ Đang chọn "${btnLabel}"... (${Math.round(progress * 100)}%)`;
            gestureProgressBar.style.width = `${Math.round(progress * 100)}%`;

            if (!peaceBoardFired && progress >= 1) {
              peaceBoardFired = true;
              hitBtn.click();
              showToast(`✌️ Đã chọn: ${btnLabel}`);
            }
          } else {
            peaceHoverBoardBtn = null;
            peaceHoverBoardSince = null;
            peaceBoardFired = false;
            setPeaceCursorState(true, px, py, 0, false);
            gestureBadge.textContent = '✌️ Đưa vòng tròn lên thanh màu / cỡ bút để chọn';
          }
        } else if (sorterOpen) {
          // Mode A: Select a slide in Slide Sorter by holding Peace on it for 0.35s
          peacePanSince = null;
          peacePanGrabbed = false;
          const hitIdx = engine.hitTestSorter(px, py);
          if (hitIdx >= 0) {
            if (hitIdx !== peaceHoverSlide) {
              peaceHoverSlide = hitIdx;
              peaceHoverSince = t;
            }
            const progress = Math.min(1, (t - peaceHoverSince) / PEACE_DWELL_S);
            setPeaceCursorState(true, px, py, progress, false);
            gestureBadge.textContent = `✌️ Đang nhắm Slide ${hitIdx + 1}... (${Math.round(progress * 100)}%)`;
            gestureProgressBar.style.width = `${Math.round(progress * 100)}%`;

            if (progress >= 1) {
              const chosen = hitIdx;
              resetPeaceInteraction();
              setSorterState(false);
              goToSlide(chosen, { toast: `✌️ Đã chọn Slide ${chosen + 1}` });
            }
          } else {
            peaceHoverSlide = -1;
            peaceHoverSince = null;
            setPeaceCursorState(true, px, py, 0, false);
            gestureBadge.textContent = '✌️ Di chuyển vòng tròn vào slide muốn chọn';
          }
        } else if (currentZoom > 1.02) {
          // Mode B: Zoomed slide -> hold Peace 0.35s to grab & drag to inspect target area
          peaceHoverSlide = -1;
          peaceHoverSince = null;
          if (!peacePanGrabbed) {
            if (peacePanSince === null) peacePanSince = t;
            const progress = Math.min(1, (t - peacePanSince) / PEACE_DWELL_S);
            setPeaceCursorState(true, px, py, progress, false);
            gestureBadge.textContent = `✌️ Giữ 0.7s để chọn & kéo vùng phóng to...`;
            gestureProgressBar.style.width = `${Math.round(progress * 100)}%`;
            if (progress >= 1) {
              peacePanGrabbed = true;
              peacePanStartHandX = px;
              peacePanStartHandY = py;
              peacePanBaseX = currentPanX;
              peacePanBaseY = currentPanY;
              showToast('✌️ Đã giữ vùng phóng to — di chuyển tay để kéo');
            }
          } else {
            // Dragging the zoomed slide
            const dx = (px - peacePanStartHandX) * 90;
            const dy = (py - peacePanStartHandY) * 90;
            setPanPosition(peacePanBaseX + dx, peacePanBaseY + dy);
            setPeaceCursorState(true, px, py, 1, true);
            gestureBadge.textContent = '✌️ Đang kéo vùng nội dung phóng to...';
          }
        } else {
          // Normal view (not zoomed, sorter closed): show aim circle
          peaceHoverSlide = -1;
          peaceHoverSince = null;
          peacePanSince = null;
          peacePanGrabbed = false;
          setPeaceCursorState(true, px, py, 0, false);
          gestureBadge.textContent = '✌️ Peace (dùng để chọn trong Sorter hoặc kéo khi phóng to)';
        }
      } else {
        if (peaceHoverSlide !== -1 || peacePanSince !== null || peacePanGrabbed) {
          resetPeaceInteraction();
        } else {
          setPeaceCursorState(false);
        }
      }

      // Two-hand zoom
      if (res.zoom !== null) {
        setZoomLevel(res.zoom);
      }

      // Discrete slide events
      for (const ev of res.events) {
        if (ev.type === 'handLocked') {
          showToast(`✅ Đã xác nhận bàn tay điều khiển #${ev.count}!`);
        } else if (ev.type === 'handUnlocked') {
          resetPeaceInteraction();
          if (pinkyWasDrawing) { engine.boardEndStroke(); pinkyWasDrawing = false; }
          showToast(
            ev.remaining > 0
              ? '🔒 1 bàn tay đã rời khung hình (còn 1 tay đang khóa)'
              : '🔒 Tay đã rời khung hình — Giơ 3 ngón 0.35s để xác nhận lại'
          );
        } else if (ev.type === 'toggleBoard') {
          setBoardState(!boardOpen);
        } else if (ev.type === 'toggleSorter') {
          setSorterState(!sorterOpen);
        } else if (ev.type === 'next') {
          if (sorterOpen) {
            const ratio = engine.scrollSorter(0.65);
            channel.postMessage({ type: 'sorter-scroll', ratio });
            showToast('OK → Cuộn xuống Slide Sorter');
          } else {
            const label = ev.source === 'snap' ? 'Búng tay → Slide tiếp' : 'OK → Slide tiếp';
            nextSlide({ burst: Boolean(ev.burst), toast: label });
          }
        } else if (ev.type === 'prev') {
          if (sorterOpen) {
            const ratio = engine.scrollSorter(-0.65);
            channel.postMessage({ type: 'sorter-scroll', ratio });
            showToast('LIKE ngang → Cuộn lên Slide Sorter');
          } else {
            prevSlide({ toast: 'LIKE ngang → Slide trước' });
          }
        }
      }
    } else {
      drawHandSkeleton(canvasEl, hands, 'none', [], -1);
      gestureProgressBar.style.width = '0%';
      resetPeaceInteraction();
    }
  }
  rafId = requestAnimationFrame(runTrackingLoop);
}

btnCam.addEventListener('click', toggleCamera);

// --- Keyboard Shortcuts ---
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  switch (e.key) {
    case 'ArrowRight':
    case 'PageDown':
    case ' ':
      e.preventDefault();
      nextSlide();
      break;
    case 'ArrowLeft':
    case 'PageUp':
      e.preventDefault();
      prevSlide();
      break;
    case 'Home':
      goToSlide(0);
      break;
    case 'End':
      if (deck) goToSlide(deck.slides.length - 1);
      break;
    case 'f':
    case 'F':
      btnFullscreen.click();
      break;
    case 'h':
    case 'H':
      openHdmiWindow();
      break;
    case 'g':
    case 'G':
      setSorterState(!sorterOpen);
      break;
    case 'w':
    case 'W':
      setBoardState(!boardOpen);
      break;
    case 'b':
    case 'B':
      setBlackoutState(!blackout);
      break;
    case 'l':
    case 'L':
      btnLaser.click();
      break;
    case 'c':
    case 'C':
      toggleCamera();
      break;
    case '+':
    case '=':
      setZoomLevel(currentZoom + 0.2);
      break;
    case '-':
      setZoomLevel(currentZoom - 0.2);
      break;
    case '0':
      setZoomLevel(1);
      break;
  }
});

// --- Auth Guard & Studio Profile Management ---
let currentUser = null;
let spColor = '#3b82f6';

function userInitials(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  return (parts[0]?.[0] || 'U').toUpperCase() + (parts.length > 1 ? parts[parts.length - 1][0].toUpperCase() : '');
}

function renderStudioUser() {
  if (!currentUser) return;
  const av = el('studio-avatar');
  if (av) {
    av.textContent = userInitials(currentUser.fullName);
    av.style.background = currentUser.avatarColor || '#3b82f6';
  }
  if (el('studio-user-name')) el('studio-user-name').textContent = currentUser.fullName;
  if (el('studio-user-email')) el('studio-user-email').textContent = currentUser.username || currentUser.email;
  updateFaceEnrollUI();
}

function updateFaceEnrollUI() {
  const has = Boolean(currentUser?.hasFaceData);
  const tag = el('face-enroll-status');
  const delBtn = el('btn-face-delete');
  const enrollBtn = el('btn-face-enroll');
  const pwWrap = el('face-pw-wrap');
  const pill = el('face-id-pill');
  if (tag) {
    tag.textContent = has ? `Đã đăng ký (${currentUser.faceDescriptors.length} mẫu)` : 'Chưa đăng ký';
    tag.classList.toggle('ready', has);
  }
  if (delBtn) delBtn.classList.toggle('hidden', !has);
  if (pwWrap) pwWrap.classList.toggle('hidden', !has);
  if (enrollBtn) enrollBtn.textContent = has ? 'Cập nhật gương mặt' : 'Đăng ký gương mặt';
  if (pill && !has) {
    pill.classList.remove('verified');
    pill.textContent = 'Facial Authentication: Chưa đăng ký';
  }
}

// --- Interactive Face Enrollment Modal (3-5 photos) ---
const faceModal = el('studio-face-modal');
const faceEnrollVideo = el('face-enroll-video');
const faceModalMsg = el('face-modal-msg');
const faceCounterEl = el('face-capture-counter');
const faceThumbsEl = el('face-thumbs-row');
const btnFaceCapture = el('btn-face-capture');
const btnFaceConfirm = el('btn-face-confirm');
const btnFaceResetShots = el('btn-face-reset-shots');
const faceModalConsent = el('face-modal-consent');

const FACE_MIN_SHOTS = 3;
const FACE_MAX_SHOTS = 5;
let faceEnrollStream = null;
let faceCapturedShots = []; // [{ dataUrl, descriptor }]

function updateFaceConfirmState() {
  if (!btnFaceConfirm) return;
  const enoughShots = faceCapturedShots.length >= FACE_MIN_SHOTS;
  const consented = Boolean(faceModalConsent?.checked);
  btnFaceConfirm.disabled = !(enoughShots && consented);
}

faceModalConsent?.addEventListener('change', updateFaceConfirmState);

function setFaceModalAlert(text, type = 'err') {
  if (!faceModalMsg) return;
  if (!text) {
    faceModalMsg.classList.add('hidden');
    return;
  }
  faceModalMsg.textContent = text;
  faceModalMsg.className = `sp-alert ${type}`;
}

function renderFaceEnrollmentSlots() {
  const count = faceCapturedShots.length;
  const missing = Math.max(0, FACE_MIN_SHOTS - count);
  if (faceCounterEl) {
    faceCounterEl.textContent = missing > 0
      ? `Đã chụp: ${count} / ${FACE_MAX_SHOTS} ảnh (còn thiếu ${missing} ảnh)`
      : `Đã chụp: ${count} / ${FACE_MAX_SHOTS} ảnh (đủ ảnh — hãy đánh dấu đồng ý bên dưới)`;
  }
  if (btnFaceCapture) btnFaceCapture.disabled = count >= FACE_MAX_SHOTS;
  updateFaceConfirmState();

  if (!faceThumbsEl) return;
  faceThumbsEl.innerHTML = '';
  for (let i = 0; i < FACE_MAX_SHOTS; i++) {
    const slot = document.createElement('div');
    const shot = faceCapturedShots[i];
    slot.className = 'face-thumb-slot' + (shot ? ' filled' : '');
    if (shot) {
      slot.innerHTML = `<img src="${shot.dataUrl}" alt="Ảnh ${i + 1}"><button type="button" class="face-thumb-del" data-idx="${i}" title="Xóa ảnh này">×</button>`;
      slot.querySelector('.face-thumb-del').addEventListener('click', () => {
        faceCapturedShots.splice(i, 1);
        renderFaceEnrollmentSlots();
      });
    } else {
      slot.textContent = i < FACE_MIN_SHOTS ? `Ảnh ${i + 1}*` : `Ảnh ${i + 1}`;
    }
    faceThumbsEl.appendChild(slot);
  }
}

async function openFaceEnrollModal() {
  closeStudioProfile();
  faceCapturedShots = [];
  setFaceModalAlert('');
  const alreadyHas = Boolean(currentUser?.hasFaceData);
  if (el('face-modal-title')) {
    el('face-modal-title').textContent = alreadyHas ? 'Cập nhật dữ liệu gương mặt' : 'Đăng ký dữ liệu gương mặt';
  }
  if (btnFaceConfirm) {
    btnFaceConfirm.textContent = alreadyHas
      ? 'Xác nhận cập nhật dữ liệu gương mặt'
      : 'Xác nhận đăng ký dữ liệu gương mặt';
  }
  el('face-modal-pw-wrap')?.classList.toggle('hidden', !alreadyHas);
  if (el('face-modal-pw')) el('face-modal-pw').value = el('sp-face-pw')?.value || '';
  if (faceModalConsent) faceModalConsent.checked = false;

  renderFaceEnrollmentSlots();
  faceModal.classList.remove('hidden');
  faceModal.setAttribute('aria-hidden', 'false');

  try {
    if (camera.running && camera.stream) {
      faceEnrollVideo.srcObject = camera.stream;
    } else {
      faceEnrollStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      faceEnrollVideo.srcObject = faceEnrollStream;
    }
    await faceEnrollVideo.play();
    setFaceModalAlert('Đang chuẩn bị mô hình nhận diện gương mặt...', 'ok');
    await faceAuth.init();
    setFaceModalAlert('');
  } catch (err) {
    setFaceModalAlert(`Không thể khởi tạo camera/mô hình: ${err.message || err}`, 'err');
  }
}

function closeFaceEnrollModal() {
  if (faceEnrollStream) {
    faceEnrollStream.getTracks().forEach((t) => t.stop());
    faceEnrollStream = null;
  }
  if (faceEnrollVideo) faceEnrollVideo.srcObject = null;
  faceModal?.classList.add('hidden');
  faceModal?.setAttribute('aria-hidden', 'true');
}

el('btn-face-enroll')?.addEventListener('click', openFaceEnrollModal);
el('btn-close-face-modal')?.addEventListener('click', () => { closeFaceEnrollModal(); openStudioProfile(); });
el('btn-cancel-face-modal')?.addEventListener('click', () => { closeFaceEnrollModal(); openStudioProfile(); });
faceModal?.addEventListener('click', (e) => {
  if (e.target === faceModal) { closeFaceEnrollModal(); openStudioProfile(); }
});

btnFaceResetShots?.addEventListener('click', () => {
  faceCapturedShots = [];
  setFaceModalAlert('');
  renderFaceEnrollmentSlots();
});

btnFaceCapture?.addEventListener('click', async () => {
  if (faceCapturedShots.length >= FACE_MAX_SHOTS) return;
  setFaceModalAlert('');
  btnFaceCapture.disabled = true;
  const prevLabel = btnFaceCapture.textContent;
  btnFaceCapture.textContent = 'Đang xử lý...';
  try {
    if (!faceAuth.ready) await faceAuth.init();
    const box = await faceAuth.detectFace(faceEnrollVideo);
    if (!box) throw new Error('Không phát hiện rõ gương mặt. Hãy nhìn thẳng vào khung tròn và đủ ánh sáng.');
    const descriptor = await faceAuth.extractEmbedding(faceEnrollVideo, box);
    if (!descriptor) throw new Error('Không thể trích xuất đặc trưng gương mặt.');

    // Capture mirrored thumbnail preview
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 160;
    const ctx = c.getContext('2d');
    const vw = faceEnrollVideo.videoWidth || 640;
    const vh = faceEnrollVideo.videoHeight || 480;
    const side = Math.min(vw, vh);
    const sx = (vw - side) * 0.5;
    const sy = (vh - side) * 0.5;
    ctx.translate(160, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(faceEnrollVideo, sx, sy, side, side, 0, 0, 160, 160);

    faceCapturedShots.push({ dataUrl: c.toDataURL('image/jpeg', 0.8), descriptor });
    renderFaceEnrollmentSlots();
  } catch (err) {
    setFaceModalAlert(err.message || String(err), 'err');
  } finally {
    btnFaceCapture.textContent = prevLabel;
    btnFaceCapture.disabled = faceCapturedShots.length >= FACE_MAX_SHOTS;
  }
});

btnFaceConfirm?.addEventListener('click', async () => {
  if (faceCapturedShots.length < FACE_MIN_SHOTS) return;
  if (!faceModalConsent?.checked) {
    setFaceModalAlert('Vui lòng đánh dấu đồng ý cho phép hệ thống thu thập dữ liệu gương mặt trước khi xác nhận.', 'err');
    return;
  }
  const alreadyHas = Boolean(currentUser?.hasFaceData);
  const currentPassword = el('face-modal-pw')?.value || '';
  if (alreadyHas && !currentPassword) {
    setFaceModalAlert('Vui lòng nhập mật khẩu tài khoản để xác nhận cập nhật dữ liệu gương mặt.', 'err');
    return;
  }

  btnFaceConfirm.disabled = true;
  const prevLabel = btnFaceConfirm.textContent;
  btnFaceConfirm.textContent = 'Đang lưu...';
  try {
    const descriptors = faceCapturedShots.map((s) => s.descriptor);
    const res = await fetch('/api/auth/face', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ descriptors, currentPassword, consentAccepted: true }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể lưu dữ liệu gương mặt.');
    currentUser = data.user;
    faceLastVerifiedAt = performance.now() / 1000;
    faceScorePct = 100;
    updateFaceEnrollUI();
    closeFaceEnrollModal();
    showToast(`Đã lưu ${descriptors.length} ảnh gương mặt vào tài khoản thành công.`);
  } catch (err) {
    setFaceModalAlert(err.message || String(err), 'err');
    updateFaceConfirmState();
  } finally {
    btnFaceConfirm.textContent = prevLabel;
  }
});

el('btn-face-delete')?.addEventListener('click', async () => {
  const msg = el('sp-msg');
  const currentPassword = el('sp-face-pw')?.value || '';
  if (!currentPassword) {
    if (msg) {
      msg.textContent = 'Vui lòng nhập mật khẩu tài khoản để xóa dữ liệu gương mặt.';
      msg.className = 'sp-alert err';
    }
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
    if (el('sp-face-pw')) el('sp-face-pw').value = '';
    faceVerified = false;
    faceLocked = false;
    lockedFaceRawBox = null;
    faceLockedLostSince = null;
    faceScorePct = 0;
    lastFacesInfo = [];
    lastOwnerMirroredBox = null;
    lastOtherMirroredBoxes = [];
    updateFaceEnrollUI();
    if (msg) {
      msg.textContent = 'Đã xóa dữ liệu gương mặt.';
      msg.className = 'sp-alert ok';
    }
    showToast('Đã xóa dữ liệu gương mặt.');
  } catch (err) {
    if (msg) {
      msg.textContent = err.message;
      msg.className = 'sp-alert err';
    }
  }
});

el('btn-sp-delete-account')?.addEventListener('click', async () => {
  const msg = el('sp-msg');
  const currentPassword = el('sp-delete-pw')?.value || '';
  if (!currentPassword) {
    if (msg) {
      msg.textContent = 'Vui lòng nhập mật khẩu tài khoản để xác nhận xóa tài khoản.';
      msg.className = 'sp-alert err';
    }
    return;
  }
  const ok = confirm(
    'Bạn có chắc chắn muốn XÓA VĨNH VIỄN tài khoản này?\n\nToàn bộ thông tin cá nhân, dữ liệu sinh trắc học gương mặt và lịch sử thuyết trình sẽ bị xóa và không thể khôi phục.'
  );
  if (!ok) return;

  const btn = el('btn-sp-delete-account');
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
    if (msg) {
      msg.textContent = err.message;
      msg.className = 'sp-alert err';
    }
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
});

function openStudioProfile() {
  if (!currentUser) return;
  const modal = el('studio-profile-modal');
  if (!modal) return;
  el('sp-msg').classList.add('hidden');
  spColor = currentUser.avatarColor || '#3b82f6';
  el('sp-avatar').textContent = userInitials(currentUser.fullName);
  el('sp-avatar').style.background = spColor;
  el('sp-title-name').textContent = currentUser.fullName;
  el('sp-title-email').textContent = currentUser.email;
  el('sp-name').value = currentUser.fullName || '';
  el('sp-role').value = currentUser.role || '';
  el('sp-org').value = currentUser.organization || '';
  el('sp-bio').value = currentUser.bio || '';
  el('sp-cur-pw').value = '';
  el('sp-new-pw').value = '';
  const delBox = el('sp-delete-account-box');
  if (delBox) {
    delBox.classList.toggle('hidden', Boolean(currentUser.isAdmin));
    delBox.open = false;
  }
  if (el('sp-delete-pw')) el('sp-delete-pw').value = '';
  document.querySelectorAll('#sp-colors .sp-dot').forEach((d) => d.classList.toggle('active', d.dataset.color === spColor));
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');
}

function closeStudioProfile() {
  const modal = el('studio-profile-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.setAttribute('aria-hidden', 'true');
}

// Hamburger dropdown menu
const btnUserMenu = el('btn-user-menu');
const userMenuDropdown = el('user-menu-dropdown');

function closeUserMenu() {
  userMenuDropdown?.classList.add('hidden');
  btnUserMenu?.setAttribute('aria-expanded', 'false');
}

btnUserMenu?.addEventListener('click', (e) => {
  e.stopPropagation();
  const isHidden = userMenuDropdown.classList.toggle('hidden');
  btnUserMenu.setAttribute('aria-expanded', String(!isHidden));
});

document.addEventListener('click', (e) => {
  if (!userMenuDropdown || userMenuDropdown.classList.contains('hidden')) return;
  if (!e.target.closest('.user-menu-wrap')) closeUserMenu();
});

// Presentation History modal
const historyModal = el('studio-history-modal');
const historyListEl = el('history-list');

async function openHistoryModal() {
  closeUserMenu();
  if (!currentUser?.id || !historyModal) return;
  historyModal.classList.remove('hidden');
  historyModal.setAttribute('aria-hidden', 'false');
  await renderHistoryList();
}

function closeHistoryModal() {
  if (!historyModal) return;
  historyModal.classList.add('hidden');
  historyModal.setAttribute('aria-hidden', 'true');
}

async function renderHistoryList() {
  if (!historyListEl || !currentUser?.id) return;
  historyListEl.innerHTML = '<div class="history-empty">Đang tải lịch sử...</div>';
  try {
    const items = await listDeckHistory(currentUser.id);
    if (!items.length) {
      historyListEl.innerHTML = '<div class="history-empty">Chưa có bài thuyết trình nào được import.<br>Hãy bấm <strong>Import file .PPTX</strong> để lưu vào lịch sử.</div>';
      return;
    }
    historyListEl.innerHTML = '';
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'history-item';
      const dateStr = item.importedAt ? new Date(item.importedAt).toLocaleString('vi-VN', { hour12: false }) : '';
      row.innerHTML = `
        <div class="history-item-main">
          <div class="history-item-title">📄 ${escapeText(item.name)}</div>
          <div class="history-item-meta">${item.slideCount} slides · ${escapeText(dateStr)}</div>
        </div>
        <button type="button" class="history-del-btn" title="Xóa khỏi lịch sử">🗑</button>
      `;
      row.addEventListener('click', (e) => {
        if (e.target.closest('.history-del-btn')) return;
        loadDeck(item.deck);
        closeHistoryModal();
        showToast(`📚 Đã mở lại "${item.name}" (${item.slideCount} slides)`);
      });
      row.querySelector('.history-del-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await deleteDeckHistory(item.id);
        renderHistoryList();
      });
      historyListEl.appendChild(row);
    }
  } catch (err) {
    historyListEl.innerHTML = `<div class="history-empty">Lỗi tải lịch sử: ${escapeText(err.message)}</div>`;
  }
}

el('menu-profile')?.addEventListener('click', () => { closeUserMenu(); openStudioProfile(); });
el('menu-history')?.addEventListener('click', openHistoryModal);
el('studio-user-btn')?.addEventListener('click', openStudioProfile);
el('btn-close-studio-profile')?.addEventListener('click', closeStudioProfile);
el('btn-close-studio-history')?.addEventListener('click', closeHistoryModal);
el('studio-profile-modal')?.addEventListener('click', (e) => {
  if (e.target === el('studio-profile-modal')) closeStudioProfile();
});
historyModal?.addEventListener('click', (e) => {
  if (e.target === historyModal) closeHistoryModal();
});
document.querySelectorAll('#sp-colors .sp-dot').forEach((dot) => {
  dot.addEventListener('click', () => {
    spColor = dot.dataset.color;
    el('sp-avatar').style.background = spColor;
    document.querySelectorAll('#sp-colors .sp-dot').forEach((d) => d.classList.toggle('active', d === dot));
  });
});

el('sp-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = el('sp-msg');
  msg.classList.add('hidden');
  const payload = {
    fullName: el('sp-name').value.trim(),
    role: el('sp-role').value.trim(),
    organization: el('sp-org').value.trim(),
    bio: el('sp-bio').value.trim(),
    avatarColor: spColor,
  };
  const newPassword = el('sp-new-pw').value;
  if (newPassword) {
    payload.currentPassword = el('sp-cur-pw').value;
    payload.newPassword = newPassword;
  }
  try {
    const res = await fetch('/api/auth/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Không thể cập nhật thông tin.');
    currentUser = data.user;
    renderStudioUser();
    el('sp-title-name').textContent = currentUser.fullName;
    el('sp-avatar').textContent = userInitials(currentUser.fullName);
    el('sp-cur-pw').value = '';
    el('sp-new-pw').value = '';
    msg.textContent = '✅ Đã cập nhật thông tin cá nhân!';
    msg.className = 'sp-alert ok';
  } catch (err) {
    msg.textContent = err.message;
    msg.className = 'sp-alert err';
  }
});

el('menu-logout')?.addEventListener('click', async () => {
  closeUserMenu();
  if (camera.running) camera.stop();
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/?auth=login';
});

// Boot: verify authentication first, then load Demo Deck
(async function boot() {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) {
      window.location.replace('/?auth=login&next=studio.html');
      return;
    }
    const data = await res.json();
    if (data.user?.isAdmin) {
      window.location.replace('admin.html');
      return;
    }
    currentUser = data.user;
    renderStudioUser();
    // Show clean empty state until user imports a .pptx/.pdf or opens one from History
    loadDeck({
      name: 'Chưa có bài thuyết trình',
      width: 960,
      height: 540,
      slides: [{
        index: 0,
        title: 'Chờ import bài thuyết trình',
        notes: '',
        html: `<div class="pptx-slide-canvas" style="width:960px;height:540px;background:radial-gradient(circle at center,#132038 0%,#060b16 100%);color:#e2e8f0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:48px;">
          <div style="font-size:13px;font-weight:700;letter-spacing:0.12em;color:#38bdf8;margin-bottom:12px;">SMARTSLIDE STUDIO</div>
          <h2 style="font-size:32px;font-weight:800;margin-bottom:12px;color:#f8fafc;">Chưa có bài thuyết trình</h2>
          <p style="font-size:16px;color:#94a3b8;max-width:540px;line-height:1.55;">Bấm <strong>Import .PPTX / .PDF</strong> ở cột bên trái, kéo thả tệp trực tiếp vào đây, hoặc mở lại bài cũ trong <strong>Menu (☰) → Lịch sử thuyết trình</strong>.</p>
        </div>`,
      }],
    });
    deckCountEl.textContent = '0 slides';
    curSlideNum.textContent = '0';
    totalSlideNum.textContent = '0';
    slideListEl.innerHTML = '<div style="font-size:12px;color:#94a3b8;text-align:center;padding:18px 8px;">Chưa có slide nào. Hãy import tệp .PPTX hoặc .PDF.</div>';
  } catch {
    window.location.replace('/?auth=login&next=studio.html');
  }
})();
