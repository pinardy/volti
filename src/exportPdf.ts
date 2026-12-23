import {
  LineCapStyle,
  LineJoinStyle,
  PDFDocument,
  PDFHexString,
  PDFName,
  StandardFonts,
  appendQuadraticCurve,
  closePath,
  fill,
  setFillingColor,
  concatTransformationMatrix,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingColor,
  stroke,
  type PDFFont,
  type PDFOperator,
  type PDFPage,
} from 'pdf-lib';
import { checkItems } from './check';
import { getAllItems, getFile } from './db';
import { saveFile } from './files';
import { TEXT_LINE, hasPressure, inkOutline } from './geometry';
import { loadDoc } from './pdf';
import { STAMP_BY_KIND, stampFontCss, stampStrokeWidth } from './stamps';
import { tempoShape } from './tempo';
import { PAPER_WHITE } from './tools';
import { layerOf, layersOf, scaleMarks, type Item, type Score, wholeCut } from './types';
import { bottomUp, isWhiteout } from './whiteout';

function color(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function smoothPath(p: number[]): PDFOperator[] {
  const ops = [moveTo(p[0], p[1])];
  if (p.length < 4) return [...ops, lineTo(p[0] + 0.01, p[1])];
  for (let i = 2; i < p.length - 2; i += 2) {
    ops.push(appendQuadraticCurve(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2));
  }
  ops.push(lineTo(p[p.length - 2], p[p.length - 1]));
  return ops;
}

function strokeOps(points: number[], hex: string, width: number, smooth: boolean): PDFOperator[] {
  const path: PDFOperator[] = smooth ? smoothPath(points) : [];
  if (!smooth) for (let i = 0; i < points.length; i += 2) path.push((i ? lineTo : moveTo)(points[i], points[i + 1]));
  return [setStrokingColor(color(hex)), setLineWidth(width), setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round), ...path, stroke()];
}

/** Characters outside the built-in fonts' range (e.g. Chinese) are drawn as an image instead. */
function encodable(font: PDFFont, text: string) {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

async function drawTextAsImage(pdf: PDFDocument, page: PDFPage, text: string, x: number, baseline: number, size: number, hex: string, css: { fontFamily: string; fontWeight?: number; fontStyle?: string }, centred: boolean) {
  const k = 4;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `${css.fontStyle ?? 'normal'} ${css.fontWeight ?? 400} ${size * k}px ${css.fontFamily}`;
  ctx.font = font;
  const width = Math.ceil(ctx.measureText(text).width) + 8;
  canvas.width = width;
  canvas.height = Math.ceil(size * k * 1.5);
  ctx.font = font;
  ctx.fillStyle = hex;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 4, size * k * 1.1);
  const image = await pdf.embedPng(canvas.toDataURL('image/png'));
  const w = canvas.width / k;
  const h = canvas.height / k;
  const left = (centred ? x - w / 2 : x) - 4 / k;
  // The page is drawn in a y-down space; flip locally so the image is upright.
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, left, baseline - size * 1.1 + h));
  page.drawImage(image, { x: 0, y: 0, width: w, height: h });
  page.pushOperators(popGraphicsState());
}

async function drawText(pdf: PDFDocument, page: PDFPage, font: PDFFont, text: string, x: number, baseline: number, size: number, hex: string, css: { fontFamily: string; fontWeight?: number; fontStyle?: string }, centred: boolean) {
  if (!encodable(font, text)) return drawTextAsImage(pdf, page, text, x, baseline, size, hex, css, centred);
  const left = centred ? x - font.widthOfTextAtSize(text, size) / 2 : x;
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, left, baseline));
  page.drawText(text, { x: 0, y: 0, size, font, color: color(hex) });
  page.pushOperators(popGraphicsState());
}

export type PageRange = { from: number; to: number };

/** Build a copy of the score's PDF with every annotation drawn into it, optionally of only some pages. */
export async function buildAnnotatedPdf(score: Score, range?: PageRange): Promise<Uint8Array> {
  const bytes = await getFile(score.id);
  if (!bytes) throw new Error('The file for this score is no longer stored on this device.');
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const reader = await loadDoc(score.id);
  const helvetica = await pdf.embedFont(StandardFonts.Helvetica);
  const fonts = {
    sans: await pdf.embedFont(StandardFonts.HelveticaBold),
    serif: await pdf.embedFont(StandardFonts.TimesRomanBold),
    'serif-italic': await pdf.embedFont(StandardFonts.TimesRomanBoldItalic),
  };
  const pages = pdf.getPages();
  // Only the layers that are showing go into the copy.
  const hidden = new Set(layersOf(score).filter((l) => !l.visible).map((l) => l.id));

  // One damaged marking must not stop the rest of the score from being exported or printed.
  const records = (await getAllItems(score.id)).map(({ page, items }) => ({ page, items: checkItems(items).items }));
  for (const page of score.cutPages ?? []) if (!records.some((r) => r.page === page)) records.push({ page, items: [] });
  for (const record of records) {
    const page = pages[record.page - 1];
    const cut = score.cutPages?.includes(record.page);
    if (!page || (!record.items.length && !cut)) continue;
    if (range && (record.page < range.from || record.page > range.to)) continue;

    // Annotations are stored in the upright, y-down space PDF.js displays.
    // Invert that view transform so they land correctly on rotated or cropped pages too.
    const [a, b, c, d, e, f] = (await reader.getPage(record.page)).getViewport({ scale: 1 }).transform;
    const det = a * d - b * c;
    // One see-through setting for each combination in use on the page.
    const seeThrough = new Map<string, PDFName>();
    const fade = (opacity: number, multiply: boolean) => {
      const key = `${opacity}:${multiply}`;
      if (!seeThrough.has(key)) seeThrough.set(key, page.node.newExtGState('Volti', pdf.context.obj({ Type: 'ExtGState', CA: opacity, ca: opacity, BM: PDFName.of(multiply ? 'Multiply' : 'Normal') })));
      return setGraphicsState(seeThrough.get(key)!);
    };
    const toPdf = (x: number, y: number) => [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det];

    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det));
    const shown = scaleMarks(record.items.filter((i) => !hidden.has(layerOf(i))), score.markScale ?? 1);
    // As on screen: white-out over the printed page, then the highlighting, then everything else.
    const ordered: Item[] = bottomUp([...shown.filter((i) => i.type === 'stroke' && i.tool === 'highlighter'), ...shown.filter((i) => !(i.type === 'stroke' && i.tool === 'highlighter'))]);
    if (cut) {
      const { width, height } = (await reader.getPage(record.page)).getViewport({ scale: 1 });
      ordered.push(wholeCut(width, height));
    }
    for (const item of ordered) {
      if (isWhiteout(item)) {
        // Paper white and never see-through, whatever colour or opacity the marking came with.
        page.pushOperators(pushGraphicsState(), ...strokeOps(item.points, PAPER_WHITE, item.width, !item.straight), popGraphicsState());
      } else if (item.type === 'stroke') {
        page.pushOperators(pushGraphicsState());
        if (item.tool === 'highlighter') page.pushOperators(fade(0.55 * (item.opacity ?? 1), true));
        else if (item.opacity !== undefined) page.pushOperators(fade(item.opacity, false));
        if (hasPressure(item)) {
          // Pressure strokes are filled outlines, exactly as drawn on screen.
          const poly = inkOutline(item.points, item.pressure!, item.width);
          if (poly.length > 2) {
            page.pushOperators(setFillingColor(color(item.color)), moveTo(poly[0][0], poly[0][1]), ...poly.slice(1).map(([x, y]) => lineTo(x, y)), closePath(), fill());
          }
        } else page.pushOperators(...strokeOps(item.points, item.color, item.width, !item.straight));
        page.pushOperators(popGraphicsState());
      } else if (item.type === 'carry') {
        // A help for turning pages on screen: nothing to print.
        continue;
      } else if (item.type === 'cut') {
        const { x, y, w, h } = item;
        page.pushOperators(pushGraphicsState(), fade(0.76, false), setFillingColor(color('#ffffff')), moveTo(x, y), lineTo(x + w, y), lineTo(x + w, y + h), lineTo(x, y + h), closePath(), fill(), popGraphicsState());
        for (const line of [[x, y, x + w, y, x + w, y + h, x, y + h, x, y, x + w, y + h], [x, y + h, x + w, y]]) page.pushOperators(pushGraphicsState(), ...strokeOps(line, '#7d828b', 1, false), popGraphicsState());
      } else if (item.type === 'image') {
        const image = await pdf.embedPng(item.src);
        // Flip locally so the picture is upright in the page's y-down space.
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, item.x, item.y + item.h));
        page.drawImage(image, { x: 0, y: 0, width: item.w, height: item.h });
        page.pushOperators(popGraphicsState());
      } else if (item.type === 'text') {
        for (const [n, line] of item.text.split('\n').entries()) {
          if (line) await drawText(pdf, page, helvetica, line, item.x, item.y + n * item.size * TEXT_LINE, item.size, item.color, { fontFamily: 'Helvetica, Arial, sans-serif' }, false);
        }
      } else if (item.type === 'note') {
        // A real PDF note, which other readers show as an icon that opens.
        const [ax, ay] = toPdf(item.x - item.size / 2, item.y - item.size / 2);
        const [bx, by] = toPdf(item.x + item.size / 2, item.y + item.size / 2);
        const note = pdf.context.obj({ Type: 'Annot', Subtype: 'Text', Name: 'Note', F: 4, C: [1, 0.87, 0.35], Rect: [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)] });
        note.set(PDFName.of('Contents'), PDFHexString.fromText(item.text));
        page.node.addAnnot(pdf.context.register(note));
      } else if (item.type === 'tempo') {
        // As on screen, without the ring that says it can be tapped. The note is drawn as a shape: the font has none.
        const shape = tempoShape(item);
        for (const outline of [shape.head, shape.stem]) {
          page.pushOperators(pushGraphicsState(), setFillingColor(color(item.color)), moveTo(outline[0], outline[1]));
          for (let i = 2; i < outline.length; i += 2) page.pushOperators(lineTo(outline[i], outline[i + 1]));
          page.pushOperators(closePath(), fill(), popGraphicsState());
        }
        await drawText(pdf, page, helvetica, shape.text, shape.textX, shape.baseline, shape.size, item.color, { fontFamily: 'Helvetica, Arial, sans-serif' }, false);
      } else {
        const def = STAMP_BY_KIND[item.kind];
        if (!def) continue;
        if (def.text) {
          const size = item.size * (def.scale ?? 1);
          await drawText(pdf, page, fonts[def.font ?? 'sans'], def.text, item.x, item.y + size * 0.33, size, item.color, stampFontCss(def.font), true);
        } else {
          for (const line of def.lines ?? []) {
            const points = line.map((n, i) => n * item.size + (i % 2 ? item.y : item.x));
            page.pushOperators(pushGraphicsState(), ...strokeOps(points, item.color, stampStrokeWidth(item.size), false), popGraphicsState());
          }
        }
      }
    }
    page.pushOperators(popGraphicsState());
  }
  if (range) {
    // From the end, so the earlier pages keep their indexes while we go.
    for (let i = pages.length - 1; i >= 0; i--) if (i + 1 < range.from || i + 1 > range.to) pdf.removePage(i);
  }
  return pdf.save();
}

export async function exportAnnotatedPdf(score: Score, range?: PageRange) {
  const whole = !range || (range.from <= 1 && range.to >= score.pageCount);
  const bytes = await buildAnnotatedPdf(score, whole ? undefined : range);
  const pages = whole ? '' : range.from === range.to ? `, page ${range.from}` : `, pages ${range.from}-${range.to}`;
  await saveFile(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${score.name} (annotated${pages}).pdf`);
}
