/**
 * 从 public/brand/app-icon.svg 渲染 Windows / PWA 所需的 PNG 图标。
 *
 * 用法：npx electron scripts/render-icons.cjs
 *
 * 之所以用 Electron 而不是外部图像库：项目已经依赖 Electron，且离线可用，
 * 不引入任何新的构建依赖。标准图标直接复用 app-icon.svg，
 * maskable 版本在同一份 SVG 上做两处替换（去掉圆角、缩小标记以适配安全区）。
 */
const { app, BrowserWindow } = require('electron');
const { mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = join(__dirname, '..');
const source = readFileSync(join(root, 'public', 'brand', 'app-icon.svg'), 'utf8');
const scratch = mkdtempSync(join(tmpdir(), 'vibelens-icons-'));

const targets = [
  { size: 512, out: join(root, 'public', 'icons', 'icon-512.png'), maskable: false },
  { size: 192, out: join(root, 'public', 'icons', 'icon-192.png'), maskable: false },
  { size: 512, out: join(root, 'public', 'icons', 'icon-maskable-512.png'), maskable: true },
];

function svgFor(target) {
  if (!target.maskable) return source;
  return source
    .replace(' rx="112"', '')
    .replace('transform="translate(96 96) scale(5)"', 'transform="translate(128 128) scale(4)"');
}

function pageFor(target) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;background:transparent;overflow:hidden}
    svg{display:block;width:${target.size}px;height:${target.size}px}
  </style></head><body>${svgFor(target)}</body></html>`;
  const file = join(scratch, `icon-${target.size}-${target.maskable ? 'maskable' : 'any'}.html`);
  writeFileSync(file, html, 'utf8');
  return file;
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 512,
    height: 512,
    useContentSize: true,
    frame: false,
    show: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true },
  });

  for (const target of targets) {
    win.setContentSize(target.size, target.size);
    await win.loadFile(pageFor(target));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const image = await win.webContents.capturePage();
    writeFileSync(target.out, image.toPNG());
    process.stdout.write(`rendered ${target.out}\n`);
  }

  win.destroy();
  app.quit();
});
