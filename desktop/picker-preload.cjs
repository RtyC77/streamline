const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('picker', {
  load: callback => ipcRenderer.once('streamline:source-list', (_event, items, modes) => callback(items, modes)),
  choose: (id, audio) => ipcRenderer.send('streamline:choose-source', id, audio),
});
