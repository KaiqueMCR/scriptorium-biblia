import { chapterRange, decodeBcv, getBook, type Passage } from "@scriptorium/core";
import type { Annotation, Highlight, SavedStudy } from "@scriptorium/db";
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Bible, Startup } from "../../shared/api.ts";
import { COVER_QUERY as COVER } from "../../shared/layout.ts";
import { type Appearance, parseView, type StudyView } from "../../shared/session.ts";
import { MAX_COLUMNS, Reader } from "./Reader.tsx";
import { type Row, toRows } from "./rows.ts";
import { Onboarding } from "./Onboarding.tsx";
import { type Installer, useInstaller } from "./installer.ts";
import { type Pin, RELATED } from "./Comments.tsx";
import { type SermonView, Study } from "./Study.tsx";
import { Icon } from "./icons.tsx";
import { type WantedWord, WordPanel } from "./WordPanel.tsx";
import type { Citation, OriginalWord } from "./draft.ts";
import { type Draft, SermonScreen } from "./SermonScreen.tsx";
import { chapterOf, firstVerse } from "./SermonText.tsx";
import { useLibrary } from "./library.ts";
import { DropZones, LibraryScreen } from "./LibraryScreen.tsx";
import { type NotesSection, NotesScreen } from "./Notes.tsx";
import { Resizer } from "./Resizer.tsx";
import { type Field, firstResult, SearchScreen, useSearch } from "./Search.tsx";
import { sameName } from "./SavedStudies.tsx";
import { Settings } from "./Settings.tsx";
import { Correct } from "./Correct.tsx";
import { CorrectBible } from "./CorrectBible.tsx";
import { PlacePicker, type Place, type ScreenName } from "./PlacePicker.tsx";
import { TopBar } from "./TopBar.tsx";
import type { Spot, Wanted } from "./WorkReader.tsx";

export function App() {
  const [startup, setStartup] = useState<Startup>();
  const [error, setError] = useState<string>();
  const [appearance, setAppearance] = useState<Appearance>();
  const [welcoming, setWelcoming] = useState(false);
  const refresh = useCallback(async () => setStartup(await window.scriptorium.open()), []);
  const installer = useInstaller(refresh);

  useEffect(() => {
    window.scriptorium.open().then(
      (startup) => {
        setStartup(startup);
        setAppearance(startup.appearance);
        // Quem fechou o app na primeira abertura volta a ela, mesmo com a Bíblia que já vem pronta.
        const own = startup.bibles.filter(({ key }) => !startup.catalog.some((work) => work.bundled && work.key === key));
        setWelcoming(startup.contents.length === 0 || (!startup.session && own.length === 0));
        if (startup.toInstall) installer.install([startup.toInstall]);
      },
      (reason: unknown) => setError(String(reason)),
    );
  }, []);
  useEffect(() => window.scriptorium.onAppearance(setAppearance), []);
  const color = appearance?.color;
  useLayoutEffect(() => {
    if (color) document.documentElement.dataset["color"] = color;
  }, [color]);

  if (error) {
    return (
      <main className="notice" role="alert">
        <h1>Não foi possível abrir sua biblioteca</h1>
        <p>Feche o Scriptorium e abra de novo. Suas anotações continuam guardadas.</p>
        <p className="source">{error}</p>
      </main>
    );
  }
  if (!startup || !appearance) return null;
  if (welcoming) {
    return (
      <Onboarding
        startup={startup}
        appearance={appearance}
        onAppearance={setAppearance}
        installer={installer}
        onRefresh={refresh}
        onFinish={async (session) => {
          await window.scriptorium.saveSession(session);
          await refresh();
          setWelcoming(false);
        }}
      />
    );
  }
  return <Workspace startup={startup} appearance={appearance} onAppearance={setAppearance} installer={installer} onRefresh={refresh} />;
}

/** Painel ao lado, embaixo ou, quando falta espaço (zoom alto), no lugar do texto. */
type Layout = "side" | "below" | "cover";
/** Mais que isso já não ajuda a voltar. */
const WORDS_SEEN = 9;
const SIDE = "(min-width: 1040px)";
const readLayout = (): Layout => (matchMedia(COVER).matches ? "cover" : matchMedia(SIDE).matches ? "side" : "below");

function useLayout(onCover: () => void): Layout {
  const [layout, setLayout] = useState(readLayout);
  const [first] = useState(layout);
  useEffect(() => {
    const queries = [matchMedia(COVER), matchMedia(SIDE)];
    const update = () => {
      // O texto não pode sumir só porque a pessoa aumentou o zoom.
      if (readLayout() === "cover") onCover();
      setLayout(readLayout());
    };
    for (const query of queries) query.addEventListener("change", update);
    // A janela pode mudar de tamanho entre a primeira leitura e este ponto, sem ninguém escutando.
    if (readLayout() !== first) update();
    return () => {
      for (const query of queries) query.removeEventListener("change", update);
    };
  }, [onCover, first]);
  return layout;
}

interface WorkspaceProps {
  startup: Startup;
  appearance: Appearance;
  onAppearance(appearance: Appearance): void;
  installer: Installer;
  /** Lê a biblioteca de novo, depois de instalar ou remover uma obra. */
  onRefresh(): Promise<void>;
}

function Workspace({ startup, appearance, onAppearance, installer, onRefresh }: WorkspaceProps) {
  const { bibles, contents, session } = startup;
  const places = useMemo(
    () => contents.flatMap(({ book, chapters }) => chapters.map((chapter): Place => ({ book, chapter }))),
    [contents],
  );
  const saved = places.find(({ book, chapter }) => book === session?.book && chapter === session.chapter);

  /** Falhas de download que a pessoa já viu, na Biblioteca. */
  const [seen, setSeen] = useState<Installer["failures"]>({});
  const { queue, fraction, failures } = installer;
  // A que vem com o app entra sem aviso: não há download para acompanhar.
  const quiet = (key: string | undefined) => startup.catalog.some((work) => work.key === key && work.bundled);
  const running = quiet(queue[0]) ? undefined : startup.catalog.find(({ key }) => key === queue[0]);
  const download = running ? { title: running.title, fraction } : Object.keys(failures).some((key) => !quiet(key) && seen[key] !== failures[key]) ? "failed" as const : undefined;

  const [place, setPlace] = useState<Place>(saved ?? places[0]!);
  const [selected, setSelected] = useState(saved ? session!.verse : null);
  const [columns, setColumns] = useState<Bible[]>(() => {
    const known = (session?.columns ?? []).flatMap((key) => bibles.find((bible) => bible.key === key) ?? []);
    return known.length > 0 ? [...new Set(known)].slice(0, MAX_COLUMNS) : bibles.slice(0, MAX_COLUMNS);
  });
  /** O que a pessoa quer ver, mesmo que uma das Bíblias ainda esteja sendo baixada. */
  const [wanted, setWanted] = useState(() => (session?.columns.length ? session.columns : columns.map(({ key }) => key)));
  const chooseColumns = (next: Bible[]) => {
    setColumns(next);
    setWanted(next.map(({ key }) => key));
  };
  const [highlights, setHighlights] = useState<readonly Highlight[]>(startup.highlights);
  // Uma obra instalada, completada ou removida muda a lista: as colunas seguem pela chave.
  const [known, setKnown] = useState(bibles);
  if (known !== bibles) {
    setKnown(bibles);
    const found = wanted.flatMap((key) => bibles.find((bible) => bible.key === key) ?? []);
    setColumns(found.length > 0 ? found.slice(0, MAX_COLUMNS) : bibles.slice(0, 1));
    // Um texto corrigido leva junto as palavras dos grifos; os que mudaram na tela enquanto isso ficam.
    const quotes = new Map(startup.highlights.map((item) => [item.id, item]));
    setHighlights((items) => items.map((item) => {
      const { refStart, refEnd, quote, before, after } = quotes.get(item.id) ?? item;
      return quote === item.quote && refStart === item.refStart && refEnd === item.refEnd ? item : { ...item, refStart, refEnd, quote, before, after };
    }));
  }
  const [study, setStudy] = useState(() => (session?.study ?? true) && readLayout() !== "cover");
  const [view, setView] = useState(session?.view ?? "comments");
  /** O que a pessoa lê ao lado da Bíblia, pela chave; sem escolha, o estudo abre o primeiro que fala do texto. */
  const [material, setMaterial] = useState(session?.material ?? undefined);
  const spot = useRef<Spot>(undefined);
  /** As passagens relacionadas que esperam no estudo enquanto a Bíblia anda. */
  const [pin, setPin] = useState<Pin>();
  /** O material que se corrige, e onde. */
  const [correcting, setCorrecting] = useState<string>();
  const correctAt = useRef(0);
  /** Se a correção foi aberta da Biblioteca: concluir volta para lá. */
  const fromLibrary = useRef(false);
  /** Sobe a cada correção concluída: o material aberto é lido outra vez. */
  const [version, setVersion] = useState(0);
  const [panel, setPanel] = useState(session?.panel ?? { side: null, below: null, word: null });
  const [screen, setScreen] = useState<ScreenName>();
  /** De uma tela para outra não há esmaecimento: o texto apareceria por trás. */
  const lastScreen = useRef(screen);
  const switching = lastScreen.current !== undefined && screen !== undefined;
  useEffect(() => {
    lastScreen.current = screen;
  }, [screen]);
  const [section, setSection] = useState<NotesSection>("notes");
  /** O sermão aberto: continua montado por trás das outras telas, com o cursor onde estava. */
  const [sermon, setSermon] = useState<{ id: string; base: Passage | null; shown: Passage | null; verse: number | null }>();
  // O estudo ao lado do sermão tem o próprio lugar: voltar à leitura a encontra como estava.
  const [sermonStudy, setSermonStudy] = useState(true);
  const [sermonView, setSermonView] = useState<SermonView>("text");
  const [sermonBible, setSermonBible] = useState<string>();
  const [wantedWork, setWantedWork] = useState<Wanted>();
  /** O que o painel da palavra mostra; fechado, nada. */
  const [word, setWord] = useState<WantedWord>();
  const [lostSource, setLostSource] = useState(false);
  const draft = useRef<Draft>(null);
  const showText = () => {
    setScreen(undefined);
    setSermon(undefined);
  };
  const [annotations, setAnnotations] = useState<ReadonlyMap<number, Annotation>>(() => new Map(startup.annotations.map((item) => [item.bcv, item])));
  const [studies, setStudies] = useState(startup.studies);
  const [studiesFailed, setStudiesFailed] = useState(false);
  const library = useLibrary(startup.commentaries, useCallback(() => setScreen("library"), []), onRefresh);
  /** Quem abriu o painel pelo botão vai para ele; quem escolheu um versículo continua no texto. */
  const studyFocus = useRef(false);
  // O capítulo na tela só troca quando o novo chega: não há tela vazia no meio.
  const [page, setPage] = useState<{ place: Place; columns: Bible[]; rows: Row[] }>();
  const [failed, setFailed] = useState(false);
  const top = useRef<number | null>(saved ? session!.top : null);

  const search = useSearch(screen === "search", columns.map(({ id }) => id), library.commentaries);
  const { text, setText, find } = search;

  const layout = useLayout(useCallback(() => {
    setStudy(false);
    setSermonStudy(false);
  }, []));

  // O que já está aberto ao iniciar não faz entrada: o movimento só responde à pessoa.
  useEffect(() => {
    const started = setTimeout(() => (document.documentElement.dataset["motion"] = "on"), 300);
    return () => clearTimeout(started);
  }, []);

  useEffect(() => window.scriptorium.onOpenSettings(() => !document.querySelector("dialog[open]") && setScreen("settings")), []);
  useEffect(() => {
    let current = true;
    const ids = columns.map(({ id }) => id);
    window.scriptorium.getChapter(ids, place.book, place.chapter).then(
      (verses) => {
        if (!current) return;
        setFailed(false);
        setPage({ place, columns, rows: toRows(verses, ids) });
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [place, columns]);

  const save = useRef(() => {});
  save.current = () =>
    void window.scriptorium.saveSession({
      ...place,
      verse: selected,
      top: top.current,
      columns: wanted,
      study,
      view,
      material: material ?? null,
      panel,
    });
  useEffect(() => save.current(), [place, selected, wanted, study, view, material, panel]);
  const onScrolled = useCallback(() => save.current(), []);

  const index = places.findIndex(({ book, chapter }) => book === place.book && chapter === place.chapter);
  const previous = places[index - 1];
  const next = places[index + 1];

  const go = (target: Place) => {
    showText();
    if (target.book === place.book && target.chapter === place.chapter) return;
    top.current = null;
    setSelected(null);
    setPlace(target);
  };

  /** O capítulo escolhido na lista abre sempre no começo, na Bíblia e no material, também quando já está aberto. */
  const pickChapter = (target: Place) => {
    if (target.book === place.book && target.chapter === place.chapter) {
      top.current = null;
      setSelected(null);
      document.querySelector(".reader")?.scrollTo({ top: 0 });
    }
    go(target);
    setWantedWork((before) => ({ id: before?.id ?? 0, hidden: before?.hidden ?? false, chapter: true }));
  };

  /** Abre um versículo de qualquer capítulo, já à vista. */
  const goToVerse = (bcv: number, block: ScrollLogicalPosition = "nearest") => {
    const { book, chapter } = decodeBcv(bcv);
    showText();
    if (book === place.book && chapter === place.chapter) {
      // Se o texto está escondido pelo estudo, é daqui que ele volta.
      if (layout === "cover") top.current = bcv;
      document.querySelector(`[data-bcv="${bcv}"]`)?.scrollIntoView({ block });
    } else {
      top.current = bcv;
      setPlace({ book, chapter });
    }
    setSelected(bcv);
    if (layout === "cover") setStudy(false);
  };

  /** A Bíblia vai ao lugar que a pessoa abriu num material. A introdução de um livro abre o capítulo 1. */
  const leadBible = (address: number, show = false): number | undefined => {
    const { book, chapter: number, verse } = decodeBcv(address);
    const chapter = Math.max(1, number);
    if (!places.some((item) => item.book === book && item.chapter === chapter)) return undefined;
    const same = book === place.book && chapter === place.chapter;
    if (verse > 0) goToVerse(address);
    else go({ book, chapter });
    setStudy(!(show && layout === "cover"));
    return verse > 0 ? address : ((same ? selected : null) ?? chapterRange(book, chapter).start);
  };

  // Devolve o foco ao versículo, depois que o texto voltar a aparecer.
  const focusVerse = () => {
    const before = document.activeElement;
    requestAnimationFrame(() => {
      // Numa máquina lenta, a pessoa pode já estar em outro lugar: o foco dela não se tira.
      const now = document.activeElement;
      if (now && now !== before && now !== document.body) return;
      document.querySelector<HTMLElement>('.verse button[tabindex="0"]')?.focus({ preventScroll: true });
    });
  };
  const closeStudy = () => {
    setStudy(false);
    focusVerse();
  };

  const closeWord = () => {
    setWord(undefined);
    if (!sermon) focusVerse();
  };

  /** Em janela estreita, a palavra fica no lugar do estudo: quem pede o estudo quer vê-lo. */
  const uncoverStudy = () => {
    if (layout === "below") setWord(undefined);
  };
  /** Abre o estudo em uma aba, sem tirar a pessoa do texto. */
  const openStudy = (view: StudyView) => {
    uncoverStudy();
    studyFocus.current = false;
    setView(view);
    setStudy(true);
  };
  /** Abre um material ao lado da Bíblia: no parágrafo pedido ou onde ele fala do texto na tela. */
  const openMaterial = (id: number, at?: number) => {
    const work = library.commentaries.find((item) => item.id === id);
    if (!work) return;
    setPin(undefined);
    setMaterial(work.key);
    setWantedWork({ id, ...(at !== undefined && { at }), hidden: !work.visible });
  };
  const readMaterial = (id: number, at?: number) => {
    showText();
    openMaterial(id, at);
    openStudy("comments");
    studyFocus.current = true;
  };
  const writeNote = (bcv: number | null, field = "note") => {
    flushSync(() => {
      showText();
      if (bcv !== null) setSelected(bcv);
      openStudy("note");
    });
    document.getElementById(field)?.focus();
  };

  const [unsaved, setUnsaved] = useState(false);
  /** Onde a pessoa acabou de escrever: o campo diz que está guardado. */
  const [savedNote, setSavedNote] = useState<number | string>();
  const watch = (saving: Promise<void>, written?: number | string) =>
    void saving.then(
      () => {
        setUnsaved(false);
        if (written !== undefined) setSavedNote(written);
      },
      () => {
        setUnsaved(true);
        setSavedNote(undefined);
      },
    );
  /** A tela muda na hora; a gravação vem junto, a cada tecla, e uma falha nunca passa calada. */
  const annotate = (bcv: number, change: Partial<Annotation>, saving: Promise<void>) => {
    const item = { bcv, marked: false, note: "", ...annotations.get(bcv), ...change };
    const others = new Map(annotations);
    if (item.marked || item.note) others.set(bcv, item);
    else others.delete(bcv);
    setAnnotations(others);
    watch(saving, change.note === undefined ? undefined : bcv);
  };
  const saveHighlight = (highlight: Highlight, covered: string[] = []) => {
    setHighlights((items) => {
      const others = items.filter(({ id }) => !covered.includes(id));
      return others.some(({ id }) => id === highlight.id) ? others.map((item) => (item.id === highlight.id ? highlight : item)) : [...others, highlight];
    });
    const before = highlights.find(({ id }) => id === highlight.id);
    watch(window.scriptorium.saveHighlight(highlight, covered), before && before.note !== highlight.note ? highlight.id : undefined);
  };
  const removeHighlight = (id: string) => {
    setHighlights((items) => items.filter((item) => item.id !== id));
    watch(window.scriptorium.removeHighlight(id));
  };
  const toggleMark = (bcv: number | null) => {
    if (bcv === null) return;
    const marked = !annotations.get(bcv)?.marked;
    annotate(bcv, { marked }, window.scriptorium.setMarked(bcv, marked));
  };

  const openSearch = () => {
    flushSync(() => setScreen("search"));
    document.querySelector<HTMLInputElement>(".search-field input")?.focus();
  };
  const goToResult = (bcv: number, view?: StudyView) => {
    // Um endereço já cumpriu seu papel. Uma palavra fica no campo, a um clique dos outros resultados.
    if (find && "results" in find && find.results.reference?.bcv === bcv) setText("");
    goToVerse(bcv);
    if (view) openStudy(view);
    focusVerse();
  };
  const goToMaterial = ({ id, at }: { id: number; at: number }, bcv: number | null) => {
    if (bcv !== null) goToResult(bcv);
    readMaterial(id, at);
  };
  const field: Field = {
    text,
    onText: (value) => {
      setText(value);
      // O texto bíblico só dá lugar aos resultados quando há o que buscar; apagar tudo o traz de volta.
      if (value.trim()) {
        if (screen !== "search") openSearch();
      } else if (screen === "search" && layout !== "cover") setScreen(sermon && "sermon");
    },
    onReopen: () => {
      if (text.trim() && screen !== "search") openSearch();
    },
    onEnter: () => {
      if (screen !== "search") return text.trim() ? openSearch() : undefined;
      // Só vale a resposta do que está escrito agora.
      if (find?.text !== text || "failed" in find) return;
      const target = find.results.reference?.bcv;
      if (target) goToResult(target);
      else firstResult()?.focus();
    },
  };

  const openSermon = (id: string) => {
    setSermon({ id, base: null, shown: null, verse: null });
    setSermonStudy(layout !== "cover");
    setSermonView("text");
    setLostSource(false);
    setWord(undefined);
    setScreen("sermon");
  };
  const showPassage = (shown: Passage | null, verse: number | null = null) => {
    setSermon((open) => open && { ...open, shown, verse });
    setSermonView("text");
  };
  /** Um endereço no estudo do sermão abre ali mesmo: o texto que a pessoa escreve não sai da tela. */
  const consult = (bcv: number) => {
    const inside = sermon?.shown && bcv >= sermon.shown.refStart && bcv <= sermon.shown.refEnd;
    showPassage(inside ? sermon.shown : chapterOf(bcv), bcv);
  };
  const citeInSermon = (citation: Citation | OriginalWord) => {
    // Com o estudo no lugar do texto, a citação cairia fora da vista.
    if (layout === "cover") flushSync(() => setSermonStudy(false));
    draft.current?.cite(citation);
  };
  const [words, setWords] = useState<OriginalWord[]>([]);
  /** O número Strong da palavra aberta no painel. */
  const [strong, setStrong] = useState<string>();
  const see = (word: OriginalWord) => setWords((words) => [word, ...words.filter(({ strongId, bcv }) => strongId !== word.strongId || bcv !== word.bcv)].slice(0, WORDS_SEEN));
  const openWord = (word: OriginalWord) => {
    if (sermon) return openSource(word);
    goToVerse(word.bcv);
    setWord({ strongId: word.strongId });
  };
  const openSource = (citation: Citation | OriginalWord) => {
    if (citation.kind === "original") {
      setLostSource(false);
      studyFocus.current = false;
      setSermonStudy(true);
      consult(citation.bcv);
      setWord({ strongId: citation.strongId });
      return;
    }
    const { kind, work, refStart } = citation;
    const material = library.commentaries.find(({ key }) => key === work);
    const lost = kind === "material" ? !material : !bibles.some(({ key }) => key === work);
    setLostSource(lost);
    if (lost && kind === "material") return;
    studyFocus.current = false;
    setSermonStudy(true);
    consult(firstVerse(citation));
    if (kind === "bible") {
      if (!lost) setSermonBible(work);
      return;
    }
    setSermon((open) => open && { ...open, verse: firstVerse({ refStart, refEnd: refStart }) });
    openMaterial(material!.id);
    uncoverStudy();
    setSermonView("comments");
  };

  useEffect(() => setSeen((now) => (screen === "library" ? failures : Object.fromEntries(Object.entries(now).filter(([key, text]) => failures[key] === text)))), [screen, failures]);

  const corrected = correcting === undefined ? undefined : library.commentaries.find(({ key }) => key === correcting);
  const leaveCorrection = useRef(() => {});
  leaveCorrection.current = () => {
    setVersion((version) => version + 1);
    if (corrected && !fromLibrary.current) openMaterial(corrected.id, correctAt.current);
    setCorrecting(undefined);
  };
  /** A Bíblia que se corrige, e de onde se veio. */
  const [bibleToCorrect, setBibleToCorrect] = useState<string>();
  const correctedBible = bibles.find(({ key }) => key === bibleToCorrect);
  const correctBible = (key: string, library = false) => {
    fromLibrary.current = library;
    setBibleToCorrect(key);
    setScreen("correct-bible");
  };
  const finishBible = () => {
    if (!fromLibrary.current) return closeScreen();
    flushSync(() => setScreen("library"));
    document.querySelector<HTMLElement>(`[data-bible="${CSS.escape(bibleToCorrect ?? "")}"]`)?.focus();
  };
  // Por onde quer que se saia, a leitura traz o texto e os grifos como ficaram.
  useEffect(() => (screen === "correct-bible" ? () => void onRefresh() : undefined), [screen]);
  const correct = (key: string, at: number, library = false) => {
    correctAt.current = at;
    fromLibrary.current = library;
    setCorrecting(key);
    setScreen("correct");
  };
  /** Da Biblioteca, começa onde a pessoa parou de ler; se nunca leu, onde o material fala do texto aberto. */
  const correctFromLibrary = async (id: number) => {
    const key = library.commentaries.find((work) => work.id === id)?.key;
    if (!key) return;
    const { last, recent } = await window.scriptorium.readWork(id);
    const point = last ?? recent[0] ?? (await window.scriptorium.listPlaces(selected ?? here, id)).find(({ resourceId, speaks }) => resourceId === id && speaks === "about")?.places[0];
    correct(key, point?.at ?? 0, true);
  };
  const finishCorrection = () => {
    if (!fromLibrary.current) return closeScreen();
    const id = corrected?.id;
    flushSync(() => setScreen("library"));
    document.querySelector<HTMLElement>(`[popovertarget="work-menu-${id}"]`)?.focus();
  };
  // Por onde quer que se saia, a leitura volta no parágrafo em que a pessoa parou de corrigir.
  useEffect(() => (screen === "correct" ? () => leaveCorrection.current() : undefined), [screen]);
  const closeScreen = () => {
    // As outras telas se abrem por cima do sermão: fechá-las volta a ele.
    if (sermon && screen !== "sermon") {
      if (screen === "search") setText("");
      setScreen("sermon");
      return;
    }
    setSermon(undefined);
    setScreen(undefined);
    if (screen === "search") {
      setText("");
      focusVerse();
    }
    else document.querySelector<HTMLElement>(`.${screen === "sermon" ? "notes" : screen}-button`)?.focus();
  };

  const toggleNotes = () => {
    if (screen === "notes") return closeScreen();
    // Do sermão, volta-se à lista de onde ele veio.
    if (sermon) setSection("sermons");
    setSermon(undefined);
    setScreen("notes");
  };

  const shortcuts = useRef((_event: KeyboardEvent) => {});
  shortcuts.current = (event) => {
    // Durante a pregação, só valem as teclas dela.
    if (document.querySelector("dialog[open]")) return;
    const popover = document.querySelector(":popover-open");
    // No macOS, ⌥ com setas anda por palavras em um campo de texto.
    const typing = event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLInputElement && ["search", "text"].includes(event.target.type)) || (event.target instanceof HTMLElement && event.target.isContentEditable);
    const command = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey ? event.key.toLowerCase() : "";
    if (!typing && event.altKey && !event.metaKey && !event.ctrlKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const target = event.key === "ArrowLeft" ? previous : next;
      event.preventDefault();
      if (target && !popover && !sermon) go(target);
    } else if (command === "f") {
      event.preventDefault();
      if (layout === "cover") openSearch();
      const input = document.querySelector<HTMLInputElement>(".search-field input");
      input?.focus();
      input?.select();
    } else if (command === "d" && !screen) {
      event.preventDefault();
      if (!event.repeat) toggleMark(selected);
    } else if (command === "e" && !screen) {
      event.preventDefault();
      writeNote(null);
    } else if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === "e") {
      event.preventDefault();
      if (!event.repeat && !popover) toggleNotes();
    } else if (command === "g") {
      event.preventDefault();
      document.querySelector<HTMLButtonElement>(".where")?.click();
    } else if (event.key === "Escape" && !popover) {
      // Quem está escrevendo não sai do sermão por uma tecla.
      if (screen === "sermon" && typing) return;
      if (wordShown && (!screen || screen === "sermon")) closeWord();
      else if (screen === "correct") finishCorrection();
      else if (screen === "correct-bible") finishBible();
      else if (screen) closeScreen();
      // Na busca ainda sem resultados, Esc só devolve o foco ao texto.
      else if (event.target instanceof HTMLInputElement) focusVerse();
      else if (study) closeStudy();
    }
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcuts.current(event);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);

  const nameOf = (book: number) => contents.find((item) => item.book === book)?.name ?? getBook(book).name;
  const keepStudies = (next: SavedStudy[]) => {
    const before = studies;
    setStudies(next);
    // Sem conseguir guardar, a lista volta a dizer a verdade.
    return window.scriptorium.saveStudies(next).then(() => {
      setStudiesFailed(false);
      return true;
    }, () => {
      setStudies(before);
      setStudiesFailed(true);
      return false;
    });
  };
  const saveStudy = (name: string) => {
    const work = library.commentaries.find(({ key }) => key === material)?.key;
    const saved: SavedStudy = {
      name, savedAt: Date.now(), ...place, verse: selected, top: top.current, columns: columns.map(({ key }) => key), study, view,
      pin: pin ? { bcv: pin.bcv, group: RELATED, work: null } : work ? { bcv: selected ?? here, group: "material", work } : null,
    };
    return keepStudies([saved, ...studies.filter((item) => !sameName(item.name, name))]);
  };
  const openSavedStudy = ({ book, chapter, verse, top: first, columns: keys, study, view: tab, pin: held }: SavedStudy) => {
    showText();
    studyFocus.current = false;
    top.current = first ?? verse;
    setPlace({ book, chapter });
    setSelected(verse);
    const found = keys.flatMap((key) => bibles.find((bible) => bible.key === key) ?? []);
    if (found.length > 0) chooseColumns(found.slice(0, MAX_COLUMNS));
    // Sem espaço para os dois, o texto vem primeiro; o estudo abre pelo botão, já na aba certa.
    setStudy(study && layout !== "cover");
    setView(parseView(tab));
    const work = held?.work ? library.commentaries.find(({ key }) => key === held.work) : undefined;
    if (work) setMaterial(work.key);
    setPin(held?.group === RELATED ? { bcv: held.bcv, top: 0 } : undefined);
    focusVerse();
  };
  const canOpen = (bcv: number) => {
    const { book, chapter } = decodeBcv(bcv);
    return places.some((item) => item.book === book && item.chapter === chapter);
  };
  const verseTitle = (bcv: number) => {
    const { book, chapter, verse } = decodeBcv(bcv);
    return verse ? `${nameOf(book)} ${chapter}:${verse}` : `${nameOf(book)} ${chapter}, título`;
  };

  /** O capítulo na tela, para quando não há versículo escolhido. */
  const here = chapterRange(place.book, place.chapter).start;
  const suggestion = selected === null ? `${nameOf(place.book)} ${place.chapter}` : verseTitle(selected);
  const studying = sermon ? sermonStudy : study;
  /** O versículo de que o estudo fala. */
  const bcv = sermon ? (sermon.verse ?? (sermon.shown && firstVerse(sermon.shown))) : selected;
  const mainBible = (sermon && bibles.find(({ key }) => key === sermonBible)) || columns[0]!;
  /** As palavras ficam embaixo da Bíblia: a da leitura ou, ao lado de um sermão, a do estudo. */
  const wordPlace = bcv !== null && (sermon ? sermonStudy : !(layout === "cover" && study));
  const wordShown = wordPlace && word !== undefined;
  const studyCovered = layout === "below" && wordShown;
  const citable = useMemo(() => [mainBible, ...bibles.filter(({ id }) => id !== mainBible.id)], [mainBible, bibles]);

  return (
    <div className="app" data-layout={layout} data-study={studying} data-switching={switching} style={{ "--zoom": appearance.zoom, "--bible": appearance.bibleSize, "--comments": appearance.commentSize } as CSSProperties}>
      <TopBar
        place={place}
        bookName={nameOf(place.book)}
        last={contents.find(({ book }) => book === place.book)!.chapters.at(-1)!}
        previous={previous}
        next={next}
        onGo={go}
        screen={screen}
        field={layout === "cover" ? null : field}
        onBack={closeScreen}
        toSermon={sermon !== undefined && screen !== "sermon"}
        onSearch={() => (screen === "search" ? closeScreen() : openSearch())}
        onNotes={toggleNotes}
        onLibrary={() => {
          if (screen === "library") return closeScreen();
          // Quem clica no andamento quer ver o andamento.
          if (download) library.setSection("bible");
          setScreen("library");
        }}
        download={screen === "library" ? undefined : download}
        study={studying && !studyCovered}
        onStudy={() => {
          studyFocus.current = true;
          if (studying && studyCovered) return uncoverStudy();
          uncoverStudy();
          if (sermon) setSermonStudy(!sermonStudy);
          else setStudy(!study);
        }}
        onSettings={() => (screen === "settings" ? closeScreen() : setScreen("settings"))}
      />
      <div
        className="work-area"
        inert={screen !== undefined && screen !== "sermon"}
        data-word={wordPlace ? (word ? "open" : "strip") : undefined}
        data-sermon={sermon !== undefined}
        style={{ "--word-height": panel.word ? `${panel.word}px` : null, "--study-width": panel.side ? `${panel.side}px` : null, "--study-height": panel.below ? `${panel.below}px` : null } as CSSProperties}
      >
        {failed && (
          <p className="failure" role="alert">
            Não foi possível ler este capítulo. Tente abri-lo de novo.
          </p>
        )}
        {studiesFailed && (
          <p className="failure" role="alert">
            Não foi possível guardar a mudança nos seus estudos. Tente de novo.
          </p>
        )}
        {unsaved && (
          <p className="failure" role="alert">
            Não foi possível guardar sua última anotação. Copie o texto e abra o app de novo.
          </p>
        )}
        {page && (
          <Reader
            bibles={bibles}
            columns={page.columns}
            onColumns={chooseColumns}
            rows={page.rows}
            title={`${nameOf(page.place.book)} ${page.place.chapter}`}
            annotations={annotations}
            highlights={highlights}
            onHighlight={saveHighlight}
            onRemoveHighlight={removeHighlight}
            onHighlightNote={({ id, refStart }) => writeNote(refStart, `note-${id}`)}
            onNote={(bcv) => writeNote(bcv)}
            onMark={toggleMark}
            noteSigns={appearance.noteSigns}
            onSeeNote={(bcv, { workId, block }) => {
              setSelected(bcv);
              readMaterial(workId, block);
            }}
            selected={selected}
            onSelect={(bcv, openStudy) => {
              setSelected(bcv);
              if (!openStudy) return;
              studyFocus.current = false;
              setStudy(true);
            }}
            onStrong={(bcv, strongId, bibleId) => {
              setSelected(bcv);
              setWord({ strongId, bibleId });
            }}
            chosen={strong}
            away={sermon !== undefined}
            top={top}
            size={appearance.bibleSize}
            onScrolled={onScrolled}
          />
        )}
        {sermon && <SermonScreen key={sermon.id} id={sermon.id} ref={draft} onBase={(base) => {
          setSermon((open) => open && { ...open, base });
          showPassage(base);
        }} onSource={openSource} bibles={citable} numbered={startup.numbered} greek={startup.catalog.some(({ kind, status }) => kind === "original" && status !== "available")} appearance={appearance} onAppearance={onAppearance} />}
        {sermon && lostSource && <p className="failure" role="status">A obra desta citação não está mais na sua biblioteca. O trecho citado continua no sermão.</p>}
        {studying && layout !== "cover" && <Resizer key={layout} layout={layout} onResize={(size) => setPanel({ ...panel, [layout]: size })} />}
        {studying && <Study covered={studyCovered} view={sermon ? sermonView : view} onView={(next) => {
          if (sermon) setSermonView(next);
          else if (next !== "text") setView(next);
        }} materials={{ address: bcv ?? (sermon ? null : here), material, onMaterial: setMaterial, wanted: wantedWork, spot, pin, onPin: setPin, version, onBible: sermon ? undefined : leadBible, onCorrect: (key, at) => correct(key, at) }} sermon={sermon && {
          ...sermon,
          bible: mainBible,
          onBible: ({ key }) => setSermonBible(key),
          onShow: (passage) => showPassage(passage),
          onVerse: (verse) => setSermon({ ...sermon, verse }),
          onCite: citeInSermon,
        }} annotation={bcv === null ? undefined : annotations.get(bcv)} onNote={(note) => bcv !== null && annotate(bcv, { note }, window.scriptorium.saveNote(bcv, note))} saved={savedNote} onMark={() => toggleMark(bcv)} onCorrectVerse={sermon ? undefined : () => correctBible(mainBible.key)} highlights={bcv === null ? [] : highlights.filter(({ refStart, refEnd }) => bcv >= refStart && bcv <= refEnd)} bibles={bibles} onHighlight={saveHighlight} onRemoveHighlight={removeHighlight} onAnnotated={toggleNotes} commentaries={library.commentaries} onLibrary={() => {
          library.setSection("material");
          setScreen("library");
        }} canOpen={canOpen} bcv={bcv} title={bcv === null ? "" : verseTitle(bcv)} bible={mainBible} takeFocus={studyFocus.current || layout === "cover"} onGo={sermon ? consult : goToVerse} onClose={sermon ? () => setSermonStudy(false) : closeStudy} keep={sermon ? undefined : { studies, suggestion, onSave: saveStudy, onList: () => {
          setSection("studies");
          setScreen("notes");
        } }} />}
        {wordPlace && !word && (
          <button type="button" className="word-strip" onClick={() => setWord({})}>
            <span><Icon name="original" /> Palavras de {verseTitle(bcv)}</span>
          </button>
        )}
        {wordShown && (
          <WordPanel
            works={bibles}
            original={startup.catalog.find(({ kind }) => kind === "original")}
            installer={installer}
            hasDictionary={startup.dictionary !== null}
            wanted={word}
            bcv={bcv}
            columns={sermon ? [mainBible] : columns}
            bible={mainBible}
            nameOf={nameOf}
            seen={words}
            onSeen={see}
            onWord={openWord}
            onStrong={setStrong}
            onCite={sermon && citeInSermon}
            onGo={sermon ? consult : goToVerse}
            onClose={closeWord}
          />
        )}
        {wordShown && layout !== "cover" && <Resizer layout="word" onResize={(size) => setPanel({ ...panel, word: size })} />}
      </div>
      {screen === "settings" && <Settings appearance={appearance} onAppearance={onAppearance} credits={startup.credits} onRestored={({ annotations, highlights, studies }) => {
        setStudies(studies);
        window.dispatchEvent(new Event("reading-change"));
        setVersion((version) => version + 1);
        setAnnotations(new Map(annotations.map((item) => [item.bcv, item])));
        setHighlights(highlights);
      }} />}
      {screen === "library" && <LibraryScreen library={library} catalog={startup.catalog} ownBibles={startup.ownBibles} dictionary={startup.dictionary} numbered={startup.numbered} bibleCount={bibles.length} installer={installer} onRead={(id) => readMaterial(id)} onCorrect={(id) => void correctFromLibrary(id)} onCorrectBible={(key) => correctBible(key, true)} onRemove={(key) => window.scriptorium.removeWork(key).then(onRefresh)} />}
      {screen === "notes" && <NotesScreen
          bible={columns[0]!}
          annotations={annotations}
          highlights={highlights}
          unsaved={unsaved}
          saved={savedNote}
          section={section}
          onSection={setSection}
          onSermon={openSermon}
          studies={{
            studies,
            bibles,
            suggestion,
            failed: studiesFailed,
            canOpen: ({ book, chapter }) => places.some((item) => item.book === book && item.chapter === chapter),
            onOpen: openSavedStudy,
            onSave: saveStudy,
            onRename: (study, name) => void keepStudies(studies.map((item) => (item === study ? { ...item, name } : item))),
            onRemove: (study) => void keepStudies(studies.filter((item) => item !== study)),
          }}
          onRead={sermon ? undefined : closeScreen}
          onNote={(bcv, note) => annotate(bcv, { note }, window.scriptorium.saveNote(bcv, note))}
          onMark={toggleMark}
          onHighlight={saveHighlight}
          onRemoveHighlight={removeHighlight}
          onGo={(bcv, notes) => goToResult(bcv, notes ? "note" : undefined)}
        />}
      {screen === "correct" && corrected && <Correct key={corrected.id} work={corrected} at={correctAt} onDone={finishCorrection} />}
      {screen === "correct-bible" && correctedBible && <CorrectBible key={bibleToCorrect} bible={correctedBible} start={selected ?? here} onDone={finishBible} />}
      {screen === "search" && <SearchScreen search={search} field={layout === "cover" ? field : null} onGo={goToResult} onMaterial={goToMaterial} />}
      {library.dragging && <DropZones over={library.dragging} />}
      <PlacePicker
        contents={contents}
        commentaries={library.commentaries}
        onIntroduction={readMaterial}
        place={place}
        verses={page?.place === place ? page.rows.flatMap(({ verse }) => verse || []) : undefined}
        selected={selected}
        onGo={pickChapter}
        onVerse={(bcv) => {
          goToVerse(bcv, "center");
          focusVerse();
        }}
      />
    </div>
  );
}
