'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, listener) {
  ipcRenderer.on(channel, (_, payload) => listener(payload));
}

contextBridge.exposeInMainWorld('pico', {
  state: () => ipcRenderer.invoke('workspace:get'),
  change: (action, payload) => ipcRenderer.invoke('workspace:change', action, payload),
  scan: () => ipcRenderer.invoke('devices:scan'),
  chooseImport: (category, folder) => ipcRenderer.invoke('repository:choose', category, folder),
  filePath: (file) => webUtils.getPathForFile(file),
  openWorkspace: () => ipcRenderer.invoke('folder:open'),
  window: (action) => ipcRenderer.invoke('window:action', action),
  onMaximized: (listener) => subscribe('window:maximized', listener),
  onFlashEvent: (listener) => subscribe('flash:event', listener),
  onFlashDone: (listener) => subscribe('flash:done', listener),
  onAutoScan: (listener) => subscribe('flash:auto-scan', listener),
});
