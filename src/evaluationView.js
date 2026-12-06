// Shared Presentation Evaluation Visual Chart Renderer (used in BOTH Studio and Profile pages).
// Renders: Circular Score Gauge, 4-Axis Radar Chart, Criteria Score Bars, Slide Duration Bar Chart,
// Key Metrics Grid, and Actionable Feedback.

import { formatDurationShort } from './sessionAnalytics.js';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function scoreColor(score) {
  if (score >= 85) return '#10b981';
  if (score >= 70) return '#38bdf8';
  if (score >= 55) return '#f59e0b';
  return '#f87171';
}

function buildGaugeSvg(score, grade) {
  const s = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const r = 52;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - s / 100);
  const col = scoreColor(s);
  return `
    <svg class="eval-gauge-svg" viewBox="0 0 132 132" width="132" height="132" aria-label="Điểm tổng ${s}/100">
      <circle cx="66" cy="66" r="${r}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="11"/>
      <circle cx="66" cy="66" r="${r}" fill="none" stroke="${col}" stroke-width="11"
        stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
        transform="rotate(-90 66 66)"/>
      <text x="66" y="63" text-anchor="middle" fill="#f8fafc" font-size="30" font-weight="800">${s}</text>
      <text x="66" y="81" text-anchor="middle" fill="#94a3b8" font-size="11" font-weight="600">/ 100 điểm</text>
      <text x="66" y="99" text-anchor="middle" fill="${col}" font-size="11.5" font-weight="700">${esc(grade || '')}</text>
    </svg>
  `;
}

function buildRadarSvg(criteria) {
  const cx = 145;
  const cy = 120;
  const R = 78;
  const vals = [
    { key: 'pacing', label: 'Thời gian', val: Number(criteria?.pacing) || 0, angle: -Math.PI / 2 },
    { key: 'audience', label: 'Khán giả', val: Number(criteria?.audience) || 0, angle: 0 },
    { key: 'engagement', label: 'Trực quan', val: Number(criteria?.engagement) || 0, angle: Math.PI / 2 },
    { key: 'content', label: 'Nội dung', val: Number(criteria?.content) || 0, angle: Math.PI },
  ];

  const rings = [0.25, 0.5, 0.75, 1].map((ratio) => {
    const pts = vals.map((v) => `${(cx + Math.cos(v.angle) * R * ratio).toFixed(1)},${(cy + Math.sin(v.angle) * R * ratio).toFixed(1)}`).join(' ');
    return `<polygon points="${pts}" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`;
  }).join('');

  const axes = vals.map((v) => {
    const x2 = cx + Math.cos(v.angle) * R;
    const y2 = cy + Math.sin(v.angle) * R;
    return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(148,163,184,0.22)" stroke-width="1"/>`;
  }).join('');

  const polyPts = vals.map((v) => {
    const ratio = Math.max(0.08, Math.min(1, v.val / 100));
    return `${(cx + Math.cos(v.angle) * R * ratio).toFixed(1)},${(cy + Math.sin(v.angle) * R * ratio).toFixed(1)}`;
  }).join(' ');

  const dots = vals.map((v) => {
    const ratio = Math.max(0.08, Math.min(1, v.val / 100));
    const px = cx + Math.cos(v.angle) * R * ratio;
    const py = cy + Math.sin(v.angle) * R * ratio;
    return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="#38bdf8" stroke="#0f172a" stroke-width="1.5"/>`;
  }).join('');

  const labels = [
    { x: cx, y: cy - R - 14, anchor: 'middle', txt: `Thời gian (${vals[0].val})` },
    { x: cx + R + 10, y: cy + 4, anchor: 'start', txt: `Khán giả (${vals[1].val})` },
    { x: cx, y: cy + R + 20, anchor: 'middle', txt: `Trực quan (${vals[2].val})` },
    { x: cx - R - 10, y: cy + 4, anchor: 'end', txt: `Nội dung (${vals[3].val})` },
  ].map((l) => `<text x="${l.x}" y="${l.y}" text-anchor="${l.anchor}" fill="#cbd5e1" font-size="11" font-weight="600">${esc(l.txt)}</text>`).join('');

  return `
    <svg class="eval-radar-svg" viewBox="0 0 290 242" width="100%" height="220">
      ${rings}
      ${axes}
      <polygon points="${polyPts}" fill="rgba(56,189,248,0.24)" stroke="#38bdf8" stroke-width="2"/>
      ${dots}
      ${labels}
    </svg>
  `;
}

function buildSlideBarChartSvg(slideDurations, totalSec) {
  const list = Array.isArray(slideDurations) && slideDurations.length ? slideDurations : [];
  if (!list.length) {
    return '<div class="eval-empty-chart">Chưa có dữ liệu thời gian từng slide.</div>';
  }
  const maxSec = Math.max(10, ...list.map((s) => Number(s.sec) || 0));
  const barW = Math.max(22, Math.min(44, Math.floor(540 / Math.max(1, list.length)) - 8));
  const gap = 8;
  const chartW = Math.max(460, list.length * (barW + gap) + 32);
  const chartH = 152;
  const plotH = 104;

  const bars = list.map((s, i) => {
    const sec = Math.max(0, Number(s.sec) || 0);
    const h = sec > 0 ? Math.max(6, Math.round((sec / maxSec) * plotH)) : 3;
    const x = 18 + i * (barW + gap);
    const y = 20 + (plotH - h);
    const share = totalSec > 0 ? sec / totalSec : 0;
    const fill =
      sec === 0 ? 'rgba(148,163,184,0.2)' :
      (list.length >= 4 && share > 0.4) ? '#f59e0b' :
      sec < 4 ? '#f87171' :
      '#38bdf8';

    return `
      <g>
        <title>Slide ${i + 1}: ${esc(s.title)} — ${formatDurationShort(sec)}</title>
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="${fill}"/>
        <text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" fill="#cbd5e1" font-size="9.5" font-weight="600">${sec > 0 ? `${sec}s` : '—'}</text>
        <text x="${x + barW / 2}" y="${chartH - 10}" text-anchor="middle" fill="#94a3b8" font-size="10" font-weight="600">S${i + 1}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="eval-bar-scroll">
      <svg viewBox="0 0 ${chartW} ${chartH}" width="${chartW}" height="${chartH}">
        <line x1="12" y1="${20 + plotH}" x2="${chartW - 12}" y2="${20 + plotH}" stroke="rgba(148,163,184,0.25)" stroke-width="1"/>
        ${bars}
      </svg>
    </div>
  `;
}

export function renderEvaluationHtml(report) {
  if (!report) return '<div class="eval-empty-chart">Chưa có dữ liệu đánh giá.</div>';
  const c = report.criteria || {};
  const m = report.metrics || {};
  const details = Array.isArray(report.criteriaDetails) && report.criteriaDetails.length
    ? report.criteriaDetails
    : [
      { key: 'pacing', label: 'Quản lý thời gian & Nhịp độ (30%)', score: c.pacing || 0, summary: '' },
      { key: 'audience', label: 'Tương tác về phía khán giả (25%)', score: c.audience || 0, summary: '' },
      { key: 'engagement', label: 'Mức độ trực quan & Ngôn ngữ cơ thể (25%)', score: c.engagement || 0, summary: '' },
      { key: 'content', label: 'Chất lượng nội dung Slide (20%)', score: c.content || 0, summary: '' },
    ];

  const criteriaBarsHtml = details.map((item) => {
    const col = scoreColor(item.score);
    return `
      <div class="eval-crit-row">
        <div class="eval-crit-head">
          <span>${esc(item.label)}</span>
          <strong style="color:${col}">${item.score}/100</strong>
        </div>
        <div class="eval-crit-track">
          <div class="eval-crit-fill" style="width:${item.score}%;background:${col}"></div>
        </div>
        ${item.summary ? `<div class="eval-crit-sub">${esc(item.summary)}</div>` : ''}
      </div>
    `;
  }).join('');

  const audienceVal = m.camUsed ? `${m.facingRate ?? 0}%` : 'Chưa bật Cam';
  const toolsTotal = (m.laserActivations || 0) + (m.zoomUses || 0) + (m.boardOpens || 0);
  const contentVal = report.deckType === 'pdf'
    ? 'PDF 100% bố cục'
    : `${m.avgWords ?? 0} từ/slide`;

  const strengthsHtml = (report.strengths || []).map((s) => `<li>${esc(s)}</li>`).join('') || '<li>Đã hoàn thành buổi thuyết trình.</li>';
  const improveHtml = (report.improvements || []).map((s) => `<li>${esc(s)}</li>`).join('') || '<li>Không có điểm cần khắc phục nổi bật.</li>';

  return `
    <div class="eval-report-root">
      <div class="eval-top-grid">
        <div class="eval-score-card">
          ${buildGaugeSvg(report.overallScore, report.grade)}
          <div class="eval-score-meta">
            <div class="eval-deck-name">${esc(report.deckName || 'Bài thuyết trình')}</div>
            <div class="eval-deck-sub">
              ${report.savedAt ? `Lưu lúc: ${esc(new Date(report.savedAt).toLocaleString('vi-VN', { hour12: false }))} · ` : ''}
              ${report.visitedSlides || 0}/${report.totalSlides || 0} slide · Thời lượng ${formatDurationShort(report.durationSec)}
            </div>
            <div class="eval-kpi-row">
              <div class="eval-kpi">
                <span class="eval-kpi-label">Thời lượng</span>
                <strong>${formatDurationShort(report.durationSec)}</strong>
              </div>
              <div class="eval-kpi">
                <span class="eval-kpi-label">Hướng khán giả</span>
                <strong>${esc(audienceVal)}</strong>
              </div>
              <div class="eval-kpi">
                <span class="eval-kpi-label">Công cụ trực quan</span>
                <strong>${toolsTotal} lần</strong>
              </div>
              <div class="eval-kpi">
                <span class="eval-kpi-label">Nội dung Slide</span>
                <strong>${esc(contentVal)}</strong>
              </div>
            </div>
          </div>
        </div>

        <div class="eval-radar-card">
          <div class="eval-card-title">Biểu đồ Radar 4 tiêu chí</div>
          ${buildRadarSvg(c)}
        </div>
      </div>

      <div class="eval-section-card">
        <div class="eval-card-title">Phân tích chi tiết theo từng tiêu chí</div>
        <div class="eval-crit-list">${criteriaBarsHtml}</div>
      </div>

      <div class="eval-section-card">
        <div class="eval-card-title">Biểu đồ thời gian dừng trên từng Slide (giây)</div>
        ${buildSlideBarChartSvg(report.slideDurations, report.durationSec)}
        <div class="eval-legend-row">
          <span><i style="background:#38bdf8"></i> Nhịp độ tốt</span>
          <span><i style="background:#f59e0b"></i> Dừng khá lâu (&gt;40% tổng thời gian)</span>
          <span><i style="background:#f87171"></i> Lướt nhanh (&lt;4s)</span>
        </div>
      </div>

      <div class="eval-feedback-grid">
        <div class="eval-fb-card good">
          <div class="eval-fb-title">Điểm làm tốt</div>
          <ul>${strengthsHtml}</ul>
        </div>
        <div class="eval-fb-card warn">
          <div class="eval-fb-title">Gợi ý cải thiện</div>
          <ul>${improveHtml}</ul>
        </div>
      </div>
    </div>
  `;
}
