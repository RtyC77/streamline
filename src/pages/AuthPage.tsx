import { Fragment, useState, type FormEvent } from "react";
import { SiteBrand } from "../components/SiteBrand";
import { authEmailRedirect } from "../config";
import { Turnstile } from "../components/Turnstile";
import { explain } from "../services/errors";
import { isInternalAccountEmail, requestAccount } from "../services/accounts";
import { prepareAuth, rememberSession } from "../services/supabase";

type Mode = "login" | "register" | "forgot" | "reset";

const titles: Record<Mode, string> = {
  login: "Entrar no StreamLite",
  register: "Criar conta",
  forgot: "Recuperar senha",
  reset: "Definir nova senha",
};

function authError(error: unknown, mode: Mode) {
  const code = error && typeof error === "object" && "code" in error ? error.code : "";
  if (code === "invalid_credentials") return "Usuário, e-mail ou senha inválidos.";
  if (code === "email_not_confirmed") return "Este cadastro antigo está pendente. Peça à administração para liberar o acesso.";
  if (code === "over_email_send_rate_limit" && mode === "forgot")
    return "O serviço atingiu o limite de envio de e-mails. Use o link de recuperação que já recebeu ou tente mais tarde.";
  if (code === "email_address_not_authorized")
    return "O serviço de e-mail não está autorizado a enviar para esse endereço. Avise a administração do StreamLite.";
  if (code === "over_request_rate_limit")
    return "O serviço recebeu muitas tentativas desta rede. Aguarde alguns minutos antes de tentar novamente.";
  if (code === "weak_password") return "A senha não atende às regras de segurança.";
  return explain(error);
}

export function AuthPage({ recovery, initialMessage = "" }: { recovery?: boolean; initialMessage?: string }) {
  const [mode, setMode] = useState<Mode>(recovery ? "reset" : "login");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(initialMessage);
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [captchaAttempt, setCaptchaAttempt] = useState(0);
  const [registeredUsername, setRegisteredUsername] = useState("");
  const captchaConfigured = Boolean(import.meta.env.VITE_TURNSTILE_SITE_KEY);
  const requiresCaptcha = captchaConfigured && mode !== "reset";
  const hasPassword = mode !== "forgot";
  const newPassword = mode === "reset" || mode === "register";

  function changeMode(next: Mode, message = "") {
    setMode(next);
    setError("");
    setNotice(message);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const identifier = String(fields.get("identifier") ?? "").trim();
    const username = String(fields.get("username") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    if (newPassword && password !== fields.get("confirmation")) {
      setError("As senhas precisam ser iguais.");
      return;
    }
    if (newPassword && new TextEncoder().encode(password).length > 72) {
      setError("Use uma senha de até 72 bytes.");
      return;
    }
    if (requiresCaptcha && !captcha) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const options = { captchaToken: captcha || undefined };
      if (mode === "login") {
        rememberSession(fields.get("remember") === "on");
        const auth = await prepareAuth();
        if (identifier.includes("@")) {
          if (isInternalAccountEmail(identifier)) throw new Error("Usuário, e-mail ou senha inválidos.");
          const { error } = await auth.signInWithPassword({ email: identifier, password, options });
          if (error) throw error;
        } else {
          const unavailable = "O serviço de login está indisponível. Tente mais tarde.";
          const tokens = await requestAccount<{ access_token: string; refresh_token: string }>(
            { action: "login", identifier, password, captcha }, unavailable,
          );
          if (typeof tokens?.access_token !== "string" || typeof tokens?.refresh_token !== "string")
            throw new Error(unavailable);
          const { error } = await auth.setSession(tokens);
          if (error) throw error;
        }
      } else if (mode === "register") {
        if (!captcha) throw new Error("A verificação de segurança do cadastro está indisponível.");
        const data = await requestAccount<{ ok: boolean }>(
          { username, password, captcha }, "O serviço de cadastro está indisponível. Tente mais tarde.",
        );
        if (!data?.ok) throw new Error("O serviço de cadastro precisa ser atualizado. Avise a administração do StreamLite.");
        setRegisteredUsername(username);
        changeMode("login", "Conta criada. Entre com seu nome de usuário e senha.");
      } else if (mode === "forgot") {
        if (isInternalAccountEmail(identifier)) throw new Error("Informe o e-mail de um cadastro antigo.");
        const { error } = await (await prepareAuth()).resetPasswordForEmail(identifier, {
          ...options, redirectTo: authEmailRedirect("/recuperar"),
        });
        if (error) throw error;
        changeMode("login", "Se houver uma conta para esse e-mail, você receberá um link para redefinir a senha.");
      } else {
        const auth = await prepareAuth();
        const { error } = await auth.updateUser({ password });
        if (error) throw error;
        const { error: signOutError } = await auth.signOut();
        if (signOutError) throw signOutError;
        location.replace("/?senha=atualizada");
      }
    } catch (cause) {
      setError(authError(cause, mode));
    } finally {
      setBusy(false);
      setCaptcha("");
      setCaptchaAttempt((attempt) => attempt + 1);
    }
  }

  return (
    <div className="account-layout">
      <header className="home-header"><SiteBrand /></header>
      <main className="account-shell">
        <section className="entry-card account-card">
          <h1>{titles[mode]}</h1>
          <p className="muted">
            O StreamLite é uma plataforma independente. Use uma senha exclusiva para sua conta StreamLite.
          </p>
          {notice && <p className="notice" role="status">{notice}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <form onSubmit={(event) => void submit(event)}>
            <Fragment key={mode}>
              {mode === "register" && <>
                <label htmlFor="account-username">Nome de usuário</label>
                <input id="account-username" name="username" autoComplete="username" required
                  pattern={String.raw`[A-Za-z0-9_.\-]{2,24}`} maxLength={24}
                  autoCapitalize="none" spellCheck={false}
                  title="De 2 a 24 letras, números, pontos, hífens ou sublinhados." disabled={busy} />
              </>}
              {(mode === "login" || mode === "forgot") && <>
                <label htmlFor="account-identifier">{mode === "login" ? "Nome de usuário ou e-mail" : "E-mail do cadastro antigo"}</label>
                <input id="account-identifier" name="identifier" type={mode === "forgot" ? "email" : "text"} required maxLength={254}
                  defaultValue={mode === "login" ? registeredUsername : undefined} autoCapitalize="none" spellCheck={false}
                  autoComplete={mode === "login" ? "username" : "email"} disabled={busy} />
              </>}
              {hasPassword && <>
                <label htmlFor="account-password">{mode === "reset" ? "Nova senha" : "Senha"}</label>
                <input id="account-password" name="password" type="password" required
                  minLength={newPassword ? 8 : undefined} disabled={busy}
                  autoComplete={newPassword ? "new-password" : "current-password"} />
              </>}
              {newPassword && <>
                <label htmlFor="account-confirmation">Confirmar senha</label>
                <input id="account-confirmation" name="confirmation" type="password" required
                  autoComplete="new-password" disabled={busy} />
              </>}
              {mode === "login" && <label className="account-check">
                <input name="remember" type="checkbox" disabled={busy} /> Permanecer conectado
              </label>}
              {(mode === "register" || mode === "forgot") && <p className="muted">
                A recuperação por e-mail está disponível para contas cadastradas com e-mail.
              </p>}
            </Fragment>
            {requiresCaptcha && <Turnstile key={captchaAttempt} onToken={setCaptcha} onError={setError} />}
            <button className="primary wide" disabled={busy || (requiresCaptcha && !captcha)}>
              {busy ? "Aguarde…" : requiresCaptcha && !captcha ? "Aguardando verificação…" : mode === "forgot" ? "Enviar link" : mode === "reset" ? "Salvar senha" : mode === "register" ? "Cadastrar" : "Entrar"}
            </button>
          </form>
          <nav className="account-actions" aria-label="Opções de acesso">
            {mode === "login" ? <>
              <button className="secondary" disabled={busy} onClick={() => changeMode("register")}>Criar conta</button>
              <button className="secondary" disabled={busy} onClick={() => changeMode("forgot")}>Esqueci minha senha</button>
            </> : mode === "reset" ? <a href="/">Voltar ao início</a> :
              <button className="secondary" disabled={busy} onClick={() => changeMode("login")}>Voltar ao login</button>}
          </nav>
        </section>
        {!recovery && <footer><a href="/sobre">Sobre o StreamLite</a></footer>}
      </main>
    </div>
  );
}
