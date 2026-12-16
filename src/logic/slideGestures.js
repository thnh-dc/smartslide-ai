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
  THREE_PINKY,
  PEACE,
  POINT,
  PINKY,
  OK,
  THUMB_SIDE,
  NONE,
  WRIST,
  MIDDLE_MCP,
} from './gestures.js';

const INDEX_TIP = 8;
const MIDDLE_TIP = 12;
const PINKY_TIP = 20;
const CONFIRM_HOLD_S = 0.35;
const OPEN_LOCK_HOLD_S = 0.25;  // hold open 5-finger palm steadily for 0.25s to lock primary hand (eliminates accidental 1-frame triggers)
const NAV_HOLD_S = 0.45;        // OK (next) & horizontal LIKE (prev) steady hold time
const NAV_MAX_MOVE = 0.065;     // hand must stay still while holding OK / LIKE so natural gesturing never triggers slide change
const FIST_HOLD_S = 0.45;
const FOUR_HOLD_S = 0.65;
const FOUR_MAX_MOVE = 0.055;    // hand must stay still while holding 4 fingers
const MOTION_GRACE_S = 0.22;    // keeps drawing/laser/eraser continuous through fast-motion blur
const LOST_GRACE_S = 0.40;
const MAX_TRACK_DIST = 0.35;
const LOCK_TRACK_DIST = 0.22;   // tight tracking radius for locked primary hand so it never jumps to the other hand
const REACQUIRE_DIST = 0.18;    // even tighter when recovering from a brief lost frame

// Speed-adaptive EMA: steady when still (alpha ~0.35), ultra-responsive when moving fast (alpha up to 0.80)
function adaptiveSmooth(cur, target, minA = 0.34, maxA = 0.80) {
  const delta = Math.abs(target - cur);
  const alpha = Math.min(maxA, minA + delta * 4.5);
  return cur + (target - cur) * alpha;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const palmCenter = (lm) => [
  (lm[WRIST][0] + lm[MIDDLE_MCP][0]) * 0.5,
  (lm[WRIST][1] + lm[MIDDLE_MCP][1]) * 0.5,
];
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class SlideGestureController {
  constructor() {
    this.profile = GESTURE_PROFILES.standard;
    this.debouncer = new PoseDebouncer(2, { [PEACE]: 3, [FIST]: 3, [FOUR]: 3, [OK]: 3, [THUMB_SIDE]: 3, [POINT]: 2, [PINKY]: 2, [THREE]: 2 });
    this.snap = new SnapDetector();

    // Up to 2 independently confirmed hands: [{ pos: [x,y], lostSince: number|null }]
    this.lockedHands = [];
    this._armingSince = null;
    this._armingPos = null;

    // Navigation cooldown & static hold timers
    this._navCooldownUntil = 0;
    this._okSince = null;
    this._okStartPos = null;
    this._okFired = false;
    this._likeSince = null;
    this._likeStartPos = null;
    this._likeFired = false;
    this._fistSince = null;
    this._fistFired = false;
    this._fourSince = null;
    this._fourStartPos = null;
    this._fourFired = false;

    // Smooth cursors (Adaptive EMA) + sticky motion-blur grace timestamps
    this._laserX = 0.5; this._laserY = 0.5; this._laserInit = false; this._laserLastAt = -1;
    this._peaceX = 0.5; this._peaceY = 0.5; this._peaceInit = false;
    this._pinkyX = 0.5; this._pinkyY = 0.5; this._pinkyInit = false; this._pinkyLastAt = -1;
    this._eraserX = 0.5; this._eraserY = 0.5; this._eraserInit = false; this._eraserLastAt = -1;

    // Real-time Pinhole Camera distance estimate (meters) for auto-tuning alpha, reach box & grace
    this.distanceM = 0.8;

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
    this._okSince = null;
    this._okStartPos = null;
    this._okFired = false;
    this._likeSince = null;
    this._likeStartPos = null;
    this._likeFired = false;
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
      ? 'Facial Authentication đã xác thực — Xòe 5 ngón tay để khóa tay điều khiển'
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
      // Face verified >= 65%:
      //   - Do NOT auto-lock arbitrary hands entering the frame.
      //   - Hand #1 locks IMMEDIATELY only when an owner hand raises an OPEN 5-finger palm toward the webcam,
      //     and stays strictly locked to that exact hand until it leaves the frame (prevents jumping between hands).
      //   - Hand #2 MUST explicitly confirm with 3 fingers (index + middle + ring) for 0.35s.
      // Spatial kinematic association: Face -> Neck -> Shoulder -> Elbow (upper+forearm reach) -> Wrist
      const bodyDist = (handCenter, faceBox) => {
        const faceCx = faceBox.x + faceBox.w * 0.5;
        const side = handCenter[0] >= faceCx ? 1 : -1;
        // Shoulder anchor on the matching side + natural elbow drop below shoulder
        const shX = Math.max(0.02, Math.min(0.98, faceCx + side * faceBox.w * 0.65));
        const shY = Math.min(0.95, faceBox.y + faceBox.h * 1.48);
        const elbowY = Math.min(0.98, shY + faceBox.h * 0.65);
        // Distance to upper-arm/elbow zone (anisotropic: horizontal separation weighs higher for side-by-side people)
        return Math.hypot((handCenter[0] - shX) * 1.45, (handCenter[1] - elbowY) * 0.75);
      };

      // Filter hands belonging to the verified owner (ignore strangers)
      const ownerHandCandidates = [];
      for (let i = 0; i < list.length; i++) {
        let belongsToOwner = true;
        let dOwner = 0;
        if (ownerFace) {
          dOwner = bodyDist(centers[i], ownerFace);
          if (otherFaces.length > 0) {
            let minOther = Infinity;
            for (const oface of otherFaces) {
              const dOther = bodyDist(centers[i], oface);
              if (dOther < minOther) minOther = dOther;
            }
            const maxReach = Math.max(0.6, ownerFace.w * 4.0);
            belongsToOwner = dOwner < minOther * 0.95 && dOwner <= maxReach;
          }
        }
        if (belongsToOwner) ownerHandCandidates.push({ idx: i, dOwner });
      }
      ownerHandCandidates.sort((a, b) => a.dOwner - b.dOwner);

      // 1) Strictly match existing locked hands by BOTH handedness (Left/Right) AND closest distance
      //    so Hand #1 NEVER jumps or swaps to the other hand even when both hands are in frame!
      const survivingLocked = [];
      const lockPairs = [];
      for (let li = 0; li < this.lockedHands.length; li++) {
        const lh = this.lockedHands[li];
        const maxDist = lh.lostSince !== null ? REACQUIRE_DIST : LOCK_TRACK_DIST;
        for (const cand of ownerHandCandidates) {
          const candLabel = list[cand.idx]._handLabel || '';
          // Hard anatomical lock: never match a locked Left hand to a Right hand (or vice versa)
          if (lh.handLabel && candLabel && lh.handLabel !== candLabel) continue;
          const d = dist2(centers[cand.idx], lh.pos);
          if (d < maxDist) lockPairs.push({ li, ci: cand.idx, d });
        }
      }
      lockPairs.sort((a, b) => a.d - b.d);
      const matchedLock = new Map();
      for (const pair of lockPairs) {
        if (matchedLock.has(pair.li) || usedListIdx.has(pair.ci)) continue;
        matchedLock.set(pair.li, pair.ci);
        usedListIdx.add(pair.ci);
      }

      for (let li = 0; li < this.lockedHands.length; li++) {
        const lh = this.lockedHands[li];
        if (matchedLock.has(li)) {
          const ci = matchedLock.get(li);
          lh.pos = centers[ci];
          if (!lh.handLabel && list[ci]._handLabel) lh.handLabel = list[ci]._handLabel;
          lh.lostSince = null;
          survivingLocked.push(lh);
          confirmedIndices.push(ci);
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

      // 2) Lock Hand #1 when an owner hand steadily holds an OPEN 5-finger palm for 0.25s
      if (this.lockedHands.length === 0 && ownerHandCandidates.length > 0) {
        let openIdx = -1;
        for (const cand of ownerHandCandidates) {
          if (usedListIdx.has(cand.idx)) continue;
          if (classify(list[cand.idx], this.profile) === OPEN) {
            openIdx = cand.idx;
            break;
          }
        }
        if (openIdx !== -1) {
          const c = centers[openIdx];
          if (this._armingSince === null || (this._armingPos && dist2(c, this._armingPos) > 0.12)) {
            this._armingSince = t;
          }
          this._armingPos = c;
          armingIndex = openIdx;
          const held = t - this._armingSince;
          armingProgress = clamp01(held / OPEN_LOCK_HOLD_S);
          if (held >= OPEN_LOCK_HOLD_S) {
            this.lockedHands.push({
              pos: c,
              handLabel: list[openIdx]._handLabel || '',
              lostSince: null,
            });
            confirmedIndices.push(openIdx);
            usedListIdx.add(openIdx);
            this._armingSince = null;
            this._armingPos = null;
            armingIndex = -1;
            this._navCooldownUntil = t + 0.40;
            events.push({ type: 'handLocked', count: 1, source: 'open-palm' });
          }
        } else {
          this._armingSince = null;
          this._armingPos = null;
        }
      } else if (this.lockedHands.length === 0) {
        this._armingSince = null;
        this._armingPos = null;
      }

      // 3) Require 3-finger confirmation (index + middle + ring, excluding thumb & pinky) for Hand #2
      if (this.lockedHands.length === 1) {
        let cand2 = -1;
        for (const cand of ownerHandCandidates) {
          if (usedListIdx.has(cand.idx)) continue;
          const p2 = classify(list[cand.idx], this.profile);
          if (p2 === THREE) {
            cand2 = cand.idx;
            break;
          }
        }
        if (cand2 !== -1) {
          const c = centers[cand2];
          if (this._armingSince === null || (this._armingPos && dist2(c, this._armingPos) > MAX_TRACK_DIST)) {
            this._armingSince = t;
          }
          this._armingPos = c;
          armingIndex = cand2;
          const held = t - this._armingSince;
          armingProgress = clamp01(held / CONFIRM_HOLD_S);
          if (held >= CONFIRM_HOLD_S) {
            this.lockedHands.push({
              pos: c,
              handLabel: list[cand2]._handLabel || '',
              lostSince: null,
            });
            confirmedIndices.push(cand2);
            usedListIdx.add(cand2);
            this._armingSince = null;
            this._armingPos = null;
            armingIndex = -1;
            this._navCooldownUntil = t + 0.45;
            events.push({ type: 'handLocked', count: 2 });
          }
        } else {
          this._armingSince = null;
          this._armingPos = null;
        }
      } else if (this.lockedHands.length >= 2) {
        this._armingSince = null;
        this._armingPos = null;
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
        badge = faceVerified
          ? `Giữ xòe 5 ngón khóa tay chính... (${Math.round(armingProgress * 100)}%)`
          : `🤟 Giữ 3 ngón xác nhận tay #1... (${Math.round(armingProgress * 100)}%)`;
        return { events, laser, peace, pinky, zoom, badge, pose: 'arming', holdProgress: armingProgress, confirmedIndices, armingIndex };
      }
      if (faceVerified) {
        badge = 'Facial Authentication đã xác thực — Xòe 5 ngón tay hướng về camera để khóa tay chính';
      } else {
        badge = list.length > 0
          ? '🔒 Chưa xác nhận — Giơ 3 ngón 0.35s để điều khiển'
          : '🔒 Giơ 3 ngón (trỏ-giữa-áp út) 0.35s để xác nhận';
      }
      return { events, laser, peace, pinky, zoom, badge, pose: NONE, holdProgress: 0, confirmedIndices, armingIndex };
    }

    // 3) TWO CONFIRMED HANDS -> Both hands FIST (hold 0.45s) toggles Slide Sorter (4 slides/row)
    if (confirmedIndices.length === 2 && !boardOpen) {
      const lm0 = list[confirmedIndices[0]];
      const lm1 = list[confirmedIndices[1]];
      const bothFist = classify(lm0, this.profile) === FIST && classify(lm1, this.profile) === FIST;

      if (bothFist) {
        if (this._fistSince === null) {
          this._fistSince = t;
          this._fistFired = false;
        }
        const held = t - this._fistSince;
        holdProgress = clamp01(held / FIST_HOLD_S);
        badge = this._fistFired ? 'Đã bật/tắt Slide Sorter' : 'Giữ nắm 2 tay để mở/đóng Slide Sorter...';
        if (!this._fistFired && held >= FIST_HOLD_S) {
          this._fistFired = true;
          this._navCooldownUntil = t + 0.6;
          events.push({ type: 'toggleSorter', source: 'two-fists' });
        }
        this._fourSince = null;
        this._peaceInit = false;
        this._pinkyInit = false;
        return { events, laser, peace, pinky, eraser, zoom, badge, pose: FIST, holdProgress, confirmedIndices, armingIndex, distanceM: this.distanceM };
      } else {
        this._fistSince = null;
        this._fistFired = false;
      }
    } else {
      this._fistSince = null;
      this._fistFired = false;
    }

    // 4) PRIMARY CONFIRMED HAND gestures
    const primaryIdx = confirmedIndices[0];
    const lm = list[primaryIdx];

    // Estimate presenter distance (meters) via Pinhole Camera Model (face width preferred, handScale fallback)
    const rawDist = (ownerFace && ownerFace.w > 0.02)
      ? (0.125 / ownerFace.w)
      : (0.075 / Math.max(0.02, handScale(lm)));
    const clampedDist = Math.max(0.35, Math.min(3.0, rawDist));
    this.distanceM += (clampedDist - this.distanceM) * 0.14;

    // Distance-adaptive parameters (farFactor: 0.0 at <=0.5m close .. 1.0 at >=2.2m far)
    const farFactor = clamp01((this.distanceM - 0.5) / 1.7);
    const dynMinA = 0.28 + farFactor * 0.24;            // 0.28 (close) -> 0.52 (far)
    const dynMaxA = 0.76 + farFactor * 0.16;            // 0.76 (close) -> 0.92 (far)
    const dynGraceS = 0.18 + farFactor * 0.12;          // 0.18s (close) -> 0.30s (far)
    const reachSpan = 0.76 - farFactor * 0.26;          // 0.76 (close) -> 0.50 (far)
    const reachCenterX = ownerFace ? Math.max(0.25, Math.min(0.75, ownerFace.x + ownerFace.w * 0.5)) : 0.5;
    const mapX = (x) => clamp01((x - (reachCenterX - reachSpan * 0.5)) / reachSpan);
    const mapY = (y) => clamp01((y - (0.5 - reachSpan * 0.5)) / reachSpan);
    const activeProfile = this.distanceM >= 1.15 ? GESTURE_PROFILES.forgiving : this.profile;

    const rawPose = classify(lm, activeProfile);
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

    // Pinky finger only -> Continuous smooth drawing pen on Whiteboard
    // Sticky grace (0.22s) bridges brief motion-blur dropouts during fast writing so strokes never break!
    const isDistinctOtherPose =
      stablePose === OPEN || stablePose === FOUR || stablePose === FIST ||
      stablePose === PEACE || stablePose === POINT || stablePose === OK || stablePose === THUMB_SIDE;
    const pinkyActive =
      stablePose === PINKY || rawPose === PINKY ||
      (boardOpen && this._pinkyInit && !isDistinctOtherPose && (t - this._pinkyLastAt) <= dynGraceS);

    if (pinkyActive) {
      if (stablePose === PINKY || rawPose === PINKY) this._pinkyLastAt = t;
      const tx = mapX(lm[PINKY_TIP][0]);
      const ty = mapY(lm[PINKY_TIP][1]);
      if (!this._pinkyInit) {
        this._pinkyX = tx;
        this._pinkyY = ty;
        this._pinkyInit = true;
      } else {
        this._pinkyX = adaptiveSmooth(this._pinkyX, tx, dynMinA + 0.08, dynMaxA);
        this._pinkyY = adaptiveSmooth(this._pinkyY, ty, dynMinA + 0.08, dynMaxA);
      }
      pinky = { active: true, x: this._pinkyX, y: this._pinkyY };
      badge = boardOpen ? 'Đang vẽ bằng ngón út...' : 'Ngón út (mở bảng vẽ bằng 4 ngón để vẽ)';
      this._fistSince = null;
      this._peaceInit = false;
      this._laserInit = false;
      this._eraserInit = false;
      return { events, laser, peace, pinky, eraser, zoom, badge, pose: PINKY, holdProgress: 0, confirmedIndices, armingIndex, distanceM: this.distanceM };
    } else {
      this._pinkyInit = false;
    }

    // Point gesture -> Smooth Laser Pointer (works on both slides and Whiteboard!)
    const laserActive =
      stablePose === POINT || rawPose === POINT ||
      (this._laserInit && !isDistinctOtherPose && rawPose !== PINKY && (t - this._laserLastAt) <= dynGraceS);

    if (laserActive) {
      if (stablePose === POINT || rawPose === POINT) this._laserLastAt = t;
      const tx = mapX(lm[INDEX_TIP][0]);
      const ty = mapY(lm[INDEX_TIP][1]);
      if (!this._laserInit) {
        this._laserX = tx;
        this._laserY = ty;
        this._laserInit = true;
      } else {
        this._laserX = adaptiveSmooth(this._laserX, tx, dynMinA, dynMaxA);
        this._laserY = adaptiveSmooth(this._laserY, ty, dynMinA, dynMaxA);
      }
      laser = { active: true, x: this._laserX, y: this._laserY };
      badge = 'Con trỏ Laser đang bật';
      this._fistSince = null;
      this._peaceInit = false;
      this._eraserInit = false;
      return { events, laser, peace, pinky, eraser, zoom, badge, pose: POINT, holdProgress: 0, confirmedIndices, armingIndex, distanceM: this.distanceM };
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
      const eraserRaw = stablePose === OPEN || (openness(lm, activeProfile) >= 0.55 && rawPose !== FOUR && rawPose !== THREE);
      const eraserActive = eraserRaw || (this._eraserInit && !isDistinctOtherPose && rawPose !== PINKY && (t - this._eraserLastAt) <= dynGraceS);
      if (eraserActive) {
        if (eraserRaw) this._eraserLastAt = t;
        const cx = (lm[8][0] + lm[12][0] + lm[16][0] + lm[20][0]) * 0.25;
        const cy = (lm[8][1] + lm[12][1] + lm[16][1] + lm[20][1]) * 0.25;
        const tx = mapX(cx);
        const ty = mapY(cy);
        if (!this._eraserInit) {
          this._eraserX = tx;
          this._eraserY = ty;
          this._eraserInit = true;
        } else {
          this._eraserX = adaptiveSmooth(this._eraserX, tx, dynMinA + 0.08, dynMaxA);
          this._eraserY = adaptiveSmooth(this._eraserY, ty, dynMinA + 0.08, dynMaxA);
        }
        eraser = { active: true, x: this._eraserX, y: this._eraserY };
        badge = 'Xòe tay: Quét qua nét vẽ để xóa';
        return { events, laser, peace, pinky, eraser, zoom, badge, pose: 'eraser', holdProgress: 0, confirmedIndices, armingIndex, distanceM: this.distanceM };
      }
      this._eraserInit = false;
      badge = '📝 Bảng vẽ · 🤙 Ngón út vẽ · ☝️ Laser · ✋ Xòe xóa · 4 ngón đóng';
      return { events, laser, peace, pinky, eraser, zoom, badge, pose, holdProgress: 0, confirmedIndices, armingIndex };
    } else {
      this._eraserInit = false;
    }

    // NOTE: SnapDetector disabled for slide navigation because side-angled pointing/gesturing at 1m+
    // frequently creates brief thumb-middle 2D overlap that falsely fires slide changes.
    // Slide navigation strictly uses deliberate, stationary OK (next) and horizontal LIKE (prev).

    // OK gesture (thumb + index pinched into ring, 3 other fingers up, held STILL for 0.45s) -> Next slide
    if (stablePose === OK) {
      const curPos = centers[primaryIdx];
      if (this._okSince === null) {
        this._okSince = t;
        this._okStartPos = curPos;
        this._okFired = false;
      } else if (this._okStartPos && dist2(curPos, this._okStartPos) > NAV_MAX_MOVE) {
        // Hand is waving/gesturing -> reset hold timer so talking with hands never changes slides
        this._okSince = t;
        this._okStartPos = curPos;
      }
      const held = t - this._okSince;
      holdProgress = clamp01(held / NAV_HOLD_S);
      badge = this._okFired ? 'OK → Đã chuyển slide tiếp' : 'Giữ yên OK để chuyển slide tiếp...';
      if (!this._okFired && held >= NAV_HOLD_S && t >= this._navCooldownUntil) {
        this._okFired = true;
        this._navCooldownUntil = t + 0.95;
        events.push({ type: 'next', source: 'ok' });
      }
      this._likeSince = null;
      this._likeStartPos = null;
      this._likeFired = false;
      return { events, laser, peace, pinky, eraser, zoom, badge, pose: OK, holdProgress, confirmedIndices, armingIndex };
    } else {
      this._okSince = null;
      this._okStartPos = null;
      this._okFired = false;
    }

    // Horizontal LIKE gesture (thumb pointing sideways, 4 fingers curled, held STILL for 0.45s) -> Previous slide
    if (stablePose === THUMB_SIDE) {
      const curPos = centers[primaryIdx];
      if (this._likeSince === null) {
        this._likeSince = t;
        this._likeStartPos = curPos;
        this._likeFired = false;
      } else if (this._likeStartPos && dist2(curPos, this._likeStartPos) > NAV_MAX_MOVE) {
        this._likeSince = t;
        this._likeStartPos = curPos;
      }
      const held = t - this._likeSince;
      holdProgress = clamp01(held / NAV_HOLD_S);
      badge = this._likeFired ? 'LIKE ngang → Đã quay lại slide trước' : 'Giữ yên LIKE ngang để quay lại slide trước...';
      if (!this._likeFired && held >= NAV_HOLD_S && t >= this._navCooldownUntil) {
        this._likeFired = true;
        this._navCooldownUntil = t + 0.95;
        events.push({ type: 'prev', source: 'like-side' });
      }
      return { events, laser, peace, pinky, eraser, zoom, badge, pose: THUMB_SIDE, holdProgress, confirmedIndices, armingIndex };
    } else {
      this._likeSince = null;
      this._likeStartPos = null;
      this._likeFired = false;
    }

    badge = armingIndex !== -1
      ? `Đang xác nhận tay #2... (${Math.round(armingProgress * 100)}%)`
      : `Đã khóa ${confirmedIndices.length} bàn tay điều khiển`;

    return {
      events, laser, peace, pinky, eraser, zoom, badge, pose,
      holdProgress: armingIndex !== -1 ? armingProgress : holdProgress,
      confirmedIndices, armingIndex,
    };
  }
}
