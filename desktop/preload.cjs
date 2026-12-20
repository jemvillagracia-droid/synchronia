// Exposes a small, explicit set of native capabilities to the SYNCHRONIA window.
const { contextBridge, ipcRenderer } = require('electron');

const info = ipcRenderer.sendSync('synchronia:info');

contextBridge.exposeInMainWorld('synchronia', {
  isDesktop: true,
  platform: info.platform,
  version: info.version,
  dataDir: info.dataDir,
  pickFile: () => ipcRenderer.invoke('synchronia:pick-file'),
  pickFolder: () => ipcRenderer.invoke('synchronia:pick-folder'),
  openPath: (p) => ipcRenderer.invoke('synchronia:open-path', String(p)),
  openExternal: (url) => ipcRenderer.invoke('synchronia:open-external', String(url)),
  showDataFolder: () => ipcRenderer.invoke('synchronia:show-data-folder'),
  showItemInFolder: (p) => ipcRenderer.invoke('synchronia:show-item', String(p)),
  relaunch: () => ipcRenderer.invoke('synchronia:relaunch'),
  notify: (title, body) => ipcRenderer.invoke('synchronia:notify', String(title), String(body)),
  edit: (action) => ipcRenderer.invoke('synchronia:edit', String(action)),
  capture: () => ipcRenderer.invoke('synchronia:capture'),
  takeRecovery: () => ipcRenderer.invoke('synchronia:take-recovery'),
  onCaptured: (cb) => {
    const listener = (_e, r) => cb(r);
    ipcRenderer.on('synchronia:captured', listener);
    return () => ipcRenderer.removeListener('synchronia:captured', listener);
  },
  onDownload: (cb) => {
    const listener = (_e, info) => cb(info);
    ipcRenderer.on('synchronia:download', listener);
    return () => ipcRenderer.removeListener('synchronia:download', listener);
  },
});
