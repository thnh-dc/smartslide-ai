// External HDMI Presenter Display Window (Slide-only view).
// Syncs deck, slide index, transitions, laser pointer, zoom, and blackout from index.html via BroadcastChannel.

import { SlideEngine } from './slideEngine.js';

const stageEl = document.getElementById('hdmi-stage');
const hintEl = document.getElementById('hdmi-hint');
const fsBtn = document.getElementById('btn-hdmi-fs');

const engine = new SlideEngine(stageEl);
const channel = new BroadcastChannel('smartslide-hdmi-sync');

let hintTimer = null;
function showHintTemporarily() {
  hintEl.classList.remove('hidden');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    if (document.fullscreenElement) hintEl.classList.add('hidden');
  }, 2600);
}

fsBtn.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

document.addEventListener('dblclick', () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
});

document.addEventListener('fullscreenchange', () => {
  fsBtn.textContent = document.fullscreenElement ? '✕ Thoát Toàn Màn Hình' : '⛶ Bật Toàn Màn Hình';
  if (document.fullscreenElement) {
    setTimeout(() => hintEl.classList.add('hidden'), 1500);
  } else {
    hintEl.classList.remove('hidden');
  }
  engine.fit();
});

document.addEventListener('mousemove', showHintTemporarily);

document.addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  } else if (e.key === 'ArrowRight' || e.key === ' ') {
    channel.postMessage({ type: 'remote-nav', dir: 'next' });
  } else if (e.key === 'ArrowLeft') {
    channel.postMessage({ type: 'remote-nav', dir: 'prev' });
  }
});

channel.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg) return;

  switch (msg.type) {
    case 'sync-full':
      engine.setTransition(msg.transition || 'cube');
      engine.setDeck(msg.deck, msg.index || 0);
      engine.setZoom(msg.zoom || 1);
      engine.setPan(msg.panX || 0, msg.panY || 0);
      engine.setBlackout(Boolean(msg.blackout));
      engine.setSorter(Boolean(msg.sorterOpen));
      engine.setBoard(Boolean(msg.boardOpen));
      if (msg.boardStrokes) engine.setBoardStrokes(msg.boardStrokes);
      break;
    case 'slide':
      engine.setTransition(msg.transition || 'cube');
      engine.goTo(msg.index, { animate: msg.animate !== false, transitionOverride: msg.transitionOverride || null });
      if (msg.burst) engine.triggerBurst();
      break;
    case 'transition':
      engine.setTransition(msg.transition);
      break;
    case 'laser':
      engine.setLaser(msg.active, msg.x, msg.y);
      break;
    case 'peace':
      engine.setPeaceCursor(msg.active, msg.x, msg.y, msg.progress || 0, Boolean(msg.grabbed));
      if (msg.active && engine.sorterOpen) engine.hitTestSorter(msg.x, msg.y);
      break;
    case 'sorter':
      engine.setSorter(Boolean(msg.open));
      break;
    case 'sorter-scroll':
      engine.setSorterScroll(msg.ratio || 0);
      break;
    case 'board':
      engine.setBoard(Boolean(msg.open));
      break;
    case 'board-strokes':
      engine.setBoardStrokes(msg.strokes);
      break;
    case 'board-pen':
      engine.setBoardPenCursor(msg.active, msg.x, msg.y);
      break;
    case 'board-eraser':
      engine.setBoardEraserCursor(msg.active, msg.x, msg.y);
      break;
    case 'zoom':
      engine.setZoom(msg.zoom);
      if (msg.panX !== undefined && msg.panY !== undefined) engine.setPan(msg.panX, msg.panY);
      break;
    case 'pan':
      engine.setPan(msg.panX, msg.panY);
      break;
    case 'blackout':
      engine.setBlackout(msg.blackout);
      break;
    case 'ping':
      channel.postMessage({ type: 'hdmi-pong' });
      break;
  }
};

// Notify presenter window that HDMI display is ready and ask for full state
channel.postMessage({ type: 'hdmi-ready' });
window.addEventListener('beforeunload', () => {
  channel.postMessage({ type: 'hdmi-closed' });
});
