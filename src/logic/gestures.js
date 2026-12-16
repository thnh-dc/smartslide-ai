// Hand pose (OPEN / FIST / PEACE / OTHER), continuous openness, and snap detection from MediaPipe's
// 21 normalized landmarks. Port of wondersnap/gestures.py (same thresholds) + openness and peace sign.
export const WRIST = 0, THUMB_TIP = 4, MIDDLE_MCP = 9, MIDDLE_TIP = 12;
export const TIPS = [8, 12, 16, 20], PIPS = [6, 10, 14, 18], MCPS = [5, 9, 13, 17];
export const OPEN = 'open', FOUR = 'four', FIST = 'fist', THREE = 'three', THREE_PINKY = 'three_pinky', PEACE = 'peace', POINT = 'point', PINKY = 'pinky', OK = 'ok', THUMB_SIDE = 'thumb_side', OTHER = 'other', NONE = 'none';

export const STANDARD = Object.freeze({
  extendedFingerRatio: 1.15,
  curledFingerRatio: 1.25,
  openThumbRatio: 1.1,
  opennessFingerClosed: 1.05,
  opennessFingerOpen: 1.75,
  opennessThumbClosed: 0.9,
  opennessThumbOpen: 1.55,
});

// A single 0.03 normalized-ratio tolerance admits mildly bent synthetic poses while keeping a broad
// OTHER band between fist and open. Marginal tests sit halfway between the old and new boundaries,
// and openness endpoints move inward by the same bounded amount instead of adding separate tuning.
// Snap and pinch deliberately continue to use STANDARD internally.
export const FORGIVING = Object.freeze({
  extendedFingerRatio: 1.12,
  curledFingerRatio: 1.28,
  openThumbRatio: 1.07,
  opennessFingerClosed: 1.08,
  opennessFingerOpen: 1.72,
  opennessThumbClosed: 0.93,
  opennessThumbOpen: 1.52,
});

export const GESTURE_PROFILES = Object.freeze({ standard: STANDARD, forgiving: FORGIVING });

const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const handScale = (lm) => Math.max(d(lm[WRIST], lm[MIDDLE_MCP]), 1e-6);

/** Instant pose. Finger extended = tip clearly farther from wrist than its PIP joint (rotation-invariant). */
export function classify(lm, profile = STANDARD) {
  if (!lm) return NONE;
  const ext = TIPS.map((t, i) => d(lm[t], lm[WRIST]) > d(lm[PIPS[i]], lm[WRIST]) * profile.extendedFingerRatio);
  const curled = TIPS.map((t, i) => d(lm[t], lm[WRIST]) < d(lm[MCPS[i]], lm[WRIST]) * profile.curledFingerRatio);
  const scale = handScale(lm);
  const thumbToPinky = d(lm[THUMB_TIP], lm[17]) / scale;
  const thumbMcpToPinky = d(lm[2], lm[17]) / scale;
  const thumbToRing = d(lm[THUMB_TIP], lm[13]) / scale;
  const thumbOut = thumbToPinky > Math.min(profile.openThumbRatio, 0.90);
  // FOUR requires thumb clearly folded INWARD across the palm (closer to pinky base than thumb MCP)
  const thumbTucked = thumbToPinky < 0.68 && thumbToRing < 0.55 && thumbToPinky < thumbMcpToPinky * 0.92;
  // OK gesture: thumb tip (4) & index tip (8) clearly pinched into a ring, middle tip well separated from thumb,
  // and 3 other fingers (middle, ring, pinky) clearly extended (prevents side-angled pointing from triggering OK)
  const thumbIndexPinch = d(lm[THUMB_TIP], lm[8]) / scale < 0.34;
  const thumbMiddleApart = d(lm[THUMB_TIP], lm[12]) / scale > 0.55;
  const indexCurvedForOk = d(lm[8], lm[WRIST]) < d(lm[6], lm[WRIST]) * 1.42;
  if (thumbIndexPinch && thumbMiddleApart && indexCurvedForOk && ext[1] && ext[2] && ext[3]) return OK;

  // Horizontal LIKE (thumb pointing clearly sideways, all 4 fingers tightly curled)
  const thumbToIndexBase = d(lm[THUMB_TIP], lm[5]) / scale;
  const thumbDx = Math.abs(lm[THUMB_TIP][0] - lm[2][0]);
  const thumbDy = Math.abs(lm[THUMB_TIP][1] - lm[2][1]);
  if (curled.every(Boolean) && thumbToPinky > 0.96 && thumbToIndexBase > 0.56 && thumbDx > thumbDy * 1.25) {
    return THUMB_SIDE;
  }

  if (ext.every(Boolean) && thumbOut) return OPEN;
  if (ext.every(Boolean) && thumbTucked) return FOUR;                     // 4 fingers up, thumb clearly tucked into palm
  if (curled.every(Boolean)) return FIST;
  if (ext[0] && ext[1] && ext[2] && curled[3]) return THREE;              // 3 fingers: index + middle + ring up, pinky curled
  if (ext[0] && ext[1] && curled[2] && ext[3]) return THREE_PINKY;        // 3 fingers: index + middle + pinky up (thumb & ring excluded)
  if (ext[0] && ext[1] && curled[2] && curled[3]) return PEACE;           // ✌ index + middle up
  if (ext[0] && curled[1] && curled[2] && curled[3]) return POINT;        // ☝ index finger only
  if (curled[0] && curled[1] && curled[2] && ext[3]) return PINKY;        // pinky finger only
  return OTHER;
}

/** Pinch: thumb tip touching the index tip (not a fist, where they are also close). */
export function pinched(lm) {
  if (!lm) return false;
  // Pinch safety is invariant across static-gesture sensitivity presets.
  return d(lm[THUMB_TIP], lm[8]) / handScale(lm) < 0.32 && classify(lm) !== FIST;
}

export const middleExtended = (lm) => d(lm[MIDDLE_TIP], lm[WRIST]) > d(lm[10], lm[WRIST]) * 1.15;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
/** How open the hand is, 0 = tight fist .. 1 = fully open (fingers 80 %, thumb 20 %). */
export function openness(lm, profile = STANDARD) {
  if (!lm) return 0;
  let f = 0;
  for (let i = 0; i < 4; i++) {
    const ratio = d(lm[TIPS[i]], lm[WRIST]) / Math.max(d(lm[MCPS[i]], lm[WRIST]), 1e-6);
    f += clamp01((ratio - profile.opennessFingerClosed) / (profile.opennessFingerOpen - profile.opennessFingerClosed));
  }
  const thumbRatio = d(lm[THUMB_TIP], lm[17]) / handScale(lm);
  const thumb = clamp01((thumbRatio - profile.opennessThumbClosed) / (profile.opennessThumbOpen - profile.opennessThumbClosed));
  return 0.8 * (f / 4) + 0.2 * thumb;
}

/** A pose must be seen for `hold` consecutive frames (per-pose override) before it becomes the stable pose. */
export class PoseDebouncer {
  constructor(hold = 4, holdFor = { [PEACE]: 6 }) {
    this.hold = hold; this.holdFor = holdFor;
    this.stable = NONE; this.cand = NONE; this.n = 0;
  }
  update(pose) {
    if (pose === this.cand) this.n += 1;
    else { this.cand = pose; this.n = 1; }
    let changed = false;
    if (this.n >= (this.holdFor[pose] ?? this.hold) && pose !== this.stable) { this.stable = pose; changed = true; }
    return [this.stable, changed];
  }
}

/** Thumb+middle tips pressed, then released fast. A tracking dropout (motion blur) between press and
 *  release grants extra time. Rejects: slow opening, held pinch, a fist opening. */
export class SnapDetector {
  constructor({ close = 0.35, open = 0.75, maxReleaseS = 0.1, cooldownS = 0.8, dropoutS = 0.15 } = {}) {
    Object.assign(this, { close, open, maxReleaseS, cooldownS, dropoutS });
    this.pressedAt = null; this.hadDropout = false; this.lastFire = -1e9;
  }
  update(lm, t) {
    if (!lm) {
      if (this.pressedAt !== null) {
        if (t - this.pressedAt > this.maxReleaseS + this.dropoutS) this.pressedAt = null;
        else this.hadDropout = true;
      }
      return false;
    }
    const r = d(lm[THUMB_TIP], lm[MIDDLE_TIP]) / handScale(lm);
    if (r < this.close) {
      // a closed fist also brings thumb and middle tip together: that is not a snap "press"
      // This intentionally uses classify()'s STANDARD default regardless of controller sensitivity.
      if (classify(lm) === FIST) this.pressedAt = null;
      else { this.pressedAt = t; this.hadDropout = false; }
      return false;
    }
    if (this.pressedAt === null) return false;
    if (t - this.pressedAt > this.maxReleaseS + (this.hadDropout ? this.dropoutS : 0)) { this.pressedAt = null; return false; }
    if (r > this.open) {
      this.pressedAt = null;
      if (middleExtended(lm)) return false;            // real snap: the middle finger slams DOWN into the palm
      if (t - this.lastFire >= this.cooldownS) { this.lastFire = t; return true; }
    }
    return false;
  }
}
