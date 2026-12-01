import { useCallback, useEffect, useRef, useState } from "react";
import { Brand, Icon } from "../components/Icon";
import {
  closeStaffRoom, confirmUserEmail, deleteStaffUser, isInternalAccountEmail, staffAudit, staffRooms, staffUsers, updateUser,
  type AuditEntry, type Profile, type StaffRoom, type StaffUser,
} from "../services/accounts";
import { explain } from "../services/errors";

const roleNames = { user: "Usuário", admin: "Admin", superadmin: "SuperAdmin" };
const statusNames = { active: "Ativa", blocked: "Bloqueada" };
const actionNames: Record<string, string> = {
  grant_rooms: "Autorizar criação de salas",
  revoke_rooms: "Revogar criação de salas",
  block: "Bloquear conta",
  unblock: "Desbloquear conta",
  promote: "Promover para Admin",
  demote: "Rebaixar para usuário",
  bootstrap: "Inicializar SuperAdmin",
  close_room: "Finalizar sala",
  confirm_email: "Liberar acesso sem e-mail",
  delete_user: "Remover conta",
};
const pageSize = 25;
const refreshSeconds = 30;
const dayLabel = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" });

function date(value: string | null) {
  return value ? new Date(value).toLocaleString("pt-BR") : "Indisponível";
}

function Pagination({ page, more, change }: { page: number; more: boolean; change: (page: number) => void }) {
  if (!page && !more) return null;
  return <nav className="account-actions" aria-label="Paginação">
    <button className="secondary" disabled={page === 0} onClick={() => change(page - 1)}>Anterior</button>
    <span>Página {page + 1}</span>
    <button className="secondary" disabled={!more} onClick={() => change(page + 1)}>Próxima</button>
  </nav>;
}

export function AdminPage({ profile, logout }: { profile: Profile; logout: () => void }) {
  const content = useRef<HTMLElement>(null);
  const [tab, setTab] = useState<"users" | "audit" | "rooms">("users");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [role, setRole] = useState("");
  const [page, setPage] = useState(0);
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [rooms, setRooms] = useState<StaffRoom[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadErrors, setLoadErrors] = useState<Record<string, string>>({});
  const refreshAt = useRef(Date.now() + refreshSeconds * 1000);
  const [seconds, setSeconds] = useState(refreshSeconds);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const superadmin = profile.role === "superadmin";
  const refresh = useCallback(() => {
    refreshAt.current = Date.now() + refreshSeconds * 1000;
    setSeconds(refreshSeconds);
    setRevision(value => value + 1);
  }, []);

  useEffect(() => {
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((refreshAt.current - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining && !refreshing && !acting) refresh();
    };
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [acting, refresh, refreshing]);

  useEffect(() => {
    let disposed = false;
    setRefreshing(true);
    const offset = page * pageSize;
    const timer = setTimeout(() => {
      async function load() {
        const [usersResult, auditResult, roomsResult] = await Promise.allSettled([
          staffUsers(search.trim(), status, role, tab === "users" ? offset : 0),
          staffAudit(tab === "audit" ? offset : 0),
          superadmin ? staffRooms() : Promise.resolve([]),
        ]);
        if (disposed) return;
        if (usersResult.status === "fulfilled") setUsers(usersResult.value);
        if (auditResult.status === "fulfilled") setAudit(auditResult.value);
        if (roomsResult.status === "fulfilled") setRooms(roomsResult.value);
        setLoadErrors({
          users: usersResult.status === "rejected" ? explain(usersResult.reason) : "",
          audit: auditResult.status === "rejected" ? explain(auditResult.reason) : "",
          rooms: roomsResult.status === "rejected" ? explain(roomsResult.reason) : "",
        });
        setLoading(false);
        setRefreshing(false);
      }
      void load();
    }, tab === "users" ? 200 : 0);
    return () => { disposed = true; clearTimeout(timer); };
  }, [tab, search, status, role, page, revision, superadmin]);

  function changeTab(next: typeof tab) {
    setError("");
    setNotice("");
    setPage(0);
    setTab(next);
  }

  function changePage(next: number) {
    setPage(next);
    content.current?.scrollTo(0, 0);
    content.current?.focus({ preventScroll: true });
  }

  async function run(action: () => Promise<unknown>, success: string, alreadyDone = "A sala já foi encerrada.") {
    if (acting) return;
    setActing(true);
    setError("");
    setNotice("");
    try {
      const result = await action();
      if (result === false) setNotice(alreadyDone);
      else setNotice(success);
    } catch (cause) {
      setError(explain(cause));
    } finally {
      refresh();
      setActing(false);
    }
  }

  function actionButton(user: StaffUser, action: string, destructive = false) {
    const label = actionNames[action];
    return <button key={action} className={destructive ? "danger" : "secondary"} disabled={acting}
      onClick={() => {
        if (destructive && !window.confirm(`${label} para ${user.username}?`)) return;
        void run(() => updateUser(user, action), "Conta atualizada.");
      }}>{label}</button>;
  }

  const auditDays = new Map<string, AuditEntry[]>();
  for (const entry of audit.slice(0, pageSize)) {
    const day = dayLabel.format(new Date(entry.created_at));
    const entries = auditDays.get(day) ?? [];
    entries.push(entry);
    auditDays.set(day, entries);
  }
  const refreshControl = <div className="admin-refresh">
    <button className="text-action" type="button" disabled={loading || refreshing || acting}
      onClick={() => { setError(""); refresh(); }}>Atualizar</button>
    <span>{refreshing ? "Atualizando…" : `Próxima atualização em ${seconds}s`}</span>
  </div>;

  return <div className="admin-page">
    <header className="home-header">
      <Brand />
      <div className="account-actions">
        <span className="admin-identity">{profile.username} · {roleNames[profile.role]}</span>
        <a className="account-control" href="/"><Icon name="screen" size={16} /> Salas</a>
        <button type="button" className="account-control account-control--exit" onClick={logout}>
          <Icon name="exit" size={16} /> Sair da conta
        </button>
      </div>
    </header>
    <main className="admin-scroll" ref={content} tabIndex={0} aria-labelledby="admin-title">
      <h1 id="admin-title">Administração</h1>
      <nav className="account-actions admin-sections" aria-label="Seções administrativas">
        <button className="secondary" aria-pressed={tab === "users"} onClick={() => changeTab("users")}><Icon name="users" size={16} /> Usuários</button>
        <button className="secondary" aria-pressed={tab === "audit"} onClick={() => changeTab("audit")}><Icon name="chart" size={16} /> Histórico</button>
        {superadmin && <button className="secondary" aria-pressed={tab === "rooms"} onClick={() => changeTab("rooms")}><Icon name="screen" size={16} /> Salas ativas</button>}
      </nav>
      {tab === "users" && <div className="admin-filters">
        <div>
          <label>Nome ou e-mail
            <input type="search" maxLength={254} value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); setError(""); }} />
          </label>
          {refreshControl}
        </div>
        <label>Status
          <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); setError(""); }}>
            <option value="">Todos</option><option value="active">Ativa</option><option value="blocked">Bloqueada</option>
          </select>
        </label>
        <label>Cargo
          <select value={role} onChange={(event) => { setRole(event.target.value); setPage(0); setError(""); }}>
            <option value="">Todos</option>
            {Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>}
      {tab !== "users" && refreshControl}
      {error && <p className="error" role="alert">{error}</p>}
      {loadErrors[tab] && <p className="error" role="alert">{loadErrors[tab]}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {loading ? <p role="status">Carregando…</p> : tab === "users" ? <>
        {!users.length && <p>Nenhum usuário nesta página.</p>}
        <ul className="admin-list">
          {users.slice(0, pageSize).map((user) => {
            const editable = user.id !== profile.id && (superadmin || user.role !== "superadmin");
            const canBlock = superadmin || user.role === "user";
            const hasEmail = !isInternalAccountEmail(user.email);
            return <li key={user.id}>
              <h2>{user.username}</h2>
              {hasEmail && <p>{user.email}</p>}
              <dl>
                <div><dt>Cargo</dt><dd>{roleNames[user.role]}</dd></div>
                <div><dt>Status</dt><dd>{statusNames[user.status]}</dd></div>
                <div><dt>Liberação do login</dt><dd>{user.email_confirmed_at ? "Liberado" : "Cadastro antigo pendente"}</dd></div>
                <div><dt>Criação de salas</dt><dd>{user.can_create_rooms ? "Autorizada" : "Pendente"}</dd></div>
                <div><dt>Cadastro</dt><dd>{date(user.created_at)}</dd></div>
                <div><dt>Último login</dt><dd>{date(user.last_sign_in_at)}</dd></div>
              </dl>
              {editable && <div className="account-actions">
                {hasEmail && user.role === "user" && user.status === "active" && !user.email_confirmed_at &&
                  <button type="button" className="secondary" disabled={acting} onClick={() => {
                    if (window.confirm(`Confirmar manualmente o e-mail de ${user.username} (${user.email})? Faça isso apenas se verificou que o endereço pertence à pessoa. Ela poderá entrar com a senha do cadastro.`)) {
                      void run(() => confirmUserEmail(user), "E-mail confirmado. A pessoa já pode entrar com sua senha.", "O e-mail já estava confirmado.");
                    }
                  }}>{actionNames.confirm_email}</button>}
                {user.can_create_rooms ? actionButton(user, "revoke_rooms", true) : actionButton(user, "grant_rooms")}
                {canBlock && (user.status === "blocked" ? actionButton(user, "unblock") : actionButton(user, "block", true))}
                {superadmin && user.role === "user" && actionButton(user, "promote")}
                {superadmin && user.role === "admin" && actionButton(user, "demote", true)}
                {user.role === "user" && <button type="button" className="danger" disabled={acting}
                  onClick={() => {
                    if (window.confirm(`Remover permanentemente a conta de ${user.username}${hasEmail ? ` (${user.email})` : ""}? As salas criadas e as permissões dessa conta serão removidas. O nome de usuário ficará disponível para um novo cadastro.`)) {
                      void run(() => deleteStaffUser(user), "Conta removida. O nome de usuário pode ser usado em um novo cadastro.");
                    }
                  }}>{actionNames.delete_user}</button>}
              </div>}
            </li>;
          })}
        </ul>
        <Pagination page={page} more={users.length > pageSize} change={changePage} />
      </> : tab === "audit" ? <>
        {!audit.length && <p>Nenhum registro nesta página.</p>}
        {[...auditDays].map(([day, entries]) => <details className="audit-day" key={day}>
          <summary>{day} <span>· {entries.length} {entries.length === 1 ? "registro" : "registros"}</span></summary>
          <ul className="admin-list">
          {entries.map((entry) => <li key={entry.id}>
            <h2>{actionNames[entry.action] ?? entry.action}</h2>
            <p>{entry.actor_name} → {entry.target_name} · {date(entry.created_at)}</p>
            <dl>
              <div><dt>Estado anterior</dt><dd><code>{JSON.stringify(entry.previous_state)}</code></dd></div>
              <div><dt>Novo estado</dt><dd><code>{JSON.stringify(entry.new_state)}</code></dd></div>
            </dl>
          </li>)}
          </ul>
        </details>)}
        <Pagination page={page} more={audit.length > pageSize} change={changePage} />
      </> : superadmin && <>
        {!rooms.length && <p>Nenhuma sala ativa.</p>}
        <ul className="admin-list">{rooms.map((room) => <li key={room.id}>
          <h2>{room.name}</h2>
          <p>{room.participants} participante(s) · {room.transmitting ? "Transmitindo" : "Sem transmissão"}</p>
          <button className="danger admin-room-action" disabled={acting} onClick={() => {
            if (window.confirm(`Finalizar ${room.name}?`)) void run(() => closeStaffRoom(room.id), "Sala finalizada.");
          }}>Finalizar sala</button>
        </li>)}</ul>
      </>}
    </main>
  </div>;
}
