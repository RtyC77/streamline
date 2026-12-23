const { app, dialog } = require('electron');
const { execFile } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
let updating = false;

async function verifyPublisher(publishers, installer) {
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `
    $ErrorActionPreference = 'Stop'
    $signature = Get-AuthenticodeSignature -LiteralPath $env:STREAMLINE_UPDATE_FILE
    if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode') { exit 1 }
    $publisher = $signature.SignerCertificate.GetNameInfo('SimpleName', $false)
    if ($publisher -cnotin (ConvertFrom-Json -InputObject $env:STREAMLINE_UPDATE_PUBLISHERS)) { exit 1 }
  `;
  // Windows PowerShell must load its own modules when launched from PowerShell 7.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'psmodulepath'));
  try {
    await execFileAsync(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...env, STREAMLINE_UPDATE_FILE: installer, STREAMLINE_UPDATE_PUBLISHERS: JSON.stringify(publishers) },
      timeout: 20_000, windowsHide: true,
    });
    return null;
  } catch {
    return 'O instalador não tem uma assinatura válida do publicador do StreamLine.';
  }
}

async function updateDesktop(window) {
  if (!app.isPackaged || !process.resourcesPath || !existsSync(join(process.resourcesPath, 'app-update.yml')))
    return 'A atualização pelo app está disponível na edição assinada do GitHub.';
  if (updating) return 'Já existe uma atualização em andamento.';

  const { autoUpdater } = require('electron-updater');
  const progress = ({ percent }) => { if (!window.isDestroyed()) window.setProgressBar(percent / 100); };
  const failed = 'Não foi possível atualizar o StreamLine Desktop. Tente novamente.';
  let installFailed = false;
  const reportInstallFailure = () => { installFailed = true; };
  updating = true;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.verifyUpdateCodeSignature = verifyPublisher;
  autoUpdater.on('download-progress', progress);
  try {
    const result = await autoUpdater.checkForUpdates();
    if (!result?.isUpdateAvailable) return 'O StreamLine Desktop está atualizado.';

    const { version } = result.updateInfo;
    await autoUpdater.downloadUpdate();
    if (window.isDestroyed()) return;
    window.setProgressBar(-1);
    const { response } = await dialog.showMessageBox(window, {
      type: 'info',
      title: 'Atualização do StreamLine Desktop',
      message: `A versão ${version} está pronta para instalar.`,
      detail: 'O StreamLine vai reiniciar para concluir a atualização.',
      buttons: ['Reiniciar e instalar', 'Agora não'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return 'Atualização baixada. Clique em Atualizar desktop para instalar.';
    autoUpdater.once('error', reportInstallFailure);
    autoUpdater.quitAndInstall(true, true);
    return installFailed ? failed : 'Reiniciando para atualizar…';
  } catch (error) {
    console.warn('Atualização do StreamLine:', error.message);
    return failed;
  } finally {
    autoUpdater.removeListener('error', reportInstallFailure);
    autoUpdater.removeListener('download-progress', progress);
    if (!window.isDestroyed()) window.setProgressBar(-1);
    updating = false;
  }
}

module.exports = { updateDesktop };
