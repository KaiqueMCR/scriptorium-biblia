import { baseStrong, chapterRange, decodeBcv, formatReference, needsDetails, type Sense } from "@scriptorium/core";
import type { Occurrence, WordUse } from "@scriptorium/db";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Bible, CatalogWork, StudyEntry, StudyText, StudyWord } from "../../shared/api.ts";
import type { OriginalWord } from "./draft.ts";
import { Icon } from "./icons.tsx";
import { formatSize, type Installer } from "./installer.ts";
import { moveFocus } from "./keyboard.ts";
import { bareWord, behindOf, originalOf } from "./original.ts";
import type { SermonStudy } from "./SermonText.tsx";
import { booksOf, formsOf, placeAmong, withForm } from "./uses.ts";

const LANGUAGES: Record<string, string> = { grc: "Texto grego", hbo: "Texto hebraico" };

/** O que abre o painel: uma palavra ou, sem número, as do versículo escolhido. Cada pedido é um objeto novo. */
export interface WantedWord {
  strongId?: string;
  /** A coluna em que a pessoa clicou. */
  bibleId?: number;
}

/** Uma palavra seguida pela Bíblia, a partir do versículo onde a pessoa estava. */
interface Trail {
  entry: StudyEntry;
  language: string;
  numberedId: number | undefined;
  work: string;
  uses: WordUse[];
  origin: number;
  /** null: todas as formas. */
  form: string | null;
  book: number;
  /** null: o livro inteiro. */
  chapter: number | null;
  /** A lista de livros está aberta. */
  books: boolean;
  mode: "list" | "walk";
}

interface Props {
  /** Muda quando a biblioteca muda: hora de ler as palavras outra vez. */
  works: unknown;
  /** O texto grego do catálogo, para baixar daqui mesmo. */
  original: CatalogWork | undefined;
  installer: Installer;
  /** Se a pessoa trouxe um dicionário, que sem o grego não tem uso. */
  hasDictionary: boolean;
  wanted: WantedWord;
  bcv: number;
  /** As traduções na tela. */
  columns: Bible[];
  /** Em que tradução mostrar os outros versículos. */
  bible: Bible;
  nameOf(book: number): string;
  /** As palavras que a pessoa escolheu, da última à primeira. */
  seen: OriginalWord[];
  onSeen(word: OriginalWord): void;
  onWord(word: OriginalWord): void;
  /** O número da palavra aberta, para marcá-la no texto da Bíblia. */
  onStrong(strongId: string | undefined): void;
  /** Só ao lado de um sermão. */
  onCite: SermonStudy["onCite"] | undefined;
  onGo(bcv: number): void;
  onClose(): void;
}

const addressOf = (bcv: number) => formatReference({ refStart: bcv, refEnd: bcv });
const count = (total: number) => total.toLocaleString("pt-BR");
const shortStrong = (strongId: string) => strongId.replace(/^([GH])0+/, "$1");
const languageOf = (strongId: string) => (strongId.startsWith("H") ? "hbo" : "grc");
const holds = ({ words }: StudyText, strongId: string | undefined) =>
  strongId === undefined ? -1 : words.findIndex(({ entries }) => entries.some((entry) => baseStrong(entry.strongId) === baseStrong(strongId)));

/** Embaixo da Bíblia: a palavra original, o que significa e onde mais aparece, sem tirar o material da tela. */
export function WordPanel(props: Props) {
  const { works, original, installer, hasDictionary, wanted, bcv, columns, bible, onStrong, onGo, onClose } = props;
  const root = useRef<HTMLElement>(null);
  const [study, setStudy] = useState<{ bcv: number; texts: StudyText[] }>();
  const [failed, setFailed] = useState(false);
  const [trail, setTrail] = useState<Trail>();
  /** A palavra que a pessoa segue de um versículo para outro. */
  const followed = useRef(wanted.strongId);
  const [asked, setAsked] = useState({ wanted, times: 0 });
  if (asked.wanted !== wanted) {
    setAsked({ wanted, times: asked.times + 1 });
    setTrail(undefined);
    if (wanted.strongId) followed.current = wanted.strongId;
  }
  // Escolher um versículo sem a palavra é deixar de segui-la.
  const [last, setLast] = useState(bcv);
  if (last !== bcv) {
    setLast(bcv);
    if (trail && bcv !== trail.origin && !trail.uses.some((use) => use.bcv === bcv)) setTrail(undefined);
  }
  // Com duas Bíblias de números Strong lado a lado, as palavras são as da coluna clicada.
  const readFrom = columns.find(({ id }) => id === wanted.bibleId)?.id ?? bible.id;

  useEffect(() => {
    let current = true;
    setFailed(false);
    window.scriptorium.getStudy(bcv, readFrom).then(
      (texts) => current && setStudy({ bcv, texts }),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [bcv, works, readFrom]);

  /** O botão clicado some com a troca: o foco segue para o que o substitui. */
  const moving = useRef(false);
  const change = (next: Trail | undefined) => {
    moving.current = root.current?.contains(document.activeElement) ?? false;
    if (trail) followed.current = trail.entry.strongId;
    setTrail(next);
  };
  useEffect(() => {
    if (moving.current) root.current?.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true });
    moving.current = false;
  }, [trail]);
  // Aberto pela faixa, sem uma palavra escolhida no texto, o teclado já começa nas palavras.
  const start = useRef(wanted.strongId === undefined);
  useEffect(() => {
    if (!start.current || (!study && !failed)) return;
    start.current = false;
    (root.current?.querySelector<HTMLElement>('.words button[tabindex="0"]') ?? root.current?.querySelector<HTMLElement>(".close-word"))?.focus({ preventScroll: true });
  }, [study, failed]);

  const marked = trail && baseStrong(trail.entry.strongId);
  useEffect(() => {
    if (!marked) return;
    onStrong(marked);
    return () => onStrong(undefined);
  }, [marked]);

  const close = (
    <button type="button" className="quiet close-word" aria-label="Fechar a palavra" title="Fechar (Esc)" onClick={onClose}>
      <Icon name="close" />
    </button>
  );
  const visit = (target: number, next: Trail | undefined) => {
    change(next);
    onGo(target);
  };
  const plain = (message: ReactNode) => (
    <>
      <div className="word-head"><h2>Palavras de {addressOf(bcv)}</h2>{close}</div>
      <div className="word-body">{message}</div>
    </>
  );
  const old = decodeBcv(bcv).book < 40;
  return (
    <section className="word-panel" ref={root} aria-label="Palavra original" data-mode={trail?.mode ?? "word"}>
      {trail?.mode === "walk" ? (
        <Walk trail={trail} bcv={bcv} close={close} onVisit={visit} onChange={change} />
      ) : trail ? (
        <Uses key={trail.entry.strongId} trail={trail} bible={bible} nameOf={props.nameOf} close={close} onVisit={visit} onChange={change} />
      ) : failed ? (
        plain(<p role="alert">Não foi possível ler o texto original. Escolha o versículo de novo.</p>)
      ) : study?.bcv === bcv && study.texts.length === 0 ? (
        plain(old || !original || original.status === "installed" ? (
          <p>{old ? "No Antigo Testamento, as palavras originais vêm de uma Bíblia com números Strong. Você pode adicionar uma na Biblioteca." : "Este versículo não está no texto grego que você tem."}</p>
        ) : (
          <Missing work={original} installer={installer} hasDictionary={hasDictionary} place={addressOf(bcv)} />
        ))
      ) : (
        // Enquanto o versículo novo não chega, o anterior pode não ter palavra nenhuma.
        study && study.texts.length > 0 && <Words key={`${study.bcv}-${asked.times}-${study.texts[0]!.numberedId}`} {...props} bcv={study.bcv} texts={study.texts} followed={followed} close={close} onChange={change} />
      )}
    </section>
  );
}

function Head({ entry, close, children }: { entry: StudyEntry; close: ReactNode; children?: ReactNode }) {
  const language = languageOf(entry.strongId);
  return (
    <div className="word-head">
      <h2>
        <b className="form" lang={language}>{entry.lemma || entry.translit}</b>{" "}
        <span className="source">{[entry.lemma && entry.translit, shortStrong(entry.strongId)].filter(Boolean).join(" · ")}</span>
      </h2>
      {children}
      {close}
    </div>
  );
}

type WordsProps = Props & {
  texts: StudyText[];
  followed: { current: string | undefined };
  close: ReactNode;
  onChange(trail: Trail): void;
};

/** As palavras do versículo, uma lista por vez (a da Bíblia com números ou a do original), e a escolhida. */
function Words({ texts, followed, columns, bible, bcv, nameOf, wanted, seen, onSeen, onWord, onStrong, onCite, close, onChange }: WordsProps) {
  // Uma palavra que só o grego traz, como um artigo citado num sermão, abre nele.
  const [shown, setShown] = useState(() => Math.max(0, texts.findIndex((text) => holds(text, followed.current) >= 0)));
  const text = texts[shown]!;
  const [index, setIndex] = useState<number | null>(() => {
    const found = holds(text, followed.current);
    return found >= 0 ? found : null;
  });
  const [listing, setListing] = useState(wanted.strongId === undefined);
  const { numberedId } = text;
  const word = index === null ? undefined : text.words[index];
  const entry = word?.entries[0];
  const sourceOf = (item: StudyWord) => (numberedId === undefined ? originalOf(item, bcv, text.language) : item.entries[0] && behindOf(item.entries[0], bcv));
  const source = word && sourceOf(word);
  const open = entry && baseStrong(entry.strongId);
  useEffect(() => {
    onStrong(open);
    return () => onStrong(undefined);
  }, [open]);
  // A palavra clicada no texto da Bíblia também entra nas que a pessoa viu.
  useEffect(() => {
    if (source) onSeen(source);
  }, []);
  const choose = (i: number) => {
    setIndex(i);
    followed.current = text.words[i]!.entries[0]?.strongId;
    const found = sourceOf(text.words[i]!);
    if (found) onSeen(found);
  };
  const before = seen.filter((item) => item.strongId !== entry?.strongId || item.bcv !== bcv);
  const other = texts.length > 1 ? (shown + 1) % texts.length : undefined;
  const list = listing || !entry;

  return (
    <>
      {entry ? (
        <Head key={entry.strongId} entry={entry} close={close}>
          <button type="button" className="link show-words" data-first aria-expanded={list} onClick={() => setListing(!listing)}>
            Palavras do versículo
          </button>
        </Head>
      ) : (
        <div className="word-head"><h2>Palavras de {addressOf(bcv)}</h2>{close}</div>
      )}
      <div className="word-body">
        {list && (
          <>
            <div
              className="words"
              role="group"
              aria-label={numberedId === undefined ? LANGUAGES[text.language] ?? "Texto original" : "Palavras do versículo"}
              lang={text.language}
              onKeyDown={(event) => {
                const button = moveFocus(event);
                if (button) choose(Number(button.value));
              }}
            >
              {text.words.map((item, i) => (
                <button key={i} type="button" data-move value={i} tabIndex={i === (index ?? 0) ? 0 : -1} aria-pressed={i === index} onClick={() => {
                  // Escolher entre as palavras deixa a lista aberta para a próxima.
                  setListing(true);
                  choose(i);
                }}>
                  {item.word}
                </button>
              ))}
            </div>
            <p className="source words-source">
              {numberedId !== undefined && !columns.some(({ id }) => id === numberedId) ? (
                <>Palavras da <b>{text.title}</b> em {addressOf(bcv)}: a tradução {bible.title} não traz os números Strong.{text.experimental && " Versão experimental."}</>
              ) : (
                `${addressOf(bcv)} · ${text.title}${text.experimental ? ", versão experimental" : ""}`
              )}
              {other !== undefined && (
                <> <button type="button" className="link" onClick={() => {
                  setListing(true);
                  setShown(other);
                  const found = holds(texts[other]!, followed.current);
                  setIndex(found >= 0 ? found : null);
                }}>{texts[other]!.numberedId === undefined ? "Ver todas em grego" : "Ver em português"}</button></>
              )}
            </p>
          </>
        )}
        <div className="entries" aria-live="polite">
          {word?.entries.length === 0 && <p>Nenhum léxico instalado explica esta palavra.</p>}
          {!word && <p>Escolha uma palavra aqui ou no texto para ver o significado.</p>}
          {word?.entries.map((item, i) => (
            <Meaning
              key={`${index}-${item.strongId}-${item.source}`}
              entry={item}
              form={numberedId === undefined ? word.word : item.form}
              language={text.language}
              titled={i > 0}
              numberedId={numberedId}
              work={text.title}
              bcv={bcv}
              nameOf={nameOf}
              onTrail={onChange}
            />
          ))}
        </div>
        {onCite && source && (
          <button type="button" className="outlined cite cite-word" onClick={() => onCite(source)}>
            Citar no sermão
          </button>
        )}
        {before.length > 0 && (
          <section className="seen" aria-labelledby="seen-title">
            <h3 id="seen-title">Palavras que você viu</h3>
            <ul>
              {before.map((item) => (
                <li key={`${item.strongId}-${item.bcv}`}>
                  <button type="button" onClick={() => onWord(item)}>
                    <b lang={item.language}>{item.text}</b> <span className="source">{addressOf(item.bcv)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}

/** Até este tamanho o verbete cabe inteiro, sem botão. */
const SHORT = 280;
/** Alguns sentidos são um ensaio: o começo basta até a pessoa pedir o resto. */
const LONG_SENSE = 220;
const shorten = (text: string) => (text.length > LONG_SENSE ? `${text.slice(0, text.lastIndexOf(" ", LONG_SENSE - 40)).replace(/[,;:.]$/, "")}…` : text);

/** Os sentidos principais; os detalhes ficam a um clique quando o verbete é longo. */
function Senses({ senses, language }: { senses: Sense[]; language: string }) {
  const [whole, setWhole] = useState(false);
  const length = senses.reduce((sum, { text, details }) => sum + text.length + details.reduce((total, detail) => total + detail.text.length, 0), 0);
  /** Sem os primeiros detalhes, "do ato de falar" ou "equivalente a 264" não explicariam nada. */
  const brief = senses.map((sense) => (needsDetails(sense) ? sense.details.filter(({ label }) => label.length === 1).slice(0, 5) : []));
  const hidden = length > SHORT && senses.some(({ text, details }, i) => text.length > LONG_SENSE || details.length > brief[i]!.length);
  return (
    <>
      <ol className="senses" lang={language}>
        {senses.map((sense, i) => (
          <li key={i}>
            <b>{sense.number}</b>
            <span>{hidden && !whole ? shorten(sense.text) : sense.text}</span>
            {(hidden && !whole ? brief[i]! : sense.details).map(({ label, text }) => <small key={label}>{label}) {text}</small>)}
          </li>
        ))}
      </ol>
      {hidden && (
        <button type="button" className="link" aria-expanded={whole} onClick={() => setWhole(!whole)}>
          {whole ? "Ver só o principal" : "Ver o verbete inteiro"}
        </button>
      )}
    </>
  );
}

/** Quantas formas aparecem antes de "Ver as". */
const FORMS = 6;

/** A palavra original: o que significa, como foi traduzida e quantas vezes aparece. */
function Meaning({ entry, form, language, titled, numberedId, work, bcv, nameOf, onTrail }: { entry: StudyEntry; form: string | undefined; language: string; titled: boolean; numberedId: number | undefined; work: string; bcv: number; nameOf(book: number): string; onTrail(trail: Trail): void }) {
  const [uses, setUses] = useState<WordUse[]>();
  const [all, setAll] = useState(false);
  const { strongId, lemma, translit, translation } = entry;
  useEffect(() => {
    let current = true;
    // Sem as contagens o verbete continua útil.
    window.scriptorium.listWordUses(strongId, numberedId).then((found) => current && setUses(found), () => {});
    return () => {
      current = false;
    };
  }, [strongId, numberedId]);
  const { book, chapter } = decodeBcv(bcv);
  const forms = uses ? formsOf(uses.map((use) => ({ ...use, text: numberedId === undefined ? bareWord(use.text) : use.text }))) : [];
  const follow = (change: Partial<Trail>) => onTrail({ entry, language, numberedId, work, uses: uses!, origin: bcv, form: null, book, chapter: null, books: false, mode: "list", ...change });
  const inChapter = chapterRange(book, chapter);
  const counts = uses && ([
    ["no capítulo", uses.filter((use) => use.bcv >= inChapter.start && use.bcv <= inChapter.end).length, { chapter }],
    [`em ${nameOf(book)}`, uses.filter((use) => decodeBcv(use.bcv).book === book).length, {}],
    [numberedId === undefined ? "no texto grego" : `na ${work}`, uses.length, { books: true }],
  ] as const);
  return (
    <section className="behind">
      {titled && <h3><b lang={languageOf(strongId)}>{lemma}</b> <span className="source">{translit} · {shortStrong(strongId)}</span></h3>}
      {uses && uses.length > 0 && (
        <div className="counts" role="group" aria-label="Ver as ocorrências">
          {counts!.map(([label, total, change]) => (
            <button key={label} type="button" disabled={total === 0} onClick={() => follow(change)}><b>{count(total)}</b> {label}</button>
          ))}
        </div>
      )}
      <div>
        {form && <p className="exact">Neste versículo: <b lang="grc">{bareWord(form)}</b>{entry.analysis && `, ${entry.analysis}`}</p>}
        {translation ? (
          <>
            <Senses senses={translation.senses} language={translation.language} />
            <p className="source">{translation.source}{translation.language === "pt" && ", em português"}</p>
            {entry.definition && <p className="source">{entry.language === "en" ? "Em inglês" : "Também"}: <b lang={entry.language}>{entry.definition}</b> · {entry.source}</p>}
          </>
        ) : entry.definition ? (
          <>
            <p className="meaning" lang={entry.language}>{entry.definition}</p>
            <p className="source">{entry.source}{entry.language === "en" && ", em inglês"}</p>
          </>
        ) : (
          <p className="no-dictionary">Para ler o significado, adicione um dicionário Strong na Biblioteca.</p>
        )}
      </div>
      {uses && uses.length > 0 && (
        <div className="translated">
          <h3>{numberedId === undefined ? "Formas no texto grego" : "Como foi traduzida"}</h3>
          <div className="renderings" lang={numberedId === undefined ? language : undefined}>
            {(all ? forms : forms.slice(0, FORMS)).map(({ text, total }) => (
              <button key={text} type="button" onClick={() => follow({ form: text, book: booksWith(uses, text, numberedId, book) })}>{text} <small>{count(total)}</small></button>
            ))}
            {!all && forms.length > FORMS && <button type="button" className="link" lang="pt-BR" onClick={() => setAll(true)}>Ver as {forms.length} formas</button>}
          </div>
        </div>
      )}
    </section>
  );
}

/** No grego, a pontuação da edição não faz outra forma. */
const cleanUses = (uses: WordUse[], numberedId: number | undefined) => (numberedId === undefined ? uses.map((use) => ({ ...use, text: bareWord(use.text) })) : uses);
/** O livro em que a pessoa está ou, se ele não tem esta forma, o que mais a usa. */
function booksWith(uses: WordUse[], form: string | null, numberedId: number | undefined, book: number): number {
  const books = booksOf(withForm(cleanUses(uses, numberedId), form));
  return (books.find((item) => item.book === book) ?? books[0])?.book ?? book;
}

interface TrailProps {
  trail: Trail;
  close: ReactNode;
  onVisit(bcv: number, trail: Trail | undefined): void;
  onChange(trail: Trail | undefined): void;
}

/** Quantos livros e versículos aparecem antes de "Ver os". */
const BOOKS = 8;
const VERSES = 60;

/** Onde a palavra aparece: por livro, por forma, e os versículos do livro escolhido. */
function Uses({ trail, bible, nameOf, close, onVisit, onChange }: TrailProps & { bible: Bible; nameOf(book: number): string }) {
  const { entry, numberedId, form, book, chapter, language, work } = trail;
  const [allBooks, setAllBooks] = useState(false);
  const [allForms, setAllForms] = useState(false);
  const [whole, setWhole] = useState(false);
  const [found, setFound] = useState<{ book: number; verses: Occurrence[] }>();
  const uses = cleanUses(trail.uses, numberedId);
  const forms = formsOf(uses);
  const chosen = withForm(uses, form);
  const books = booksOf(chosen);
  const most = books[0]?.total ?? 1;
  const listed = allBooks ? books : books.filter((item, i) => i < BOOKS || item.book === book);
  const verses = new Set(chosen.map(({ bcv }) => bcv));
  const shown = found?.book === book ? found.verses.filter(({ bcv }) => verses.has(bcv) && (chapter === null || decodeBcv(bcv).chapter === chapter)) : undefined;
  const total = chosen.filter(({ bcv }) => decodeBcv(bcv).book === book && (chapter === null || decodeBcv(bcv).chapter === chapter)).length;

  useEffect(() => {
    let current = true;
    setWhole(false);
    window.scriptorium.getOccurrences(entry.strongId, book, bible.id, numberedId).then((verses) => current && setFound({ book, verses }), () => current && setFound({ book, verses: [] }));
    return () => {
      current = false;
    };
  }, [entry.strongId, book, bible.id, numberedId]);

  return (
    <>
      <Head entry={entry} close={close}>
        <button type="button" className="link" data-first onClick={() => onChange(undefined)}>Ver o significado</button>
      </Head>
      <div className="word-body uses">
        {forms.length > 1 && (
          <div className="renderings" role="group" aria-label="Mostrar só uma forma" lang={numberedId === undefined ? language : undefined}>
            <button type="button" lang="pt-BR" aria-pressed={form === null} onClick={() => onChange({ ...trail, form: null })}>Todas</button>
            {(allForms ? forms : forms.filter(({ text }, i) => i < FORMS || text === form)).map(({ text, total }) => (
              <button key={text} type="button" aria-pressed={text === form} onClick={() => onChange({ ...trail, form: text, chapter: null, book: booksWith(trail.uses, text, numberedId, book) })}>{text} <small>{count(total)}</small></button>
            ))}
            {!allForms && forms.length > FORMS && <button type="button" className="link" lang="pt-BR" onClick={() => setAllForms(true)}>Ver as {forms.length} formas</button>}
          </div>
        )}
        <div className="uses-head">
          <h3 id="verses-title">{count(total)} {total === 1 ? "vez" : "vezes"} em {nameOf(book)}{chapter !== null && ` ${chapter}`}</h3>
          {chapter !== null && <button type="button" className="link" onClick={() => onChange({ ...trail, chapter: null })}>Ver o livro todo</button>}
          {books.length > 1 && (
            <button type="button" className="outlined plain choose-book" aria-expanded={trail.books} onClick={() => onChange({ ...trail, books: !trail.books })}>
              {books.length} livros <Icon name="down" />
            </button>
          )}
        </div>
        {trail.books && (
          <div className="bars" role="group" aria-label={`${count(chosen.length)} vezes ${numberedId === undefined ? "no texto grego" : `na ${work}`}, por livro`}>
            {listed.map((item) => (
              <button key={item.book} type="button" aria-pressed={item.book === book} onClick={() => onChange({ ...trail, book: item.book, chapter: null, books: false })}>
                <span>{nameOf(item.book)}</span>
                <i><i style={{ width: `${(item.total / most) * 100}%` }} /></i>
                <span>{count(item.total)}</span>
              </button>
            ))}
            {listed.length < books.length && <button type="button" className="link" onClick={() => setAllBooks(true)}>Ver os {books.length} livros</button>}
          </div>
        )}
        <section aria-labelledby="verses-title">
          <ul className="occurrences">
            {(whole ? shown : shown?.slice(0, VERSES))?.map(({ bcv, text, marks }) => {
              const { chapter, verse } = decodeBcv(bcv);
              return (
                <li key={bcv}>
                  <button type="button" onClick={() => onVisit(bcv, { ...trail, mode: "walk" })}>
                    <b>{chapter}:{verse || "título"}</b>
                    <span lang={bible.language}>{text ? paintMarks(text, marks) : `Sem este versículo na tradução ${bible.title}`}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!whole && shown && shown.length > VERSES && <button type="button" className="outlined" onClick={() => setWhole(true)}>Mostrar os {count(shown.length)} versículos</button>}
        </section>
      </div>
    </>
  );
}

function paintMarks(text: string, marks: Occurrence["marks"] = []): ReactNode[] {
  let at = 0;
  const pieces: ReactNode[] = [];
  for (const { start, end } of marks) {
    if (start < at) continue;
    pieces.push(text.slice(at, start), <mark key={start}>{text.slice(start, end)}</mark>);
    at = end;
  }
  return [...pieces, text.slice(at)];
}

/** De um versículo ao outro com a mesma palavra: o painel encolhe para a Bíblia aparecer. */
function Walk({ trail, bcv, close, onVisit, onChange }: TrailProps & { bcv: number }) {
  const { entry, form, numberedId, origin } = trail;
  const { position, total, previous, next } = placeAmong(withForm(cleanUses(trail.uses, numberedId), form), bcv);
  const sense = entry.translation?.senses[0];
  const meaning = sense ? shorten((needsDetails(sense) && sense.details[0]?.text) || sense.text) : entry.definition;
  return (
    <>
      <Head entry={entry} close={close}>
        <div className="stepper" role="group" aria-label="Andar pelas ocorrências">
          <button type="button" className="quiet" aria-label="Ocorrência anterior" title="Anterior" disabled={previous === undefined} onClick={() => onVisit(previous!, trail)}><Icon name="left" /></button>
          <span role="status">{form !== null && <>“{form}” · </>}Versículo {position ? count(position) : "–"} de {count(total)}</span>
          <button type="button" className="quiet" data-first aria-label="Próxima ocorrência" title="Próxima" disabled={next === undefined} onClick={() => onVisit(next!, trail)}><Icon name="right" /></button>
        </div>
      </Head>
      <div className="word-body">
        <div className="trail-links">
          {origin !== bcv && <button type="button" className="link" onClick={() => onVisit(origin, undefined)}>Voltar a {addressOf(origin)}</button>}
          <button type="button" className="link" onClick={() => onChange({ ...trail, mode: "list", ...(trail.uses.some((use) => use.bcv === bcv) && { book: decodeBcv(bcv).book, chapter: null }) })}>Ver as ocorrências</button>
          <button type="button" className="link" onClick={() => onChange(undefined)}>Ver o significado</button>
        </div>
        {meaning && <p className="brief" lang={entry.translation?.language ?? entry.language}>{meaning}</p>}
      </div>
    </>
  );
}

/** O grego ainda não chegou: o andamento aparece onde ele vai estar. */
function Missing({ work: { key, bytes }, installer, hasDictionary, place }: { work: CatalogWork; installer: Installer; hasDictionary: boolean; place: string }) {
  const position = installer.queue.indexOf(key);
  const percent = position === 0 ? Math.round(installer.fraction * 100) : 0;
  const failure = installer.failures[key];
  if (position >= 0) {
    return (
      <div className="missing">
        <h3 role="status">O texto grego está chegando</h3>
        <progress value={percent} max={100} aria-label="Baixando o texto grego" />
        <p className="source">{position > 0 ? "Na fila." : percent < 85 ? `${percent}% baixado.` : "Preparando o texto."} Pode continuar lendo: ele aparece aqui sozinho.</p>
      </div>
    );
  }
  return (
    <div className="missing">
      <h3>{failure ? "O texto grego não baixou" : hasDictionary ? "Falta o texto grego para usar o seu dicionário" : "Veja cada palavra em grego"}</h3>
      <p role={failure ? "alert" : undefined}>{failure ?? (hasDictionary ? `O dicionário explica cada palavra grega. É o texto grego que diz quais palavras estão em ${place}.` : "O Novo Testamento em grego, com o significado e onde mais cada palavra aparece.")}</p>
      <button type="button" className="outlined" onClick={() => installer.install([key])}>
        <Icon name="download" />
        {failure ? "Tentar de novo" : `Baixar${hasDictionary ? " o texto grego" : ""} · ${formatSize(bytes)}`}
      </button>
      {hasDictionary && !failure && <p className="source">Gratuito. Depois disso, funciona sem internet, só no Novo Testamento.</p>}
    </div>
  );
}
