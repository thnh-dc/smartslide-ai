// Real-time Presentation Session Analytics & 4-Criteria Evaluation Engine.
// Tracks:
//   1. Time Management & Pacing (30%)
//   2. Audience Interaction / Facing Camera Presence (25%)
//   3. Visual Engagement & Body Language (25%)
//   4. Slide Content Quality (20%)

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

function stripHtmlText(html) {
  if (!html) return '';
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(text) {
  if (!text) return 0;
  return text.split(/\s+/).filter((w) => w.length > 0).length;
}

export class PresentationAnalytics {
  constructor() {
    this.reset();
  }

  reset() {
    this.active = false;
    this.startedAt = 0;
    this.endedAt = 0;
    this.deckName = '';
    this.deckType = 'pptx';
    this.totalSlides = 0;
    this.deckSnapshot = null;

    // Slide timing
    this.currentSlideIdx = 0;
    this.currentSlideEnteredAt = 0;
    this.slideTimesMs = new Map(); // idx -> ms
    this.slideTransitions = 0;
    this.backtracks = 0;

    // Vision & Audience sampling (~4 samples/sec)
    this.lastSampleAt = 0;
    this.totalSamples = 0;
    this.camActiveSamples = 0;
    this.faceVisibleSamples = 0;
    this.faceVerifiedSamples = 0;
    this.handVisibleSamples = 0;
    this.distanceSamples = [];
    this.faceXSamples = [];

    // Visual tool engagement
    this.laserActiveSamples = 0;
    this.laserActivations = 0;
    this._wasLaser = false;
    this.boardOpens = 0;
    this.boardDrawStrokes = 0;
    this.zoomUses = 0;
    this.sorterOpens = 0;
    this.gestureNavCount = 0;

    this.lastReport = null;
  }

  start(deck, initialSlideIndex = 0) {
    this.reset();
    if (!deck || !deck.slides?.length) return false;
    const now = Date.now();
    this.active = true;
    this.startedAt = now;
    this.deckName = deck.name || 'Bài thuyết trình';
    this.deckType = String(deck.name || '').toLowerCase().endsWith('.pdf') ? 'pdf' : 'pptx';
    this.totalSlides = deck.slides.length;
    this.deckSnapshot = deck;
    this.currentSlideIdx = Math.max(0, Math.min(deck.slides.length - 1, initialSlideIndex));
    this.currentSlideEnteredAt = now;
    this.slideTimesMs.set(this.currentSlideIdx, 0);
    return true;
  }

  onSlideChange(newIndex) {
    if (!this.active) return;
    const now = Date.now();
    const elapsed = Math.max(0, now - this.currentSlideEnteredAt);
    this.slideTimesMs.set(this.currentSlideIdx, (this.slideTimesMs.get(this.currentSlideIdx) || 0) + elapsed);
    if (newIndex < this.currentSlideIdx) this.backtracks++;
    if (newIndex !== this.currentSlideIdx) this.slideTransitions++;
    this.currentSlideIdx = newIndex;
    this.currentSlideEnteredAt = now;
    if (!this.slideTimesMs.has(newIndex)) this.slideTimesMs.set(newIndex, 0);
  }

  recordToolEvent(type) {
    if (!this.active) return;
    if (type === 'boardOpen') this.boardOpens++;
    else if (type === 'boardStroke') this.boardDrawStrokes++;
    else if (type === 'zoom') this.zoomUses++;
    else if (type === 'sorter') this.sorterOpens++;
    else if (type === 'gestureNav') this.gestureNavCount++;
  }

  recordFrame({ camActive = false, faceDetected = false, faceVerified = false, faceCenterX = null, handDetected = false, laserActive = false, distanceM = null } = {}) {
    if (!this.active) return;
    const now = performance.now();
    if (now - this.lastSampleAt < 250) return; // sample at ~4 Hz
    this.lastSampleAt = now;

    this.totalSamples++;
    if (camActive) {
      this.camActiveSamples++;
      if (faceDetected) {
        this.faceVisibleSamples++;
        if (typeof faceCenterX === 'number' && Number.isFinite(faceCenterX)) {
          this.faceXSamples.push(faceCenterX);
        }
      }
      if (faceVerified) this.faceVerifiedSamples++;
      if (handDetected) this.handVisibleSamples++;
      if (typeof distanceM === 'number' && Number.isFinite(distanceM) && distanceM >= 0.3 && distanceM <= 3.5) {
        this.distanceSamples.push(distanceM);
      }
    }

    if (laserActive) {
      this.laserActiveSamples++;
      if (!this._wasLaser) this.laserActivations++;
    }
    this._wasLaser = Boolean(laserActive);
  }

  stop() {
    if (!this.active) return this.lastReport;
    const now = Date.now();
    const elapsed = Math.max(0, now - this.currentSlideEnteredAt);
    this.slideTimesMs.set(this.currentSlideIdx, (this.slideTimesMs.get(this.currentSlideIdx) || 0) + elapsed);
    this.endedAt = now;
    this.active = false;
    this.lastReport = this._buildReport();
    return this.lastReport;
  }

  _analyzeContent() {
    const slides = this.deckSnapshot?.slides || [];
    const total = slides.length || 1;
    const isPdf = this.deckType === 'pdf';

    let totalWords = 0;
    let denseSlides = 0;
    let sparseSlides = 0;
    let visualSlides = 0;
    let notesCount = 0;
    let titledCount = 0;

    for (const s of slides) {
      const html = s.html || '';
      if (s.notes && String(s.notes).trim().length > 0) notesCount++;
      if (s.title && !/^Trang\s+\d+$/i.test(String(s.title).trim()) && !/^Slide\s+\d+$/i.test(String(s.title).trim())) {
        titledCount++;
      }

      if (isPdf) {
        visualSlides++; // PDF preserves full visual layout
      } else {
        const text = stripHtmlText(html);
        const wc = countWords(text);
        totalWords += wc;
        if (wc > 110) denseSlides++;
        if (wc < 8 && !/<img|<table|<svg/i.test(html)) sparseSlides++;
        if (/<img|<table|linear-gradient|clip-path/i.test(html)) visualSlides++;
      }
    }

    const avgWords = isPdf ? null : Math.round(totalWords / total);
    const visualRatio = Math.round((visualSlides / total) * 100);
    const notesRatio = Math.round((notesCount / total) * 100);
    const titledRatio = Math.round((titledCount / total) * 100);

    let score = 78;
    const notes = [];

    if (isPdf) {
      score = 82;
      if (titledRatio >= 60) score += 8;
      if (total >= 3 && total <= 45) score += 6;
      else if (total > 60) {
        score -= 8;
        notes.push('Bài thuyết trình PDF có số trang lớn (> 60 trang), nên cân nhắc cô đọng trọng tâm.');
      }
      notes.push('Định dạng PDF giúp bảo toàn 100% font chữ, công thức và bố cục trực quan.');
    } else {
      if (avgWords >= 18 && avgWords <= 75) {
        score += 12;
        notes.push(`Mật độ chữ trung bình lý tưởng (${avgWords} từ/slide), dễ theo dõi.`);
      } else if (avgWords > 110) {
        score -= 18;
        notes.push(`Mật độ chữ khá dày (${avgWords} từ/slide) — nên rút gọn thành gạch đầu dòng ngắn.`);
      } else if (avgWords > 75) {
        score -= 6;
        notes.push(`Mật độ chữ hơi cao (${avgWords} từ/slide), có thể tinh giản thêm.`);
      } else {
        score += 4;
      }

      if (denseSlides > 0) {
        score -= Math.min(16, denseSlides * 5);
        notes.push(`Có ${denseSlides} slide chứa quá nhiều chữ (> 110 từ), dễ làm khán giả mất tập trung.`);
      }
      if (visualRatio >= 40) {
        score += 8;
        notes.push(`${visualRatio}% số slide có hình ảnh/đồ họa minh họa trực quan.`);
      } else {
        score -= 6;
        notes.push('Tỷ lệ slide có hình ảnh/bảng biểu còn thấp, nên bổ sung biểu đồ hoặc ảnh minh họa.');
      }
      if (notesRatio >= 20) score += 4;
      if (sparseSlides > Math.ceil(total * 0.35)) score -= 6;
    }

    return {
      score: clamp(Math.round(score)),
      avgWords,
      denseSlides,
      visualRatio,
      notesRatio,
      titledRatio,
      summary: notes[0] || 'Cấu trúc nội dung slide rõ ràng, phù hợp trình chiếu.',
      notes,
    };
  }

  _buildReport() {
    const durationSec = Math.max(1, Math.round((this.endedAt - this.startedAt) / 1000));
    const slides = this.deckSnapshot?.slides || [];
    const slideDurations = slides.map((s, idx) => ({
      index: idx,
      title: s.title || `Slide ${idx + 1}`,
      sec: Math.round((this.slideTimesMs.get(idx) || 0) / 1000),
    }));

    const visitedSlides = slideDurations.filter((s) => s.sec > 0 || s.index === this.currentSlideIdx).length;
    const coverageRatio = this.totalSlides > 0 ? visitedSlides / this.totalSlides : 1;

    // ---- 1. TIME MANAGEMENT & PACING (30%) ----
    const activeDurs = slideDurations.filter((s) => s.sec > 0).map((s) => s.sec);
    const avgSecPerSlide = activeDurs.length ? durationSec / activeDurs.length : durationSec;
    const maxSlide = slideDurations.reduce((a, b) => (b.sec > a.sec ? b : a), { index: 0, sec: 0, title: 'Slide 1' });
    const rushedSlides = slideDurations.filter((s) => s.sec > 0 && s.sec < 4).length;

    let pacingScore = 76;
    let pacingSummary = '';
    const strengths = [];
    const improvements = [];

    if (durationSec < 15) {
      pacingScore = 58;
      pacingSummary = `Phiên trình chiếu rất ngắn (${durationSec} giây), cần thời lượng dài hơn để đánh giá nhịp độ đầy đủ.`;
      improvements.push('Thử chạy trọn vẹn bài thuyết trình (tối thiểu vài phút) để hệ thống đo nhịp độ phân bổ chính xác hơn.');
    } else {
      // Ideal average pace: 15s - 90s per slide
      if (avgSecPerSlide >= 15 && avgSecPerSlide <= 95) {
        pacingScore += 14;
      } else if (avgSecPerSlide < 10) {
        pacingScore -= 14;
        improvements.push(`Tốc độ chuyển slide hơi nhanh (trung bình ${Math.round(avgSecPerSlide)} giây/slide), khán giả có thể chưa kịp đọc.`);
      } else if (avgSecPerSlide > 140) {
        pacingScore -= 10;
        improvements.push(`Dừng khá lâu trên mỗi slide (trung bình ${Math.round(avgSecPerSlide)} giây/slide), nên chia nhỏ nội dung.`);
      }

      // Check dominance of a single slide
      const maxShare = durationSec > 0 ? maxSlide.sec / durationSec : 0;
      if (this.totalSlides >= 4 && maxShare > 0.42) {
        pacingScore -= 12;
        improvements.push(`Slide ${maxSlide.index + 1} chiếm tới ${Math.round(maxShare * 100)}% tổng thời lượng (${maxSlide.sec}s) — nên cân đối lại thời gian.`);
      } else if (this.totalSlides >= 3 && maxShare <= 0.35) {
        pacingScore += 6;
        strengths.push(`Phân bổ thời gian đồng đều giữa các slide (trung bình ${Math.round(avgSecPerSlide)} giây/slide).`);
      }

      if (rushedSlides >= 2) {
        pacingScore -= Math.min(12, rushedSlides * 4);
        improvements.push(`Có ${rushedSlides} slide bị lướt quá nhanh (< 4 giây).`);
      }

      if (coverageRatio >= 0.8) {
        pacingScore += 6;
      } else if (coverageRatio < 0.5 && this.totalSlides >= 4) {
        pacingScore -= 10;
        improvements.push(`Mới trình bày ${visitedSlides}/${this.totalSlides} slide (${Math.round(coverageRatio * 100)}%).`);
      }

      if (this.backtracks > Math.max(3, Math.floor(this.totalSlides * 0.4))) {
        pacingScore -= 6;
        improvements.push(`Quay lại slide trước nhiều lần (${this.backtracks} lần) — nên sắp xếp lại mạch chuyển slide.`);
      }

      pacingSummary = `Tổng thời lượng ${formatDurationShort(durationSec)} cho ${visitedSlides}/${this.totalSlides} slide (TB ${Math.round(avgSecPerSlide)}s/slide).`;
    }
    pacingScore = clamp(Math.round(pacingScore));

    // ---- 2. AUDIENCE INTERACTION / FACING CAMERA (25%) ----
    const camUsed = this.camActiveSamples >= 4;
    const facingRate = camUsed ? Math.round((this.faceVisibleSamples / this.camActiveSamples) * 100) : null;
    const verifiedRate = camUsed ? Math.round((this.faceVerifiedSamples / this.camActiveSamples) * 100) : null;

    let audienceScore = 60;
    let audienceSummary = '';
    if (!camUsed) {
      audienceScore = 55;
      audienceSummary = 'Chưa bật Webcam AI trong lúc trình chiếu nên chưa đo được tỷ lệ giao tiếp hướng về khán giả.';
      improvements.push('Bật Webcam AI khi thuyết trình để hệ thống đo chính xác tỷ lệ hướng mặt về phía khán giả.');
    } else {
      audienceScore = clamp(Math.round(35 + facingRate * 0.65));
      if (facingRate >= 75) {
        strengths.push(`Duy trì hướng nhìn và sự hiện diện trước khán giả rất tốt (${facingRate}% thời lượng).`);
        audienceSummary = `Hướng mặt về phía khán giả đạt ${facingRate}% thời lượng buổi nói — giao tiếp rất tự tin.`;
      } else if (facingRate >= 50) {
        audienceSummary = `Hướng mặt về phía khán giả đạt ${facingRate}% thời lượng; có một số lúc quay nhìn slide hoặc ra ngoài khung hình.`;
        improvements.push('Cố gắng duy trì ánh mắt hướng về phía khán giả/camera nhiều hơn thay vì quay nhìn màn hình chiếu.');
      } else {
        audienceSummary = `Tỷ lệ hiện diện hướng mặt về khán giả còn thấp (${facingRate}%).`;
        improvements.push(`Tỷ lệ hướng mặt về phía camera mới đạt ${facingRate}% — nên đứng gọn trong khung hình và giao tiếp mắt nhiều hơn.`);
      }
    }

    // ---- 3. VISUAL ENGAGEMENT & BODY LANGUAGE (25%) ----
    const handRate = camUsed ? Math.round((this.handVisibleSamples / this.camActiveSamples) * 100) : 0;
    const laserSec = Math.round(this.laserActiveSamples * 0.25);
    const avgDistanceM = this.distanceSamples.length
      ? Number((this.distanceSamples.reduce((a, b) => a + b, 0) / this.distanceSamples.length).toFixed(2))
      : null;

    let movementSpan = 0;
    if (this.faceXSamples.length >= 6) {
      const minX = Math.min(...this.faceXSamples);
      const maxX = Math.max(...this.faceXSamples);
      movementSpan = Number((maxX - minX).toFixed(2));
    }

    let engagementScore = 54;
    const toolPoints =
      Math.min(18, this.laserActivations * 6 + Math.min(10, Math.round(laserSec * 0.6))) +
      Math.min(12, this.zoomUses * 6) +
      Math.min(14, this.boardOpens * 7 + Math.min(7, this.boardDrawStrokes * 2)) +
      Math.min(6, this.sorterOpens * 3) +
      Math.min(10, this.gestureNavCount * 2);

    engagementScore += Math.min(34, toolPoints);
    if (camUsed) {
      // Natural hand gesture presence (ideal 12% - 70%)
      if (handRate >= 12 && handRate <= 75) engagementScore += 10;
      else if (handRate > 0) engagementScore += 5;
      if (movementSpan >= 0.06 && movementSpan <= 0.45) engagementScore += 4;
    }
    engagementScore = clamp(Math.round(engagementScore));

    const toolHighlights = [];
    if (this.laserActivations > 0) toolHighlights.push(`Laser (${this.laserActivations} lần, ${laserSec}s)`);
    if (this.zoomUses > 0) toolHighlights.push(`Phóng to (${this.zoomUses} lần)`);
    if (this.boardOpens > 0) toolHighlights.push(`Bảng vẽ (${this.boardOpens} lần)`);
    if (this.gestureNavCount > 0) toolHighlights.push(`Cử chỉ tay (${this.gestureNavCount} thao tác)`);

    let engagementSummary = '';
    if (toolHighlights.length > 0) {
      engagementSummary = `Đã kết hợp trực quan hóa: ${toolHighlights.join(', ')}.`;
      if (engagementScore >= 75) {
        strengths.push(`Tương tác trực quan sinh động với ${toolHighlights.join(', ')}.`);
      }
    } else {
      engagementSummary = 'Chưa sử dụng các công cụ nhấn mạnh trực quan (Laser, Phóng to, Bảng vẽ) trong buổi nói.';
      improvements.push('Nên sử dụng tia Laser, Phóng to hoặc Bảng vẽ ở các biểu đồ/ý chính để tăng sức hút cho bài thuyết trình.');
    }

    // ---- 4. SLIDE CONTENT QUALITY (20%) ----
    const content = this._analyzeContent();
    if (content.score >= 80) {
      strengths.push(content.summary);
    } else if (content.notes.length) {
      improvements.push(content.notes[0]);
    }

    // ---- OVERALL WEIGHTED SCORE ----
    const overallScore = clamp(Math.round(
      pacingScore * 0.30 +
      audienceScore * 0.25 +
      engagementScore * 0.25 +
      content.score * 0.20
    ));

    const grade =
      overallScore >= 85 ? 'Xuất sắc' :
      overallScore >= 72 ? 'Tốt' :
      overallScore >= 58 ? 'Khá' :
      'Cần cải thiện';

    if (!strengths.length) {
      strengths.push('Đã hoàn thành trọn vẹn phiên trình chiếu trên hệ thống SmartSlide.');
    }
    if (!improvements.length) {
      improvements.push('Phong độ thuyết trình rất cân bằng — hãy tiếp tục duy trì nhịp độ và tương tác này!');
    }

    return {
      deckName: this.deckName,
      deckType: this.deckType,
      totalSlides: this.totalSlides,
      visitedSlides,
      durationSec,
      overallScore,
      grade,
      criteria: {
        pacing: pacingScore,
        audience: audienceScore,
        engagement: engagementScore,
        content: content.score,
      },
      criteriaDetails: [
        { key: 'pacing', label: 'Quản lý thời gian & Nhịp độ (30%)', score: pacingScore, summary: pacingSummary },
        { key: 'audience', label: 'Tương tác về phía khán giả (25%)', score: audienceScore, summary: audienceSummary },
        { key: 'engagement', label: 'Mức độ trực quan & Ngôn ngữ cơ thể (25%)', score: engagementScore, summary: engagementSummary },
        { key: 'content', label: 'Chất lượng nội dung Slide (20%)', score: content.score, summary: content.summary },
      ],
      slideDurations,
      metrics: {
        camUsed,
        facingRate,
        verifiedRate,
        handRate,
        avgDistanceM,
        movementSpan,
        laserActivations: this.laserActivations,
        laserSec,
        zoomUses: this.zoomUses,
        boardOpens: this.boardOpens,
        sorterOpens: this.sorterOpens,
        gestureNavCount: this.gestureNavCount,
        backtracks: this.backtracks,
        avgWords: content.avgWords,
        denseSlides: content.denseSlides,
        visualRatio: content.visualRatio,
        notesRatio: content.notesRatio,
      },
      strengths: strengths.slice(0, 5),
      improvements: improvements.slice(0, 5),
    };
  }
}

export function formatDurationShort(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}
