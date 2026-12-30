import { Icon, Mark } from "./icons.tsx";
import { type Field, SearchField } from "./Search.tsx";
import { keys, MAC } from "./keyboard.ts";
import { type Place, type ScreenName } from "./PlacePicker.tsx";

interface Props {
  place: Place;
  bookName: string;
  /** Último capítulo do livro: reserva o espaço do número, para a seta não andar. */
  last: number;
  previous: Place | undefined;
  next: Place | undefined;
  onGo(place: Place): void;
  screen: ScreenName | undefined;
  /** Null quando não cabe: aí a busca é um botão, e o campo fica na tela dela. */
  field: Field | null;
  /** Fecha a tela que cobre a leitura. */
  onBack(): void;
  /** Há um sermão aberto por trás desta tela. */
  toSermon: boolean;
  onSearch(): void;
  onNotes(): void;
  onLibrary(): void;
  /** O que está baixando agora, de 0 a 1, ou o que falhou e a pessoa ainda não viu. */
  download: { title: string; fraction: number } | "failed" | undefined;
  study: boolean;
  onStudy(): void;
  onSettings(): void;
}

/** Enquanto algo baixa, o botão da Biblioteca conta como vai: nada novo na barra, e some sozinho. */
function describeDownload(download: Props["download"]) {
  if (!download) return { title: "Biblioteca" };
  const title = download === "failed" ? "Biblioteca: um texto não baixou" : `Biblioteca: baixando ${download.title}`;
  return { title, "aria-label": title, "data-download": download === "failed" ? "failed" : "running" };
}

/** Header, na cor da página e sempre à vista: onde ir, à esquerda; o que abrir, à direita. Nas outras telas, o lugar das setas de capítulo vira a volta ao texto. */
export function TopBar({ place, bookName, last, previous, next, onGo, screen, field, onBack, toSermon, onSearch, onNotes, onLibrary, download, study, onStudy, onSettings }: Props) {
  return (
    <header className="topbar" data-mac={MAC}>
      <h1 className="sr-only">{`${bookName} ${place.chapter}`}</h1>
      <Mark />
      {/* Os dois ocupam o mesmo espaço: o campo de busca não sai do lugar. */}
      <div className="start">
      {screen && (
        <button type="button" className="back" onClick={onBack} title={`${toSermon ? "Voltar ao sermão" : "Voltar ao texto"} (Esc)`}>
          <Icon name="left" />
          <span>{toSermon ? "Voltar ao sermão" : "Voltar ao texto"}</span>
        </button>
      )}
        <nav aria-label="Capítulo" hidden={screen !== undefined}>
          <button type="button" disabled={!previous} onClick={() => previous && onGo(previous)} aria-label="Capítulo anterior" title={`Capítulo anterior (${keys("Alt+←")})`}>
            <Icon name="left" />
          </button>
          <button type="button" className="where" popoverTarget="chapters" title={`Escolher livro, capítulo e versículo (${keys("Mod+G")})`}>
            <span className="where-book">{bookName}</span>
            <span className="where-number" style={{ minWidth: `${String(last).length}ch` }}>{place.chapter}</span>
            <Icon name="down" />
          </button>
          <button type="button" disabled={!next} onClick={() => next && onGo(next)} aria-label="Próximo capítulo" title={`Próximo capítulo (${keys("Alt+→")})`}>
            <Icon name="right" />
          </button>
        </nav>
      </div>
      {field ? (
        <SearchField {...field} />
      ) : (
        <button type="button" className="search-button" aria-pressed={screen === "search"} onClick={onSearch} title={`Buscar (${keys("Mod+F")})`}>
          <Icon name="search" />
          <span>Buscar</span>
        </button>
      )}
      <button type="button" className="toggle-study" hidden={screen !== undefined && screen !== "sermon"} aria-expanded={study} title={study ? "Fechar estudo (Esc)" : "Abrir estudo"} onClick={onStudy}>
        <Icon name="study" />
        <span>Estudo</span>
      </button>
      <button type="button" className="notes-button" aria-pressed={screen === "notes" || screen === "sermon"} onClick={onNotes} title={`Anotações (${keys("Mod+Shift+E")})`}>
        <Icon name="note" />
        <span>Anotações</span>
      </button>
      <button type="button" className="library-button" aria-pressed={screen === "library"} onClick={onLibrary} {...describeDownload(download)}>
        <Icon name="library" />
        <span>{download === "failed" ? "Não baixou" : download ? <>Baixando <span className="percent">{Math.round(download.fraction * 100)}%</span></> : "Biblioteca"}</span>
        {typeof download === "object" && <progress value={download.fraction} max={1} aria-hidden="true" />}
      </button>
      <button type="button" className="settings-button" aria-pressed={screen === "settings"} onClick={onSettings} aria-label="Configurações" title={`Configurações (${keys("Mod+,")})`}>
        <Icon name="settings" />
      </button>
    </header>
  );
}
