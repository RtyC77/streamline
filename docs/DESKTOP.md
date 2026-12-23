# StreamLine Desktop para Windows

O aplicativo abre [a versão publicada do StreamLine](https://streamlite-live.netlify.app/) em uma janela Electron. Ele usa as contas, salas, sinalização e WebRTC da mesma implantação. Reabrir ou recarregar o desktop aplica as atualizações publicadas do site.

Use **Baixar para Windows** na página inicial ou na tela de entrada do website para baixar o instalador público mais recente. Depois da instalação da edição assinada, use **Atualizar desktop** para receber novas versões do aplicativo na mesma instalação. O botão consulta o GitHub, baixa uma versão mais recente quando disponível e pede confirmação antes de reiniciar. A edição local de teste informa a disponibilidade do recurso na edição assinada.

## Compartilhar áudio de uma janela

No desktop, marque **Compartilhar só o áudio da janela** e escolha a janela do jogo ou do aplicativo. A captura de áudio acompanha o processo proprietário da janela e seus descendentes. Janelas do mesmo aplicativo que compartilham processo de áudio podem compartilhar a mesma trilha. A opção requer Windows x64 com build 20348 ou posterior. [API de captura por processo da Microsoft](https://github.com/microsoft/Windows-classic-samples/tree/main/Samples/ApplicationLoopback)

Para compartilhar um monitor inteiro, use o seletor padrão. Com o áudio ativado e confirmado no seletor, o monitor é transmitido junto com o áudio do sistema. Um monitor não tem uma trilha de áudio do Windows vinculada às janelas que estão visíveis nele.

## Rodar e empacotar

No Windows x64, com Node.js 24 e npm, instale as dependências e abra o app.

```powershell
npm ci
npm run desktop
```

Para usar o frontend local, execute `npm run dev` em outro terminal, configure as variáveis do site conforme o README e inicie o desktop com `$env:STREAMLINE_DEV_URL = 'http://127.0.0.1:5173'`. O instalador sempre abre o endereço de produção. A opção de áudio de janela no aplicativo instalado aparece assim que o frontend atualizado estiver publicado.

`npm run desktop:build` gera um instalador de teste em `dist-desktop/`. A compilação local padrão pode gerar os avisos que o SmartScreen exibe para instaladores sem assinatura.

## Preparar uma release assinada

Use um perfil **Public Trust** no Azure Artifact Signing, vinculado à identidade verificada do publicador. Dê à identidade de automação a função de assinante do perfil e configure estas variáveis em **Settings → Secrets and variables → Actions**.

| Variáveis do repositório | Valor |
| --- | --- |
| `STREAMLINE_SIGN_ENDPOINT` | Endpoint regional do serviço |
| `STREAMLINE_SIGN_ACCOUNT` | Nome da conta de assinatura |
| `STREAMLINE_SIGN_PROFILE` | Nome do perfil Public Trust |
| `STREAMLINE_SIGN_PUBLISHER` | Nome comum (CN) do publicador no certificado |

Cadastre `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` e `AZURE_CLIENT_SECRET` como segredos do repositório. Execute o workflow **Preparar instalador Windows** na branch `main`. Ele verifica as assinaturas e o carimbo de tempo do app e do instalador antes de criar um rascunho no GitHub Releases. Publique o rascunho como a release estável mais recente, com `StreamLine-Desktop-Setup.exe`, `latest.yml` e `StreamLine-Desktop-Setup.exe.blockmap` juntos. O nome fixo do instalador mantém o botão do website apontando para a última versão. [Configuração de assinatura do electron-builder](https://www.electron.build/v26/docs/features/code-signing/code-signing-win/)

O SmartScreen pode exibir um aviso para downloads novos, mesmo assinados, enquanto a reputação é estabelecida. [Microsoft SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
