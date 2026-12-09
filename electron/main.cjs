const { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } = require('electron');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const DIST_ROOT = path.join(__dirname, '..', 'dist');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'vibelens',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const MAX_FILES = 400;
const MAX_FILE_BYTES = 320 * 1024;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const MAX_TRAE_FILES = 30;
const MAX_TRAE_BYTES = 2 * 1024 * 1024;

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'release',
  'coverage',
  '.git',
  '.mimosa',
  '.screenshots',
  '.trae',
  '.turbo',
  '.next',
  '.nuxt',
  '.cache',
  '.idea',
  '.vscode',
  'target',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
]);

const ALLOWED_EXT = new Set([
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.vue',
  '.py',
  '.css',
  '.scss',
  '.less',
  '.html',
  '.htm',
  '.json',
  '.md',
  '.sql',
  '.rules',
  '.yml',
  '.yaml',
]);

let mainWindow = null;
let currentRoot = null;
let watcher = null;
let watchTimer = null;
let pendingChanges = new Set();
let knownPaths = new Set();

function log(...args) {
  try {
    const line = `[${new Date().toISOString()}] ${args.map(String).join(' ')}\n`;
    fs.appendFileSync(path.join(app.getPath('userData'), 'vibelens.log'), line);
  } catch {
    /* 日志失败不阻断应用 */
  }
}

function isInside(root, target) {
  const rel = path.relative(root, target);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function normalizeRelative(input) {
  return String(input).replace(/\\/g, '/').replace(/^\.\/+/, '');
}

function isIgnoredRelative(rel) {
  return normalizeRelative(rel)
    .split('/')
    .some((part) => IGNORED_DIRS.has(part));
}

function isAllowedFile(filePath) {
  const base = path.basename(filePath);
  if (base.startsWith('.env')) return true;
  return ALLOWED_EXT.has(path.extname(base).toLowerCase());
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

async function resolveProjectRoot(input) {
  const root = await fsp.realpath(path.resolve(input));
  const stat = await fsp.stat(root);
  if (!stat.isDirectory()) throw new Error('目标不是文件夹');
  return root;
}

async function readProject(inputRoot) {
  const root = await resolveProjectRoot(inputRoot);
  const files = [];
  let totalBytes = 0;
  let skipped = 0;
  let truncated = false;

  async function walk(dir) {
    if (files.length >= MAX_FILES) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      skipped += 1;
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= MAX_FILES) {
        truncated = true;
        return;
      }
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        skipped += 1;
        continue;
      }
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) await walk(full);
        continue;
      }
      if (!entry.isFile() || !isAllowedFile(full)) {
        skipped += 1;
        continue;
      }
      let stat;
      try {
        stat = await fsp.stat(full);
      } catch {
        skipped += 1;
        continue;
      }
      if (stat.size > MAX_FILE_BYTES || totalBytes + stat.size > MAX_TOTAL_BYTES) {
        skipped += 1;
        continue;
      }
      try {
        const content = await fsp.readFile(full, 'utf8');
        files.push({ path: normalizeRelative(path.relative(root, full)), content });
        totalBytes += stat.size;
      } catch {
        skipped += 1;
      }
    }
  }

  await walk(root);
  currentRoot = root;
  knownPaths = new Set(files.map((file) => file.path));
  return {
    root,
    name: path.basename(root),
    files,
    totalBytes,
    skipped,
    truncated,
  };
}

function stopWatch() {
  if (watchTimer) {
    clearTimeout(watchTimer);
    watchTimer = null;
  }
  pendingChanges = new Set();
  if (watcher) {
    try {
      watcher.close();
    } catch {
      /* ignore */
    }
    watcher = null;
  }
}

function startWatch() {
  stopWatch();
  if (!currentRoot) throw new Error('尚未绑定项目');
  watcher = fs.watch(currentRoot, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    const rel = normalizeRelative(filename);
    if (!rel || isIgnoredRelative(rel)) return;
    pendingChanges.add(rel);
    if (watchTimer) clearTimeout(watchTimer);
    watchTimer = setTimeout(() => {
      const paths = [...pendingChanges].sort();
      pendingChanges = new Set();
      send('desktop:changed', paths);
    }, 360);
  });
  watcher.on('error', (error) => {
    send('desktop:watch-error', error instanceof Error ? error.message : String(error));
  });
  log('watch started', currentRoot);
}

async function readChanges(paths) {
  if (!currentRoot) throw new Error('尚未绑定项目');
  const changed = [];
  const removed = new Set();
  let needsFull = false;

  for (const raw of Array.isArray(paths) ? paths.slice(0, 200) : []) {
    const rel = normalizeRelative(raw);
    if (!rel || rel.startsWith('/') || rel.includes('..') || isIgnoredRelative(rel)) continue;
    const full = path.resolve(currentRoot, rel);
    if (!isInside(currentRoot, full)) continue;
    let stat;
    try {
      stat = await fsp.stat(full);
    } catch {
      removed.add(rel);
      for (const known of knownPaths) {
        if (known.startsWith(`${rel}/`)) removed.add(known);
      }
      continue;
    }
    if (stat.isDirectory()) {
      needsFull = true;
      continue;
    }
    if (!stat.isFile() || !isAllowedFile(full)) {
      needsFull = true;
      continue;
    }
    if (stat.size > MAX_FILE_BYTES) {
      removed.add(rel);
      continue;
    }
    try {
      const content = await fsp.readFile(full, 'utf8');
      changed.push({ path: rel, content });
      knownPaths.add(rel);
    } catch {
      removed.add(rel);
    }
  }

  for (const rel of removed) knownPaths.delete(rel);
  return { files: changed, removed: [...removed].sort(), full: needsFull };
}

function validateTraePath(rel) {
  const normalized = normalizeRelative(rel);
  if (!normalized.startsWith('.trae/')) {
    throw new Error(`只允许写入 .trae/ 目录：${normalized}`);
  }
  if (normalized.includes('..') || path.isAbsolute(normalized)) {
    throw new Error(`非法写入路径：${normalized}`);
  }
  const absolute = path.resolve(currentRoot, normalized);
  if (!isInside(currentRoot, absolute)) {
    throw new Error(`写入路径越出项目目录：${normalized}`);
  }
  return { rel: normalized, absolute };
}

function normalizeTargets(targets) {
  if (!Array.isArray(targets) || targets.length === 0) throw new Error('没有待写入文件');
  if (targets.length > MAX_TRAE_FILES) throw new Error(`一次最多写入 ${MAX_TRAE_FILES} 个文件`);
  let total = 0;
  return targets.map((target) => {
    const content = String(target?.content ?? '');
    total += Buffer.byteLength(content, 'utf8');
    if (total > MAX_TRAE_BYTES) throw new Error('写入内容超过 2 MB 限制');
    const { rel, absolute } = validateTraePath(target?.path);
    return { rel, absolute, content };
  });
}

async function previewTrae(targets) {
  if (!currentRoot) throw new Error('尚未绑定项目');
  const items = normalizeTargets(targets);
  const result = [];
  for (const item of items) {
    let existing = null;
    try {
      existing = await fsp.readFile(item.absolute, 'utf8');
    } catch {
      existing = null;
    }
    result.push({
      path: item.rel,
      content: item.content,
      existing,
      exists: existing !== null,
    });
  }
  return { root: currentRoot, targets: result };
}

async function writeTrae(targets, mode) {
  if (!currentRoot) throw new Error('尚未绑定项目');
  const items = normalizeTargets(targets);
  const merge = mode === 'merge';
  const written = [];
  const errors = [];

  for (const item of items) {
    try {
      let content = item.content;
      let merged = false;
      if (merge && path.extname(item.absolute).toLowerCase() === '.md') {
        let existing = null;
        try {
          existing = await fsp.readFile(item.absolute, 'utf8');
        } catch {
          existing = null;
        }
        if (existing && existing.trim().length > 0) {
          content = `${existing.replace(/\s+$/, '')}\n\n<!-- VibeLens merge ${new Date().toISOString()} -->\n\n${content}`;
          merged = true;
        }
      }
      await fsp.mkdir(path.dirname(item.absolute), { recursive: true });
      await fsp.writeFile(item.absolute, content, 'utf8');
      written.push({ path: item.rel, merged });
    } catch (error) {
      errors.push({
        path: item.rel,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  log('trae write', currentRoot, written.length, errors.length);
  return { root: currentRoot, written, errors };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    frame: false,
    show: false,
    backgroundColor: '#f1f0ea',
    title: '码镜 VibeLens',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  const sendWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('window:state', { maximized: mainWindow.isMaximized() });
  };
  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('enter-full-screen', sendWindowState);
  mainWindow.on('leave-full-screen', sendWindowState);

  const devUrl = process.env.VIBELENS_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadURL('vibelens://app/index.html');
  }

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    log('did-fail-load', code, description, url);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (devUrl && url.startsWith(devUrl)) return;
    if (url.startsWith('vibelens://app/')) return;
    event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    stopWatch();
  });
}

ipcMain.handle('app:info', () => ({
  isDesktop: true,
  version: app.getVersion(),
  platform: process.platform,
}));

ipcMain.handle('window:control', (_event, action) => {
  if (!mainWindow) return { maximized: false };
  if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else if (action === 'close') mainWindow.close();
  return { maximized: mainWindow.isMaximized() };
});

ipcMain.handle('window:state', () => ({
  maximized: mainWindow ? mainWindow.isMaximized() : false,
}));

ipcMain.handle('project:pick', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '绑定本地项目',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const project = await readProject(result.filePaths[0]);
  startWatch();
  return project;
});

ipcMain.handle('project:read', async () => {
  if (!currentRoot) return null;
  return readProject(currentRoot);
});

ipcMain.handle('project:startup', async () => {
  const target = process.env.VIBELENS_OPEN;
  if (!target) return null;
  if (!fs.existsSync(target)) return null;
  const project = await readProject(target);
  startWatch();
  return project;
});

ipcMain.handle('project:open-at', async (_event, root) => {
  if (process.env.VIBELENS_E2E !== '1') throw new Error('disabled');
  const project = await readProject(root);
  startWatch();
  return project;
});

ipcMain.handle('project:watch', (_event, enabled) => {
  if (!currentRoot) return { watching: false };
  if (enabled) startWatch();
  else stopWatch();
  return { watching: Boolean(watcher), root: currentRoot };
});

ipcMain.handle('project:changes', async (_event, paths) => readChanges(paths));

ipcMain.handle('trae:preview', async (_event, targets) => previewTrae(targets));

ipcMain.handle('trae:write', async (_event, targets, mode) => writeTrae(targets, mode));

app.whenReady().then(() => {
  app.setAppUserModelId('com.vibelens.desktop');

  protocol.handle('vibelens', (request) => {
    try {
      const url = new URL(request.url);
      let pathname = decodeURIComponent(url.pathname || '/');
      if (!pathname || pathname === '/') pathname = '/index.html';
      const filePath = path.normalize(path.join(DIST_ROOT, pathname));
      if (filePath !== DIST_ROOT && !filePath.startsWith(`${DIST_ROOT}${path.sep}`)) {
        return new Response('Not found', { status: 404 });
      }
      return net.fetch(pathToFileURL(filePath).toString());
    } catch {
      return new Response('Bad request', { status: 400 });
    }
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  stopWatch();
  if (process.platform !== 'darwin') app.quit();
});
