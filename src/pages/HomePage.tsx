import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../components/Icon";
import { configured } from "../config";
import { updateOwnUsername, type Profile } from "../services/accounts";
import { createListedRoom, enter, inviteLink, isRoomId, joinListedRoom, listRoomDirectory, parseRoomLink, type ListedRoom } from "../services/rooms";
import { explain } from "../services/errors";
import type { Entry } from "../types";
import {RoomCapacity,DEFAULT_CAPACITY} from '../components/RoomCapacity';
import { SiteBrand } from "../components/SiteBrand";
import { DirectoryAvatar, DirectorySearch, matchesRoom, RoomCard, roomFilters, roomIsLive, searchText, type RoomFilter } from "../components/RoomDirectory";

type EntryDialog =
  | { kind: "create"; quick?: boolean }
  | { kind: "invite" }
  | { kind: "link"; destination: string }
  | { kind: "password"; destination: string; name?: string };

export function HomePage({
  onEnter,
  message,
  profile,
  email,
  adminAction,
  onLogout,
}: {
  onEnter: (entry: Entry, invite: string, startSharing: boolean) => void;
  message?: string;
  profile: Profile;
  email?: string;
  adminAction?: ReactNode;
  onLogout: () => void;
}) {
  const nickname = profile.username;
  const [entryDialog, setEntryDialog] = useState<EntryDialog | null>(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    const id = params.get("sala");
    const destination = id && isRoomId(id) ? id : params.get("convite");
    return destination ? { kind: "link", destination } : null;
  });
  const modal = useRef<HTMLDialogElement>(null);
  const copyDialog = useRef<HTMLDialogElement>(null);
  const profileMenu = useRef<HTMLDetailsElement>(null);
  const requestInProgress = useRef(false);
  const [entryValue, setEntryValue] = useState("");
  const [entryError, setEntryError] = useState("");
  const [access, setAccess] = useState<"public" | "private">("public");
  const [password, setPassword] = useState("");
  const [rooms, setRooms] = useState<ListedRoom[] | null>(null);
  const [directoryError, setDirectoryError] = useState("");
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<RoomFilter>("Todas");
  const [mine, setMine] = useState(false);
  const [copyRoom, setCopyRoom] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [online, setOnline] = useState(() => typeof navigator !== "undefined" && navigator.onLine);
  const [createError, setCreateError] = useState("");
  const [joinError, setJoinError] = useState("");
  const [profileMessage, setProfileMessage] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const busy = pending !== null;
  const [capacity, setCapacity] = useState(DEFAULT_CAPACITY);
  const modalOpen = entryDialog !== null;
  const allRooms = rooms ?? [];
  const myRoomName = searchText(`Sala de ${nickname}`);
  const filteredRooms = allRooms.filter(room => (!mine || searchText(room.name) === myRoomName) && matchesRoom(room, filter, query));
  const lastPage = Math.max(0, Math.ceil(filteredRooms.length / 25) - 1);
  const visiblePage = Math.min(page, lastPage);
  const displayedRooms = filteredRooms.slice(visiblePage * 25, (visiblePage + 1) * 25);
  const featuredRoom = displayedRooms.find(roomIsLive);
  const copyableRooms = allRooms.filter(room => room.access_mode !== "invite");
  const people = new Map<string, { nickname: string; sharing: boolean }>();
  if (online) people.set(searchText(nickname), { nickname, sharing: false });
  for (const room of allRooms) {
    for (const member of room.participants) {
      const key = searchText(member.nickname);
      if (!people.get(key)?.sharing) people.set(key, member);
    }
  }
  const visiblePeople = [...people.values()].filter(member => searchText(member.nickname).includes(searchText(query.trim())));
  const webrtcAvailable = typeof RTCPeerConnection !== "undefined";
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  useEffect(() => {
    const dialog = modal.current;
    if (!modalOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [modalOpen]);
  useEffect(() => {
    if (!configured) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await listRoomDirectory();
        if (active) {
          setRooms(result);
          setDirectoryError("");
        }
      } catch (cause) {
        if (active) setDirectoryError(explain(cause));
      } finally {
        if (active) timer = setTimeout(refresh, 15_000);
      }
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, []);
  const openEntry = (dialog: EntryDialog) => {
    setEntryValue("");
    setEntryError("");
    setJoinError("");
    setEntryDialog(dialog);
  };
  const closeEntry = () => {
    if (requestInProgress.current) return;
    modal.current?.close();
    setEntryDialog(null);
    setEntryValue("");
    setEntryError("");
  };
  const requestRoom = async (key: string, load: () => Promise<Entry>, onError: (cause: unknown) => void, destination?: string, startSharing = false) => {
    if (!configured || requestInProgress.current) return;
    requestInProgress.current = true;
    setPending(key);
    try {
      const data = await load();
      const normalized = destination ?? data.room.id;
      history.replaceState(null, "", inviteLink(normalized));
      onEnter(data, normalized, startSharing);
    } catch (e) {
      onError(e);
    } finally {
      requestInProgress.current = false;
      setPending(null);
    }
  };
  const joinRoom = (destination: string, options: { password?: string; name?: string; fromDialog?: boolean } = {}) => {
    const { password, name, fromDialog } = options;
    setJoinError("");
    setEntryError("");
    void requestRoom(destination, () => isRoomId(destination)
      ? joinListedRoom(destination, nickname, password ?? "")
      : enter(nickname, destination), cause => {
        const feedback = explain(cause);
        if (isRoomId(destination) && password === undefined && feedback === "Senha da sala incorreta.") {
          openEntry({ kind: "password", destination, name });
        } else if (fromDialog) {
          setEntryError(feedback);
        } else {
          setJoinError(feedback);
        }
      }, destination);
  };
  const selectRoom = (room: ListedRoom) => {
    if (requestInProgress.current) return;
    if (room.access_mode === "public") joinRoom(room.id, { name: room.name });
    else if (room.access_mode === "private") openEntry({ kind: "password", destination: room.id, name: room.name });
    else openEntry({ kind: "invite" });
  };
  const search = (value: string) => { setQuery(value); setPage(0); };
  const selectFilter = (value: RoomFilter) => { setFilter(value); setPage(0); };
  const selectDirectory = (owned: boolean) => { setMine(owned); selectFilter("Todas"); search(""); };
  const startCreate = (quick = false) => {
    setAccess("public");
    setPassword("");
    setCapacity(DEFAULT_CAPACITY);
    setCreateError("");
    openEntry({ kind: "create", quick });
  };
  const openCopy = () => {
    const first = copyableRooms.find(room => searchText(room.name) === myRoomName) ?? copyableRooms[0];
    if (!first) return;
    setCopyRoom(first.id);
    setCopyStatus("");
    copyDialog.current?.showModal();
  };
  return (
    <div className="home directory-home">
      <header className="home-header directory-topbar">
        <SiteBrand />
        <DirectorySearch value={query} onChange={search} global />
        <div className="account-actions">
          {profile.can_create_rooms && (
            <button className="primary" type="button" aria-haspopup="dialog" disabled={busy || !configured}
              onClick={() => startCreate()}>
              <Icon name="plus" size={16} /> Criar sala
            </button>
          )}
          <button className="account-control" type="button" aria-haspopup="dialog" disabled={busy || !configured}
            onClick={() => openEntry({ kind: "invite" })}><Icon name="link" size={16} /> Usar convite</button>
          {adminAction}
          <details ref={profileMenu} className="account-profile">
            <summary className="account-control">
              <DirectoryAvatar name={nickname} online={online} />
              <span className="account-profile-name">Perfil de {nickname}</span>
              <Icon name="chevronDown" size={14} />
            </summary>
            <div>
              <p>{email}</p>
              {nickname.toLowerCase() !== "rod" && <button className="text-action" type="button"
                aria-expanded={editingName} onClick={() => {
                  setEditingName(value => !value);
                  setProfileMessage("");
                }} disabled={savingProfile}>Alterar nome de usuário</button>}
              {nickname.toLowerCase() !== "rod" && editingName && <form onSubmit={async (event) => {
                event.preventDefault();
                if (savingProfile) return;
                const name = String(new FormData(event.currentTarget).get("username") ?? "");
                setSavingProfile(true);
                setProfileMessage("");
                try {
                  const saved = await updateOwnUsername(name);
                  setProfileMessage(`Nome salvo como ${saved}.`);
                  setEditingName(false);
                } catch (cause) {
                  setProfileMessage(explain(cause));
                } finally {
                  setSavingProfile(false);
                }
              }}>
                <label htmlFor="profile-username">Nome de usuário</label>
                <input autoFocus key={nickname} id="profile-username" name="username" defaultValue={nickname}
                  pattern={String.raw`[A-Za-z0-9_.\-]{2,24}`} required maxLength={24} disabled={savingProfile} />
                <button className="secondary" disabled={savingProfile}>Salvar</button>
              </form>}
              {profileMessage && <p role="status">{profileMessage}</p>}
            </div>
          </details>
          <button type="button" className="account-control account-control--exit" onClick={onLogout}>
            <Icon name="exit" size={16} /> Sair da conta
          </button>
        </div>
      </header>
      <main className="home-main app-shell">
        <aside className="directory-sidebar" aria-label="Navegação do StreamLite">
          <nav className="directory-nav" aria-label="Seções">
            <button type="button" aria-pressed={!mine} onClick={() => selectDirectory(false)}><Icon name="broadcast" size={17} /> Salas disponíveis</button>
            <button type="button" aria-pressed={mine} onClick={() => selectDirectory(true)}><Icon name="folder" size={17} /> Minhas salas</button>
            <button type="button" disabled title="Lista de amigos indisponível"><Icon name="users" size={17} /> Amigos</button>
            <button type="button" disabled title="O StreamLite não armazena gravações"><Icon name="record" size={17} /> Gravações</button>
            <button type="button" onClick={() => {
              if (profileMenu.current) profileMenu.current.open = true;
              profileMenu.current?.querySelector("summary")?.focus();
            }}><Icon name="settings" size={17} /> Configurações</button>
          </nav>
          <div className="directory-sidebar-footer">
            <a href="/sobre">Sobre o StreamLite</a>
            <span><i className={online && webrtcAvailable ? "directory-online" : undefined} /> WebRTC P2P · {online ? (webrtcAvailable ? "Disponível" : "Indisponível") : "Offline"}</span>
          </div>
        </aside>
        <section className="room-directory" aria-labelledby="room-directory-title">
          <header className="room-directory-header">
            <h1 id="room-directory-title">{mine ? "Minhas salas" : "Salas disponíveis"}</h1>
            {rooms && <span className="directory-count">{filteredRooms.length} {filteredRooms.length === 1 ? "sala ativa" : "salas ativas"}</span>}
          </header>
          <div className="directory-toolbar">
            <div className="directory-filters" role="group" aria-label="Filtrar salas">
              {roomFilters.map(value => <button key={value} type="button" aria-pressed={filter === value}
                onClick={() => selectFilter(value)}>{value}</button>)}
            </div>
            <DirectorySearch value={query} onChange={search} />
          </div>
          {!configured && (
            <div className="notice">
              Configure as variáveis do Supabase em <code>.env</code> para criar
              e acessar salas. As instruções estão no README.
            </div>
          )}
          {message && (
            <div className="notice" role="status">
              {message}
            </div>
          )}
          {joinError && (
            <div className="error" role="alert">
              {joinError}
            </div>
          )}
          {directoryError && <p role="status">Não foi possível carregar as salas. {directoryError}</p>}
          {configured && !rooms && !directoryError && <p role="status">Carregando salas…</p>}
          {rooms && !displayedRooms.length && <p className="directory-empty">Nenhuma sala encontrada.</p>}
          <ul className="room-directory-list" aria-label="Salas">
            {displayedRooms.map(room => <RoomCard key={room.id} room={room} busy={busy}
              pending={pending === room.id} featured={featuredRoom === room} onEnter={() => selectRoom(room)} />)}
            {profile.can_create_rooms && <li className="room-card-create">
              <button type="button" aria-haspopup="dialog" disabled={busy || !configured} onClick={() => startCreate()}>
                <span><Icon name="plus" size={24} /></span> Criar nova sala
              </button>
            </li>}
          </ul>
          {lastPage > 0 && (
            <nav className="directory-pages" aria-label="Páginas de salas">
              <button className="secondary" disabled={visiblePage === 0} onClick={() => setPage(visiblePage - 1)}>Anterior</button>
              <button className="secondary" disabled={visiblePage === lastPage} onClick={() => setPage(visiblePage + 1)}>Próxima</button>
            </nav>
          )}
        </section>
        <aside className="directory-right" aria-label="Participantes e ações rápidas">
          <section className="glass-panel directory-people" aria-labelledby="directory-people-title">
            <h2 id="directory-people-title">Participantes online</h2>
            {visiblePeople.length ? <ul>
              {visiblePeople.map(member => <li key={searchText(member.nickname)}>
                <DirectoryAvatar name={member.nickname} online />
                <span><strong>{member.nickname}{searchText(member.nickname) === searchText(nickname) ? " (Você)" : ""}</strong>
                  <small>{member.sharing ? "Compartilhando tela" : "Online"}</small></span>
              </li>)}
            </ul> : <p>Nenhum participante encontrado.</p>}
          </section>
          <section className="glass-panel directory-quick" aria-label="Ações rápidas">
            <button className="secondary" type="button" disabled={!copyableRooms.length} onClick={openCopy} aria-haspopup="dialog">
              <Icon name="copy" size={16} /> Copiar convite de sala
            </button>
            {profile.can_create_rooms && <button className="secondary" type="button" disabled={busy || !configured}
              onClick={() => startCreate(true)} aria-haspopup="dialog"><Icon name="broadcast" size={16} /> Iniciar transmissão rápida</button>}
            {copyStatus && <small role="status">{copyStatus}</small>}
          </section>
        </aside>
      </main>
      <dialog ref={copyDialog} className="room-entry-dialog" aria-labelledby="copy-room-title">
        <h2 id="copy-room-title">Copiar convite de sala</h2>
        <form onSubmit={async event => {
          event.preventDefault();
          if (!copyableRooms.some(room => room.id === copyRoom)) return;
          try {
            await navigator.clipboard.writeText(inviteLink(copyRoom));
            setCopyStatus("Convite copiado.");
            copyDialog.current?.close();
          } catch { setCopyStatus("Não foi possível copiar o convite."); }
        }}>
          <label htmlFor="copy-room">Sala</label>
          <select id="copy-room" value={copyRoom} onChange={event => setCopyRoom(event.target.value)}>
            {copyableRooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
          </select>
          {copyStatus && <p role="status">{copyStatus}</p>}
          <div className="room-entry-actions">
            <button className="secondary" type="button" onClick={() => copyDialog.current?.close()}>Cancelar</button>
            <button className="primary" type="submit">Copiar link</button>
          </div>
        </form>
      </dialog>
      {entryDialog?.kind === "create" ? (
        <dialog ref={modal} className="room-entry-dialog" aria-labelledby="create-room-title" onCancel={event => {
          event.preventDefault();
          closeEntry();
        }}>
          <h2 id="create-room-title">{entryDialog.quick ? "Iniciar transmissão rápida" : "Criar sala"}</h2>
          <form onSubmit={event => {
            event.preventDefault();
            setCreateError("");
            void requestRoom("create", () => createListedRoom(nickname, capacity, access, password),
              cause => setCreateError(explain(cause)), undefined, entryDialog.quick);
          }}>
            <label htmlFor="room-access">Acesso à sala</label>
            <select id="room-access" value={access} disabled={busy} onChange={event => {
              setAccess(event.target.value === "private" ? "private" : "public");
              setPassword("");
            }}>
              <option value="public">Pública</option>
              <option value="private">Privada</option>
            </select>
            <RoomCapacity value={capacity} onChange={setCapacity} disabled={busy} />
            {access === "private" && (
              <>
                <label htmlFor="create-room-password">Senha da sala</label>
                <input id="create-room-password" type="password" autoComplete="new-password"
                  value={password} onChange={event => setPassword(event.target.value)} disabled={busy}
                  required minLength={4} maxLength={72} />
              </>
            )}
            {createError && <div className="error" role="alert">{createError}</div>}
            <div className="room-entry-actions">
              <button className="secondary" type="button" disabled={busy} onClick={closeEntry}>Cancelar</button>
              <button className="primary" type="submit" disabled={busy || !configured}>
                <Icon name="plus" size={17} />
                {pending === "create" ? "Criando sala…" : "Criar sala"}
              </button>
            </div>
          </form>
        </dialog>
      ) : entryDialog && (
        <dialog ref={modal} className="room-entry-dialog" aria-labelledby="room-entry-title" onCancel={event => {
          event.preventDefault();
          closeEntry();
        }}>
          <h2 id="room-entry-title">{entryDialog.kind === "invite" ? "Usar convite" :
            entryDialog.kind === "password" && entryDialog.name ? `Entrar em ${entryDialog.name}` : "Entrar na sala"}</h2>
          <form onSubmit={event => {
            event.preventDefault();
            try {
              const destination = parseRoomLink(entryDialog.kind === "invite" ? entryValue : entryDialog.destination);
              joinRoom(destination, entryDialog.kind === "password"
                ? { password: entryValue, name: entryDialog.name, fromDialog: true }
                : { fromDialog: true });
            } catch (cause) {
              setEntryError(explain(cause));
            }
          }}>
            {entryDialog.kind !== "link" && (
              <>
                <label htmlFor="room-entry-value">{entryDialog.kind === "password" ? "Senha da sala" : "Link ou código de convite"}</label>
                <input key={entryDialog.kind} id="room-entry-value" autoFocus
                  type={entryDialog.kind === "password" ? "password" : "text"}
                  autoComplete={entryDialog.kind === "password" ? "current-password" : "off"}
                  maxLength={entryDialog.kind === "password" ? 72 : undefined}
                  value={entryValue} disabled={busy} required onChange={event => setEntryValue(event.target.value)} />
              </>
            )}
            {entryError && <div className="error" role="alert">{entryError}</div>}
            <div className="room-entry-actions">
              <button className="secondary" type="button" disabled={busy} onClick={closeEntry}>Cancelar</button>
              <button className="primary" type="submit" disabled={busy || !configured}>{busy ? "Entrando…" : "Entrar na sala"}</button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
