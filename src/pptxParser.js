// Pure browser PPTX (OOXML) parser using JSZip.
// Converts each slide into a self-contained HTML string rendered in a fixed virtual canvas
// (e.g. 960x540 for 16:9) so it scales crisply on both the dashboard and external HDMI display.

const EMU_PER_PT = 12700;

function getJSZip() {
  const Z = globalThis.JSZip;
  if (!Z) throw new Error('JSZip chưa được tải. Hãy kiểm tra lại node_modules/jszip.');
  return Z;
}

function parseXml(xmlText) {
  return new DOMParser().parseFromString(xmlText, 'application/xml');
}

function localChildren(node, localName) {
  if (!node) return [];
  const out = [];
  for (let i = 0; i < node.childNodes.length; i++) {
    const c = node.childNodes[i];
    if (c.nodeType === 1 && (!localName || c.localName === localName)) out.push(c);
  }
  return out;
}

function firstChild(node, localName) {
  if (!node) return null;
  for (let i = 0; i < node.childNodes.length; i++) {
    const c = node.childNodes[i];
    if (c.nodeType === 1 && c.localName === localName) return c;
  }
  return null;
}

function findDescendant(node, localName) {
  if (!node) return null;
  const all = node.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) return all[i];
  }
  return null;
}

function findAllDescendants(node, localName) {
  if (!node) return [];
  const all = node.getElementsByTagName('*');
  const out = [];
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) out.push(all[i]);
  }
  return out;
}

function resolveZipPath(baseFile, target) {
  if (!target) return '';
  if (target.startsWith('/')) return target.slice(1);
  const parts = baseFile.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mimeFromPath(path) {
  const ext = path.split('.').pop().toLowerCase();
  const map = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
  };
  return map[ext] || 'image/png';
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return [0, 0, 0];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function applyColorTransforms(hex, colorNode) {
  let [r, g, b] = hexToRgb(hex);
  let alpha = 1;

  for (const child of localChildren(colorNode)) {
    const val = parseInt(child.getAttribute('val') || '0', 10) / 100000;
    if (child.localName === 'alpha') {
      alpha = Math.min(1, Math.max(0, val));
    } else if (child.localName === 'lumMod' || child.localName === 'lumOff') {
      let [h, s, l] = rgbToHsl(r, g, b);
      if (child.localName === 'lumMod') l = Math.min(1, Math.max(0, l * val));
      if (child.localName === 'lumOff') l = Math.min(1, Math.max(0, l + val));
      [r, g, b] = hslToRgb(h, s, l);
    } else if (child.localName === 'tint') {
      r = Math.round(r + (255 - r) * (1 - val));
      g = Math.round(g + (255 - g) * (1 - val));
      b = Math.round(b + (255 - b) * (1 - val));
    } else if (child.localName === 'shade') {
      r = Math.round(r * val);
      g = Math.round(g * val);
      b = Math.round(b * val);
    }
  }

  if (alpha < 0.999) return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
  return `rgb(${r}, ${g}, ${b})`;
}

const DEFAULT_THEME = {
  dk1: '111827', lt1: 'FFFFFF', dk2: '1F2937', lt2: 'F3F4F6',
  accent1: '3B82F6', accent2: 'EF4444', accent3: '10B981',
  accent4: '8B5CF6', accent5: '06B6D4', accent6: 'F59E0B',
  hlink: '2563EB', folHlink: '7C3AED',
  tx1: '111827', bg1: 'FFFFFF', tx2: '374151', bg2: 'F3F4F6',
};

function parseThemeColors(themeDoc) {
  const colors = { ...DEFAULT_THEME };
  if (!themeDoc) return colors;
  const scheme = findDescendant(themeDoc, 'clrScheme');
  if (!scheme) return colors;
  for (const child of localChildren(scheme)) {
    const srgb = firstChild(child, 'srgbClr');
    const sys = firstChild(child, 'sysClr');
    const val = srgb?.getAttribute('val') || sys?.getAttribute('lastClr') || sys?.getAttribute('val');
    if (val && /^[0-9A-Fa-f]{6}$/.test(val)) {
      colors[child.localName] = val;
    }
  }
  colors.tx1 = colors.dk1;
  colors.bg1 = colors.lt1;
  colors.tx2 = colors.dk2;
  colors.bg2 = colors.lt2;
  return colors;
}

function resolveColorNode(container, theme) {
  if (!container) return null;
  const srgb = firstChild(container, 'srgbClr');
  if (srgb) {
    const val = srgb.getAttribute('val');
    if (val) return applyColorTransforms(val, srgb);
  }
  const scheme = firstChild(container, 'schemeClr');
  if (scheme) {
    const key = scheme.getAttribute('val');
    const hex = theme[key] || DEFAULT_THEME[key];
    if (hex) return applyColorTransforms(hex, scheme);
  }
  const prst = firstChild(container, 'prstClr');
  if (prst) return prst.getAttribute('val');
  return null;
}

function parseFill(node, theme, rels, mediaMap, basePath) {
  if (!node) return null;
  if (firstChild(node, 'noFill')) return { type: 'none' };

  const solid = firstChild(node, 'solidFill');
  if (solid) {
    const color = resolveColorNode(solid, theme);
    if (color) return { type: 'solid', css: color };
  }

  const grad = firstChild(node, 'gradFill');
  if (grad) {
    const gsLst = firstChild(grad, 'gsLst');
    const stops = localChildren(gsLst, 'gs')
      .map((gs) => ({
        pos: parseInt(gs.getAttribute('pos') || '0', 10) / 1000,
        color: resolveColorNode(gs, theme) || '#ffffff',
      }))
      .sort((a, b) => a.pos - b.pos);
    if (stops.length) {
      const lin = firstChild(grad, 'lin');
      const angRaw = lin ? parseInt(lin.getAttribute('ang') || '0', 10) / 60000 : 90;
      const cssAngle = (angRaw + 90) % 360;
      const stopStr = stops.map((s) => `${s.color} ${s.pos.toFixed(1)}%`).join(', ');
      return { type: 'gradient', css: `linear-gradient(${cssAngle.toFixed(1)}deg, ${stopStr})` };
    }
  }

  const blipFill = firstChild(node, 'blipFill');
  if (blipFill) {
    const blip = firstChild(blipFill, 'blip');
    const rId = blip?.getAttribute('r:embed') || blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
    if (rId && rels[rId]) {
      const target = resolveZipPath(basePath, rels[rId].target);
      const dataUrl = mediaMap.get(target);
      if (dataUrl) return { type: 'image', url: dataUrl };
    }
  }
  return null;
}

async function readRels(zip, xmlPath) {
  const parts = xmlPath.split('/');
  const fileName = parts.pop();
  const relsPath = [...parts, '_rels', `${fileName}.rels`].join('/');
  const file = zip.file(relsPath);
  if (!file) return {};
  const doc = parseXml(await file.async('text'));
  const rels = {};
  for (const rel of findAllDescendants(doc, 'Relationship')) {
    rels[rel.getAttribute('Id')] = {
      type: rel.getAttribute('Type') || '',
      target: rel.getAttribute('Target') || '',
    };
  }
  return rels;
}

function getTransform(spPr) {
  const xfrm = firstChild(spPr, 'xfrm');
  if (!xfrm) return null;
  const off = firstChild(xfrm, 'off');
  const ext = firstChild(xfrm, 'ext');
  if (!off || !ext) return null;
  const x = parseInt(off.getAttribute('x') || '0', 10);
  const y = parseInt(off.getAttribute('y') || '0', 10);
  const w = parseInt(ext.getAttribute('cx') || '0', 10);
  const h = parseInt(ext.getAttribute('cy') || '0', 10);
  const rot = parseInt(xfrm.getAttribute('rot') || '0', 10) / 60000;
  const flipH = xfrm.getAttribute('flipH') === '1';
  const flipV = xfrm.getAttribute('flipV') === '1';
  return { x, y, w, h, rot, flipH, flipV };
}

function parseTextBody(txBody, ctx, placeholderType, defaultTextColor) {
  if (!txBody) return { html: '', plain: '' };
  const bodyPr = firstChild(txBody, 'bodyPr');
  const anchor = bodyPr?.getAttribute('anchor') || 't';
  const alignItems = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
  const noWrap = bodyPr?.getAttribute('wrap') === 'none';

  // PowerPoint normAutofit fontScale (e.g. 85000 = 85%)
  const normAutofit = firstChild(bodyPr, 'normAutofit');
  const fontScale = normAutofit?.getAttribute('fontScale')
    ? parseInt(normAutofit.getAttribute('fontScale'), 10) / 100000
    : 1;

  const lInsAttr = bodyPr?.getAttribute('lIns');
  const rInsAttr = bodyPr?.getAttribute('rIns');
  const tInsAttr = bodyPr?.getAttribute('tIns');
  const bInsAttr = bodyPr?.getAttribute('bIns');
  const lIns = lInsAttr !== null && lInsAttr !== undefined ? parseInt(lInsAttr, 10) * ctx.emuToPx : 5;
  const rIns = rInsAttr !== null && rInsAttr !== undefined ? parseInt(rInsAttr, 10) * ctx.emuToPx : 5;
  const tIns = tInsAttr !== null && tInsAttr !== undefined ? parseInt(tInsAttr, 10) * ctx.emuToPx : 3;
  const bIns = bInsAttr !== null && bInsAttr !== undefined ? parseInt(bInsAttr, 10) * ctx.emuToPx : 3;

  const defaultPt =
    placeholderType === 'ctrTitle' ? 40 :
    placeholderType === 'title' ? 32 :
    placeholderType === 'subTitle' ? 20 :
    placeholderType === 'sldNum' ? 12 : 16;

  const paragraphs = localChildren(txBody, 'p');
  const pHtml = [];
  const plainLines = [];
  let autoNum = 1;

  for (const p of paragraphs) {
    const pPr = firstChild(p, 'pPr');
    const algn = pPr?.getAttribute('algn') || (placeholderType === 'ctrTitle' || placeholderType === 'subTitle' ? 'ctr' : 'l');
    const textAlign = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left';
    const lvl = parseInt(pPr?.getAttribute('lvl') || '0', 10);

    // Paragraph spacing (spcBef / spcAft) and line spacing (lnSpc)
    let marginTop = 0;
    let marginBottom = 0;
    let lineHeight = 1.15;
    const spcBef = firstChild(pPr, 'spcBef');
    const spcBefPts = firstChild(spcBef, 'spcPts')?.getAttribute('val');
    if (spcBefPts) marginTop = (parseInt(spcBefPts, 10) / 100) * ctx.ptToPx;

    const spcAft = firstChild(pPr, 'spcAft');
    const spcAftPts = firstChild(spcAft, 'spcPts')?.getAttribute('val');
    if (spcAftPts) marginBottom = (parseInt(spcAftPts, 10) / 100) * ctx.ptToPx;

    const lnSpc = firstChild(pPr, 'lnSpc');
    const lnSpcPct = firstChild(lnSpc, 'spcPct')?.getAttribute('val');
    if (lnSpcPct) lineHeight = Math.max(0.95, Math.min(2.2, (parseInt(lnSpcPct, 10) / 100000) * 1.12));

    const hasNoBu = Boolean(firstChild(pPr, 'buNone'));
    const buCharNode = firstChild(pPr, 'buChar');
    const buAutoNode = firstChild(pPr, 'buAutoNum');
    let bullet = '';
    if (!hasNoBu && buCharNode) {
      bullet = `<span class="pptx-bullet">${escHtml(buCharNode.getAttribute('char') || '•')}</span>`;
    } else if (!hasNoBu && buAutoNode) {
      bullet = `<span class="pptx-bullet">${autoNum++}.</span>`;
    } else {
      autoNum = 1;
    }

    const defRPr = firstChild(pPr, 'defRPr');
    const runsHtml = [];
    let pPlain = '';

    for (const child of localChildren(p)) {
      if (child.localName === 'br') {
        runsHtml.push('<br>');
        pPlain += '\n';
        continue;
      }
      if (child.localName !== 'r' && child.localName !== 'fld') continue;
      const tNode = firstChild(child, 't');
      const text = tNode?.textContent ?? '';
      if (!text) continue;
      pPlain += text;

      const rPr = firstChild(child, 'rPr') || defRPr;
      const szAttr = rPr?.getAttribute('sz') || defRPr?.getAttribute('sz');
      const pt = (szAttr ? parseInt(szAttr, 10) / 100 : Math.max(11, defaultPt - lvl * 2)) * fontScale;
      const px = Math.max(8, pt * ctx.ptToPx);

      const bold = rPr?.getAttribute('b') === '1' || placeholderType === 'title' || placeholderType === 'ctrTitle';
      const italic = rPr?.getAttribute('i') === '1';
      const underline = rPr?.getAttribute('u') && rPr.getAttribute('u') !== 'none';
      const strike = rPr?.getAttribute('strike') && rPr.getAttribute('strike') !== 'noStrike';

      const solidFill = firstChild(rPr, 'solidFill') || firstChild(defRPr, 'solidFill');
      const color = resolveColorNode(solidFill, ctx.theme) || defaultTextColor;

      const latin = firstChild(rPr, 'latin') || firstChild(defRPr, 'latin');
      const typeface = latin?.getAttribute('typeface');
      const fontFamily = typeface && !typeface.startsWith('+') ? `'${typeface.replace(/'/g, '')}', ` : '';

      const styles = [
        `font-size:${px.toFixed(1)}px`,
        `color:${color}`,
        bold ? 'font-weight:700' : '',
        italic ? 'font-style:italic' : '',
        underline || strike ? `text-decoration:${[underline ? 'underline' : '', strike ? 'line-through' : ''].filter(Boolean).join(' ')}` : '',
        fontFamily ? `font-family:${fontFamily}'Inter', 'Segoe UI', system-ui, sans-serif` : '',
      ].filter(Boolean).join(';');

      runsHtml.push(`<span style="${styles}">${escHtml(text)}</span>`);
    }

    if (pPlain.trim()) plainLines.push(pPlain.trim());
    const padLeft = lvl * 16;
    const inner = runsHtml.length ? `${bullet}${runsHtml.join('')}` : '&nbsp;';
    pHtml.push(
      `<div class="pptx-p" style="text-align:${textAlign};padding-left:${padLeft}px;margin-top:${marginTop.toFixed(1)}px;margin-bottom:${marginBottom.toFixed(1)}px;line-height:${lineHeight.toFixed(2)}">${inner}</div>`
    );
  }

  const wrapCss = noWrap ? 'white-space:nowrap;' : '';
  return {
    html: `<div class="pptx-tx" style="justify-content:${alignItems};padding:${tIns.toFixed(1)}px ${rIns.toFixed(1)}px ${bIns.toFixed(1)}px ${lIns.toFixed(1)}px;${wrapCss}">${pHtml.join('')}</div>`,
    plain: plainLines.join('\n'),
  };
}

function renderTable(tbl, box, ctx, defaultTextColor) {
  const grid = firstChild(tbl, 'tblGrid');
  const cols = localChildren(grid, 'gridCol').map((c) => parseInt(c.getAttribute('w') || '0', 10));
  const totalCol = cols.reduce((a, b) => a + b, 0) || 1;
  const rows = localChildren(tbl, 'tr');

  const trs = rows.map((tr, rIdx) => {
    const tcs = localChildren(tr, 'tc');
    const tds = tcs.map((tc, cIdx) => {
      const tcPr = firstChild(tc, 'tcPr');
      const fill = parseFill(tcPr, ctx.theme, ctx.rels, ctx.mediaMap, ctx.slidePath);
      const bg = fill?.css || (rIdx === 0 ? 'rgba(59,130,246,0.18)' : rIdx % 2 === 1 ? 'rgba(255,255,255,0.04)' : 'transparent');
      const txBody = firstChild(tc, 'txBody');
      const { html } = parseTextBody(txBody, ctx, '', defaultTextColor);
      const wPct = cols[cIdx] ? ((cols[cIdx] / totalCol) * 100).toFixed(2) : '';
      return `<td style="background:${bg};${wPct ? `width:${wPct}%;` : ''}border:1px solid rgba(148,163,184,0.35);vertical-align:middle;padding:4px 6px">${html}</td>`;
    });
    return `<tr>${tds.join('')}</tr>`;
  });

  return `<div class="pptx-el pptx-table-wrap" style="left:${box.x.toFixed(1)}px;top:${box.y.toFixed(1)}px;width:${box.w.toFixed(1)}px;height:${box.h.toFixed(1)}px"><table class="pptx-table">${trs.join('')}</table></div>`;
}

function renderNodeList(nodes, ctx, groupTransform, outEls, meta) {
  const mapBox = (xf) => {
    if (!xf) return null;
    let x = xf.x, y = xf.y, w = xf.w, h = xf.h;
    if (groupTransform) {
      const { offX, offY, chOffX, chOffY, sx, sy } = groupTransform;
      x = offX + (x - chOffX) * sx;
      y = offY + (y - chOffY) * sy;
      w = w * sx;
      h = h * sy;
    }
    return {
      x: x * ctx.emuToPx,
      y: y * ctx.emuToPx,
      w: w * ctx.emuToPx,
      h: h * ctx.emuToPx,
      rot: xf.rot || 0,
      flipH: xf.flipH,
      flipV: xf.flipV,
    };
  };

  for (const el of nodes) {
    const tag = el.localName;

    if (tag === 'grpSp') {
      const grpSpPr = firstChild(el, 'grpSpPr');
      const xfrm = firstChild(grpSpPr, 'xfrm');
      const off = firstChild(xfrm, 'off');
      const ext = firstChild(xfrm, 'ext');
      const chOff = firstChild(xfrm, 'chOff');
      const chExt = firstChild(xfrm, 'chExt');
      let nextGroup = groupTransform;
      if (off && ext && chOff && chExt) {
        const ox = parseInt(off.getAttribute('x') || '0', 10);
        const oy = parseInt(off.getAttribute('y') || '0', 10);
        const ew = parseInt(ext.getAttribute('cx') || '1', 10);
        const eh = parseInt(ext.getAttribute('cy') || '1', 10);
        const cox = parseInt(chOff.getAttribute('x') || '0', 10);
        const coy = parseInt(chOff.getAttribute('y') || '0', 10);
        const cew = Math.max(1, parseInt(chExt.getAttribute('cx') || '1', 10));
        const ceh = Math.max(1, parseInt(chExt.getAttribute('cy') || '1', 10));
        const sx = ew / cew;
        const sy = eh / ceh;
        if (groupTransform) {
          nextGroup = {
            offX: groupTransform.offX + (ox - groupTransform.chOffX) * groupTransform.sx,
            offY: groupTransform.offY + (oy - groupTransform.chOffY) * groupTransform.sy,
            chOffX: cox,
            chOffY: coy,
            sx: sx * groupTransform.sx,
            sy: sy * groupTransform.sy,
          };
        } else {
          nextGroup = { offX: ox, offY: oy, chOffX: cox, chOffY: coy, sx, sy };
        }
      }
      renderNodeList(localChildren(el), ctx, nextGroup, outEls, meta);
      continue;
    }

    if (tag === 'pic') {
      const spPr = firstChild(el, 'spPr');
      const box = mapBox(getTransform(spPr));
      if (!box || box.w <= 0 || box.h <= 0) continue;
      const blipFill = firstChild(el, 'blipFill');
      const blip = firstChild(blipFill, 'blip');
      const rId = blip?.getAttribute('r:embed') || blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
      const rel = rId ? ctx.rels[rId] : null;
      if (!rel) continue;
      const target = resolveZipPath(ctx.slidePath, rel.target);
      const dataUrl = ctx.mediaMap.get(target);
      if (!dataUrl) continue;
      const transforms = [];
      if (box.rot) transforms.push(`rotate(${box.rot.toFixed(1)}deg)`);
      if (box.flipH) transforms.push('scaleX(-1)');
      if (box.flipV) transforms.push('scaleY(-1)');
      const trCss = transforms.length ? `transform:${transforms.join(' ')};` : '';
      const prstGeomNode = firstChild(spPr, 'prstGeom');
      const prstGeom = prstGeomNode?.getAttribute('prst');
      const radius = prstGeom === 'ellipse' ? 'border-radius:50%;' : prstGeom === 'roundRect' ? `border-radius:${computeRoundRadius(prstGeomNode, box)}px;` : '';

      // Honor OOXML image cropping (<a:srcRect l t r b>) if present
      const srcRect = firstChild(blipFill, 'srcRect');
      const cl = parseInt(srcRect?.getAttribute('l') || '0', 10) / 100000;
      const cr = parseInt(srcRect?.getAttribute('r') || '0', 10) / 100000;
      const ct = parseInt(srcRect?.getAttribute('t') || '0', 10) / 100000;
      const cb = parseInt(srcRect?.getAttribute('b') || '0', 10) / 100000;
      const hasCrop = cl > 0.001 || cr > 0.001 || ct > 0.001 || cb > 0.001;

      if (hasCrop && (1 - cl - cr) > 0.05 && (1 - ct - cb) > 0.05) {
        const imgW = (100 / (1 - cl - cr)).toFixed(2);
        const imgH = (100 / (1 - ct - cb)).toFixed(2);
        const imgL = (-cl * 100 / (1 - cl - cr)).toFixed(2);
        const imgT = (-ct * 100 / (1 - ct - cb)).toFixed(2);
        outEls.push(
          `<div class="pptx-el" style="left:${box.x.toFixed(1)}px;top:${box.y.toFixed(1)}px;width:${box.w.toFixed(1)}px;height:${box.h.toFixed(1)}px;overflow:hidden;${trCss}${radius}"><img src="${dataUrl}" alt="" style="position:absolute;left:${imgL}%;top:${imgT}%;width:${imgW}%;height:${imgH}%;display:block"></div>`
        );
      } else {
        outEls.push(
          `<img class="pptx-el pptx-pic" src="${dataUrl}" alt="" style="left:${box.x.toFixed(1)}px;top:${box.y.toFixed(1)}px;width:${box.w.toFixed(1)}px;height:${box.h.toFixed(1)}px;${trCss}${radius}">`
        );
      }
      continue;
    }

    if (tag === 'graphicFrame') {
      const xfrm = firstChild(el, 'xfrm');
      let box = null;
      if (xfrm) {
        const off = firstChild(xfrm, 'off');
        const ext = firstChild(xfrm, 'ext');
        if (off && ext) {
          box = mapBox({
            x: parseInt(off.getAttribute('x') || '0', 10),
            y: parseInt(off.getAttribute('y') || '0', 10),
            w: parseInt(ext.getAttribute('cx') || '0', 10),
            h: parseInt(ext.getAttribute('cy') || '0', 10),
            rot: 0,
          });
        }
      }
      const tbl = findDescendant(el, 'tbl');
      if (tbl && box) {
        outEls.push(renderTable(tbl, box, ctx, ctx.defaultTextColor));
      }
      continue;
    }

    if (tag === 'sp' || tag === 'cxnSp') {
      const nvSpPr = firstChild(el, 'nvSpPr');
      const nvPr = firstChild(nvSpPr, 'nvPr');
      const ph = firstChild(nvPr, 'ph');
      const phType = ph?.getAttribute('type') || '';

      const spPr = firstChild(el, 'spPr');
      const styleNode = firstChild(el, 'style');
      let xf = getTransform(spPr);
      // Inherit exact placeholder transform from slideLayout if omitted on slide
      if (!xf && phType && ctx.layoutPlaceholders) {
        const phIdx = ph?.getAttribute('idx') || '';
        xf = ctx.layoutPlaceholders.get(`${phType}:${phIdx}`) || ctx.layoutPlaceholders.get(phType) || null;
      }
      if (!xf && phType) {
        if (phType === 'ctrTitle') xf = { x: ctx.slideW * 0.08, y: ctx.slideH * 0.25, w: ctx.slideW * 0.84, h: ctx.slideH * 0.28, rot: 0 };
        else if (phType === 'subTitle') xf = { x: ctx.slideW * 0.12, y: ctx.slideH * 0.56, w: ctx.slideW * 0.76, h: ctx.slideH * 0.22, rot: 0 };
        else if (phType === 'title') xf = { x: ctx.slideW * 0.06, y: ctx.slideH * 0.05, w: ctx.slideW * 0.88, h: ctx.slideH * 0.16, rot: 0 };
        else if (phType === 'body' || phType === 'obj') xf = { x: ctx.slideW * 0.06, y: ctx.slideH * 0.23, w: ctx.slideW * 0.88, h: ctx.slideH * 0.68, rot: 0 };
      }
      const box = mapBox(xf);
      if (!box) continue;

      let fill = parseFill(spPr, ctx.theme, ctx.rels, ctx.mediaMap, ctx.slidePath);
      // Fallback to <p:style><a:fillRef> when spPr doesn't specify a fill (very common for PowerPoint cards/shapes!)
      if (!fill && styleNode) {
        const fillRef = firstChild(styleNode, 'fillRef');
        const idx = parseInt(fillRef?.getAttribute('idx') || '0', 10);
        if (fillRef && idx > 0) {
          const refCol = resolveColorNode(fillRef, ctx.theme);
          if (refCol) fill = { type: 'solid', css: refCol };
        }
      }

      const ln = firstChild(spPr, 'ln');
      let borderCss = '';
      if (ln && !firstChild(ln, 'noFill')) {
        const lnColor = resolveColorNode(firstChild(ln, 'solidFill'), ctx.theme);
        const lnW = ln.getAttribute('w') ? Math.max(1, parseInt(ln.getAttribute('w'), 10) * ctx.emuToPx) : 1;
        if (lnColor) borderCss = `border:${lnW.toFixed(1)}px solid ${lnColor};`;
      } else if (!ln && styleNode) {
        const lnRef = firstChild(styleNode, 'lnRef');
        const idx = parseInt(lnRef?.getAttribute('idx') || '0', 10);
        if (lnRef && idx > 0) {
          const refCol = resolveColorNode(lnRef, ctx.theme);
          if (refCol) borderCss = `border:1px solid ${refCol};`;
        }
      }

      const prstGeomNode = firstChild(spPr, 'prstGeom');
      const prstGeom = prstGeomNode?.getAttribute('prst') || 'rect';
      let shapeCss = shapeClipCss(prstGeom, prstGeomNode, box);
      if (prstGeom === 'line' || tag === 'cxnSp') {
        const lnColor = resolveColorNode(firstChild(ln, 'solidFill'), ctx.theme) || 'rgba(148,163,184,0.6)';
        const lnW = ln?.getAttribute('w') ? Math.max(1, parseInt(ln.getAttribute('w'), 10) * ctx.emuToPx) : 1.5;
        if (box.w < box.h) {
          shapeCss = `border-left:${lnW.toFixed(1)}px solid ${lnColor};width:0;`;
        } else {
          shapeCss = `border-top:${lnW.toFixed(1)}px solid ${lnColor};height:0;`;
        }
        borderCss = '';
      }

      // Subtle drop shadow if outerShdw is present
      const effLst = firstChild(spPr, 'effectLst');
      const shdwCss = firstChild(effLst, 'outerShdw') ? 'box-shadow:0 6px 18px rgba(0,0,0,0.18);' : '';

      let bgCss = '';
      if (fill?.type === 'solid' || fill?.type === 'gradient') bgCss = `background:${fill.css};`;
      else if (fill?.type === 'image') bgCss = `background:url("${fill.url}") center/cover no-repeat;`;

      // Determine shape-specific default text color (from style/fontRef or dark fill contrast)
      let shapeTextColor = ctx.defaultTextColor;
      if (styleNode) {
        const fontRef = firstChild(styleNode, 'fontRef');
        const fCol = resolveColorNode(fontRef, ctx.theme);
        if (fCol) shapeTextColor = fCol;
      }
      if (fill?.type === 'solid' && isDarkCssColor(fill.css)) shapeTextColor = '#ffffff';

      const txBody = firstChild(el, 'txBody');
      const { html: txHtml, plain } = parseTextBody(txBody, ctx, phType, shapeTextColor);

      if (!meta.title && plain.trim() && (phType === 'title' || phType === 'ctrTitle' || plain.trim().length > 2)) {
        meta.title = plain.trim().split('\n')[0].slice(0, 72);
      }

      const transforms = [];
      if (box.rot) transforms.push(`rotate(${box.rot.toFixed(1)}deg)`);
      if (box.flipH) transforms.push('scaleX(-1)');
      if (box.flipV) transforms.push('scaleY(-1)');
      const trCss = transforms.length ? `transform:${transforms.join(' ')};` : '';

      if (!bgCss && !borderCss && !shapeCss && !plain.trim()) continue;

      outEls.push(
        `<div class="pptx-el pptx-sp" style="left:${box.x.toFixed(1)}px;top:${box.y.toFixed(1)}px;width:${box.w.toFixed(1)}px;height:${Math.max(2, box.h).toFixed(1)}px;${bgCss}${borderCss}${shapeCss}${shdwCss}${trCss}">${txHtml}</div>`
      );
    }
  }
}

function computeRoundRadius(prstGeomNode, box) {
  const avLst = firstChild(prstGeomNode, 'avLst');
  const gd = avLst ? localChildren(avLst, 'gd').find((g) => g.getAttribute('name') === 'adj') : null;
  const fmla = gd?.getAttribute('fmla') || '';
  const m = fmla.match(/val\s+(\d+)/);
  const adj = m ? parseInt(m[1], 10) / 100000 : 0.16667;
  return Math.max(0, Math.min(box.w, box.h) * Math.min(0.5, adj)).toFixed(1);
}

function shapeClipCss(prstGeom, prstGeomNode, box) {
  switch (prstGeom) {
    case 'ellipse': return 'border-radius:50%;';
    case 'roundRect':
    case 'round2SameRect':
    case 'snip2SameRect':
      return `border-radius:${computeRoundRadius(prstGeomNode, box)}px;`;
    case 'triangle': return 'clip-path:polygon(50% 0%, 0% 100%, 100% 100%);';
    case 'rtTriangle': return 'clip-path:polygon(0% 0%, 0% 100%, 100% 100%);';
    case 'diamond': return 'clip-path:polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%);';
    case 'rightArrow': return 'clip-path:polygon(0% 25%, 65% 25%, 65% 0%, 100% 50%, 65% 100%, 65% 75%, 0% 75%);';
    case 'leftArrow': return 'clip-path:polygon(35% 0%, 35% 25%, 100% 25%, 100% 75%, 35% 75%, 35% 100%, 0% 50%);';
    case 'chevron': return 'clip-path:polygon(0% 0%, 75% 0%, 100% 50%, 75% 100%, 0% 100%, 25% 50%);';
    case 'hexagon': return 'clip-path:polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%);';
    default: return '';
  }
}

function isDarkCssColor(css) {
  if (!css) return false;
  const m = css.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  if (!m) return false;
  const lum = 0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3];
  return lum < 128;
}

/**
 * Parse a .pptx File / ArrayBuffer into a structured Deck object:
 * { name, width, height, slides: [{ index, title, html, notes, bgCss }] }
 */
export async function parsePptxFile(fileOrBuffer, fileName = 'Presentation.pptx') {
  const JSZip = getJSZip();
  const data = fileOrBuffer instanceof ArrayBuffer ? fileOrBuffer : await fileOrBuffer.arrayBuffer();
  const zip = await JSZip.loadAsync(data);

  const presFile = zip.file('ppt/presentation.xml');
  if (!presFile) throw new Error('File không đúng định dạng PPTX hợp lệ (thiếu ppt/presentation.xml).');

  const presDoc = parseXml(await presFile.async('text'));
  const presRels = await readRels(zip, 'ppt/presentation.xml');

  // Slide size in EMUs (default 16:9 widescreen)
  const sldSz = findDescendant(presDoc, 'sldSz');
  const slideW = parseInt(sldSz?.getAttribute('cx') || '12192000', 10);
  const slideH = parseInt(sldSz?.getAttribute('cy') || '6858000', 10);
  const canvasW = 960;
  const canvasH = Math.round((canvasW * slideH) / slideW);
  const emuToPx = canvasW / slideW;
  const ptToPx = emuToPx * EMU_PER_PT;

  // Theme colors
  const themeEntry = zip.file(/^ppt\/theme\/theme\d+\.xml$/)[0];
  const themeDoc = themeEntry ? parseXml(await themeEntry.async('text')) : null;
  const theme = parseThemeColors(themeDoc);

  // Preload media files as Data URLs so slides transfer cleanly over BroadcastChannel (HDMI window)
  const mediaMap = new Map();
  const mediaEntries = zip.file(/^ppt\/media\//);
  await Promise.all(
    mediaEntries.map(async (entry) => {
      if (entry.dir) return;
      const b64 = await entry.async('base64');
      mediaMap.set(entry.name, `data:${mimeFromPath(entry.name)};base64,${b64}`);
    })
  );

  // Determine ordered slide paths
  const sldIdLst = findDescendant(presDoc, 'sldIdLst');
  const slidePaths = [];
  if (sldIdLst) {
    for (const sldId of localChildren(sldIdLst, 'sldId')) {
      const rId = sldId.getAttribute('r:id') || sldId.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      if (rId && presRels[rId]) {
        slidePaths.push(resolveZipPath('ppt/presentation.xml', presRels[rId].target));
      }
    }
  }
  if (!slidePaths.length) {
    const fallback = zip.file(/^ppt\/slides\/slide\d+\.xml$/).map((f) => f.name);
    fallback.sort((a, b) => parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10));
    slidePaths.push(...fallback);
  }
  if (!slidePaths.length) throw new Error('Không tìm thấy slide nào trong file PPTX.');

  const slides = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const slideFile = zip.file(slidePath);
    if (!slideFile) continue;

    const slideDoc = parseXml(await slideFile.async('text'));
    const rels = await readRels(zip, slidePath);

    // Background: check slide -> layout -> master
    const extractBg = (doc, r, p) => {
      const cSld = findDescendant(doc, 'cSld');
      const bg = firstChild(cSld, 'bg');
      if (!bg) return null;
      const bgPr = firstChild(bg, 'bgPr');
      if (bgPr) return parseFill(bgPr, theme, r, mediaMap, p);
      const bgRef = firstChild(bg, 'bgRef');
      if (bgRef) {
        const col = resolveColorNode(bgRef, theme);
        if (col) return { type: 'solid', css: col };
      }
      return null;
    };

    let bgFill = extractBg(slideDoc, rels, slidePath);
    const layoutPlaceholders = new Map();
    const layoutRel = Object.values(rels).find((r) => r.type.includes('slideLayout'));
    if (layoutRel) {
      const layoutPath = resolveZipPath(slidePath, layoutRel.target);
      const layoutFile = zip.file(layoutPath);
      if (layoutFile) {
        const layoutDoc = parseXml(await layoutFile.async('text'));
        const layoutRels = await readRels(zip, layoutPath);
        // Extract exact placeholder bounding boxes from slideLayout
        const layoutTree = findDescendant(layoutDoc, 'spTree');
        if (layoutTree) {
          for (const sp of localChildren(layoutTree, 'sp')) {
            const ph = firstChild(firstChild(firstChild(sp, 'nvSpPr'), 'nvPr'), 'ph');
            const xf = getTransform(firstChild(sp, 'spPr'));
            if (ph && xf) {
              const t = ph.getAttribute('type') || '';
              const idx = ph.getAttribute('idx') || '';
              if (t) {
                layoutPlaceholders.set(`${t}:${idx}`, xf);
                if (!layoutPlaceholders.has(t)) layoutPlaceholders.set(t, xf);
              }
            }
          }
        }
        if (!bgFill) {
          bgFill = extractBg(layoutDoc, layoutRels, layoutPath);
          if (!bgFill) {
            const masterRel = Object.values(layoutRels).find((r) => r.type.includes('slideMaster'));
            if (masterRel) {
              const masterPath = resolveZipPath(layoutPath, masterRel.target);
              const masterFile = zip.file(masterPath);
              if (masterFile) {
                const masterDoc = parseXml(await masterFile.async('text'));
                const masterRels = await readRels(zip, masterPath);
                bgFill = extractBg(masterDoc, masterRels, masterPath);
              }
            }
          }
        }
      }
    }

    let bgCss = `#${theme.bg1 || 'ffffff'}`;
    if (bgFill?.type === 'solid' || bgFill?.type === 'gradient') bgCss = bgFill.css;
    else if (bgFill?.type === 'image') bgCss = `url("${bgFill.url}") center/cover no-repeat`;

    const darkBg = isDarkCssColor(bgCss);
    const defaultTextColor = darkBg ? '#f8fafc' : `#${theme.tx1 || '111827'}`;

    const spTree = findDescendant(slideDoc, 'spTree');
    const outEls = [];
    const meta = { title: '' };
    const ctx = { slideW, slideH, emuToPx, ptToPx, theme, rels, mediaMap, slidePath, defaultTextColor, layoutPlaceholders };

    if (spTree) {
      renderNodeList(localChildren(spTree), ctx, null, outEls, meta);
    }

    // Speaker notes
    let notes = '';
    const notesRel = Object.values(rels).find((r) => r.type.includes('notesSlide'));
    if (notesRel) {
      const notesPath = resolveZipPath(slidePath, notesRel.target);
      const notesFile = zip.file(notesPath);
      if (notesFile) {
        const notesDoc = parseXml(await notesFile.async('text'));
        const texts = findAllDescendants(notesDoc, 't').map((n) => n.textContent).filter(Boolean);
        notes = texts.join(' ').trim();
      }
    }

    const html = `<div class="pptx-slide-canvas" style="width:${canvasW}px;height:${canvasH}px;background:${bgCss}">${outEls.join('')}</div>`;
    slides.push({
      index: i,
      title: meta.title || `Slide ${i + 1}`,
      html,
      notes,
      bgCss,
    });
  }

  return {
    name: fileName.replace(/\.pptx$/i, ''),
    width: canvasW,
    height: canvasH,
    slides,
  };
}
