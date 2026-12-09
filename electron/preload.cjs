const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('vibelens', {
  isDesktop: true,
  appInfo: () => ipcRenderer.invoke('app:info'),
  windowControl: (action) => ipcRenderer.invoke('window:control', action),
  windowState: () => ipcRenderer.invoke('window:state'),
  onWindowState: (callback) => subscribe('window:state', callback),
  pickProject: () => ipcRenderer.invoke('project:pick'),
  openProjectAt: (root) => ipcRenderer.invoke('project:open-at', root),
  readProject: () => ipcRenderer.invoke('project:read'),
  startupProject: () => ipcRenderer.invoke('project:startup'),
  setWatching: (enabled) => ipcRenderer.invoke('project:watch', enabled),
  readChanges: (paths) => ipcRenderer.invoke('project:changes', paths),
  previewTrae: (targets) => ipcRenderer.invoke('trae:preview', targets),
  writeTrae: (targets, mode) => ipcRenderer.invoke('trae:write', targets, mode),
  onChanged: (callback) => subscribe('desktop:changed', callback),
  onWatchError: (callback) => subscribe('desktop:watch-error', callback),
});
