// Pure browser PDF slide parser using pdfjs-dist.
// Renders every PDF page into a crisp high-resolution image inside our virtual slide canvas
// so fonts, layouts, formulas, and graphics are preserved 100% identically on Studio & HDMI.

let pdfjsLibPromise = null;

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = (async () => {
      const url = new URL('/vendor/pdfjs/pdf.min.mjs', window.location.origin).href;
      const lib = await import(url);
      lib.GlobalWorkerOptions.workerSrc = new URL('/vendor/pdfjs/pdf.worker.min.mjs', window.location.origin).href;
      return lib;
    })();
  }
  return pdfjsLibPromise;
}

/**
 * Parse a .pdf File / ArrayBuffer into a SmartSlide Deck object:
 * { name, width, height, slides: [{ index, title, html, notes, bgCss }] }
 */
export async function parsePdfFile(fileOrBuffer, fileName = 'Presentation.pdf', onProgress = () => {}) {
  const pdfjsLib = await getPdfJs();
  const data = fileOrBuffer instanceof ArrayBuffer ? fileOrBuffer : await fileOrBuffer.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(data) }).promise;

  const numPages = pdf.numPages;
  if (!numPages) throw new Error('File PDF không có trang nào.');

  // Use page 1 to determine aspect ratio
  const firstPage = await pdf.getPage(1);
  const firstVp = firstPage.getViewport({ scale: 1 });
  const canvasW = 960;
  const canvasH = Math.round((canvasW * firstVp.height) / firstVp.width);

  const renderCanvas = document.createElement('canvas');
  const renderCtx = renderCanvas.getContext('2d', { alpha: false });
  const slides = [];

  for (let i = 1; i <= numPages; i++) {
    onProgress(i, numPages);
    const page = i === 1 ? firstPage : await pdf.getPage(i);
    const baseVp = page.getViewport({ scale: 1 });
    // Render at crisp 1440px width for razor-sharp projection on HDMI / 1080p screens
    const targetW = 1440;
    const scale = targetW / baseVp.width;
    const vp = page.getViewport({ scale });

    renderCanvas.width = Math.round(vp.width);
    renderCanvas.height = Math.round(vp.height);
    renderCtx.fillStyle = '#ffffff';
    renderCtx.fillRect(0, 0, renderCanvas.width, renderCanvas.height);

    await page.render({ canvasContext: renderCtx, viewport: vp }).promise;
    const dataUrl = renderCanvas.toDataURL('image/jpeg', 0.90);

    // Extract first readable text line as slide title for the sidebar
    let title = `Trang ${i}`;
    try {
      const tc = await page.getTextContent();
      const text = tc.items.map((it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
      if (text) title = text.slice(0, 68);
    } catch { /* ignore */ }

    const html = `<div class="pptx-slide-canvas" style="width:${canvasW}px;height:${canvasH}px;background:#ffffff"><img src="${dataUrl}" alt="Trang ${i}" style="width:100%;height:100%;object-fit:contain;display:block"></div>`;
    slides.push({
      index: i - 1,
      title,
      html,
      notes: '',
      bgCss: '#ffffff',
    });
  }

  return {
    name: fileName.replace(/\.pdf$/i, ''),
    width: canvasW,
    height: canvasH,
    slides,
  };
}
