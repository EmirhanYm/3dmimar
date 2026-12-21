// PDF okuyucu: vektör PDF'ten çizgileri, eğrileri ve yazıları katman bilgisiyle çıkarır.
// Çıktı birimi: PDF noktası (1/72 inç), y yukarı. Ölçek analizde bulunur.
// Dosya hiçbir sunucuya gönderilmez; her şey tarayıcıda çalışır.
import * as pdfjs from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs';

const OPS = pdfjs.OPS;
const PAINT = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke,
  OPS.closeFillStroke, OPS.closeEOFillStroke]);
const FILLS = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

// m1 uygulanır, sonra m2
const mul = (m1, m2) => [
  m1[0] * m2[0] + m1[1] * m2[2], m1[0] * m2[1] + m1[1] * m2[3],
  m1[2] * m2[0] + m1[3] * m2[2], m1[2] * m2[1] + m1[3] * m2[3],
  m1[4] * m2[0] + m1[5] * m2[2] + m2[4], m1[4] * m2[1] + m1[5] * m2[3] + m2[5]
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const hyp = Math.hypot;
const scaleOf = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

const hex = a => typeof a[0] === 'string' ? a[0] : '#' + [a[0], a[1], a[2]].map(v => (v & 255).toString(16).padStart(2, '0')).join('');

function bezier(p0, p1, p2, p3, n = 8) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
    ]);
  }
  return out;
}

/**
 * @param {ArrayBuffer|Uint8Array|string} src
 * @returns {Promise<{pages: Array<{width,height,layers:string[],paths:Array,texts:Array}>}>}
 * paths: {pts:[[x,y]..], closed, curve, layer, lw, fill, color, stroke, pattern, group}
 *   group: aynı boyama komutuna ait alt yolların ortak numarası (delikli dolgular için)
 * texts: {s, x, y, size, rot, layer, adv}   adv: yazının okuma yönündeki boyu
 */
export async function readPdf(src) {
  const doc = await pdfjs.getDocument(typeof src === 'string' ? src : { data: src }).promise;
  let oc = null;
  try { oc = await doc.getOptionalContentConfig(); } catch { /* katmansız PDF */ }
  const layerName = id => { try { return oc?.getGroup(id)?.name ?? null; } catch { return null; } };
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) pages.push(await readPage(await doc.getPage(p), layerName));
  return { pages };
}

async function readPage(page, layerName) {
  const vp = page.getViewport({ scale: 1 });
  const ol = await page.getOperatorList();
  const paths = [], texts = [], layersSeen = new Set();
  let ctm = [1, 0, 0, 1, 0, 0], lw = 1, color = '#000000', stroke = '#000000', pattern = false;
  const stack = [], formStack = [], mcStack = [];
  let pending = null;           // boyanmayı bekleyen yol
  let groupNo = 0;
  let tm = [1, 0, 0, 1, 0, 0], lm = [1, 0, 0, 1, 0, 0], fontSize = 1, leading = 0;
  const layer = () => { for (let i = mcStack.length - 1; i >= 0; i--) if (mcStack[i]) return mcStack[i]; return null; };

  const { fnArray: fn, argsArray: args } = ol;
  for (let i = 0; i < fn.length; i++) {
    const op = fn[i], a = args[i];
    switch (op) {
      case OPS.save: stack.push([ctm, lw, color, stroke, pattern]); break;
      case OPS.restore: if (stack.length) [ctm, lw, color, stroke, pattern] = stack.pop(); break;
      case OPS.transform: ctm = mul(a, ctm); break;
      case OPS.paintFormXObjectBegin: formStack.push(ctm); if (a?.[0]) ctm = mul(a[0], ctm); break;
      case OPS.paintFormXObjectEnd: if (formStack.length) ctm = formStack.pop(); break;
      case OPS.setLineWidth: lw = a[0]; break;
      case OPS.setGState: for (const [k, v] of a[0] || []) if (k === 'LW') lw = v; break;
      case OPS.setFillRGBColor: color = hex(a); pattern = false; break;
      case OPS.setStrokeRGBColor: stroke = hex(a); break;
      case OPS.setFillColorN: pattern = a[0] === 'TilingPattern'; break;
      case OPS.beginMarkedContentProps: {
        const props = a[1];
        const name = a[0] === 'OC' && props && props.id ? layerName(props.id) : null;
        mcStack.push(name); if (name) layersSeen.add(name); break;
      }
      case OPS.beginMarkedContent: mcStack.push(null); break;
      case OPS.endMarkedContent: mcStack.pop(); break;
      case OPS.constructPath: {
        const [ops, coords] = a;
        const subs = pending || [];
        let cur = null, start = null, k = 0;
        for (const o of ops) {
          if (o === OPS.moveTo) { const pt = apply(ctm, coords[k], coords[k + 1]); k += 2; cur = { pts: [pt], closed: false, curve: false }; subs.push(cur); start = pt; }
          else if (o === OPS.lineTo) { const pt = apply(ctm, coords[k], coords[k + 1]); k += 2; if (!cur) { cur = { pts: [pt], closed: false, curve: false }; subs.push(cur); } else cur.pts.push(pt); }
          else if (o === OPS.curveTo || o === OPS.curveTo2 || o === OPS.curveTo3) {
            const p0 = cur ? cur.pts[cur.pts.length - 1] : [0, 0];
            let c1, c2, e;
            if (o === OPS.curveTo) { c1 = [coords[k], coords[k + 1]]; c2 = [coords[k + 2], coords[k + 3]]; e = [coords[k + 4], coords[k + 5]]; k += 6; }
            else if (o === OPS.curveTo2) { c2 = [coords[k], coords[k + 1]]; e = [coords[k + 2], coords[k + 3]]; k += 4; }
            else { c1 = [coords[k], coords[k + 1]]; e = [coords[k + 2], coords[k + 3]]; k += 4; }
            e = apply(ctm, ...e); c1 = c1 ? apply(ctm, ...c1) : p0; c2 = c2 ? apply(ctm, ...c2) : e;
            if (!cur) { cur = { pts: [p0], closed: false, curve: true }; subs.push(cur); }
            cur.pts.push(...bezier(p0, c1, c2, e)); cur.curve = true;
          }
          else if (o === OPS.closePath) { if (cur) { cur.closed = true; if (start) cur.pts.push(start); } }
          else if (o === OPS.rectangle) {
            const [x, y, w, h] = coords.slice(k, k + 4); k += 4;
            const r = [apply(ctm, x, y), apply(ctm, x + w, y), apply(ctm, x + w, y + h), apply(ctm, x, y + h)];
            subs.push({ pts: [...r, r[0]], closed: true, curve: false, rect: true }); cur = null;
          }
        }
        pending = subs; break;
      }
      case OPS.endPath: case OPS.clip: case OPS.eoClip: pending = null; break;
      case OPS.beginText: tm = [1, 0, 0, 1, 0, 0]; lm = [1, 0, 0, 1, 0, 0]; break;
      case OPS.setFont: fontSize = a[1]; break;
      case OPS.setLeading: leading = a[0]; break;
      case OPS.setTextMatrix: tm = lm = a.slice(); break;
      case OPS.moveText: lm = mul([1, 0, 0, 1, a[0], a[1]], lm); tm = lm; break;
      case OPS.setLeadingMoveText: leading = -a[1]; lm = mul([1, 0, 0, 1, a[0], a[1]], lm); tm = lm; break;
      case OPS.nextLine: lm = mul([1, 0, 0, 1, 0, -leading], lm); tm = lm; break;
      case OPS.showText: case OPS.showSpacedText: case OPS.nextLineShowText: case OPS.nextLineSetSpacingShowText: {
        const glyphs = op === OPS.nextLineSetSpacingShowText ? a[2] : a[0];
        const s = (glyphs || []).map(g => (g && typeof g === 'object') ? (g.unicode ?? '') : (typeof g === 'number' && g < -200 ? ' ' : '')).join('');
        if (!s.trim()) break;
        const m = mul(tm, ctm);
        const [x, y] = apply(m, 0, 0);
        const adv = (glyphs || []).reduce((w, g) => w + (g && typeof g === 'object' ? (g.width || 0) : typeof g === 'number' ? -g : 0), 0) / 1000 * fontSize * hyp(m[0], m[1]);
        texts.push({ s: s.trim(), adv, x, y, size: fontSize * scaleOf(m), rot: Math.atan2(m[1], m[0]), layer: layer() });
        break;
      }
      default:
        if (PAINT.has(op) && pending) {
          const L = layer(), group = ++groupNo;
          for (const sp of pending) if (sp.pts.length >= 2) paths.push({ ...sp, layer: L, lw: lw * scaleOf(ctm), fill: FILLS.has(op), color, stroke, pattern, group });
          pending = null;
        }
    }
  }
  return { width: vp.width, height: vp.height, layers: [...layersSeen], paths, texts };
}
