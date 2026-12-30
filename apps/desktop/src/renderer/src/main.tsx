import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/commissioner/wght.css";
import "@fontsource-variable/piazzolla/opsz.css";
import { App } from "./App.tsx";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Elemento #root não encontrado.");

/** No Windows, a barra de rolagem tira largura do texto; no Mac, fica por cima dele. O zoom a muda. */
const measureScrollbar = () => {
  const box = document.createElement("div");
  box.style.cssText = "position: absolute; visibility: hidden; width: 100px; overflow-y: scroll";
  document.body.append(box);
  document.documentElement.style.setProperty("--scrollbar", `${box.offsetWidth - box.clientWidth}px`);
  box.remove();
};
measureScrollbar();
window.addEventListener("resize", measureScrollbar);

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
