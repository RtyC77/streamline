const { build, Arch, Platform } = require('electron-builder');

const signed = process.env.STREAMLINE_SIGN_WINDOWS === '1';
const signing = {
  endpoint: process.env.STREAMLINE_SIGN_ENDPOINT,
  codeSigningAccountName: process.env.STREAMLINE_SIGN_ACCOUNT,
  certificateProfileName: process.env.STREAMLINE_SIGN_PROFILE,
  publisherName: process.env.STREAMLINE_SIGN_PUBLISHER,
};

if (signed && Object.values(signing).some(value => !value?.trim())) {
  throw new Error('Configure o endpoint, a conta, o perfil e o publicador do Azure Artifact Signing.');
}

void build({
  targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
  publish: 'never',
  config: {
    appId: 'com.streamline.desktop',
    productName: 'StreamLine Desktop',
    directories: { output: 'dist-desktop' },
    files: ['desktop/**/*', '!desktop/build.cjs', '!node_modules/loopback-capture/prebuilds/linux-x64/**/*'],
    asarUnpack: ['**/*.node'],
    npmRebuild: false,
    forceCodeSigning: signed,
    publish: signed ? { provider: 'github', owner: 'RtyC77', repo: 'streamline' } : null,
    win: {
      icon: 'desktop/icon.ico',
      artifactName: 'StreamLine-Desktop-Setup.${ext}',
      signExts: ['.node'],
      ...(signed ? { azureSignOptions: signing } : {}),
    },
    nsis: { oneClick: false, perMachine: false },
  },
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
