import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

// Community attachments are opened with file://. Bundle the actual application,
// all sample modules and fonts, and instantiate the parser worker from local bytes.
const root = fileURLToPath(new URL('../', import.meta.url));
const target = resolve(process.argv[2] ?? resolve(root, 'release/VibeLens.html'));
const workerUrl = 'URL.createObjectURL(new Blob([document.getElementById("parser-source").textContent],{type:"text/javascript"}))';
const result = await build({
  root,
  configFile: false,
  mode: 'standalone',
  publicDir: false,
  plugins: [react()],
  base: './',
  worker: { format: 'iife' },
  experimental: {
    renderBuiltUrl(name, { hostType }) {
      if (hostType === 'js' && /\/parser\.worker-[^/]+\.js$/.test(name)) return { runtime: workerUrl };
      return { relative: true };
    },
  },
  build: {
    target: 'es2022', write: false, assetsInlineLimit: () => true,
    modulePreload: false, cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const { output } = result;
const entry = output.find((item) => item.type === 'chunk' && item.isEntry);
const css = output.find((item) => item.fileName.endsWith('.css'));
const worker = output.find((item) => /\/parser\.worker-[^/]+\.js$/.test(item.fileName));
if (!entry || !css || !worker || !entry.code.includes('parser-source')) {
  throw new Error('Single-file build did not produce the expected application, stylesheet and worker.');
}
const safeScript = (source) => Buffer.from(source).toString('utf8').replace(/<\/script/gi, '<\\/script');
const icon = (await readFile(resolve(root, 'public/favicon.svg'))).toString('base64');
const packages = ['react', 'react-dom', 'scheduler', 'zustand', 'fflate', '@babel/parser',
  '@babel/types', '@babel/helper-string-parser', '@babel/helper-validator-identifier'];
const notices = await Promise.all(packages.map(async (name) =>
  name + '\n' + await readFile(resolve(root, 'node_modules', name, 'LICENSE'), 'utf8')));
notices.push('Geist / Geist Mono\n' + await readFile(resolve(root, 'src/assets/fonts/OFL.txt'), 'utf8'));
const template = await readFile(resolve(root, 'index.html'), 'utf8');
const html = template
  .replace(/^[ \t]*<link\b[^>]*>\s*$/gm, '')
  .replace('</head>', () => `<link rel="icon" href="data:image/svg+xml;base64,${icon}">\n<style>${css.source}</style>\n<script type="text/plain" id="third-party-notices">${safeScript(notices.join('\n\n'))}</script>\n</head>`)
  .replace('<script type="module" src="/src/main.tsx"></script>', () =>
    `<script id="parser-source" type="text/plain">${safeScript(worker.source)}</script>\n<script type="module">${safeScript(entry.code)}</script>`);
await mkdir(dirname(target), { recursive: true });
await writeFile(target, html, 'utf8');
console.log(`Standalone HTML: ${target} (${Buffer.byteLength(html).toLocaleString('en-US')} bytes)`);
