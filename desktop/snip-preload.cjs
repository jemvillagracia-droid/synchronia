// The Capture area picker: gets the screen photograph and returns the chosen area. Nothing else is exposed.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('snip', {
  image: () => ipcRenderer.invoke('snip:image'),
  done: (r) => ipcRenderer.send('snip:done', r && { x: +r.x, y: +r.y, w: +r.w, h: +r.h }),
});
