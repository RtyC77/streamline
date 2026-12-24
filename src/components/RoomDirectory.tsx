import type { ListedRoom } from "../services/rooms";
import { Icon } from "./Icon";

const categories = {
  Jogos: /\b(jogos?|games?|gameplay|gaming|valorant|minecraft|fortnite|dota)\b/,
  Trabalho: /\b(trabalho|workspace|dev|code|codigo|programacao|reuniao|projeto)\b/,
  Estudos: /\b(estudos?|aulas?|curso|faculdade|study|escola)\b/,
};
export const roomFilters = ["Todas", "Ao vivo", "Jogos", "Trabalho", "Estudos", "Privadas"] as const;
export type RoomFilter = typeof roomFilters[number];

export function searchText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
}

export function roomCategory(room: ListedRoom) {
  return (Object.keys(categories) as (keyof typeof categories)[])
    .find(category => categories[category].test(searchText(room.name)));
}

export function roomIsLive(room: ListedRoom) {
  return room.participants.some(member => member.sharing);
}

export function matchesRoom(room: ListedRoom, filter: RoomFilter, query: string) {
  const matchesName = [room.name, ...room.participants.map(member => member.nickname)]
    .some(name => searchText(name).includes(searchText(query.trim())));
  return matchesName && (filter === "Todas" ||
    (filter === "Ao vivo" && roomIsLive(room)) ||
    (filter === "Privadas" && room.access_mode !== "public") || roomCategory(room) === filter);
}

export function DirectoryAvatar({ name, online = false }: { name: string; online?: boolean }) {
  const initials = name.trim().split(/[\s_.-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("") || "?";
  return <span className="directory-avatar" aria-hidden="true">{initials.toUpperCase()}{online && <i />}</span>;
}

export function DirectorySearch({ value, onChange, global = false }: {
  value: string; onChange: (value: string) => void; global?: boolean;
}) {
  return <div className={`directory-search${global ? " directory-search--global" : ""}`}>
    <Icon name="search" size={15} />
    <input type="search" aria-label={global ? "Busca global" : "Buscar na lista de salas"}
      placeholder="Buscar salas, participantes…" value={value} onChange={event => onChange(event.target.value)} />
  </div>;
}

export function RoomCard({ room, busy, pending, featured, onEnter }: {
  room: ListedRoom; busy: boolean; pending: boolean; featured: boolean; onEnter: () => void;
}) {
  const live = roomIsLive(room);
  const category = roomCategory(room);
  const first = room.participants.find(member => member.sharing) ?? room.participants[0];
  const cover = category === "Trabalho" ? "work" : category === "Estudos" ? "study" : "screen";
  return <li className={`room-card${featured ? " room-card--featured" : ""}`}>
    <div className={`room-thumb room-thumb--${cover}`}>
      {live && <span className="badge-live"><i /> Ao vivo</span>}
      <div className="room-cover-frame" aria-hidden="true">
        <div className="room-cover-window"><i /><i /><i /></div>
        <div className="room-cover-content"><Icon name={cover === "work" ? "code" : cover === "study" ? "book" : "screen"} size={34} /></div>
      </div>
      {first && <div className="room-cover-people">
        <span><DirectoryAvatar name={first.nickname} /> {first.nickname}</span>
        <span className="room-avatar-stack">
          {room.participants.filter(member => member !== first).slice(0, 3).map((member, index) =>
            <DirectoryAvatar key={`${member.nickname}-${index}`} name={member.nickname} />)}
        </span>
      </div>}
    </div>
    <div className="room-card-body">
      <div className="room-card-heading">
        <h2>{room.name}</h2>
        <span className="room-capacity-count" aria-label={`${room.participants.length} de ${room.max_members} participantes`}>
          <Icon name="users" size={14} /> {room.participants.length} / {room.max_members}
        </span>
      </div>
      <div className="room-tags">
        {category && <span>{category}</span>}
        <span>{room.access_mode === "public" ? "Pública" : room.access_mode === "private" ? "Privada" : "Por convite"}</span>
        {live && <span>Transmissão de tela</span>}
      </div>
      <button className="primary" type="button" disabled={busy} onClick={onEnter}
        aria-label={`${room.access_mode === "invite" ? "Usar convite para" : "Entrar em"} ${room.name}`}
        aria-haspopup={room.access_mode !== "public" ? "dialog" : undefined}>
        {room.access_mode === "invite" ? "Usar convite" : pending ? "Entrando…" : "Entrar na sala"}
      </button>
    </div>
  </li>;
}
