// Reusable Slide Stage Engine used by BOTH the main dashboard and the HDMI-only display window.
// Handles aspect-ratio scaling, 8 GPU-accelerated transitions, laser pointer, zoom+pan,
// 4-column Slide Sorter overlay, Peace aim/select reticle, and blackout.

export const TRANSITIONS = [
  { id: 'cube', label: '3D Cube (Khối 3D)' },
  { id: 'flip', label: '3D Flip (Lật trang)' },
  { id: 'slide-depth', label: 'Depth Parallax (Chiều sâu)' },
  { id: 'zoom-blur', label: 'Zoom Glow (Phóng mờ)' },
  { id: 'curtain', label: 'Split Curtain (Mở màn)' },
  { id: 'swirl', label: 'Vortex Spin (Xoáy)' },
  { id: 'fade-glow', label: 'Cinematic Fade (Điện ảnh)' },
  { id: 'random', label: 'Auto Mix (Ngẫu nhiên)' },
];

const CONCRETE_TRANSITIONS = TRANSITIONS.filter((t) => t.id !== 'random').map((t) => t.id);

export class SlideEngine {
  constructor(stageEl) {
    this.stageEl = stageEl;
    this.deck = null;
    this.index = 0;
    this.transition = 'cube';
    this.zoom = 1;
    this.panX = 0; // normalized -0.5..0.5
    this.panY = 0;
    this.blackout = false;
    this.sorterOpen = false;
    this.boardOpen = false;
    this.boardColor = '#0f172a';
    this.boardWidth = 4;
    this.boardStrokes = [];
    this._activeStroke = null;
    this._onBoardChange = null;
    this._onBoardClose = null;
    this._onSorterSelect = null;
    this._animTimer = null;
    this._lastRandom = '';

    this.stageEl.classList.add('slide-stage-root');
    this.stageEl.innerHTML = `
      <div class="slide-viewport">
        <div class="slide-zoom-wrap">
          <div class="slide-layer slide-layer-prev" aria-hidden="true"></div>
          <div class="slide-layer slide-layer-curr"></div>
        </div>
        <div class="slide-laser" aria-hidden="true"><span class="laser-core"></span></div>
        <div class="slide-burst" aria-hidden="true"></div>
        <div class="slide-blackout" aria-hidden="true">
          <div class="blackout-hint">Màn hình tạm nghỉ</div>
        </div>
        <div class="slide-sorter-overlay" aria-hidden="true">
          <div class="sorter-header">
            <span>⊞ Slide Sorter — Chọn slide (✌️ giữ 0.7s hoặc click)</span>
            <span class="sorter-sub">4 slide / hàng</span>
          </div>
          <div class="sorter-grid"></div>
        </div>
        <div class="board-overlay" aria-hidden="true">
          <canvas class="board-canvas" width="1280" height="720"></canvas>
          <div class="board-toolbar">
            <span class="board-title">📝 Bảng vẽ (🤙 1 ngón út để vẽ · 4 ngón để đóng)</span>
            <div class="board-colors">
              <button type="button" class="board-swatch active" data-color="#0f172a" style="background:#0f172a" title="Đen"></button>
              <button type="button" class="board-swatch" data-color="#ef4444" style="background:#ef4444" title="Đỏ"></button>
              <button type="button" class="board-swatch" data-color="#2563eb" style="background:#2563eb" title="Xanh dương"></button>
              <button type="button" class="board-swatch" data-color="#10b981" style="background:#10b981" title="Xanh lá"></button>
              <button type="button" class="board-swatch" data-color="#f59e0b" style="background:#f59e0b" title="Cam"></button>
            </div>
            <div class="board-sizes">
              <button type="button" class="board-size-btn" data-size="2.5">S</button>
              <button type="button" class="board-size-btn active" data-size="4">M</button>
              <button type="button" class="board-size-btn" data-size="7">L</button>
            </div>
            <div class="board-actions">
              <button type="button" class="board-act-btn" data-act="undo" title="Hoàn tác nét vừa vẽ">↶ Hoàn tác</button>
              <button type="button" class="board-act-btn" data-act="clear" title="Xóa toàn bộ bảng">🗑 Xóa</button>
              <button type="button" class="board-act-btn close" data-act="close" title="Đóng bảng vẽ">✕ Đóng</button>
            </div>
          </div>
          <div class="board-pen-cursor" aria-hidden="true"></div>
          <div class="board-eraser-cursor" aria-hidden="true"></div>
        </div>
        <div class="peace-cursor" aria-hidden="true">
          <svg viewBox="0 0 40 40">
            <circle class="peace-ring-bg" cx="20" cy="20" r="15"></circle>
            <circle class="peace-ring-fg" cx="20" cy="20" r="15"></circle>
          </svg>
          <span class="peace-dot"></span>
        </div>
      </div>
    `;

    this.viewportEl = this.stageEl.querySelector('.slide-viewport');
    this.zoomWrapEl = this.stageEl.querySelector('.slide-zoom-wrap');
    this.prevLayerEl = this.stageEl.querySelector('.slide-layer-prev');
    this.currLayerEl = this.stageEl.querySelector('.slide-layer-curr');
    this.laserEl = this.stageEl.querySelector('.slide-laser');
    this.burstEl = this.stageEl.querySelector('.slide-burst');
    this.blackoutEl = this.stageEl.querySelector('.slide-blackout');
    this.sorterEl = this.stageEl.querySelector('.slide-sorter-overlay');
    this.sorterGridEl = this.stageEl.querySelector('.sorter-grid');
    this.boardEl = this.stageEl.querySelector('.board-overlay');
    this.boardCanvas = this.stageEl.querySelector('.board-canvas');
    this.boardCtx = this.boardCanvas.getContext('2d');
    this.boardPenEl = this.stageEl.querySelector('.board-pen-cursor');
    this.boardEraserEl = this.stageEl.querySelector('.board-eraser-cursor');
    this.peaceEl = this.stageEl.querySelector('.peace-cursor');
    this.peaceRingFg = this.stageEl.querySelector('.peace-ring-fg');

    this._initBoardEvents();
    this._ro = new ResizeObserver(() => this.fit());
    this._ro.observe(this.stageEl);
  }

  setDeck(deck, startIndex = 0) {
    this.deck = deck;
    this.index = Math.max(0, Math.min(startIndex, (deck?.slides?.length || 1) - 1));
    this.prevLayerEl.innerHTML = '';
    this.prevLayerEl.className = 'slide-layer slide-layer-prev';
    this.currLayerEl.className = 'slide-layer slide-layer-curr';
    this._renderSlideInto(this.currLayerEl, this.index);
    if (this.sorterOpen) this._renderSorterGrid();
    this.fit();
  }

  setTransition(id) {
    this.transition = id;
  }

  goTo(nextIndex, { animate = true, transitionOverride = null } = {}) {
    if (!this.deck || !this.deck.slides.length) return this.index;
    const clamped = Math.max(0, Math.min(nextIndex, this.deck.slides.length - 1));
    if (clamped === this.index && this.currLayerEl.innerHTML) return this.index;

    const dir = clamped >= this.index ? 'next' : 'prev';
    const prevIdx = this.index;
    this.index = clamped;

    clearTimeout(this._animTimer);

    if (!animate) {
      this.prevLayerEl.innerHTML = '';
      this.prevLayerEl.className = 'slide-layer slide-layer-prev';
      this.currLayerEl.className = 'slide-layer slide-layer-curr';
      this._renderSlideInto(this.currLayerEl, clamped);
      this._updateSorterActive();
      this.fit();
      return this.index;
    }

    let fx = transitionOverride || this.transition;
    if (fx === 'random') {
      const pool = CONCRETE_TRANSITIONS.filter((t) => t !== this._lastRandom);
      fx = pool[Math.floor(Math.random() * pool.length)] || 'cube';
      this._lastRandom = fx;
    }

    this._renderSlideInto(this.prevLayerEl, prevIdx);
    this._renderSlideInto(this.currLayerEl, clamped);
    this._updateSorterActive();
    this.fit();

    this.viewportEl.dataset.fx = fx;
    this.viewportEl.dataset.dir = dir;
    this.prevLayerEl.className = 'slide-layer slide-layer-prev';
    this.currLayerEl.className = 'slide-layer slide-layer-curr';
    void this.viewportEl.offsetWidth;

    this.prevLayerEl.classList.add('anim-leave');
    this.currLayerEl.classList.add('anim-enter');

    this._animTimer = setTimeout(() => {
      this.prevLayerEl.innerHTML = '';
      this.prevLayerEl.className = 'slide-layer slide-layer-prev';
      this.currLayerEl.className = 'slide-layer slide-layer-curr';
      delete this.viewportEl.dataset.fx;
      delete this.viewportEl.dataset.dir;
    }, 760);

    return this.index;
  }

  _applyZoomPan() {
    if (this.zoom <= 1.001) {
      this.panX = 0;
      this.panY = 0;
    } else {
      const maxPan = ((this.zoom - 1) / (2 * this.zoom)) * 100;
      this.panX = Math.max(-maxPan, Math.min(maxPan, this.panX));
      this.panY = Math.max(-maxPan, Math.min(maxPan, this.panY));
    }
    this.zoomWrapEl.style.transform = `scale(${this.zoom.toFixed(3)}) translate(${this.panX.toFixed(2)}%, ${this.panY.toFixed(2)}%)`;
  }

  setZoom(scale) {
    this.zoom = Math.max(1, Math.min(2.5, scale));
    this._applyZoomPan();
  }

  setPan(panX, panY) {
    this.panX = panX;
    this.panY = panY;
    this._applyZoomPan();
  }

  setLaser(active, xNorm = 0.5, yNorm = 0.5) {
    if (!active) {
      this.laserEl.classList.remove('active');
      return;
    }
    const x = Math.max(0, Math.min(1, xNorm)) * 100;
    const y = Math.max(0, Math.min(1, yNorm)) * 100;
    this.laserEl.style.left = `${x.toFixed(2)}%`;
    this.laserEl.style.top = `${y.toFixed(2)}%`;
    this.laserEl.classList.add('active');
  }

  setPeaceCursor(active, xNorm = 0.5, yNorm = 0.5, progress = 0, grabbed = false) {
    if (!active) {
      this.peaceEl.classList.remove('active', 'grabbed');
      this.clearSorterHover();
      this.clearBoardToolbarHover();
      return;
    }
    const x = Math.max(0, Math.min(1, xNorm)) * 100;
    const y = Math.max(0, Math.min(1, yNorm)) * 100;
    this.peaceEl.style.left = `${x.toFixed(2)}%`;
    this.peaceEl.style.top = `${y.toFixed(2)}%`;
    this.peaceEl.classList.add('active');
    this.peaceEl.classList.toggle('grabbed', Boolean(grabbed));

    const circ = 2 * Math.PI * 15; // ~94.25
    const p = Math.max(0, Math.min(1, progress));
    this.peaceRingFg.style.strokeDasharray = `${circ.toFixed(2)}`;
    this.peaceRingFg.style.strokeDashoffset = `${(circ * (1 - p)).toFixed(2)}`;
  }

  setSorter(open, onSelect = null) {
    this.sorterOpen = Boolean(open);
    if (onSelect) this._onSorterSelect = onSelect;
    this.sorterEl.classList.toggle('active', this.sorterOpen);
    if (this.sorterOpen) {
      this._renderSorterGrid();
    } else {
      this.clearSorterHover();
    }
  }

  _renderSorterGrid() {
    if (!this.deck) return;
    this.sorterGridEl.innerHTML = '';
    const vpRect = this.viewportEl.getBoundingClientRect();
    const cellW = Math.max(110, Math.floor((vpRect.width - 72) / 4));
    const cellH = Math.round((cellW * this.deck.height) / this.deck.width);
    const scale = cellW / this.deck.width;

    this.deck.slides.forEach((s, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'sorter-card' + (idx === this.index ? ' active' : '');
      card.dataset.index = String(idx);
      card.innerHTML = `
        <div class="sorter-thumb" style="width:${cellW}px;height:${cellH}px">
          <div class="sorter-thumb-scale" style="width:${this.deck.width}px;height:${this.deck.height}px;transform:scale(${scale.toFixed(4)})">${s.html}</div>
        </div>
        <div class="sorter-caption"><span>#${idx + 1}</span><span>${s.title.replace(/</g, '&lt;')}</span></div>
      `;
      card.addEventListener('click', () => {
        if (this._onSorterSelect) this._onSorterSelect(idx);
      });
      this.sorterGridEl.appendChild(card);
    });
  }

  _updateSorterActive() {
    if (!this.sorterOpen) return;
    this.sorterGridEl.querySelectorAll('.sorter-card').forEach((c, i) => {
      c.classList.toggle('active', i === this.index);
    });
  }

  clearSorterHover() {
    this.sorterGridEl.querySelectorAll('.sorter-card.hovered').forEach((c) => c.classList.remove('hovered'));
  }

  /**
   * Scroll Slide Sorter grid vertically by `deltaFraction` of its visible height (+down / -up).
   * Returns normalized scroll ratio (0..1) for syncing to HDMI display.
   */
  scrollSorter(deltaFraction = 0.65) {
    if (!this.sorterOpen || !this.sorterGridEl) return 0;
    const el = this.sorterGridEl;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    if (maxScroll <= 0) return 0;
    const nextTop = Math.max(0, Math.min(maxScroll, el.scrollTop + el.clientHeight * deltaFraction));
    el.scrollTo({ top: nextTop, behavior: 'smooth' });
    return nextTop / maxScroll;
  }

  setSorterScroll(ratio = 0) {
    if (!this.sorterOpen || !this.sorterGridEl) return;
    const el = this.sorterGridEl;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTo({ top: maxScroll * Math.max(0, Math.min(1, ratio)), behavior: 'smooth' });
  }

  /**
   * Hit-test normalized stage coordinates (0..1) against Slide Sorter cards.
   * Returns hovered slide index or -1.
   */
  hitTestSorter(xNorm, yNorm) {
    if (!this.sorterOpen) return -1;
    const vpRect = this.viewportEl.getBoundingClientRect();
    const px = vpRect.left + xNorm * vpRect.width;
    const py = vpRect.top + yNorm * vpRect.height;

    let hitIdx = -1;
    const cards = this.sorterGridEl.querySelectorAll('.sorter-card');
    cards.forEach((card, idx) => {
      const r = card.getBoundingClientRect();
      const inside = px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
      card.classList.toggle('hovered', inside);
      if (inside) hitIdx = idx;
    });
    return hitIdx;
  }

  setBlackout(on) {
    this.blackout = Boolean(on);
    this.blackoutEl.classList.toggle('active', this.blackout);
  }

  // ============ WHITEBOARD (NOTE / BOARD) ============
  _initBoardEvents() {
    this.boardEl.querySelectorAll('.board-swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.boardColor = btn.dataset.color;
        this.boardEl.querySelectorAll('.board-swatch').forEach((b) => b.classList.toggle('active', b === btn));
        this.boardPenEl.style.background = this.boardColor;
      });
    });

    this.boardEl.querySelectorAll('.board-size-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.boardWidth = parseFloat(btn.dataset.size) || 4;
        this.boardEl.querySelectorAll('.board-size-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    this.boardEl.querySelectorAll('.board-act-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        if (act === 'undo') this.undoBoard();
        else if (act === 'clear') this.clearBoard();
        else if (act === 'close' && this._onBoardClose) this._onBoardClose();
      });
    });

    // Mouse / touch drawing support on the whiteboard
    let mouseDrawing = false;
    const normFromEvent = (e) => {
      const r = this.boardCanvas.getBoundingClientRect();
      return [
        Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
        Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
      ];
    };
    this.boardCanvas.addEventListener('pointerdown', (e) => {
      if (!this.boardOpen) return;
      mouseDrawing = true;
      this.boardCanvas.setPointerCapture?.(e.pointerId);
      const [x, y] = normFromEvent(e);
      this.boardDrawPoint(x, y, true);
    });
    this.boardCanvas.addEventListener('pointermove', (e) => {
      if (!mouseDrawing || !this.boardOpen) return;
      const [x, y] = normFromEvent(e);
      this.boardDrawPoint(x, y, false);
    });
    const endMouse = () => {
      if (!mouseDrawing) return;
      mouseDrawing = false;
      this.boardEndStroke();
    };
    this.boardCanvas.addEventListener('pointerup', endMouse);
    this.boardCanvas.addEventListener('pointercancel', endMouse);
  }

  setBoardCallbacks(onChange, onClose) {
    this._onBoardChange = onChange;
    this._onBoardClose = onClose;
  }

  setBoard(open) {
    this.boardOpen = Boolean(open);
    this.boardEl.classList.toggle('active', this.boardOpen);
    if (!this.boardOpen) {
      this.boardEndStroke();
      this.setBoardPenCursor(false);
      this.setBoardEraserCursor(false);
    } else {
      this._redrawBoard();
    }
  }

  clearBoardToolbarHover() {
    this.boardEl.querySelectorAll('.peace-hovered').forEach((b) => b.classList.remove('peace-hovered'));
  }

  /**
   * Hit-test normalized stage coordinates (0..1) against Whiteboard toolbar buttons
   * (color swatches, brush sizes, undo/clear/close) with generous padding for hand aiming.
   */
  hitTestBoardToolbar(xNorm, yNorm) {
    if (!this.boardOpen) return null;
    const vpRect = this.viewportEl.getBoundingClientRect();
    const px = vpRect.left + xNorm * vpRect.width;
    const py = vpRect.top + yNorm * vpRect.height;
    const pad = 7;

    let hitBtn = null;
    const btns = this.boardEl.querySelectorAll('.board-swatch, .board-size-btn, .board-act-btn');
    btns.forEach((btn) => {
      const r = btn.getBoundingClientRect();
      const inside = px >= r.left - pad && px <= r.right + pad && py >= r.top - pad && py <= r.bottom + pad;
      btn.classList.toggle('peace-hovered', inside);
      if (inside) hitBtn = btn;
    });
    return hitBtn;
  }

  setBoardEraserCursor(active, xNorm = 0.5, yNorm = 0.5) {
    if (!active || !this.boardOpen) {
      this.boardEraserEl.classList.remove('active');
      this._lastEraserPt = null;
      return;
    }
    this.boardEraserEl.style.left = `${(Math.max(0, Math.min(1, xNorm)) * 100).toFixed(2)}%`;
    this.boardEraserEl.style.top = `${(Math.max(0, Math.min(1, yNorm)) * 100).toFixed(2)}%`;
    this.boardEraserEl.classList.add('active');
  }

  /**
   * Erase any drawn stroke swept over along the path from the previous eraser position
   * to (xNorm, yNorm) so fast eraser sweeps never skip over strokes.
   */
  boardEraseAt(xNorm, yNorm, radiusNorm = 0.05) {
    if (!this.boardOpen || !this.boardStrokes.length) {
      this._lastEraserPt = [xNorm, yNorm];
      return false;
    }
    const prev = this._lastEraserPt || [xNorm, yNorm];
    this._lastEraserPt = [xNorm, yNorm];

    // Sample 4 points along the sweep segment from prev -> current
    const steps = 4;
    const samples = [];
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      samples.push([prev[0] + (xNorm - prev[0]) * f, prev[1] + (yNorm - prev[1]) * f]);
    }

    const aspect = this.boardCanvas.width / Math.max(1, this.boardCanvas.height);
    const r2 = radiusNorm * radiusNorm;
    const before = this.boardStrokes.length;
    this.boardStrokes = this.boardStrokes.filter((stroke) => {
      for (const pt of stroke.points || []) {
        for (const [sx, sy] of samples) {
          const dx = (pt[0] - sx) * aspect;
          const dy = pt[1] - sy;
          if (dx * dx + dy * dy <= r2) return false;
        }
      }
      return true;
    });
    if (this.boardStrokes.length !== before) {
      this._activeStroke = null;
      this._redrawBoard();
      if (this._onBoardChange) this._onBoardChange(this.boardStrokes);
      return true;
    }
    return false;
  }

  setBoardPenCursor(active, xNorm = 0.5, yNorm = 0.5) {
    if (!active || !this.boardOpen) {
      this.boardPenEl.classList.remove('active');
      return;
    }
    this.boardPenEl.style.left = `${(Math.max(0, Math.min(1, xNorm)) * 100).toFixed(2)}%`;
    this.boardPenEl.style.top = `${(Math.max(0, Math.min(1, yNorm)) * 100).toFixed(2)}%`;
    this.boardPenEl.style.background = this.boardColor;
    this.boardPenEl.classList.add('active');
  }

  boardDrawPoint(xNorm, yNorm, startNew = false) {
    if (!this.boardOpen) return;
    if (startNew || !this._activeStroke) {
      this._activeStroke = { color: this.boardColor, width: this.boardWidth, points: [[xNorm, yNorm]] };
      this.boardStrokes.push(this._activeStroke);
    } else {
      const pts = this._activeStroke.points;
      const prev = pts[pts.length - 1];
      if (Math.hypot(xNorm - prev[0], yNorm - prev[1]) < 0.002) return;
      pts.push([xNorm, yNorm]);
    }
    this._redrawBoard();
    if (this._onBoardChange) this._onBoardChange(this.boardStrokes);
  }

  boardEndStroke() {
    this._activeStroke = null;
  }

  undoBoard() {
    this._activeStroke = null;
    if (!this.boardStrokes.length) return;
    this.boardStrokes.pop();
    this._redrawBoard();
    if (this._onBoardChange) this._onBoardChange(this.boardStrokes);
  }

  clearBoard() {
    this._activeStroke = null;
    this.boardStrokes = [];
    this._redrawBoard();
    if (this._onBoardChange) this._onBoardChange(this.boardStrokes);
  }

  setBoardStrokes(strokes) {
    this.boardStrokes = Array.isArray(strokes) ? strokes : [];
    this._activeStroke = null;
    this._redrawBoard();
  }

  _redrawBoard() {
    const ctx = this.boardCtx;
    const w = this.boardCanvas.width;
    const h = this.boardCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of this.boardStrokes) {
      const pts = stroke.points;
      if (!pts || !pts.length) continue;
      ctx.strokeStyle = stroke.color || '#0f172a';
      ctx.fillStyle = stroke.color || '#0f172a';
      ctx.lineWidth = (stroke.width || 4) * 1.4;
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0] * w, pts[0][1] * h, ctx.lineWidth * 0.5, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
      for (let i = 1; i < pts.length - 1; i++) {
        const xc = ((pts[i][0] + pts[i + 1][0]) * 0.5) * w;
        const yc = ((pts[i][1] + pts[i + 1][1]) * 0.5) * h;
        ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, xc, yc);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0] * w, last[1] * h);
      ctx.stroke();
    }
  }

  triggerBurst() {
    this.burstEl.classList.remove('fire');
    void this.burstEl.offsetWidth;
    this.burstEl.classList.add('fire');
  }

  _renderSlideInto(layerEl, idx) {
    const slide = this.deck?.slides?.[idx];
    if (!slide) {
      layerEl.innerHTML = '';
      return;
    }
    layerEl.innerHTML = `<div class="slide-scale-box">${slide.html}</div>`;
    this._autoFitTextBoxes(layerEl);
  }

  /**
   * Gently shrinks font sizes inside any PPTX text box that overflows its PowerPoint
   * bounding box (due to font metric differences between PowerPoint and browser),
   * preventing text from colliding with neighboring elements.
   */
  _autoFitTextBoxes(container) {
    const boxes = container.querySelectorAll('.pptx-sp > .pptx-tx');
    for (const tx of boxes) {
      const parent = tx.parentElement;
      if (!parent) continue;
      const maxH = parent.clientHeight;
      const maxW = parent.clientWidth;
      if (maxH < 12 || maxW < 12) continue;

      if (tx.scrollHeight <= maxH + 2 && tx.scrollWidth <= maxW + 4) continue;

      const spans = tx.querySelectorAll('span[style*="font-size"]');
      if (!spans.length) continue;

      const origSizes = Array.from(spans).map((s) => parseFloat(s.style.fontSize) || 14);
      for (let factor = 0.92; factor >= 0.64; factor -= 0.06) {
        spans.forEach((s, i) => {
          s.style.fontSize = `${Math.max(8, origSizes[i] * factor).toFixed(1)}px`;
        });
        if (tx.scrollHeight <= maxH + 2 && tx.scrollWidth <= maxW + 4) break;
      }
    }
  }

  fit() {
    if (!this.deck) return;
    const rect = this.stageEl.getBoundingClientRect();
    const pad = this.stageEl.classList.contains('hdmi-fullscreen') ? 0 : 18;
    const availW = Math.max(100, rect.width - pad * 2);
    const availH = Math.max(80, rect.height - pad * 2);
    const scale = Math.min(availW / this.deck.width, availH / this.deck.height);
    const dispW = Math.floor(this.deck.width * scale);
    const dispH = Math.floor(this.deck.height * scale);

    this.viewportEl.style.width = `${dispW}px`;
    this.viewportEl.style.height = `${dispH}px`;

    for (const box of this.viewportEl.querySelectorAll('.slide-scale-box')) {
      box.style.width = `${this.deck.width}px`;
      box.style.height = `${this.deck.height}px`;
      box.style.transform = `scale(${scale.toFixed(5)})`;
    }
    if (this.sorterOpen) this._renderSorterGrid();
  }

  destroy() {
    clearTimeout(this._animTimer);
    this._ro.disconnect();
  }
}
