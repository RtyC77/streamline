const { BrowserWindow, ipcMain } = require('electron');
const { join } = require('node:path');

function chooseSource(parent, sources, modes) {
  const dialog = new BrowserWindow({
    parent, modal: true, show: false, width: 760, height: 590,
    autoHideMenuBar: true, title: 'Escolher o que compartilhar', backgroundColor: '#181b22',
    webPreferences: { preload: join(__dirname, 'picker-preload.cjs'), sandbox: true, contextIsolation: true },
  });
  const items = sources.map(source => ({ id: source.id, name: source.name, image: source.thumbnail.toDataURL() }));
  dialog.webContents.on('will-navigate', event => event.preventDefault());
  dialog.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return new Promise(resolve => {
    let selection;
    const choose = (event, id, systemAudio) => {
      if (event.sender !== dialog.webContents || event.senderFrame !== dialog.webContents.mainFrame) return;
      if (items.some(item => item.id === id)) selection = { id, systemAudio: modes.systemAudio && systemAudio === true };
      dialog.close();
    };
    ipcMain.on('streamline:choose-source', choose);
    dialog.once('closed', () => {
      ipcMain.removeListener('streamline:choose-source', choose);
      resolve(selection);
    });
    dialog.webContents.once('render-process-gone', () => dialog.close());
    void dialog.loadFile(join(__dirname, 'picker.html')).then(() => {
      if (dialog.isDestroyed()) return;
      dialog.webContents.send('streamline:source-list', items, modes);
      dialog.show();
    }).catch(() => { if (!dialog.isDestroyed()) dialog.close(); });
  });
}

module.exports = { chooseSource };
