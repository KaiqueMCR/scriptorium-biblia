import { BOOKS } from "@scriptorium/core";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FoundText, SearchHit, SearchOptions, SearchResults, SearchScope, SearchSection } from "../../shared/api.ts";
import type { StudyView } from "../../shared/session.ts";
import { Icon } from "./icons.tsx";
import { keys, moveFocus } from "./keyboard.ts";
import { Empty } from "./Screen.tsx";

export interface Field {
  text: string;
  onText(text: string): void;
  /** Clique no campo: se ainda há uma busca escrita, mostra os resultados dela. */
  onReopen(): void;
  onEnter(): void;
}

const RESULTS = ".go-to, .hits button[data-move]";
export const firstResult = () => document.querySelector<HTMLElement>(`.results :is(${RESULTS})`);

export function SearchField({ text, onText, onReopen, onEnter }: Field) {
  return (
    <label className="search-field">
      <Icon name="search" />
      <input
        type="search"
        value={text}
        aria-label="Buscar em tudo"
        placeholder="Buscar ou ir para Rm 8:28"
        title={`Buscar (${keys("Mod+F")})`}
        spellCheck={false}
        onChange={(event) => onText(event.target.value)}
        onClick={onReopen}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          // O Esc do sistema apagaria o texto; aqui ele só fecha a busca.
          if (event.key === "Escape") event.preventDefault();
          else if (event.key === "Enter") {
            // Senão, o mesmo Enter abriria o resultado que acabou de receber o foco.
            event.preventDefault();
            onEnter();
          }
          else if (event.key === "ArrowDown") {
            event.preventDefault();
            firstResult()?.focus();
          }
        }}
      />
    </label>
  );
}

export type Find = { text: string; results: SearchResults } | { text: string; failed: true };
type Filters = Pick<SearchOptions, "section" | "scope" | "exact" | "limit">;

/** Quantos entram de cada vez. */
const STEP = 50;
const START: Filters = { section: "verses", scope: null, exact: false, limit: STEP };

export interface Search {
  text: string;
  /** Trocar a busca volta a lista ao começo; apagar tudo limpa também os filtros. */
  setText(text: string): void;
  find: Find | undefined;
  filters: Filters;
  setFilters(change: Partial<Filters>): void;
  /** Até onde a lista foi rolada: quem abre um versículo volta ao mesmo ponto. */
  top: RefObject<number>;
}

/** Busca enquanto a pessoa digita. A resposta anterior fica na tela até a nova chegar. version: o que mudou na biblioteca. */
export function useSearch(active: boolean, bibles: number[], version: unknown): Search {
  const [text, writeText] = useState("");
  const [filters, writeFilters] = useState(START);
  const [find, setFind] = useState<Find>();
  const top = useRef(0);
  const asked = useRef("");
  const reading = bibles.join();
  useEffect(() => {
    if (!active || !text.trim()) return;
    let current = true;
    // Só a digitação espera; um filtro responde no clique.
    const timer = setTimeout(() => {
      asked.current = text;
      window.scriptorium.search(text, { ...filters, bibles: reading.split(",").map(Number) }).then(
        (results) => current && setFind({ text, results }),
        () => current && setFind({ text, failed: true }),
      );
    }, text === asked.current ? 0 : 90);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text, active, filters, reading, version]);
  return {
    text,
    setText(value) {
      if (value.trim() !== text.trim()) {
        top.current = 0;
        writeFilters(value.trim() ? { ...filters, limit: STEP } : START);
      }
      writeText(value);
    },
    find,
    filters,
    setFilters(change) {
      if (change.limit === undefined) top.current = 0;
      writeFilters({ ...filters, limit: STEP, ...change });
    },
    top,
  };
}

interface Props {
  search: Search;
  /** O campo, quando não cabe no header. */
  field: Field | null;
  onGo(bcv: number, view?: StudyView): void;
  /** Abre um material no parágrafo encontrado, e a Bíblia no texto de que ele fala, se houver. */
  onMaterial(place: { id: number; at: number }, bcv: number | null): void;
}

export function SearchScreen({ search, field, onGo, onMaterial }: Props) {
  const { text, find, top } = search;
  const { section, scope, exact } = search.filters;
  const screen = useRef<HTMLElement>(null);
  // Uma busca nova começa do topo, com "Ir para" à vista; quem volta de um versículo retoma o ponto.
  useLayoutEffect(() => void (screen.current!.scrollTop = top.current), [text, section, scope, exact, top]);
  return (
    <main ref={screen} className="screen" aria-label="Busca" onScroll={(event) => (top.current = event.currentTarget.scrollTop)}>
      <div
        className="screen-page results"
        onKeyDown={(event) => {
          const first = document.activeElement === firstResult();
          if (first && event.key === "ArrowUp") {
            event.preventDefault();
            document.querySelector<HTMLElement>(".search-field input")?.focus();
          } else moveFocus(event, RESULTS);
        }}
      >
        {field && <SearchField {...field} />}
        {text.trim() && find && <Results find={find} search={search} onGo={onGo} onMaterial={onMaterial} />}
      </div>
    </main>
  );
}

const SECTIONS: { id: SearchSection; label: string; one: string; many: string; view?: StudyView }[] = [
  { id: "verses", label: "Bíblia", one: "versículo", many: "versículos" },
  { id: "comments", label: "Materiais", one: "trecho", many: "trechos", view: "comments" },
  { id: "notes", label: "Suas notas", one: "nota", many: "notas", view: "note" },
];
const number = (value: number) => value.toLocaleString("pt-BR");

function Results({ find, search, onGo, onMaterial }: { find: Find } & Pick<Props, "search" | "onGo" | "onMaterial">) {
  if ("failed" in find) return <p role="alert">Não foi possível buscar. Tente de novo.</p>;
  const { reference, found } = find.results;
  const total = found ? found.totals.verses + found.totals.comments + found.totals.notes : 0;
  return (
    <>
      <p className="sr-only" role="status">
        {reference?.bcv ? `Ir para ${reference.label}. ` : ""}
        {total === 1 ? "1 resultado" : `${number(total)} resultados`}
      </p>
      {reference &&
        (reference.bcv ? (
          <button type="button" data-move className="go-to" onClick={() => onGo(reference.bcv!)}>
            <Icon name="right" />
            Ir para {reference.label}
          </button>
        ) : (
          <p>{reference.label} não está na sua biblioteca.</p>
        ))}
      {found && total > 0 && <Found found={found} search={search} onGo={onGo} onMaterial={onMaterial} />}
      {total === 0 && !reference && (
        found ? (
          <Empty icon="search" title="Nenhum resultado para esta busca">Tente uma palavra só, ou parte dela. Também dá para ir direto a um endereço, como “Rm 8:28”.</Empty>
        ) : (
          <p className="hint">Digite pelo menos duas letras.</p>
        )
      )}
    </>
  );
}

function Found({ found, search, onGo, onMaterial }: { found: NonNullable<SearchResults["found"]> } & Pick<Props, "search" | "onGo" | "onMaterial">) {
  const { totals, section, books, total, hits } = found;
  const { filters, setFilters } = search;
  const { one, many, view } = SECTIONS.find(({ id }) => id === section)!;
  const list = useRef<HTMLUListElement>(null);
  /** Quem pediu mais continua do primeiro que chegou. */
  const next = useRef(0);
  useEffect(() => {
    if (!next.current || hits.length <= next.current) return;
    list.current?.querySelectorAll<HTMLElement>("button[data-move]")[next.current]?.focus({ preventScroll: true });
    next.current = 0;
  }, [hits]);
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Onde buscar" onKeyDown={(event) => moveFocus(event)?.click()}>
        {SECTIONS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-move
            id={`search-tab-${id}`}
            aria-selected={section === id}
            aria-controls="search-panel"
            tabIndex={section === id ? 0 : -1}
            disabled={totals[id] === 0}
            onClick={() => setFilters({ section: id })}
          >
            {label} <span>{number(totals[id])}</span>
          </button>
        ))}
      </div>
      <div id="search-panel" role="tabpanel" aria-labelledby={`search-tab-${section}`}>
        <Books books={books} scope={filters.scope} onScope={(scope) => setFilters({ scope })} />
        <section>
          <div className="found-head">
            <h3>{scopeName(filters.scope)}</h3>
            <p>{number(total)} {total === 1 ? one : many}</p>
            <label>
              <input type="checkbox" checked={filters.exact} onChange={(event) => setFilters({ exact: event.target.checked })} />
              Só a palavra exata
            </label>
          </div>
          {total === 0 && (
            <button type="button" className="outlined" onClick={() => setFilters({ scope: null })}>
              Ver em toda a Bíblia
            </button>
          )}
          <ul ref={list} className="hits">
            {hits.map((hit, i) => (
              <Hit key={section === "verses" ? hit.bcv : i} hit={hit} onGo={() => (hit.place ? onMaterial(hit.place, hit.bcv) : onGo(hit.bcv!, view))} />
            ))}
          </ul>
          {total > hits.length && (
            <div className="found-end">
              <p>{number(hits.length)} de {number(total)}</p>
              <button
                type="button"
                className="outlined more"
                onClick={() => {
                  next.current = hits.length;
                  setFilters({ limit: hits.length + STEP });
                }}
              >
                Mostrar mais {Math.min(STEP, total - hits.length)}
              </button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

const LAST_OLD = 39;
const PARTS = [["old", "Antigo Testamento"], ["new", "Novo Testamento"]] as const;
const partOf = (book: number) => (book > LAST_OLD ? "new" : "old");
/** O que os materiais dizem sem falar de um texto da Bíblia, como um glossário. */
const NONE = 0;
const nameOf = (book: number) => (book === NONE ? "Sem versículo" : BOOKS[book - 1]!.name);
const scopeName = (scope: SearchScope) => (scope === null ? "Toda a Bíblia" : typeof scope === "number" ? nameOf(scope) : PARTS.find(([part]) => part === scope)![1]);

/** Em que livros a busca aparece. Em janela estreita, um menu. */
function Books({ books, scope, onScope }: { books: { book: number; total: number }[]; scope: SearchScope; onScope(scope: SearchScope): void }) {
  const inPart = (part: "old" | "new") => books.filter(({ book }) => book !== NONE && partOf(book) === part);
  const sum = (items: typeof books) => items.reduce((all, { total }) => all + total, 0);
  // O livro escolhido fica na lista mesmo quando a busca nova não aparece nele.
  const listed = (part: "old" | "new") =>
    typeof scope === "number" && scope !== NONE && partOf(scope) === part && !books.some(({ book }) => book === scope)
      ? [...inPart(part), { book: scope, total: 0 }].sort((a, b) => a.book - b.book)
      : inPart(part);
  const loose = books.find(({ book }) => book === NONE)?.total ?? (scope === NONE ? 0 : undefined);
  const list = useRef<HTMLDivElement>(null);
  // O escolhido fica à vista ao voltar de um versículo ou quando a lista muda, sem mover a página.
  useLayoutEffect(() => {
    const box = list.current!;
    const chosen = box.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (chosen && (chosen.offsetTop < box.scrollTop || chosen.offsetTop + chosen.offsetHeight > box.scrollTop + box.clientHeight - 40))
      box.scrollTop = chosen.offsetTop - box.clientHeight / 2;
  }, [scope, books]);
  const row = (value: SearchScope, total: number) => (
    <button
      key={value}
      type="button"
      data-move
      className={typeof value === "number" && value !== NONE ? undefined : "part"}
      aria-pressed={scope === value}
      tabIndex={scope === value ? 0 : -1}
      onClick={() => onScope(value)}
    >
      {scopeName(value)} <span>{number(total)}</span>
    </button>
  );
  return (
    <>
      <div ref={list} className="found-books" role="group" aria-label="Livros" onKeyDown={(event) => moveFocus(event)}>
        {row(null, sum(books))}
        {PARTS.map(([part]) => [row(part, sum(inPart(part))), ...listed(part).map(({ book, total }) => row(book, total))])}
        {loose !== undefined && row(NONE, loose)}
      </div>
      <span className="select found-select">
        <select
          aria-label="Livro"
          value={scope ?? ""}
          onChange={({ target: { value } }) => onScope(value === "" ? null : value === "old" || value === "new" ? value : Number(value))}
        >
          <option value="">Toda a Bíblia ({number(sum(books))})</option>
          {PARTS.map(([part, label]) => (
            <optgroup key={part} label={label}>
              <option value={part}>{label} ({number(sum(inPart(part)))})</option>
              {listed(part).map(({ book, total }) => (
                <option key={book} value={book}>{nameOf(book)} ({number(total)})</option>
              ))}
            </optgroup>
          ))}
          {loose !== undefined && <option value={NONE}>{nameOf(NONE)} ({number(loose)})</option>}
        </select>
        <Icon name="down" />
      </span>
    </>
  );
}

function Hit({ hit, onGo }: { hit: SearchHit; onGo(): void }) {
  const [open, setOpen] = useState(false);
  const names = [...new Set(hit.others.map(({ source }) => source))];
  return (
    <li>
      <button type="button" data-move onClick={onGo}>
        <b>{hit.label || hit.source}</b>
        {hit.label && hit.source && <small>{hit.source}</small>}
        <span lang={hit.language || undefined}>{highlight(hit)}</span>
      </button>
      {names.length > 0 && (
        <button type="button" className="also" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="right" />
          Também em {new Intl.ListFormat("pt-BR").format(names)}
        </button>
      )}
      {open && (
        <div className="others">
          {hit.others.map((other, i) => (
            <p key={i}>
              <small>{other.source}</small>
              <span lang={other.language || undefined}>{highlight(other)}</span>
            </p>
          ))}
        </div>
      )}
    </li>
  );
}

function highlight({ text, ranges }: FoundText): ReactNode[] {
  let end = 0;
  const parts = ranges.flatMap((range) => {
    const before = text.slice(end, range.start);
    end = range.end;
    return [before, <mark key={range.start}>{text.slice(range.start, range.end)}</mark>];
  });
  return [...parts, text.slice(end)];
}
