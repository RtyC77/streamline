import { describe, expect, it, vi } from "vitest";
import { handleAccountRequest } from "../supabase/functions/register-account/index";

const origin = "https://streamlite.example";
const env = new Map([
  ["REGISTRATION_ORIGINS", origin],
  ["REGISTRATION_TURNSTILE_SECRET", "test-secret"],
  ["SUPABASE_URL", "https://test.supabase.co"],
  ["SUPABASE_SERVICE_ROLE_KEY", "test-service-role"],
  ["SUPABASE_ANON_KEY", "test-anon"],
]);
const request = () => new Request(`${origin}/register`, {
  method: "POST",
  headers: { Origin: origin },
  body: JSON.stringify({ username: "Player", password: "test-pass", captcha: "token" }),
});

describe("cadastro com acesso imediato", () => {
  it("libera o login com senha sem solicitar o envio de e-mail", async () => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ success: true, hostname: "streamlite.example" }))
      .mockResolvedValueOnce(Response.json(false))
      .mockResolvedValueOnce(Response.json({}, { status: 201 }));
    const result = await handleAccountRequest(request(), env, send);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ ok: true });
    expect(send.mock.calls[1][0]).toMatch(/\/registration_username_taken$/);
    const [endpoint, options] = send.mock.calls[2];
    expect(endpoint).toBe("https://test.supabase.co/auth/v1/admin/users");
    expect(JSON.parse(String(options?.body))).toMatchObject({
      email: expect.stringMatching(/^u[0-9a-f]{32}@accounts\.streamlite\.invalid$/),
      email_confirm: true,
      user_metadata: { username: "Player" },
      app_metadata: { streamlite_login: "username" },
    });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("recusa um nome ocupado sem tentar criar outra conta", async () => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ success: true, hostname: "streamlite.example" }))
      .mockResolvedValueOnce(Response.json(true));
    const result = await handleAccountRequest(request(), env, send);
    expect(result.status).toBe(409);
    expect((await result.json()).error).toContain("já está em uso");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("trata o conflito quando outro cadastro ganha a corrida", async () => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ success: true, hostname: "streamlite.example" }))
      .mockResolvedValueOnce(Response.json(false))
      .mockResolvedValueOnce(Response.json({ error_code: "unexpected_failure" }, { status: 500 }))
      .mockResolvedValueOnce(Response.json(true));
    const result = await handleAccountRequest(request(), env, send);
    expect(result.status).toBe(409);
  });

  it("não chama Auth quando o Turnstile informa outro domínio", async () => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ success: true, hostname: "other.example" }));
    const result = await handleAccountRequest(request(), env, send);
    expect(result.status).toBe(403);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("login por nome de usuário", () => {
  const login = () => new Request(`${origin}/register`, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify({ action: "login", identifier: " Player ", password: "oldpass", captcha: "challenge" }),
  });

  it.each(["legacy@example.com", `u${"a".repeat(32)}@accounts.streamlite.invalid`])(
    "autentica a conta vinculada a %s com a senha original e devolve somente a sessão",
    async (email) => {
      const send = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(email))
        .mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh", user: { email } }));
      const result = await handleAccountRequest(login(), env, send);
      expect(result.status).toBe(200);
      expect(result.headers.get("Cache-Control")).toBe("no-store");
      expect(await result.json()).toEqual({ access_token: "access", refresh_token: "refresh" });
      const [lookup, auth] = send.mock.calls;
      expect(lookup[0]).toMatch(/\/rpc\/username_login_email$/);
      expect(lookup[1]?.headers).toMatchObject({ apikey: "test-service-role" });
      expect(JSON.parse(String(lookup[1]?.body))).toEqual({ p_username: "Player" });
      expect(auth[0]).toMatch(/\/token\?grant_type=password$/);
      expect(auth[1]?.headers).toEqual({ "Content-Type": "application/json", apikey: "test-anon" });
      expect(JSON.parse(String(auth[1]?.body))).toEqual({
        email, password: "oldpass", gotrue_meta_security: { captcha_token: "challenge" },
      });
    },
  );

  it.each([null, "legacy@example.com"])("usa a mesma resposta para senha errada e nome que não existe (%s)", async (email) => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(email))
      .mockResolvedValueOnce(Response.json({ error_code: "invalid_credentials", message: "dados internos" }, { status: 400 }));
    const result = await handleAccountRequest(login(), env, send);
    expect(result.status).toBe(401);
    expect(await result.json()).toEqual({ error: "Nome de usuário ou senha inválidos." });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("preserva a exigência de liberação para contas antigas pendentes", async () => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json("legacy@example.com"))
      .mockResolvedValueOnce(Response.json({ error_code: "email_not_confirmed" }, { status: 400 }));
    const result = await handleAccountRequest(login(), env, send);
    expect(result.status).toBe(403);
    expect((await result.json()).error).toContain("cadastro antigo está pendente");
  });
});
