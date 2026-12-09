/// <reference types="vite/client" />

declare module '*?raw' {
  const content: string;
  export default content;
}

interface VibelensDesktopFile {
  path: string;
  content: string;
}

interface VibelensProject {
  root: string;
  name: string;
  files: VibelensDesktopFile[];
  totalBytes: number;
  skipped: number;
  truncated: boolean;
}

interface VibelensDelta {
  files: VibelensDesktopFile[];
  removed: string[];
  full: boolean;
}

interface VibelensTraeTarget {
  path: string;
  content: string;
  existing: string | null;
  exists: boolean;
}

interface VibelensTraeResult {
  root: string;
  written: { path: string; merged: boolean }[];
  errors: { path: string; message: string }[];
}

interface VibelensAppInfo {
  isDesktop: boolean;
  version: string;
  platform: string;
}

interface VibelensBridge {
  isDesktop: true;
  appInfo(): Promise<VibelensAppInfo>;
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<{ maximized: boolean }>;
  windowState(): Promise<{ maximized: boolean }>;
  onWindowState(callback: (state: { maximized: boolean }) => void): () => void;
  pickProject(): Promise<VibelensProject | null>;
  openProjectAt(root: string): Promise<VibelensProject>;
  readProject(): Promise<VibelensProject | null>;
  startupProject(): Promise<VibelensProject | null>;
  setWatching(enabled: boolean): Promise<{ watching: boolean; root?: string }>;
  readChanges(paths: string[]): Promise<VibelensDelta>;
  previewTrae(
    targets: { path: string; content: string }[],
  ): Promise<{ root: string; targets: VibelensTraeTarget[] }>;
  writeTrae(
    targets: { path: string; content: string }[],
    mode: 'overwrite' | 'merge',
  ): Promise<VibelensTraeResult>;
  onChanged(callback: (paths: string[]) => void): () => void;
  onWatchError(callback: (message: string) => void): () => void;
}

interface Window {
  vibelens?: VibelensBridge;
}
