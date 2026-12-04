// Slide-focused gesture state machine with 2-hand max & independent 3-finger confirmation.
// Rules:
//   - Max 2 hands tracked in frame.
//   - BOTH Hand #1 and Hand #2 must independently hold 3 fingers (index+middle+ring) for 0.35s to confirm.
//   - If a confirmed hand leaves the frame (>0.25s), it is unlocked and must re-confirm.
//   - Two-hand zoom ONLY activates when BOTH hands are confirmed.
//   - 4 fingers (thumb tucked, hold 0.45s) -> Toggle Whiteboard (Note/Board).
//   - 1 Pinky finger (when Board is open)  -> Smooth drawing pen on Whiteboard.

import {
  classify,
  openness,
  handScale,
  GESTURE_PROFILES,
  PoseDebouncer,
  SnapDetector,
  OPEN,
  FOUR,
  FIST,
  THREE,
  PEACE,
  POINT,
  PINKY,
  NONE,
  WRIST,
  MIDDLE_MCP,
} from './gestures.js';

const INDEX_TIP = 8;
const MIDDLE_TIP = 12;
const PINKY_TIP = 20;
const CONFIRM_HOLD_S = 0.35;
const FIST_HOLD_S = 0.45;
const FOUR_HOLD_S = 0.65;
const FOUR_MAX_MOVE = 0.055;    // hand must stay still while holding 4 fingers (prevents swipe false triggers)
const LOST_GRACE_S = 0.25;
const MAX_TRACK_DIST = 0.35;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const palmCenter = (lm) => [
  (lm[WRIST][0] + lm[MIDDLE_MCP][0]) * 0.5,
  (lm[WRIST][1] + lm[MIDDLE_MCP][1]) * 0.5,
];
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class SlideGestureController {
  constructor() {
    this.profile = GESTURE_PROFILES.standard;
    this.debouncer = new PoseDebouncer(2, { [PEACE]: 3, [FIST]: 3, [FOUR]: 3, [POINT]: 2, [PINKY]: 2, [THREE]: 2 });
    this.snap = new SnapDetector();

    // Up to 2 independently confirmed hands: [{ pos: [x,y], lostSince: number|null }]
    this.lockedHands = [];
    this._armingSince = null;
    this._armingPos = null;

    // Swipe tracking
    this._xHist = [];
    this._swipeCooldownUntil = 0;

    // Static hold timers
    this._fistSince = null;
    this._fistFired = false;
    this._fourSince = null;
    this._fourStartPos = null;
    this._fourFired = false;

    // Smooth cursors (EMA)
    this._laserX = 0.5; this._laserY = 0.5; this._laserInit = false;
    this._peaceX = 0.5; this._peaceY = 0.5; this._peaceInit = false;
    this._pinkyX = 0.5; this._pinkyY = 0.5; this._pinkyInit = false;
    this._eraserX = 0.5; this._eraserY = 0.5; this._eraserInit = false;

    // Two-hand zoom tracking (only when 2 confirmed hands are present)
    this._twoHandBaseDist = null;
    this._twoHandBaseZoom = 1;
  }

  setSensitivity(mode) {
    this.profile = GESTURE_PROFILES[mode] || GESTURE_PROFILES.standard;
  }

  reset() {
    this.lockedHands = [];
    this._armingSince = null;
    this._armingPos = null;
    this._clearGestureTimers();
  }

  _clearGestureTimers() {
    this._xHist = [];
    this._fistSince = null;
    this._fistFired = false;
    this._fourSince = null;
    this._fourFired = false;
    this._laserInit = false;
    this._peaceInit = false;
    this._pinkyInit = false;
    this._eraserInit = false;
    this._twoHandBaseDist = null;
  }

  update(hands, t, currentZoom = 1, boardOpen = false, faceContext = null) {
    const faceVerified = Boolean(faceContext && (typeof faceContext === 'boolean' ? faceContext : faceContext.verified));
    const ownerFace = (faceContext && typeof faceContext === 'object') ? faceContext.ownerFace : null;
    const otherFaces = (faceContext && typeof faceContext === 'object' && Array.isArray(faceContext.otherFaces)) ? faceContext.otherFaces : [];

    const events = [];
    let laser = { active: false, x: this._laserX, y: this._laserY };
    let peace = { active: false, x: this._peaceX, y: this._peaceY };
    let pinky = { active: false, x: this._pinkyX, y: this._pinkyY };
    let eraser = { active: false, x: this._eraserX, y: this._eraserY };
    let zoom = null;
    let badge = faceVerified
      ? 'Face ID đã xác thực — Đưa tay để điều khiển ngay'
      : 'Giơ 3 ngón (trỏ-giữa-áp út) 0.35s để xác nhận';
    let holdProgress = 0;
    let pose = NONE;

    // Strictly cap to max 2 hands
    const list = (hands || []).slice(0, 2);
    const centers = list.map(palmCenter);
    const usedListIdx = new Set();
    const confirmedIndices = [];
    let armingIndex = -1;
    let armingProgress = 0;

    if (faceVerified) {
      // Face verified >= 65%: bypass 3-finger confirmation ONLY for hands belonging to the verified owner!
      // When multiple people are in frame, spatially match each hand to the nearest person's chest/shoulder region.
      this._armingSince = null;
      this._armingPos = null;
      this.lockedHands = [];

      const bodyDist = (handCenter, faceBox) => {
        const ax = faceBox.x + faceBox.w * 0.5;
        const ay = Math.min(0.95, faceBox.y + faceBox.h * 1.55);
        // Weight horizontal distance more heavily since people stand side-by-side
        return Math.hypot((handCenter[0] - ax) * 1.45, (handCenter[1] - ay) * 0.75);
      };

      for (let i = 0; i < list.length; i++) {
        let belongsToOwner = true;
        if (ownerFace && otherFaces.length > 0) {
          const dOwner = bodyDist(centers[i], ownerFace);
          let minOther = Infinity;
          for (const oface of otherFaces) {
            const dOther = bodyDist(centers[i], oface);
            if (dOther < minOther) minOther = dOther;
          }
          const maxReach = Math.max(0.6, ownerFace.w * 4.0);
          belongsToOwner = dOwner < minOther * 0.95 && dOwner <= maxReach;
        }
        if (belongsToOwner) {
          confirmedIndices.push(i);
          this.lockedHands.push({ pos: centers[i], lostSince: null });
        }
      }
    } else {
      // 1) Match existing locked hands to current frame (greedy nearest neighbor)
      const survivingLocked = [];
      for (const lh of this.lockedHands) {
        let bestIdx = -1;
        let bestD = MAX_TRACK_DIST;
        for (let i = 0; i < list.length; i++) {
          if (usedListIdx.has(i)) continue;
          const d = dist2(centers[i], lh.pos);
          if (d < bestD) {
            bestD = d;
            bestIdx = i;
          }
        }
        if (bestIdx !== -1) {
          usedListIdx.add(bestIdx);
          lh.pos = centers[bestIdx];
          lh.lostSince = null;
          survivingLocked.push(lh);
          confirmedIndices.push(bestIdx);
        } else {
          if (lh.lostSince === null) lh.lostSince = t;
          if (t - lh.lostSince < LOST_GRACE_S) {
            survivingLocked.push(lh);
          } else {
            events.push({ type: 'handUnlocked', remaining: survivingLocked.length });
          }
        }
      }
      this.lockedHands = survivingLocked;

      // 2) Check if any unconfirmed hand (up to max 2 total) is holding 3 fingers for 0.35s
      if (this.lockedHands.length < 2) {
        let candIdx = -1;
        let bestD = Infinity;
        for (let i = 0; i < list.length; i++) {
          if (usedListIdx.has(i)) continue;
          if (classify(list[i], this.profile) === THREE) {
            const d = this._armingPos ? dist2(centers[i], this._armingPos) : 0;
            if (d < bestD) {
              bestD = d;
              candIdx = i;
            }
          }
        }

        if (candIdx !== -1) {
          const c = centers[candIdx];
          if (this._armingSince === null || (this._armingPos && dist2(c, this._armingPos) > MAX_TRACK_DIST)) {
            this._armingSince = t;
          }
          this._armingPos = c;
          armingIndex = candIdx;
          const held = t - this._armingSince;
          armingProgress = clamp01(held / CONFIRM_HOLD_S);

          if (held >= CONFIRM_HOLD_S) {
            this.lockedHands.push({ pos: c, lostSince: null });
            confirmedIndices.push(candIdx);
            usedListIdx.add(candIdx);
            this._armingSince = null;
            this._armingPos = null;
            armingIndex = -1;
            this._swipeCooldownUntil = t + 0.45;
            events.push({ type: 'handLocked', count: this.lockedHands.length });
          }
        } else {
          this._armingSince = null;
          this._armingPos = null;
        }
      } else {
        this._armingSince = null;
        this._armingPos = null;
      }
    }

    // If no confirmed hands are currently visible
    if (confirmedIndices.length === 0) {
      this._clearGestureTimers();
      this.debouncer.update(NONE);
      this.snap.update(null, t);
      if (armingIndex !== -1) {
        badge = `🤟 Giữ 3 ngón xác nhận tay #1... (${Math.round(armingProgress * 100)}%)`;
        return { events, laser, peace, pinky, zoom, badge, pose: 'arming', holdProgress: armingProgress, confirmedIndices, armingIndex };
      }
      badge = list.length > 0
        ? '🔒 Chưa xác nhận — Giơ 3 ngón 0.35s để điều khiển'
        : '🔒 Giơ 3 ngón (trỏ-giữa-áp út) 0.35s để xác nhận';
      return { events, laser, peace, pinky, zoom, badge, pose: NONE, holdProgress: 0, confirmedIndices, armingIndex };
    }

    // 3) TWO CONFIRMED HANDS ->
    //    - Both hands FIST (hold 0.45s) -> Toggle Slide Sorter (4 slides/row)
    //    - Otherwise                    -> Smooth Zoom In/Out
    if (confirmedIndices.length === 2 && !boardOpen) {
      const lm0 = list[confirmedIndices[0]];
      const lm1 = list[confirmedIndices[1]];
      const bothFist = classify(lm0, this.profile) === FIST && classify(lm1, this.profile) === FIST;

      if (bothFist) {
        this._twoHandBaseDist = null;
        if (this._fistSince === null) {
          this._fistSince = t;
          this._fistFired = false;
        }
        const held = t - this._fistSince;
        holdProgress = clamp01(held / FIST_HOLD_S);
        badge = this._fistFired ? '✊✊ Đã bật/tắt Slide Sorter' : '✊✊ Giữ nắm 2 tay để mở/đóng Slide Sorter...';
        if (!this._fistFired && held >= FIST_HOLD_S) {
          this._fistFired = true;
          this._swipeCooldownUntil = t + 0.6;
          events.push({ type: 'toggleSorter', source: 'two-fists' });
        }
        this._xHist = [];
        this._fourSince = null;
        this._peaceInit = false;
        this._pinkyInit = false;
        return { events, laser, peace, pinky, eraser, zoom, badge, pose: FIST, holdProgress, confirmedIndices, armingIndex };
      } else {
        this._fistSince = null;
        this._fistFired = false;
      }

      const p0 = lm0[MIDDLE_MCP];
      const p1 = lm1[MIDDLE_MCP];
      const dist = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]);
      if (this._twoHandBaseDist === null) {
        this._twoHandBaseDist = Math.max(0.08, dist);
        this._twoHandBaseZoom = currentZoom;
      } else {
        const ratio = dist / this._twoHandBaseDist;
        const nextZoom = Math.max(1, Math.min(2.5, this._twoHandBaseZoom * ratio));
        zoom = nextZoom;
        badge = `🙌 Thu phóng 2 tay đã xác nhận (${nextZoom.toFixed(2)}x)`;
      }
      this._xHist = [];
      this._fourSince = null;
      this._peaceInit = false;
      this._pinkyInit = false;
      return { events, laser, peace, pinky, eraser, zoom, badge, pose: 'two-hands', holdProgress: 0, confirmedIndices, armingIndex };
    } else {
      this._twoHandBaseDist = null;
      this._fistSince = null;
      this._fistFired = false;
    }

    // 4) PRIMARY CONFIRMED HAND gestures
    const primaryIdx = confirmedIndices[0];
    const lm = list[primaryIdx];
    const rawPose = classify(lm, this.profile);
    const [stablePose] = this.debouncer.update(rawPose);
    pose = stablePose;

    // 4 fingers (thumb tucked + hand held STILL) -> hold 0.65s to toggle Whiteboard (Note/Board)
    if (stablePose === FOUR) {
      const curPos = centers[primaryIdx];
      if (this._fourSince === null) {
        this._fourSince = t;
        this._fourStartPos = curPos;
        this._fourFired = false;
      } else if (this._fourStartPos && dist2(curPos, this._fourStartPos) > FOUR_MAX_MOVE) {
        // Hand is moving (e.g. swiping) -> reset hold timer so swipes never open the board!
        this._fourSince = t;
        this._fourStartPos = curPos;
      }
      const held = t - this._fourSince;
      holdProgress = clamp01(held / FOUR_HOLD_S);
      badge = this._fourFired
        ? (boardOpen ? '📝 Đã tắt bảng vẽ' : '📝 Đã mở bảng vẽ trắng')
        : (boardOpen ? '✋ Giữ yên 4 ngón để đóng bảng vẽ...' : '✋ Giữ yên 4 ngón (gập ngón cái) để mở bảng vẽ...');
      if (!this._fourFired && held >= FOUR_HOLD_S) {
        this._fourFired = true;
        this._swipeCooldownUntil = t + 0.6;
        events.push({ type: 'toggleBoard', source: 'four' });
      }
      this._xHist = [];
      this._fistSince = null;
      this._pinkyInit = false;
      return { events, laser, peace, pinky, eraser, zoom, badge, pose: FOUR, holdProgress, confirmedIndices, armingIndex };
    } else {
      this._fourSince = null;
      this._fourStartPos = null;
      this._fourFired = false;
    }

    // Pinky finger only -> Draw on Whiteboard
    if (stablePose === PINKY) {
      const tx = clamp01((lm[PINKY_TIP][0] - 0.12) / 0.76);
      const ty = clamp01((lm[PINKY_TIP][1] - 0.12) / 0.76);
      if (!this._pinkyInit) {
        this._pinkyX = tx;
        this._pinkyY = ty;
        this._pinkyInit = true;
      } else {
        this._pinkyX += (tx - this._pinkyX) * 0.42;
        this._pinkyY += (ty - this._pinkyY) * 0.42;
      }
      pinky = { active: true, x: this._pinkyX, y: this._pinkyY };
      badge = boardOpen ? '🤙 Đang vẽ bằng ngón út...' : '🤙 Ngón út (mở bảng vẽ bằng 4 ngón để vẽ)';
      this._xHist = [];
      this._fistSince = null;
      this._peaceInit = false;
      this._laserInit = false;
      return { events, laser, peace, pinky, zoom, badge, pose: PINKY, holdProgress: 0, confirmedIndices, armingIndex };
    } else {
      this._pinkyInit = false;
    }

    // Point gesture -> Smooth Laser Pointer (works on both slides and Whiteboard!)
    if (stablePose === POINT) {
      const tx = clamp01((lm[INDEX_TIP][0] - 0.14) / 0.72);
      const ty = clamp01((lm[INDEX_TIP][1] - 0.14) / 0.72);
      if (!this._laserInit) {
        this._laserX = tx;
        this._laserY = ty;
        this._laserInit = true;
      } else {
        this._laserX += (tx - this._laserX) * 0.32;
        this._laserY += (ty - this._laserY) * 0.32;
      }
      laser = { active: true, x: this._laserX, y: this._laserY };
      badge = '☝️ Con trỏ Laser đang bật';
      this._xHist = [];
      this._fistSince = null;
      this._peaceInit = false;
      this._eraserInit = false;
      return { events, laser, peace, pinky, eraser, zoom, badge, pose, holdProgress: 0, confirmedIndices, armingIndex };
    } else {
      this._laserInit = false;
    }

    // Peace gesture -> Aim & Select / Drag cursor (works in Sorter, Zoomed slide, AND Whiteboard toolbar!)
    if (stablePose === PEACE) {
      const midX = (lm[INDEX_TIP][0] + lm[MIDDLE_TIP][0]) * 0.5;
      const midY = (lm[INDEX_TIP][1] + lm[MIDDLE_TIP][1]) * 0.5;
      const tx = clamp01((midX - 0.14) / 0.72);
      const ty = clamp01((midY - 0.14) / 0.72);
      if (!this._peaceInit) {
        this._peaceX = tx;
        this._peaceY = ty;
        this._peaceInit = true;
      } else {
        this._peaceX += (tx - this._peaceX) * 0.35;
        this._peaceY += (ty - this._peaceY) * 0.35;
      }
      peace = { active: true, x: this._peaceX, y: this._peaceY };
      badge = boardOpen ? '✌️ Nhắm vào màu / cỡ bút (giữ 0.7s để chọn)' : '✌️ Chế độ chọn / kéo (giữ 0.7s để chọn)';
      this._xHist = [];
      this._fistSince = null;
      this._eraserInit = false;
      return { events, laser, peace, pinky, eraser, zoom, badge, pose, holdProgress: 0, confirmedIndices, armingIndex };
    } else {
      this._peaceInit = false;
    }

    // If Whiteboard is open:
    //   - Open hand (5 fingers) -> Palm Eraser (sweep to erase drawn strokes)
    //   - Other poses pause slide-navigation gestures
    if (boardOpen) {
      if (stablePose === OPEN || (openness(lm, this.profile) >= 0.65 && rawPose !== FOUR && rawPose !== THREE)) {
        const cx = (lm[8][0] + lm[12][0] + lm[16][0] + lm[20][0]) * 0.25;
        const cy = (lm[8][1] + lm[12][1] + lm[16][1] + lm[20][1]) * 0.25;
        const tx = clamp01((cx - 0.12) / 0.76);
        const ty = clamp01((cy - 0.12) / 0.76);
        if (!this._eraserInit) {
          this._eraserX = tx;
          this._eraserY = ty;
          this._eraserInit = true;
        } else {
          this._eraserX += (tx - this._eraserX) * 0.42;
          this._eraserY += (ty - this._eraserY) * 0.42;
        }
        eraser = { active: true, x: this._eraserX, y: this._eraserY };
        badge = '🧹 Xòe tay: Quét qua nét vẽ để xóa';
        return { events, laser, peace, pinky, eraser, zoom, badge, pose: 'eraser', holdProgress: 0, confirmedIndices, armingIndex };
      }
      this._eraserInit = false;
      badge = '📝 Bảng vẽ · 🤙 Ngón út vẽ · ☝️ Laser · ✋ Xòe xóa · 4 ngón đóng';
      return { events, laser, peace, pinky, eraser, zoom, badge, pose, holdProgress: 0, confirmedIndices, armingIndex };
    } else {
      this._eraserInit = false;
    }

    // Snap detection -> Next slide + burst
    if (this.snap.update(lm, t)) {
      events.push({ type: 'next', source: 'snap', burst: true });
      this._swipeCooldownUntil = t + 0.7;
      badge = '🫰 Búng tay → Slide tiếp';
      return { events, laser, peace, pinky, eraser, zoom, badge, pose: 'snap', holdProgress: 0, confirmedIndices, armingIndex };
    }

    // Open / relaxed hand -> Long-range scale-adaptive Swipe Left (Next) / Swipe Right (Prev)
    // Works from 30cm all the way to 2.5m+ by scaling thresholds to handScale(lm) and allowing relaxed waves.
    const canSwipe =
      rawPose !== THREE && rawPose !== FOUR && rawPose !== FIST && rawPose !== POINT && rawPose !== PEACE &&
      (rawPose === OPEN || openness(lm, this.profile) >= 0.25);

    if (canSwipe) {
      const cx = centers[primaryIdx][0];
      const scale = handScale(lm);
      this._xHist.push({ x: cx, t });
      while (this._xHist.length && t - this._xHist[0].t > 0.48) this._xHist.shift();

      if (t >= this._swipeCooldownUntil && this._xHist.length >= 3) {
        const first = this._xHist[0];
        const last = this._xHist[this._xHist.length - 1];
        const dx = last.x - first.x;
        const dt = Math.max(0.04, last.t - first.t);
        const speed = Math.abs(dx) / dt;
        // Truly scale-proportional thresholds:
        //   Close (35cm, scale ~0.15): minDx = 0.13, minSpeed = 0.40
        //   Medium (1m,  scale ~0.07): minDx = 0.063, minSpeed = 0.196
        //   Far (2m+,    scale ~0.035): minDx = 0.032, minSpeed = 0.10
        const minDx = Math.max(0.032, Math.min(0.13, scale * 0.90));
        const minSpeed = Math.max(0.10, Math.min(0.40, scale * 2.8));
        if (Math.abs(dx) > minDx && speed > minSpeed) {
          this._swipeCooldownUntil = t + 0.72;
          this._xHist = [];
          if (dx < 0) {
            events.push({ type: 'next', source: 'swipe-left' });
            badge = 'Vẫy trái → Slide tiếp';
          } else {
            events.push({ type: 'prev', source: 'swipe-right' });
            badge = 'Vẫy phải → Slide trước';
          }
          return { events, laser, peace, pinky, eraser, zoom, badge, pose: OPEN, holdProgress: 0, confirmedIndices, armingIndex };
        }
      }
      badge = armingIndex !== -1
        ? `🤟 Đang xác nhận tay #2... (${Math.round(armingProgress * 100)}%)`
        : (t < this._swipeCooldownUntil ? '✅ Đã khóa tay · Đang hồi cử chỉ...' : '✅ Đã khóa tay · Vẫy trái/phải đổi slide');
    } else {
      if (this._xHist.length && t - this._xHist[this._xHist.length - 1].t > 0.2) this._xHist = [];
      badge = armingIndex !== -1
        ? `🤟 Đang xác nhận tay #2... (${Math.round(armingProgress * 100)}%)`
        : `✅ Đã khóa ${confirmedIndices.length} bàn tay điều khiển`;
    }

    return {
      events, laser, peace, pinky, zoom, badge, pose,
      holdProgress: armingIndex !== -1 ? armingProgress : holdProgress,
      confirmedIndices, armingIndex,
    };
  }
}
