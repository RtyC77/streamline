import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { AboutPage } from "./pages/AboutPage";
import { Brand } from "./components/Icon";
import "./styles.css";
import "./directory.css";
const path = location.pathname.replace(/\/$/, "") || "/";
const aboutPath = path === "/sobre";
const appPath = path === "/" || path === "/admin" || path === "/recuperar";
if (aboutPath) document.title = "Sobre o StreamLite";
if (!aboutPath && !appPath) document.title = "Página não encontrada | StreamLite";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {aboutPath ? <AboutPage /> : appPath ? <App /> : (
      <main className="account-shell">
        <Brand />
        <section className="entry-card account-card">
          <h1>Página não encontrada</h1>
          <a href="/">Voltar ao StreamLite</a>
        </section>
      </main>
    )}
  </React.StrictMode>,
);
