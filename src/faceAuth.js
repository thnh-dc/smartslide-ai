// Browser-native YuNet + SFace ONNX Face Recognition Engine (using onnxruntime-web).
// Runs 100% on-device using the user's models/face_detection_yunet_2023mar.onnx
// and models/face_recognition_sface_2021dec.onnx.

const YUNET_URL = 'models/face_detection_yunet_2023mar.onnx';
const SFACE_URL = 'models/face_recognition_sface_2021dec.onnx';
const YUNET_W = 640;
const YUNET_H = 640;
const SFACE_SIZE = 112;

export class FaceAuthEngine {
  constructor() {
    this.yunet = null;
    this.sface = null;
    this.loading = false;
    this.ready = false;

    this._detCanvas = document.createElement('canvas');
    this._detCanvas.width = YUNET_W;
    this._detCanvas.height = YUNET_H;
    this._detCtx = this._detCanvas.getContext('2d', { willReadFrequently: true });

    this._cropCanvas = document.createElement('canvas');
    this._cropCanvas.width = SFACE_SIZE;
    this._cropCanvas.height = SFACE_SIZE;
    this._cropCtx = this._cropCanvas.getContext('2d', { willReadFrequently: true });
  }

  async init(onStatus = () => {}) {
    if (this.ready) return;
    if (this.loading) return;
    this.loading = true;
    try {
      const ort = globalThis.ort;
      if (!ort) throw new Error('onnxruntime-web chưa được tải.');
      ort.env.wasm.wasmPaths = new URL('/vendor/ort/', window.location.origin).href;
      ort.env.wasm.numThreads = 1;

      onStatus('Đang tải mô hình nhận diện gương mặt...');
      const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'basic' };
      this.yunet = await ort.InferenceSession.create(YUNET_URL, opts);
      this.sface = await ort.InferenceSession.create(SFACE_URL, opts);
      this.ready = true;
      onStatus('');
    } finally {
      this.loading = false;
    }
  }

  /**
   * Detect up to `maxFaces` faces in a video element using YuNet + IoU NMS.
   * Returns array of { x, y, w, h, score } in normalized [0..1] coordinates.
   */
  async detectFaces(video, maxFaces = 4) {
    if (!this.ready || !video || video.readyState < 2) return [];
    const ort = globalThis.ort;
    this._detCtx.drawImage(video, 0, 0, YUNET_W, YUNET_H);
    const imgData = this._detCtx.getImageData(0, 0, YUNET_W, YUNET_H).data;

    // YuNet expects NCHW [1, 3, 640, 640] in BGR float32 (0..255)
    const size = YUNET_W * YUNET_H;
    const input = new Float32Array(3 * size);
    for (let i = 0; i < size; i++) {
      const p = i * 4;
      input[i] = imgData[p + 2];               // B
      input[size + i] = imgData[p + 1];        // G
      input[2 * size + i] = imgData[p];        // R
    }

    const inputName = this.yunet.inputNames[0];
    const tensor = new ort.Tensor('float32', input, [1, 3, YUNET_H, YUNET_W]);
    const out = await this.yunet.run({ [inputName]: tensor });

    // Collect all candidate detections across strides 8, 16, 32
    const candidates = [];
    for (const stride of [8, 16, 32]) {
      const cls = out[`cls_${stride}`]?.data;
      const obj = out[`obj_${stride}`]?.data;
      const bbox = out[`bbox_${stride}`]?.data;
      if (!cls || !obj || !bbox) continue;

      const cols = Math.floor(YUNET_W / stride);
      const rows = Math.floor(YUNET_H / stride);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const score = Math.sqrt(Math.max(0, cls[idx]) * Math.max(0, obj[idx]));
          if (score < 0.65) continue;

          const b = idx * 4;
          const cx = (c + bbox[b]) * stride;
          const cy = (r + bbox[b + 1]) * stride;
          const bw = Math.exp(bbox[b + 2]) * stride;
          const bh = Math.exp(bbox[b + 3]) * stride;
          const x = Math.max(0, cx - bw * 0.5);
          const y = Math.max(0, cy - bh * 0.5);
          candidates.push({
            x: x / YUNET_W,
            y: y / YUNET_H,
            w: Math.min(1, bw / YUNET_W),
            h: Math.min(1, bh / YUNET_H),
            score,
          });
        }
      }
    }

    // Greedy IoU NMS
    candidates.sort((a, b) => b.score - a.score);
    const kept = [];
    const iou = (a, b) => {
      const x1 = Math.max(a.x, b.x);
      const y1 = Math.max(a.y, b.y);
      const x2 = Math.min(a.x + a.w, b.x + b.w);
      const y2 = Math.min(a.y + a.h, b.y + b.h);
      const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      if (inter <= 0) return 0;
      return inter / (a.w * a.h + b.w * b.h - inter);
    };

    for (const cand of candidates) {
      if (kept.every((k) => iou(k, cand) < 0.35)) {
        kept.push(cand);
        if (kept.length >= maxFaces) break;
      }
    }
    return kept;
  }

  /** Convenience wrapper returning only the highest-confidence face. */
  async detectFace(video) {
    const faces = await this.detectFaces(video, 1);
    return faces[0] || null;
  }

  /**
   * Extract a 128-D L2-normalized SFace embedding from a video frame and detected face box.
   */
  async extractEmbedding(video, box) {
    if (!this.ready || !box) return null;
    const ort = globalThis.ort;
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;

    // Slight square padding around the detected face box for stable SFace alignment
    const cx = (box.x + box.w * 0.5) * vw;
    const cy = (box.y + box.h * 0.5) * vh;
    const side = Math.max(box.w * vw, box.h * vh) * 1.12;
    const sx = Math.max(0, cx - side * 0.5);
    const sy = Math.max(0, cy - side * 0.5);
    const sw = Math.min(vw - sx, side);
    const sh = Math.min(vh - sy, side);
    if (sw < 24 || sh < 24) return null;

    this._cropCtx.drawImage(video, sx, sy, sw, sh, 0, 0, SFACE_SIZE, SFACE_SIZE);
    const imgData = this._cropCtx.getImageData(0, 0, SFACE_SIZE, SFACE_SIZE).data;

    // SFace expects NCHW [1, 3, 112, 112] in BGR float32 (0..255)
    const size = SFACE_SIZE * SFACE_SIZE;
    const input = new Float32Array(3 * size);
    for (let i = 0; i < size; i++) {
      const p = i * 4;
      input[i] = imgData[p + 2];
      input[size + i] = imgData[p + 1];
      input[2 * size + i] = imgData[p];
    }

    const inputName = this.sface.inputNames[0];
    const tensor = new ort.Tensor('float32', input, [1, 3, SFACE_SIZE, SFACE_SIZE]);
    const out = await this.sface.run({ [inputName]: tensor });
    const firstKey = this.sface.outputNames[0];
    const raw = out[firstKey].data;

    // L2 normalize
    let norm = 0;
    for (let i = 0; i < raw.length; i++) norm += raw[i] * raw[i];
    norm = Math.sqrt(norm) || 1;
    const vec = new Array(raw.length);
    for (let i = 0; i < raw.length; i++) vec[i] = raw[i] / norm;
    return vec;
  }

  /**
   * Compare a live embedding against an array of registered embeddings.
   * Returns verification percentage 0..100 (calibrated so SFace same-person threshold ~0.42 maps to 65%).
   */
  matchScorePct(embedding, registeredList) {
    if (!embedding || !Array.isArray(registeredList) || !registeredList.length) return 0;
    let bestCos = -1;
    for (const ref of registeredList) {
      if (!Array.isArray(ref) || ref.length !== embedding.length) continue;
      let dot = 0;
      for (let i = 0; i < embedding.length; i++) dot += embedding[i] * ref[i];
      if (dot > bestCos) bestCos = dot;
    }
    // Calibrate SFace cosine similarity to 0..100%:
    // cos <= 0.05 -> 0%, cos = 0.42 -> 65%, cos >= 0.62 -> 100%
    const pct = ((bestCos - 0.05) / 0.57) * 100;
    return Math.round(Math.max(0, Math.min(100, pct)));
  }
}
