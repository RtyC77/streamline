type Env = { get(name: string): string | undefined };
type Post = (endpoint: string, payload: object, headers?: Record<string, string>) => Promise<Response>;
type Reply = (body: object, status?: number) => Response;
declare const Deno: { env: Env; serve(handler: (request: Request) => Promise<Response>): void };

const internalEmail = () => `u${crypto.randomUUID().replace(/-/g, "")}@accounts.streamlite.invalid`;
const invalidLogin = "Nome de usuário ou senha inválidos.";
const loginUnavailable = "O serviço de login está indisponível. Tente novamente mais tarde.";

async function signInByUsername(
  { username, password, captcha }: { username: string; password: string; captcha?: string },
  base: string, serviceKey: string, anonKey: string, post: Post, reply: Reply,
) {
  const lookup = await post(`${base}/rest/v1/rpc/username_login_email`, { p_username: username }, {
    apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
  });
  if (!lookup.ok) return reply({ error: loginUnavailable }, 503);
  const email = await lookup.json();
  if (email !== null && typeof email !== "string") return reply({ error: loginUnavailable }, 503);

  // A missing account still goes through Auth's CAPTCHA and request limits.
  const response = await post(`${base}/auth/v1/token?grant_type=password`, {
    email: email ?? internalEmail(), password, gotrue_meta_security: { captcha_token: captcha },
  }, { apikey: anonKey });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const code = result?.error_code ?? result?.code;
    if (response.status === 429) return reply({ error: "Muitas tentativas de login. Aguarde alguns minutos e tente novamente." }, 429);
    if (code === "captcha_failed") return reply({ error: "Refaça a verificação de segurança e tente novamente." }, 403);
    if (code === "email_not_confirmed" && email)
      return reply({ error: "Este cadastro antigo está pendente. Peça à administração para liberar o acesso." }, 403);
    if (code === "invalid_credentials" || response.status === 400) return reply({ error: invalidLogin }, 401);
    return reply({ error: loginUnavailable }, 503);
  }
  if (!email) return reply({ error: invalidLogin }, 401);
  if (typeof result?.access_token !== "string" || typeof result?.refresh_token !== "string")
    return reply({ error: loginUnavailable }, 503);
  return reply({ access_token: result.access_token, refresh_token: result.refresh_token });
}

export async function handleAccountRequest(request: Request, env: Env, send = fetch): Promise<Response> {
  const origin = request.headers.get("Origin");
  const allowed = env.get("REGISTRATION_ORIGINS")?.split(",").map(value => value.trim()) ?? [];
  const trusted = origin && allowed.includes(origin);
  const headers = {
    "Cache-Control": "no-store",
    Vary: "Origin",
    ...(trusted ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  const reply = (body: object, status = 200) => Response.json(body, { status, headers });
  if (!trusted) return reply({ error: "Origem não autorizada." }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply({ error: "Método não permitido." }, 405);

  const body = await request.json().catch(() => null);
  const login = body?.action === "login";
  if (body?.action !== undefined && !login) return reply({ error: "Operação inválida." }, 400);
  const suppliedName = login ? body.identifier : body?.username;
  const username = typeof suppliedName === "string" ? suppliedName.trim() : "";
  const password = body?.password;
  const captcha = typeof body?.captcha === "string" ? body.captcha : "";
  if (!/^[A-Za-z0-9_.-]{2,24}$/.test(username) ||
      typeof password !== "string" || password.length < (login ? 1 : 8) ||
      new TextEncoder().encode(password).length > 72 || captcha.length > 2048 || (!login && !captcha)) {
    if (login) return reply({ error: invalidLogin }, 401);
    return reply({ error: "Confira os dados e a verificação de segurança do cadastro." }, 400);
  }

  const url = env.get("SUPABASE_URL");
  const key = env.get("SUPABASE_SERVICE_ROLE_KEY");
  const secret = env.get("REGISTRATION_TURNSTILE_SECRET");
  const anonKey = env.get("SUPABASE_ANON_KEY");
  const unavailable = login ? loginUnavailable : "O cadastro está temporariamente indisponível.";
  if (!url || !key) return reply({ error: unavailable }, 503);

  const base = url.replace(/\/$/, "");
  const deadline = AbortSignal.timeout(12_000);
  const post: Post = (endpoint, payload, requestHeaders = {}) =>
    send(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...requestHeaders },
      body: JSON.stringify(payload),
      signal: deadline,
    });
  try {
    if (login) {
      if (!anonKey) return reply({ error: loginUnavailable }, 503);
      return await signInByUsername({ username, password, captcha: captcha || undefined }, base, key, anonKey, post, reply);
    }
    if (!secret) return reply({ error: unavailable }, 503);
    const challenge = await post("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      secret, response: captcha,
    });
    const result = await challenge.json();
    if (!challenge.ok || result.success !== true || result.hostname !== new URL(origin).hostname) {
      return reply({ error: "Refaça a verificação de segurança e tente novamente." }, 403);
    }

    const credentials = { apikey: key, Authorization: `Bearer ${key}` };
    const usernameTaken = async () => {
      const response = await post(`${base}/rest/v1/rpc/registration_username_taken`, { p_username: username }, credentials);
      const taken = await response.json();
      if (!response.ok || typeof taken !== "boolean") throw new Error("Consulta de cadastro indisponível");
      return taken;
    };
    const conflict = () => reply({ error: "Esse nome de usuário já está em uso ou está reservado." }, 409);
    if (await usernameTaken()) return conflict();

    const email = internalEmail();
    const created = await post(`${base}/auth/v1/admin/users`, {
      email, password, user_metadata: { username }, app_metadata: { streamlite_login: "username" }, email_confirm: true,
    }, credentials);
    if (!created.ok) {
      const error = await created.json().catch(() => null);
      const code = error?.error_code ?? error?.code;
      if (code === "weak_password") return reply({ error: "A senha não atende às regras de segurança." }, 400);
      // The unique index also rejects a competing registration after the first check.
      if (await usernameTaken()) return conflict();
      return reply({ error: "Não foi possível criar a conta. Tente novamente mais tarde." }, 503);
    }

    return reply({ ok: true });
  } catch {
    return reply({ error: unavailable }, 503);
  }
}

if (typeof Deno !== "undefined") Deno.serve(request => handleAccountRequest(request, Deno.env));
