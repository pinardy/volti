// Copies the PDF.js runtime assets (fonts, character maps, image decoders) and the
// face-tracking models into public/ so the app never needs a CDN at runtime.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'pdfjs-dist');
const dest = join(root, 'public', 'pdfjs');

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(join(src, dir), join(dest, dir), { recursive: true });
}
console.log('PDF.js assets copied to public/pdfjs');

// Face-tracking models for head-turn page turns (only fetched when that is switched on).
const models = join(root, 'public', 'models');
rmSync(models, { recursive: true, force: true });
mkdirSync(models, { recursive: true });
const faceModels = join(root, 'node_modules', '@vladmandic', 'face-api', 'model');
for (const name of ['tiny_face_detector_model', 'face_landmark_68_tiny_model']) {
  cpSync(join(faceModels, `${name}-weights_manifest.json`), join(models, `${name}-weights_manifest.json`));
  cpSync(join(faceModels, `${name}.bin`), join(models, `${name}.bin`));
}
console.log('Face models copied to public/models');
