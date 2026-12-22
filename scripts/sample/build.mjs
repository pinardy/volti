/**
 * Engraves public/sample.pdf from music.mjs. Only for when the sample changes, so its tools are no
 * dependencies of Volti: `npm i verovio playwright` in a folder elsewhere, then
 *
 *   node scripts/sample/build.mjs <that folder>
 */
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { SECTIONS } from './music.mjs';

const TITLE = 'A sample for the stand';
const COMPOSER = 'Beethoven, arranged for Volti';

const tools = createRequire(join(resolve(process.argv[2] ?? '.'), 'package.json'));
const { VerovioToolkit } = await import(tools.resolve('verovio/esm'));
const { default: createVerovioModule } = await import(tools.resolve('verovio/wasm'));
const { chromium } = tools('playwright');

/** Per bar, what is drawn around its notes. A slur or hairpin is written in the bar it starts in, once its end is known. */
const around = [];

/** One bar as MEI. `open` holds the slur, hairpin and tie that may run on into later bars. */
function measure(text, n, [beats, unit], last, open, extra) {
  let notes = '';
  around[n] = extra;
  let length = 0;
  let count = 0;
  let marks = [];
  for (const word of text.split(/ +/)) {
    let group = '';
    let short = 0;
    let slur = false;
    let triplet = false;
    for (const [token, mark, accid, letter, dur, tie] of word.matchAll(/!([^!]+)!|([\^_=]?)([A-Ga-gz])(\d?)(-?)|[(){}]/g)) {
      const id = `n${n}-${count}`;
      if (mark) marks.push(mark);
      else if (token === '(') slur = true;
      else if (token === ')') {
        around[open.slur.n] += `<slur startid="#${open.slur.id}" endid="#n${n}-${count - 1}"/>`;
        open.slur = null;
      } else if (token === '{') {
        triplet = true;
        // Numbers over the first bar of triplets are enough: the rest go the same way.
        open.triplets ??= n;
      }
      else if (letter) {
        const quavers = Number(dur || 1);
        const [value, dots] = { 1: [8], 2: [4], 3: [4, 1], 4: [2], 6: [2, 1], 8: [1] }[quavers];
        const shape = `xml:id="${id}" dur="${value}"${dots ? ' dots="1"' : ''}`;
        const pitch = `pname="${letter.toLowerCase()}" oct="${letter < 'a' ? 4 : 5}"${accid ? ` accid="${{ '^': 's', _: 'f', '=': 'n' }[accid]}"` : ''}`;
        const tied = open.tie ? (tie ? 'm' : 't') : tie ? 'i' : '';
        group += letter === 'z' ? `<rest ${shape}/>` : `<note ${shape} ${pitch}${tied && ` tie="${tied}"`}/>`;
        if (tied && letter === 'z') throw new Error(`Bar ${n}: a tie into a rest`);
        open.tie = !!tie;
        if (slur) open.slur = { id, n };
        for (const m of marks) {
          if (m === 'fermata') around[n] += `<fermata startid="#${id}" place="above"/>`;
          else if (m === '<' || m === '>') open.hairpin = { id, n, form: m === '<' ? 'cres' : 'dim' };
          else if (m === '.') {
            around[open.hairpin.n] += `<hairpin form="${open.hairpin.form}" startid="#${open.hairpin.id}" endid="#${id}" place="below"/>`;
            open.hairpin = null;
          } else around[n] += `<dynam startid="#${id}" place="below">${m}</dynam>`;
        }
        marks = [];
        slur = false;
        short += quavers === 1 ? 1 : 0;
        length += triplet ? (quavers * 2) / 3 : quavers;
        count++;
      }
    }
    const beamed = short > 1 ? `<beam>${group}</beam>` : group;
    notes += triplet ? `<tuplet num="3" numbase="2" num.place="above" bracket.visible="false"${n > open.triplets ? ' num.visible="false"' : ''}>${beamed}</tuplet>` : beamed;
  }
  if (Math.abs(length - (beats * 8) / unit) > 1e-6) throw new Error(`Bar ${n} has ${length} quavers: ${text}`);
  const right = last === 'end' ? ' right="end"' : last ? ' right="dbl"' : '';
  return `<measure n="${n}"${right}><staff n="1"><layer n="1">${notes}</layer></staff><!--${n}--></measure>`;
}

function mei() {
  let body = '';
  let n = 0;
  let meter;
  const open = {};
  for (const [s, section] of SECTIONS.entries()) {
    const { letter, heading, key, bars } = section;
    meter = section.meter ?? meter;
    if (s) body += `${section.meter || key ? `<scoreDef${key ? ` keysig="${key}"` : ''}${section.meter ? ` meter.count="${meter[0]}" meter.unit="${meter[1]}"` : ''}/>` : ''}`;
    const breaks = new Map();
    let at = 0;
    for (const size of section.systems) {
      if (size === 'page') breaks.set(at, '<pb/>');
      else {
        if (!breaks.has(at)) breaks.set(at, '<sb/>');
        at += size;
      }
    }
    if (at !== bars.length) throw new Error(`${heading}: ${at} bars in systems, ${bars.length} written`);
    // A break at the end of a section belongs before the next one's first bar.
    const after = breaks.get(at) ?? '';
    for (const [b, text] of bars.entries()) {
      n++;
      const marks = b ? '' : `<tempo tstamp="1" staff="1" place="above">${letter ? `<rend rend="box">${letter}</rend>\u2002 ` : ''}${heading}</tempo>`;
      if (n > 1 && breaks.has(b) && !(b === 0 && body.endsWith('<pb/>'))) body += breaks.get(b);
      body += measure(text, n, meter, b === bars.length - 1 && (s === SECTIONS.length - 1 ? 'end' : true), open, marks);
    }
    body += after;
  }
  if (open.slur || open.hairpin || open.tie) throw new Error(`Left open: ${JSON.stringify(open)}`);
  const [{ key, meter: first }] = SECTIONS;
  return `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.0"><meiHead><fileDesc><titleStmt><title>${TITLE}</title></titleStmt><pubStmt/></fileDesc></meiHead>
<music><body><mdiv><score><scoreDef keysig="${key}" meter.count="${first[0]}" meter.unit="${first[1]}">
<staffGrp><staffDef n="1" lines="5" clef.shape="G" clef.line="2"/></staffGrp></scoreDef>
<section>${body.replace(/<!--(\d+)-->/g, (_, bar) => around[bar])}</section></score></mdiv></body></music></mei>`;
}

const verovio = new VerovioToolkit(await createVerovioModule());
// A tenth of a millimetre to the unit: A4, with staves 7.4 mm high.
verovio.setOptions({ breaks: 'encoded', pageWidth: 1830, pageHeight: 2560, pageMarginTop: 0, pageMarginBottom: 0, pageMarginLeft: 30, pageMarginRight: 0, unit: 9.25, adjustPageHeight: true, header: 'none', footer: 'none', spacingSystem: 14, svgViewBox: true, mnumInterval: 0, minLastJustification: 0, barLineWidth: 0.35, staffLineWidth: 0.16 });
if (!verovio.loadData(mei())) throw new Error(verovio.getLog());
const log = verovio.getLog();
if (log) console.warn(log);

const pages = Array.from({ length: verovio.getPageCount() }, (_, p) => {
  const svg = verovio.renderToSVG(p + 1);
  const head = p
    ? `<header class="running"><span>${TITLE}</span><span>${p + 1}</span></header>`
    : `<header><h1>${TITLE}</h1><p>Variations on the Ode to Joy, for any treble instrument</p><p class="by">L. van Beethoven, Symphony No. 9 (1824)<br>arranged for Volti</p></header>`;
  const foot = p ? '' : '<footer>Made for trying things out: turn, mark, crop and delete it as you like. Free to copy and share.</footer>';
  return `<section>${head}<div class="music">${svg}</div>${foot}</section>`;
});
const html = `<!doctype html><meta charset="utf-8"><title>${TITLE}</title><style>
@page { size: A4; margin: 0 }
body { margin: 0; font: 11.5pt 'Liberation Serif', serif }
section { position: relative; box-sizing: border-box; width: 210mm; height: 297mm; padding: 13mm 15mm 12mm; overflow: hidden; break-after: page }
section:last-child { break-after: auto }
h1 { margin: 0; font-size: 25pt; font-weight: 400; text-align: center }
header p { margin: 1.5mm 0 0; font-style: italic; font-size: 13pt; text-align: center }
header p.by { margin: 4mm 0 3mm; font-style: normal; font-size: 11pt; text-align: right }
header.running { display: flex; justify-content: space-between; margin-bottom: 7mm; font-size: 10.5pt; font-style: italic }
.music > svg { display: block; width: 183mm; margin-left: -3mm; overflow: visible }
.music svg { overflow: visible }
.music text { font-family: 'Liberation Serif', serif }
footer { position: absolute; right: 0; bottom: 16mm; left: 0; font-size: 9.5pt; text-align: center }
</style>${pages.join('')}`;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html);
const printed = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: false });
await browser.close();

// The library shows the author as the composer.
const pdf = await PDFDocument.load(printed);
pdf.setTitle(TITLE);
pdf.setAuthor(COMPOSER);
pdf.setProducer('Volti');
pdf.setCreator('Verovio, scripts/sample');
const out = fileURLToPath(new URL('../../public/sample.pdf', import.meta.url));
await writeFile(out, await pdf.save({ useObjectStreams: true }));
console.log(`${out}: ${pdf.getPageCount()} pages`);
