// Futuristic thin-line HUD hand skeleton overlay for the webcam feed.
// Highlights confirmed hands with crisp thin neon lines, precision tip rings, and corner reticle brackets.

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // index
  [5, 9], [9, 10], [10, 11], [11, 12],  // middle
  [9, 13], [13, 14], [14, 15], [15, 16],// ring
  [13, 17], [17, 18], [18, 19], [19, 20],// pinky
  [0, 17],                              // palm base
];

const TIPS = new Set([4, 8, 12, 16, 20]);

export function drawHandSkeleton(canvas, hands, pose = 'none', confirmedIndices = [], armingIndex = -1, facesInfo = []) {
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  ctx.clearRect(0, 0, w, h);

  // Draw Face Recognition HUD bounding boxes for all detected faces
  const faceList = Array.isArray(facesInfo) ? facesInfo : (facesInfo ? [facesInfo] : []);
  let verifiedFaceRect = null;
  for (const faceInfo of faceList) {
    if (!faceInfo || !faceInfo.box) continue;
    const b = faceInfo.box;
    // Mirror X to match selfie-view <video> (scaleX(-1))
    const fx0 = Math.max(2, (1 - (b.x + b.w)) * w);
    const fy0 = Math.max(2, b.y * h);
    const fw = Math.min(w - fx0 - 2, b.w * w);
    const fh = Math.min(h - fy0 - 2, b.h * h);
    const fx1 = fx0 + fw;
    const fy1 = fy0 + fh;
    if (faceInfo.verified) verifiedFaceRect = { x0: fx0, y0: fy0, w: fw, h: fh, cx: fx0 + fw * 0.5, by: fy1 };
    const corner = Math.min(16 * dpr, fw * 0.24, fh * 0.24);
    const fColor = faceInfo.verified ? '#34d399' : '#f87171';

    ctx.save();
    ctx.strokeStyle = fColor;
    ctx.lineWidth = 1.35 * dpr;
    ctx.shadowColor = fColor;
    ctx.shadowBlur = 7 * dpr;
    ctx.beginPath();
    // 4 futuristic corner brackets
    ctx.moveTo(fx0, fy0 + corner); ctx.lineTo(fx0, fy0); ctx.lineTo(fx0 + corner, fy0);
    ctx.moveTo(fx1 - corner, fy0); ctx.lineTo(fx1, fy0); ctx.lineTo(fx1, fy0 + corner);
    ctx.moveTo(fx0, fy1 - corner); ctx.lineTo(fx0, fy1); ctx.lineTo(fx0 + corner, fy1);
    ctx.moveTo(fx1 - corner, fy1); ctx.lineTo(fx1, fy1); ctx.lineTo(fx1, fy1 - corner);
    ctx.stroke();

    // Subtle full thin border
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 0.8 * dpr;
    ctx.strokeRect(fx0, fy0, fw, fh);

    // Compact label above box
    ctx.globalAlpha = 0.92;
    const tagText = faceInfo.verified
      ? `${faceInfo.label || 'CHỦ TK'} · ${faceInfo.scorePct}%`
      : `Người lạ · ${faceInfo.scorePct}%`;
    ctx.font = `600 ${Math.round(9 * dpr)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const tw = ctx.measureText(tagText).width + 8 * dpr;
    const th = 14 * dpr;
    const ty = Math.max(2, fy0 - th - 3 * dpr);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
    ctx.fillRect(fx0, ty, tw, th);
    ctx.fillStyle = fColor;
    ctx.fillText(tagText, fx0 + 4 * dpr, ty + 10 * dpr);
    ctx.restore();
  }

  if (!hands || !hands.length) return;

  const confirmedSet = new Set(confirmedIndices);
  const activeAccent =
    pose === 'point' ? '#fb7185' :
    pose === 'pinky' ? '#f472b6' :
    pose === 'eraser' ? '#fb923c' :
    pose === 'four' ? '#38bdf8' :
    pose === 'fist' ? '#fbbf24' :
    pose === 'peace' ? '#c084fc' :
    pose === 'two-hands' ? '#22d3ee' :
    '#34d399';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const maxHands = Math.min(2, hands.length);

  // Draw futuristic spatial association link: Face -> Neck -> Shoulder -> Elbow (2-Bone IK) -> Hand Wrist
  if (verifiedFaceRect && confirmedSet.size > 0) {
    const f = verifiedFaceRect;
    const chinX = f.cx;
    const chinY = f.by;
    const neckX = f.cx;
    const neckY = Math.min(h - 4, f.by + f.h * 0.28);

    // Anthropometric arm segment lengths relative to face height (upper arm L1, forearm L2)
    const L1 = Math.max(24 * dpr, f.h * 1.45);
    const L2 = Math.max(22 * dpr, f.h * 1.35);

    ctx.save();
    for (let hIdx = 0; hIdx < maxHands; hIdx++) {
      if (!confirmedSet.has(hIdx)) continue;
      const wristX = hands[hIdx][0][0] * w;
      const wristY = hands[hIdx][0][1] * h;
      const side = wristX >= neckX ? 1 : -1;
      const shX = Math.max(4, Math.min(w - 4, neckX + side * f.w * 0.85));
      const shY = Math.min(h - 4, f.by + f.h * 0.48);

      // Solve Elbow position via 2-Bone Planar Inverse Kinematics (Law of Cosines)
      // Gravity & anatomy bias: elbow naturally hangs downward (+Y) and slightly outward (side)
      const dx = wristX - shX;
      const dy = wristY - shY;
      const dist = Math.hypot(dx, dy);
      let elbowX;
      let elbowY;

      if (dist < Math.abs(L1 - L2) + 2) {
        // Foreshortened arm pointing toward camera: drop elbow naturally below shoulder/wrist
        elbowX = (shX + wristX) * 0.5 + side * f.w * 0.28;
        elbowY = Math.max(shY, wristY) + f.h * 0.62;
      } else if (dist >= L1 + L2) {
        // Extended arm: subtle natural micro-bend at anatomical ratio L1 / (L1 + L2)
        const t = L1 / (L1 + L2);
        elbowX = shX + dx * t + side * f.w * 0.08;
        elbowY = shY + dy * t + f.h * 0.14;
      } else {
        const ux = dx / dist;
        const uy = dy / dist;
        const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
        const hBend = Math.min(Math.sqrt(Math.max(0, L1 * L1 - a * a)), f.h * 0.95);
        // Two perpendicular candidates to Shoulder -> Wrist
        const n1x = -uy, n1y = ux;
        const n2x = uy, n2y = -ux;
        // Pick the anatomically natural downward (+Y) and outward (side) elbow bend
        const score1 = n1y * 1.35 + n1x * side * 0.55;
        const score2 = n2y * 1.35 + n2x * side * 0.55;
        const nx = score1 >= score2 ? n1x : n2x;
        const ny = score1 >= score2 ? n1y : n2y;
        elbowX = shX + ux * a + nx * hBend;
        elbowY = shY + uy * a + ny * hBend;
      }
      elbowX = Math.max(4, Math.min(w - 4, elbowX));
      elbowY = Math.max(4, Math.min(h - 4, elbowY));

      // Dashed neon tech line: Face -> Neck -> Shoulder -> Elbow -> Wrist
      ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
      ctx.lineWidth = 1.15 * dpr;
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 6 * dpr;
      ctx.beginPath();
      ctx.moveTo(chinX, chinY);
      ctx.lineTo(neckX, neckY);
      ctx.lineTo(shX, shY);
      ctx.lineTo(elbowX, elbowY);
      ctx.lineTo(wristX, wristY);
      ctx.stroke();

      // Micro tech nodes at Neck, Shoulder & Elbow
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;
      for (const [nx, ny, radius] of [
        [neckX, neckY, 2.4 * dpr],
        [shX, shY, 2.5 * dpr],
        [elbowX, elbowY, 2.8 * dpr],
      ]) {
        ctx.beginPath();
        ctx.arc(nx, ny, radius, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 1.0 * dpr;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  for (let hIdx = 0; hIdx < maxHands; hIdx++) {
    const lm = hands[hIdx];
    const isConfirmed = confirmedSet.has(hIdx);
    const isArming = hIdx === armingIndex;
    const accent = isConfirmed ? activeAccent : isArming ? '#38bdf8' : 'rgba(148, 163, 184, 0.30)';
    const highlighted = isConfirmed || isArming;

    // 1) Ultra-thin glowing skeleton lines
    ctx.strokeStyle = accent;
    ctx.lineWidth = (highlighted ? 1.15 : 0.8) * dpr;
    ctx.shadowColor = highlighted ? accent : 'transparent';
    ctx.shadowBlur = highlighted ? 6 * dpr : 0;
    ctx.beginPath();
    for (const [a, b] of CONNECTIONS) {
      const pa = lm[a], pb = lm[b];
      ctx.moveTo(pa[0] * w, pa[1] * h);
      ctx.lineTo(pb[0] * w, pb[1] * h);
    }
    ctx.stroke();

    // 2) Precision micro-joints & fingertip target rings
    ctx.shadowBlur = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < lm.length; i++) {
      const x = lm[i][0] * w;
      const y = lm[i][1] * h;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;

      const isTip = TIPS.has(i);
      if (isTip && highlighted) {
        // Outer thin tech ring
        ctx.beginPath();
        ctx.arc(x, y, 3.2 * dpr, 0, Math.PI * 2);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.0 * dpr;
        ctx.stroke();
        // Bright pinpoint core
        ctx.beginPath();
        ctx.arc(x, y, 1.3 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, (highlighted ? 1.7 : 1.2) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
      }
    }

    // 3) Subtle futuristic HUD corner brackets around confirmed / arming hand
    if (highlighted) {
      const pad = 10 * dpr;
      const bx0 = Math.max(2, minX - pad);
      const by0 = Math.max(2, minY - pad);
      const bx1 = Math.min(w - 2, maxX + pad);
      const by1 = Math.min(h - 2, maxY + pad);
      const corner = Math.min(12 * dpr, (bx1 - bx0) * 0.25, (by1 - by0) * 0.25);

      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.1 * dpr;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(bx0, by0 + corner); ctx.lineTo(bx0, by0); ctx.lineTo(bx0 + corner, by0);
      // Top-right
      ctx.moveTo(bx1 - corner, by0); ctx.lineTo(bx1, by0); ctx.lineTo(bx1, by0 + corner);
      // Bottom-left
      ctx.moveTo(bx0, by1 - corner); ctx.lineTo(bx0, by1); ctx.lineTo(bx0 + corner, by1);
      // Bottom-right
      ctx.moveTo(bx1 - corner, by1); ctx.lineTo(bx1, by1); ctx.lineTo(bx1, by1 - corner);
      ctx.stroke();

      // Tiny HUD tag
      const tag = isConfirmed ? `H${confirmedIndices.indexOf(hIdx) + 1}·LOCK` : 'SCAN...';
      ctx.font = `600 ${Math.round(8.5 * dpr)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.85;
      ctx.fillText(tag, bx0 + 2 * dpr, Math.max(10 * dpr, by0 - 4 * dpr));
      ctx.globalAlpha = 1;
    }

    // 4) Peace aim reticle between index tip (8) and middle tip (12)
    if (isConfirmed && pose === 'peace') {
      const mx = ((lm[8][0] + lm[12][0]) * 0.5) * w;
      const my = ((lm[8][1] + lm[12][1]) * 0.5) * h;
      ctx.beginPath();
      ctx.arc(mx, my, 7 * dpr, 0, Math.PI * 2);
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 1.4 * dpr;
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 8 * dpr;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // 5) Pinky precision pen ring on pinky tip (20)
    if (isConfirmed && pose === 'pinky') {
      const px = lm[20][0] * w;
      const py = lm[20][1] * h;
      ctx.beginPath();
      ctx.arc(px, py, 6 * dpr, 0, Math.PI * 2);
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 1.4 * dpr;
      ctx.shadowColor = '#ec4899';
      ctx.shadowBlur = 8 * dpr;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // 6) Eraser tech ring at the midpoint of the 4 fingertips (index 8, middle 12, ring 16, pinky 20)
    if (isConfirmed && pose === 'eraser') {
      const cx = ((lm[8][0] + lm[12][0] + lm[16][0] + lm[20][0]) * 0.25) * w;
      const cy = ((lm[8][1] + lm[12][1] + lm[16][1] + lm[20][1]) * 0.25) * h;
      ctx.save();
      ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.beginPath();
      ctx.arc(cx, cy, 14 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(249, 115, 22, 0.14)';
      ctx.fill();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 1.4 * dpr;
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 8 * dpr;
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}
