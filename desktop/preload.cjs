const { contextBridge, ipcRenderer } = require('electron');

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('streamlineDesktop', {
    isolatedAudio: ipcRenderer.sendSync('streamline:can-isolate') === true,
    prepareAudio: () => ipcRenderer.invoke('streamline:prepare-audio'),
    hasAudio: id => ipcRenderer.invoke('streamline:has-audio', id),
    stopAudio: id => ipcRenderer.send('streamline:stop-audio', id),
    update: () => ipcRenderer.invoke('streamline:update-desktop'),
    onAudio(id, onChunk, onEnded) {
      const chunkListener = (_event, session, chunk) => { if (id === session) onChunk(chunk); };
      const endListener = (_event, session) => { if (id === session) onEnded(); };
      ipcRenderer.on('streamline:pcm', chunkListener);
      ipcRenderer.on('streamline:audio-ended', endListener);
      return () => {
        ipcRenderer.removeListener('streamline:pcm', chunkListener);
        ipcRenderer.removeListener('streamline:audio-ended', endListener);
      };
    },
  });
}
