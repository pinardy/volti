import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { StaticInk, isHighlight } from './components/Ink';
import { cleanPart } from './cleanUp';
import { download, isDismissed, sharesFiles } from './files';
import type { Box } from './geometry';
import { caption, pictureName, pictureSize, placeBy, type PictureSize } from './passage';
import { useStore } from './store';
import type { ImageItem, Item } from './types';
import { isWhiteout, paintWhiteout } from './whiteout';

/**
 * A few bars sent as a picture, with the markings on them, to someone who does not have the score
 * in Volti: the rest of the desk, a teacher. The picture goes to the share sheet on a tablet or a
 * phone, and to the downloads and the clipboard elsewhere.
 */

/** The offer to send stays this long: time to read both things the copy is good for, and to reach the button. */
export const SEND_MS = 10_000;

export interface Passage {
  scoreId: string;
  page: number;
  /** The page's size and the box that was drawn on it, in points. */
  pt: { w: number; h: number };
  box: Box;
  /** The page's markings as shown: hidden layers left out, at this score's marking size. */
  items: Item[];
  /** Screen pixels to a point of the page, as the page is shown now. */
  onScreen: number;
  /** Draws a part of the printed page on white, `scale` pixels to a point. */
  sheet(scoreId: string, page: number, box: Box, scale: number): Promise<HTMLCanvasElement>;
}

interface Picture {
  blob: Blob;
  name: string;
  title: string;
}

/** What is on the page to help the player, not to be read by someone else: a note's icon, greyed-out bars, bars brought forward. */
const isForPlayer = (item: Item) => item.type === 'note' || item.type === 'cut' || item.type === 'carry';

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('A part of the picture could not be drawn.'));
    img.src = src;
  });

interface Layer {
  /** A picture of the layer's markings, as SVG. */
  svg: string;
  /** Highlighting, which lets the print show through. */
  highlight: boolean;
}

/**
 * Markings drawn the way the screen draws them (see StaticInk), group by group: each of the
 * screen's layers comes back as a picture of the box alone, `width` by `height` pixels.
 */
function inkLayers(groups: Item[][], pt: Passage['pt'], box: Box, width: number, height: number): Layer[][] {
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(
        groups.map((items, n) => (
          <div key={n}>
            <StaticInk items={items} w={pt.w} h={pt.h} />
          </div>
        )),
      ),
    );
    return groups.map((items, n) => {
      const drawn = [...host.children[n].querySelectorAll('svg')];
      if (items.length && !drawn.length) throw new Error('A marking could not be drawn.');
      return drawn
        .filter((svg) => svg.childElementCount)
        .map((svg) => {
          const highlight = svg.classList.contains('ink-highlight');
          // On its own, away from the app's style sheet, and showing the box only: what lies across its edge is cut off there.
          svg.removeAttribute('class');
          svg.removeAttribute('style');
          svg.setAttribute('viewBox', `${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0}`);
          svg.setAttribute('width', String(width));
          svg.setAttribute('height', String(height));
          svg.setAttribute('preserveAspectRatio', 'none');
          return { svg: new XMLSerializer().serializeToString(svg), highlight };
        });
    });
  } finally {
    root.unmount();
  }
}

/** The score's name and the page, in a plain strip under the passage. */
function writeCaption(ctx: CanvasRenderingContext2D, words: { name: string; where: string }, { width, height, strip, text }: PictureSize) {
  ctx.fillStyle = '#f3f3f1';
  ctx.fillRect(0, height, width, strip);
  ctx.fillStyle = '#d4d4d0';
  ctx.fillRect(0, height, width, Math.max(1, Math.round(text / 16)));
  const pad = Math.round(text * 0.7);
  const room = width - pad * 2;
  const font = (px: number) => `${px}px Helvetica, Arial, sans-serif`;
  ctx.font = font(text);
  let line = words.name + words.where;
  // Too long for a narrow picture: smaller writing first, and then the name loses its end, never the page.
  const wide = ctx.measureText(line).width;
  if (wide > room) ctx.font = font(Math.max(text * 0.7, (text * room) / wide));
  const name = Array.from(words.name);
  while (name.length > 1 && ctx.measureText(line).width > room) {
    name.pop();
    line = `${name.join('').trimEnd()}…${words.where}`;
  }
  ctx.fillStyle = '#2b2b2b';
  ctx.textBaseline = 'middle';
  ctx.fillText(line, pad, height + strip / 2 + 1, room);
}

/** The boxed part of the printed page on white paper, with every marking that shows in it, and a caption under it. */
async function makePicture({ scoreId, page, pt, box: drawn, items, onScreen, sheet }: Passage): Promise<Picture> {
  const score = useStore.getState().scores[scoreId];
  // A box dragged past the edge of the page ends at the edge.
  const box = { x0: Math.max(0, drawn.x0), y0: Math.max(0, drawn.y0), x1: Math.min(pt.w, drawn.x1), y1: Math.min(pt.h, drawn.y1) };
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (!score || w < 1 || h < 1) throw new Error('There is nothing in the box.');
  const size = pictureSize(w, h, onScreen);
  const { scale, width, height, strip } = size;

  // Highlighting lies under everything else, as on screen. Pictures pasted earlier are drawn here, in their turn among
  // the other markings: a browser may draw a picture that is inside another picture too late or not at all.
  const shown = items.filter((item) => !isForPlayer(item) && !isWhiteout(item));
  const groups: Item[][] = [shown.filter(isHighlight), []];
  const pasted = new Map<number, ImageItem>();
  for (const item of shown.filter((i) => !isHighlight(i))) {
    if (item.type !== 'image') groups[groups.length - 1].push(item);
    else if (item.x < box.x1 && item.x + item.w > box.x0 && item.y < box.y1 && item.y + item.h > box.y0) {
      pasted.set(groups.length, item);
      groups.push([]);
    }
  }
  const layers = inkLayers(groups, pt, box, w * scale, h * scale);

  const canvas = document.createElement('canvas');
  const paper = await sheet(scoreId, page, box, scale);
  // A faint copy goes out as it is read here: cleaned up.
  cleanPart(scoreId, page, paper);
  // What is whited out is blank in the picture too: painted onto the page itself, so it lies under highlighting and all else, as on screen.
  paintWhiteout(paper, items, box, scale);
  try {
    canvas.width = width;
    canvas.height = height + strip;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(paper, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    for (const [n, group] of layers.entries()) {
      const picture = pasted.get(n);
      if (picture) ctx.drawImage(await loadImage(picture.src), (picture.x - box.x0) * scale, (picture.y - box.y0) * scale, picture.w * scale, picture.h * scale);
      for (const layer of group) {
        const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(layer.svg)}`);
        // The look of .ink-highlight in ink.css.
        ctx.globalAlpha = layer.highlight ? 0.55 : 1;
        ctx.globalCompositeOperation = layer.highlight ? 'multiply' : 'source-over';
        ctx.drawImage(img, 0, 0, w * scale, h * scale);
      }
    }
    ctx.restore();
    const words = caption(score.name, page, placeBy(score.places ?? [], page, box));
    writeCaption(ctx, words, size);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The picture could not be saved.');
    return { blob, name: pictureName(score.name, page), title: words.name + words.where };
  } finally {
    paper.width = paper.height = 0;
    canvas.width = canvas.height = 0;
  }
}

/** Put the picture on the device's clipboard, to paste into a chat or a mail. Not every browser lets a page do that. */
async function copyPicture(blob: Blob): Promise<boolean> {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false;
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    return true;
  } catch {
    return false;
  }
}

/** Hand the picture over. Called straight from a tap where it can be, because a share sheet and the clipboard only open for one. */
async function deliver(picture: Picture, again = false): Promise<void> {
  const { showToast } = useStore.getState();
  const file = new File([picture.blob], picture.name, { type: picture.blob.type });
  if (sharesFiles(file)) {
    try {
      await navigator.share({ files: [file], title: picture.title });
      return;
    } catch (error) {
      // Choosing nobody to send it to is not a failure.
      if (isDismissed(error)) return;
      // The tap was too long ago for the browser, because the picture was not ready: a new tap sends it.
      if (!again && error instanceof DOMException && error.name === 'NotAllowedError') {
        return showToast('The picture is ready.', { label: 'Send', run: () => void deliver(picture, true) }, SEND_MS);
      }
    }
  }
  try {
    const copying = copyPicture(picture.blob);
    download(picture.blob, picture.name);
    showToast((await copying) ? 'Picture saved to your downloads, and copied.' : 'Picture saved to your downloads.');
  } catch {
    showToast('The picture could not be sent or saved.');
  }
}

const FAILED = 'A picture of these bars could not be made.';

/**
 * Begin making the picture of a passage, and return what the Send button does. The picture is
 * begun before anyone asks for it so that it is there when Send is tapped: making it takes a
 * moment, and the share sheet opens only straight from a tap.
 */
export function sendBars(passage: Passage): () => void {
  let picture: Picture | null = null;
  let failed = false;
  // A moment later, so that the message which says the bars are copied is on screen first.
  const made = new Promise((resolve) => setTimeout(resolve))
    .then(() => makePicture(passage))
    .then(
      (p) => (picture = p),
      () => void (failed = true),
    );
  return () => {
    const { showToast } = useStore.getState();
    if (picture) return void deliver(picture);
    if (failed) return showToast(FAILED);
    showToast('Making the picture…', undefined, 60_000);
    const waiting = useStore.getState().toast;
    void made.then((p) => {
      if (useStore.getState().toast === waiting) useStore.setState({ toast: null });
      if (p) void deliver(p);
      else showToast(FAILED);
    });
  };
}
