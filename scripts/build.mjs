// Builds the bundled parts of the extension and copies the fonts it ships with.
import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

// In-browser AI model (offscreen document).
await build({
  entryPoints: ['extension-src/offscreen.js'],
  bundle: true, format: 'esm', platform: 'browser',
  outfile: 'extension/dist/offscreen.js',
  logLevel: 'info',
});

// Clean view (injected into pages).
await build({
  entryPoints: ['extension-src/reader.js'],
  bundle: true, format: 'iife', platform: 'browser', minify: true,
  loader: { '.css': 'text' },
  banner: { js: '/* Rewebber clean view. Includes Mozilla Readability (Apache-2.0): https://github.com/mozilla/readability */' },
  outfile: 'extension/dist/reader.js',
  logLevel: 'info',
});

// Fonts (SIL Open Font License): Cyrillic and Latin subsets only.
const FONTS = {
  '@fontsource-variable/literata': [
    'literata-cyrillic-opsz-normal.woff2', 'literata-latin-opsz-normal.woff2',
    'literata-cyrillic-wght-italic.woff2', 'literata-latin-wght-italic.woff2',
  ],
  '@fontsource-variable/onest': ['onest-cyrillic-wght-normal.woff2', 'onest-latin-wght-normal.woff2'],
};
await mkdir('extension/fonts', { recursive: true });
for (const [pkg, files] of Object.entries(FONTS)) {
  for (const f of files) await copyFile(`node_modules/${pkg}/files/${f}`, `extension/fonts/${f}`);
  const family = pkg.split('/')[1];
  await copyFile(`node_modules/${pkg}/LICENSE`, `extension/fonts/LICENSE-${family}.txt`);
}
console.log('fonts copied to extension/fonts');
