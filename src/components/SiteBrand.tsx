import { useState } from "react";
import { desktopBridge } from "../media/desktop-audio";
import { Brand, Icon } from "./Icon";
import { ReleaseInfo } from "./ReleaseInfo";

const installerUrl = "https://github.com/RtyC77/streamline/releases/latest/download/StreamLine-Desktop-Setup.exe";

export function SiteBrand() {
  const update = desktopBridge()?.update;
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function checkForUpdate() {
    if (!update || busy) return;
    setStatus("");
    setBusy(true);
    try {
      setStatus(await update() ?? "");
    } catch {
      setStatus("Não foi possível atualizar o StreamLine Desktop. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="home-brand">
      <Brand />
      <div className="desktop-action">
        {update ? (
          <button className="desktop-control" type="button" disabled={busy} aria-busy={busy} onClick={checkForUpdate}>
            <Icon name="refresh" size={15} />
            {busy ? "Verificando atualização…" : "Atualizar desktop"}
          </button>
        ) : (
          <a className="desktop-control" href={installerUrl} target="_blank" rel="noopener">
            <Icon name="download" size={15} /> Baixar para Windows
          </a>
        )}
        <span className={status ? "desktop-status" : undefined} role="status">{status}</span>
      </div>
      <ReleaseInfo />
    </div>
  );
}
