import { createRequire } from 'node:module';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFPage } from 'pdf-lib';
import { drag, expect, exportPdf, menuItem, openScore, stopAnnotating, storedItems, storedScore, strokes, take, test, turn } from './helpers';

/** The words on a page of a PDF. */
async function words(bytes: Uint8Array, n: number) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const fonts = createRequire(import.meta.url).resolve('pdfjs-dist/package.json').replace('package.json', 'standard_fonts/');
  const task = getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: fonts, verbosity: 0 });
  const content = await (await (await task.promise).getPage(n)).getTextContent();
  await task.destroy();
  return content.items.flatMap((i) => ('str' in i ? [i.str] : []));
}
const notes = (page: PDFPage) =>
  (page.node.Annots()?.asArray() ?? [])
    .map((ref) => page.doc.context.lookup(ref, PDFDict))
    .filter((a) => a.lookup(PDFName.of('Subtype')) === PDFName.of('Text'))
    .map((a) => ({
      text: a.lookup(PDFName.of('Contents'), PDFHexString).decodeText(),
      rect: a.lookup(PDFName.of('Rect'), PDFArray).asArray().map((n) => (n as PDFNumber).asNumber()),
    }));
/** How see-through the things drawn on a page may be. */
const opacities = (page: PDFPage) => {
  const states = page.node.Resources()?.lookupMaybe(PDFName.of('ExtGState'), PDFDict);
  return (states?.keys() ?? []).map((key) => states!.lookup(key, PDFDict).lookupMaybe(PDFName.of('ca'), PDFNumber)?.asNumber());
};

test('an exported page holds notes as real PDF notes, and faint lines as faint', async ({ page }) => {
  await openScore(page);
  await take(page, 'p');
  await page.locator('.palette').getByRole('button', { name: 'Pen' }).click();
  await page.getByRole('slider', { name: 'Pen opacity' }).fill('0.4');
  await page.keyboard.press('Escape');
  await expect(page.locator('.size-picker')).toHaveCount(0);
  await drag(page, [450, 750], [700, 820]);
  await take(page, 'n');
  await page.mouse.click(640, 260);
  await expect(page.locator('.note-card textarea')).toBeFocused();
  await page.keyboard.type('Changed Überraschung');
  await page.keyboard.press('Escape');
  await stopAnnotating(page);
  await expect.poll(async () => (await storedItems(page, 1)).length).toBe(2);
  const [, note] = await storedItems(page, 1);

  const { name, bytes } = await exportPdf(page, 'current');
  expect(name).toBe('score (annotated, page 1).pdf');
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(1);
  const [exported] = pdf.getPages();
  expect(exported.getSize()).toEqual({ width: 595, height: 842 });
  expect(opacities(exported)).toEqual([0.4]);
  const [found] = notes(exported);
  expect(found.text).toBe('Changed Überraschung');
  // A PDF counts from the bottom of the page.
  const { x, y } = note as { x: number; y: number };
  expect((found.rect[0] + found.rect[2]) / 2).toBeCloseTo(x, 0);
  expect((found.rect[1] + found.rect[3]) / 2).toBeCloseTo(842 - y, 0);
});

test('the whole score can be exported, with every line of the text written on it', async ({ page }) => {
  await openScore(page);
  await take(page, 't');
  await page.mouse.click(200, 1000);
  await expect(page.locator('textarea.text-editor')).toBeFocused();
  await page.keyboard.type('pizz. here');
  await page.keyboard.press('Enter');
  await page.keyboard.type('then arco');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('textarea.text-editor')).toHaveCount(0);
  await stopAnnotating(page);
  await expect.poll(async () => (await storedItems(page, 1)).length).toBe(1);

  const { name, bytes } = await exportPdf(page, 'all');
  expect(name).toBe('score (annotated).pdf');
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(24);
  expect(await words(bytes, 1)).toEqual(expect.arrayContaining(['Suite No. 1', 'pizz. here', 'then arco']));
  expect(await words(bytes, 2)).not.toContain('pizz. here');
});

test('what is cut is greyed out in the copy', async ({ page }) => {
  await openScore(page);
  await take(page, 'c');
  await drag(page, [80, 200], [700, 420]);
  await turn(page, 'ArrowRight', '2');
  await page.getByRole('button', { name: 'Cut all of page 2' }).click();
  await expect(page.getByRole('button', { name: 'Play page 2 again' })).toBeVisible();
  await stopAnnotating(page);
  await expect.poll(async () => (await storedScore(page)).cutPages).toEqual([2]);
  const pages = (await PDFDocument.load((await exportPdf(page, 'all')).bytes)).getPages();
  expect(pages.slice(0, 3).map(opacities)).toEqual([[0.76], [0.76], []]);
});

test('printing puts the chosen pages, and only those, on paper', async ({ page }) => {
  await openScore(page);
  await take(page, 'p');
  await drag(page, [200, 300], [600, 420]);
  await expect(strokes(page)).toHaveCount(1);
  await stopAnnotating(page);
  await page.evaluate(() => {
    const w = window as unknown as { printed: number };
    w.printed = 0;
    window.print = () => {
      w.printed++;
    };
  });
  await menuItem(page, 'Print');
  await page.getByRole('spinbutton', { name: 'First page' }).fill('1');
  await page.getByRole('spinbutton', { name: 'Last page' }).fill('3');
  await page.locator('.menu-export').getByRole('button', { name: 'Print' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed), { timeout: 30_000 }).toBe(1);

  // What the browser would send to the printer.
  const paper = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true, printBackground: false }));
  expect(paper.getPageCount()).toBe(3);
  for (const sheet of paper.getPages()) {
    const pictures = sheet.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
    expect(pictures.keys()).toHaveLength(1);
    expect(sheet.getWidth()).toBeLessThan(sheet.getHeight());
  }
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await turn(page, 'ArrowRight', '2');
});
