import { useId, useRef } from "react";
import { version } from "../../package.json";
import { Icon } from "./Icon";

const releases = [
  {
    version: "0.5.2",
    date: "2026-12-23",
    label: "23 de dezembro de 2026",
    sections: [
      {
        title: "Nova interface do StreamLite",
        changes: [
          "O catálogo agora tem navegação lateral, cartões de salas e painel de participantes em três colunas. As telas menores reorganizam essas áreas para manter os controles acessíveis.",
          "As buscas localizam salas e participantes no catálogo. Os filtros usam os nomes das salas, o tipo de acesso e o estado real das transmissões.",
          "O painel de ações rápidas permite copiar um link de sala e abrir a seleção de compartilhamento depois de criar uma sala.",
          "A nova paleta e o ícone de transmissão aparecem no site, no seletor de fontes e no app para Windows.",
        ],
      },
    ],
  },
  {
    version: "0.5.1",
    date: "2026-12-23",
    label: "23 de dezembro de 2026",
    sections: [
      {
        title: "Download e atualização do desktop",
        changes: [
          "O botão Baixar para Windows aparece antes da versão e do changelog na tela de entrada e página inicial. Ele inicia o download da versão pública mais recente pelo GitHub.",
          "O botão Atualizar desktop verifica novas versões, baixa o instalador assinado e pede confirmação antes de reiniciar e atualizar a instalação existente.",
          "As releases do Windows incluem o instalador, os metadados de atualização e o mapa de blocos necessários ao atualizador do aplicativo.",
        ],
      },
    ],
  },
  {
    version: "0.5.0",
    date: "2026-12-23",
    label: "23 de dezembro de 2026",
    sections: [
      {
        title: "StreamLine Desktop para Windows",
        changes: [
          "O desktop carrega o StreamLine publicado e usa as mesmas contas, salas e transmissões do site. As atualizações do site aparecem ao reabrir ou recarregar o app.",
          "Ao compartilhar uma janela, o desktop permite transmitir apenas o áudio do aplicativo associado à janela escolhida. Áudio de todo o sistema continua disponível com confirmação no seletor de fontes.",
          "O projeto pode gerar um instalador Windows x64 e preparar uma release assinada para download no GitHub Releases.",
          "As dependências de desenvolvimento do Vite e de empacotamento foram atualizadas para corrigir alertas da auditoria de dependências.",
        ],
      },
    ],
  },
  {
    version: "0.4.3",
    date: "2026-12-01",
    label: "1º de dezembro de 2026",
    sections: [
      {
        title: "Verificação de segurança",
        changes: [
          "O Turnstile começa a carregar em paralelo à consulta da sessão e mantém a verificação ao alternar entre login, cadastro e recuperação. O formulário mostra quando está aguardando a verificação e solicita um novo token após cada envio.",
        ],
      },
    ],
  },
  {
    version: "0.4.2",
    date: "2026-12-01",
    label: "1º de dezembro de 2026",
    sections: [
      {
        title: "Identidade do site e navegação",
        changes: [
          "O formulário de acesso identifica o StreamLite como plataforma independente e orienta a usar uma senha exclusiva para a conta.",
          "Endereços inexistentes exibem uma página 404 com um link para o início.",
          "A documentação de publicação, recuperação de senha e cadastro usa o endereço de produção streamline-cfw.pages.dev, e o changelog deixa de exibir o endereço antigo.",
        ],
      },
    ],
  },
  {
    version: "0.4.1",
    date: "2026-12-01",
    label: "1º de dezembro de 2026",
    sections: [
      {
        title: "Login de contas antigas",
        changes: [
          "Quem se cadastrou com e-mail também pode entrar com o nome de usuário do perfil e a senha que já usa. O e-mail cadastrado continua disponível para login e recuperação de senha.",
          "A migration 015 restringe a consulta da identidade de login à função register-account. A função valida a senha no Supabase Auth e entrega a sessão ao StreamLite.",
        ],
      },
    ],
  },
  {
    version: "0.4.0",
    date: "2026-12-01",
    label: "1º de dezembro de 2026",
    sections: [
      {
        title: "Cadastro e acesso",
        changes: [
          "Novas contas usam um nome de usuário único e uma senha. O login e a recuperação por e-mail continuam disponíveis para cadastros antigos. A criação de salas continua sujeita à autorização de um administrador.",
          "O cadastro usa a Edge Function register-account com Turnstile. A migration 014 habilita a consulta do nome de usuário sem expor e-mails dos cadastros antigos. O painel administrativo mostra novas contas pelo nome de usuário.",
        ],
      },
      {
        title: "Telas compartilhadas",
        changes: [
          "Quando outros participantes compartilham duas ou três telas, o botão Ver telas lado a lado abre todas ao vivo. Escolha qual transmissão ouvir e volte à visualização de uma tela quando quiser.",
        ],
      },
      {
        title: "Capacidade da sala",
        changes: [
          "O criador pode alterar o limite de 2 a 8 pessoas no cabeçalho da sala. O servidor aplica o novo limite às próximas entradas e impede reduções que deixariam a sala acima da capacidade.",
        ],
      },
    ],
  },
  {
    version: "0.3.4",
    date: "2026-11-16",
    label: "16 de novembro de 2026",
    sections: [
      {
        title: "Informações institucionais",
        changes: [
          "A página pública Sobre o StreamLite apresenta o projeto, sua missão e um link de e-mail para dúvidas e sugestões. Ela pode ser aberta pela tela de acesso ou pelo rodapé do catálogo de salas.",
        ],
      },
    ],
  },
  {
    version: "0.3.3",
    date: "2026-11-16",
    label: "16 de novembro de 2026",
    sections: [
      {
        title: "Salas e convites",
        changes: [
          "O botão Criar sala no topo abre um modal com as opções de acesso, senha e limite de pessoas. O catálogo ocupa o espaço da antiga lateral.",
        ],
      },
      {
        title: "Interface e perfil",
        changes: [
          "O ícone do StreamLite aparece na aba do navegador.",
          "O menu do perfil oferece a opção Alterar nome de usuário para abrir o formulário de edição.",
        ],
      },
      {
        title: "Administração",
        changes: [
          "O atalho Atualizar fica abaixo da busca por nome ou e-mail. A contagem mostra quando usuários, histórico e salas ativas serão atualizados automaticamente, a cada 30 segundos.",
          "O histórico agrupa os registros por dia em seções que podem ser abertas e fechadas.",
        ],
      },
    ],
  },
  {
    version: "0.3.2",
    date: "2026-11-16",
    label: "16 de novembro de 2026",
    sections: [
      {
        title: "Salas e convites",
        changes: [
          "Entre em salas públicas com um clique no catálogo. Em salas privadas, o botão Entrar abre uma janela para digitar a senha.",
          "A lateral fica dedicada à criação de salas. Links e códigos de convite continuam disponíveis pelo catálogo.",
        ],
      },
      {
        title: "Compartilhamento",
        changes: [
          "O menu Opções reúne pausa e retomada, edição da transmissão e permissão para marcações dos espectadores.",
        ],
      },
    ],
  },
  {
    version: "0.3.1",
    date: "2026-11-16",
    label: "16 de novembro de 2026",
    sections: [
      {
        title: "Compartilhamento",
        changes: [
          "Teste opcional de imagem e áudio antes de entrar ao vivo ou trocar de tela, com prévia privada e medidor de som.",
          "Avisos de conexão instável com atalhos para ativar o modo econômico ou reduzir a qualidade do envio.",
          "Pausa de imagem e som do jogo com aviso para quem assiste. A transmissão pode ser retomada na mesma sala.",
          "Quem compartilha pode liberar marcações temporárias na imagem para os espectadores.",
        ],
      },
    ],
  },
  {
    version: "0.2.0-beta.1",
    date: "2026-11-12",
    label: "12 de novembro de 2026",
    sections: [
      {
        title: "Endereço do site",
        changes: [
          "O StreamLite foi publicado no Cloudflare Pages.",
        ],
      },
      {
        title: "Salas e convites",
        changes: [
          "Página inicial com criação e entrada em abas separadas. Links de convite abrem na aba de entrada após o login.",
          "Catálogo de salas públicas e privadas, com senha para salas privadas. O catálogo carrega mesmo antes de entrar em uma sala.",
          "Contas ativas podem entrar por link, código de convite ou ID da sala.",
          "Novas contas podem participar de salas. A criação de salas exige autorização concedida por um administrador.",
          "Botão de copiar convite simplificado, identificação do criador da sala e botão de saída em destaque.",
          "Fechamento de salas vazias após 10 segundos, com cancelamento da contagem se alguém voltar. A ativação em produção depende da atualização do Supabase.",
        ],
      },
      {
        title: "Compartilhamento e câmera",
        changes: [
          "Resolução de 1920 × 1080 e opções de 48 e 60 FPS, com aviso em vermelho para configurações pesadas.",
          "Troca de tela, resolução e FPS durante a transmissão pelo menu na seta ao lado de Parar transmissão.",
          "Modo econômico por espectador.",
          "Câmera na lista de participantes e controle de câmera reposicionado.",
          "Três sons distintos para início de compartilhamento, entrada e saída de participantes.",
        ],
      },
      {
        title: "Conta e administração",
        changes: [
          "Acesso com e-mail e senha logo após o cadastro, sem precisar abrir um link de confirmação.",
          "Recuperação de senha por e-mail e opção de permanecer conectado. O link de recuperação pode apontar para o endereço público do StreamLite.",
          "Painel administrativo com pesquisa de usuários, gestão de permissões e histórico de alterações.",
          "Administradores podem liberar o login com senha de cadastros antigos pendentes. A ação fica no histórico.",
          "Administradores podem remover contas de usuários comuns pelo painel e liberar o e-mail para um novo cadastro. A remoção fica no histórico.",
          "Rolagem nas abas de Usuários, Histórico e Salas ativas, com botões mais fáceis de usar em telas pequenas.",
        ],
      },
      {
        title: "Interface",
        changes: [
          "Botões de Perfil, Administração e Sair da conta com altura uniforme, ícones e foco visível pelo teclado.",
          "Visual renovado, com ajustes na área de compartilhamento e adaptação a diferentes tamanhos de tela.",
          "Grade de telas compartilhadas, visualização expandida com botão Voltar e avisos de conexão na sala.",
          "Lista de participantes mais compacta, com prévias e nomes mais próximos e remoção do aviso de vagas.",
          "Avatar, nome, status de conexão e configurações reunidos em um rodapé compacto na sala.",
          "Selo Beta, versão do site e changelog.",
        ],
      },
    ],
  },
];

export function ReleaseInfo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();

  return (
    <>
      <button
        className="release-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-label={`Changelog, versão ${version}`}
        onClick={() => dialog.current?.showModal()}
      >
        <span className="beta-stamp">Beta <span className="release-version">v{version}</span></span>
        <span className="release-label">Changelog</span>
      </button>
      <dialog ref={dialog} className="release-dialog" aria-labelledby={title}>
        <div className="dialog-head">
          <h2 id={title}>Changelog</h2>
          <form method="dialog">
            <button className="icon-button" aria-label="Fechar changelog">
              <Icon name="close" />
            </button>
          </form>
        </div>
        {releases.map(release => (
          <article key={release.version}>
            <h3>v{release.version}</h3>
            <time dateTime={release.date}>{release.label}</time>
            {release.sections.map(section => (
              <section key={section.title}>
                <h4>{section.title}</h4>
                <ul>{section.changes.map(change => <li key={change}>{change}</li>)}</ul>
              </section>
            ))}
          </article>
        ))}
      </dialog>
    </>
  );
}
