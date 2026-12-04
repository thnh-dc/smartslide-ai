// Build script for Vercel (and local static bundle):
// Copies static HTML/CSS/JS/models and browser vendor runtimes (JSZip + MediaPipe Tasks Vision) into public/.
import { cp, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = join(ROOT, 'public');

await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, 'vendor', 'mediapipe'), { recursive: true });

const STATIC_FILES = [
  'index.html',
  'studio.html',
  'admin.html',
  'display.html',
  'styles.css',
  'home.css',
];

for (const f of STATIC_FILES) {
  await cp(join(ROOT, f), join(OUT, f));
}

await cp(join(ROOT, 'src'), join(OUT, 'src'), { recursive: true });
await cp(join(ROOT, 'models'), join(OUT, 'models'), { recursive: true });
await cp(join(ROOT, 'assets'), join(OUT, 'assets'), { recursive: true });
await cp(join(ROOT, 'assets', 'logo.png'), join(OUT, 'logo.png'));

// Copy JSZip browser bundle
await cp(
  join(ROOT, 'node_modules', 'jszip', 'dist', 'jszip.min.js'),
  join(OUT, 'vendor', 'jszip.min.js')
);

// Copy MediaPipe Tasks Vision bundle & WASM files
await cp(
  join(ROOT, 'node_modules', '@mediapipe', 'tasks-vision', 'vision_bundle.mjs'),
  join(OUT, 'vendor', 'mediapipe', 'vision_bundle.mjs')
);
await cp(
  join(ROOT, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm'),
  join(OUT, 'vendor', 'mediapipe', 'wasm'),
  { recursive: true }
);

console.log('SmartSlide build complete -> public/');
