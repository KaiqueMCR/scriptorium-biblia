import { chapterRange, decodeBcv, formatReference } from "@scriptorium/core";
import type { WorkBlock, WorkIndex, WorkPlace, WorkReading } from "@scriptorium/db";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Commentary } from "../../shared/api.ts";
import { Bar } from "./Comments.tsx";
import { Contents, coverageOf } from "./Contents.tsx";
import { Icon } from "./icons.tsx";
import { Markings } from "./Markings.tsx";
import { slideHead } from "./motion.ts";
import { Blocks, type Links, rangeOf, sameRange, shortReference } from "./Passage.tsx";

/** Um pedido para abrir um material. Sem at, ele abre onde fala do texto em estudo. */
export interface Wanted {
  id: number;
  at?: number;
  /** Pedido para um material desligado do estudo: só por isso ele aparece. */
  hidden: boolean;
  /** Pedido da lista de capítulos: vale para o material aberto, qualquer que seja. */
  chapter?: true;
}

/** Até onde a pessoa leu: trocar de aba ou fechar o estudo não perde o ponto. */
export interface Spot {
  id: number;
  address: number;
  at: number;
  /** Distância do parágrafo até o topo, em px. */
  offset: number;
  /** Altura do parágrafo quando a distância foi medida, em px. */
  height?: number | undefined;
  /** Onde estava então a linha que se lê, em px. */
  line?: number | undefined;
  /** O pedido já atendido. */
  wanted: Wanted | undefined;
}

interface Props extends Links {
  work: Commentary;
  /** O versículo em estudo ou, com o versículo 0, o capítulo. */
  address: number;
  /** Onde o autor fala dele, do melhor lugar aos outros; vazio se não fala. */
  places: readonly WorkPlace[];
  /** Falso enquanto os lugares ainda são os do versículo anterior. */
  settled: boolean;
  wanted: Wanted | undefined;
  spot: RefObject<Spot | undefined>;
  menu: StudyMenu;
  /** Leva a Bíblia a um lugar do material e devolve o que o estudo passa a mostrar; nada, se ela não tem o lugar. show: se o estudo cobre o texto, dá lugar a ele. Ausente ao lado de um sermão. */
  onBible: ((address: number, show?: boolean) => number | undefined) | undefined;
  onList(): void;
  /** Abre a correção no parágrafo que se lê. */
  onCorrect: ((at: number) => void) | undefined;
}

/** O menu do estudo, onde o material aberto põe as opções dele. */
export interface StudyMenu {
  slot: HTMLElement | null;
  open: boolean;
}

/** Quantos parágrafos vêm de cada vez, e quantos ficam na tela. */
const STEP = 60;
const KEPT = 360;
/** A que distância da borda buscar mais, em px. */
const NEAR = 1200;
/** Do topo até a linha que se lê: o fim do trecho anterior fica à vista, e o texto não parece recortado. */
const LEAD = 118;
/** O mesmo num título ou no começo do arquivo: acima de "Introdução", o sumário do autor confunde. */
const GAP = 28;
/** Quanto rolar para o topo encolher e para ele voltar, em px. Voltar pede mais: reler uma linha não o abre. */
const SHRINK = 30;
const GROW = 70;
/** De quanto em quanto tempo, no máximo, o ponto da leitura é guardado, em ms. */
const PAUSE = 400;

/** offset: distância até o topo, em px; sem ela, um título abre no topo e um parágrafo deixa à vista o fim do anterior. part: fração do parágrafo já lida, quando a altura dele ainda não se conhece. */
interface Goal {
  at: number;
  offset?: number | undefined;
  part?: number | undefined;
}

const UNREAD: WorkReading = { marks: [], recent: [], last: null };

/** A volta ao texto aberto na Bíblia: discreta, no canto da faixa. */
function Back({ to, onClick }: { to: string; onClick(): void }) {
  const label = `Voltar ${to.startsWith("capítulo") ? "ao" : "a"} ${to}`;
  return (
    <button type="button" className="back-to" aria-label={label} title={label} onClick={onClick}>
      <Icon name="back" />
      <span>{to}</span>
    </button>
  );
}

/** O arquivo inteiro, na ordem do autor, aberto onde ele fala do texto. Vem aos poucos, enquanto se rola. */
export function WorkReader({ work, address, places, settled, wanted, spot, menu, onBible, onList, onCorrect, ...links }: Props) {
  const { id, title } = work;
  const scroller = useRef<HTMLDivElement>(null);
  const [blocks, setBlocks] = useState<readonly WorkBlock[]>([]);
  const [failed, setFailed] = useState(false);
  /** Qual dos lugares, e o parágrafo que a busca encontrou. */
  const [index, setIndex] = useState(0);
  const [found, setFound] = useState<number | null>(null);
  /** A pessoa pediu para passar pelos outros lugares que falam do texto. */
  const [touring, setTouring] = useState(false);
  const [contents, setContents] = useState<WorkIndex>();
  const [seen, setSeen] = useState<{ at: number; away: boolean }>();
  /** Onde o texto deve ficar depois da próxima pintura. */
  const next = useRef<Goal>(undefined);
  /** As marcas e o último ponto; até chegarem, não se sabe onde abrir. */
  const [reading, setReading] = useState<WorkReading>();
  /** A pessoa rolou o texto: abrir num versículo não conta como leitura. */
  const scrolled = useRef(false);
  const saving = useRef<{ timer: number; at: number; offset: number } | undefined>(undefined);
  /** O ponto anterior desta mesma leitura. */
  const saved = useRef<Promise<number | undefined>>(undefined);
  const loaded = useRef<{ first: number; last: number; end: boolean }>(undefined);
  /** A Bíblia vai para este endereço a pedido do material, que não sai do lugar. */
  const sent = useRef<{ address: number; at: number } | undefined>(undefined);
  /** De onde o sumário tirou a Bíblia e o material, enquanto ela está no lugar escolhido. */
  const [origin, setOrigin] = useState<{ address: number; at: number; offset: number; led: number; introduction: boolean }>();
  /** Largura e altura do texto na última vez em que ele foi posto no lugar. */
  const size = useRef("");
  const busy = useRef(false);
  /** Cada salto anula as leituras pedidas antes dele. */
  const turn = useRef(0);

  const element = (at: number) => scroller.current?.querySelector<HTMLElement>(`[data-at="${at}"]`);
  const topOf = (item: Element) => item.getBoundingClientRect().top - scroller.current!.getBoundingClientRect().top;
  /** Num painel baixo, menos: o lugar aberto não pode começar no meio dele. */
  const lead = () => Math.max(GAP, Math.min(LEAD, Math.round(scroller.current!.clientHeight * 0.18)));
  /** A próxima pintura é de outro ponto do arquivo. */
  const jumped = useRef(false);
  /** O topo encolhido: só o nome, enquanto se lê para a frente. */
  const [compact, setCompact] = useState(false);
  /** De onde a rolagem da pessoa conta, a última posição vista e onde o texto começava antes de o topo mudar. */
  const roll = useRef<{ from: number; seen: number; top?: number }>({ from: 0, seen: 0 });
  /** O app mudou a rolagem: isso não conta como a pessoa rolando. */
  const rebase = (fresh = false) => {
    const { from, seen } = roll.current, now = scroller.current!.scrollTop;
    roll.current = { from: fresh ? now : now - (seen - from), seen: now };
  };
  const follow = () => {
    const box = scroller.current!, now = box.scrollTop;
    // No sentido em que o topo já está, a conta recomeça a cada passo.
    const from = compact ? Math.max(roll.current.from, now) : Math.min(roll.current.from, now);
    roll.current = { from, seen: now };
    const turned = compact ? from - now > GROW || now <= 0 : now - from > SHRINK;
    if (!turned) return;
    const head = box.parentElement!.querySelector<HTMLElement>(".reading-bar")!;
    // No começo do arquivo não há de onde tirar a diferença, e o texto saltaria.
    if (!compact && now < head.offsetHeight) return;
    roll.current = { from: now, seen: now, top: box.getBoundingClientRect().top };
    setCompact(!compact);
  };
  useLayoutEffect(() => {
    const box = scroller.current!, { top } = roll.current;
    if (top === undefined) return;
    const by = box.getBoundingClientRect().top - top;
    // O texto fica onde estava na tela; só o topo se move.
    box.scrollTop += by;
    rebase(true);
    slideHead(box, by);
  }, [compact]);
  /** Um título abre no topo, acima da linha que se lê. */
  const isTitle = (item: Element) => item.matches("h5, :has(> h5)");
  const settle = ({ at, offset, part }: Goal) => {
    const item = element(at);
    if (item) scroller.current!.scrollTop += topOf(item) - (part ? lead() - part * item.offsetHeight : (offset ?? (isTitle(item) ? GAP : lead())));
  };

  const sizeNow = () => {
    const text = scroller.current!.firstElementChild!;
    return `${text.clientWidth} ${text.clientHeight}`;
  };
  /** Se o texto mudou de tamanho sem mudar de conteúdo, põe de volta no lugar o que se lia. */
  const reflow = () => {
    // O aviso de tamanho pode chegar depois que o material fechou.
    if (!scroller.current || sizeNow() === size.current) return false;
    size.current = sizeNow();
    if (spot.current?.id === id) {
      const { at, offset, height, line: before = 0 } = spot.current, item = element(at), now = item?.offsetHeight, reading = line();
      // Com outra altura, do parágrafo ou do painel, a mesma distância em px poderia cair no parágrafo seguinte: vale a fração já lida.
      // Um título não: ele fica no topo, e o que vem antes dele não aparece.
      const read = height && now && !isTitle(item!) && (now !== height || reading !== before) ? (before - offset) / height : 0;
      if (read > 0 && read < 1) spot.current = { ...spot.current, offset: reading - read * now!, height: now, line: reading };
      settle(spot.current);
    }
    rebase();
    return true;
  };

  const load = (from: number, count: number, place: "new" | "before" | "after") => {
    const mine = turn.current;
    busy.current = true;
    window.scriptorium.getWorkBlocks(id, from, count).then(
      (more) => {
        if (mine !== turn.current) return;
        busy.current = false;
        const { current: range } = loaded;
        setFailed(false);
        // O que se lê não sai do lugar quando chega texto acima dele.
        if (place !== "new") next.current = measure();
        if (place === "new" || !range) loaded.current = { first: from, last: from + more.length - 1, end: more.length < count };
        else if (place === "before") {
          const last = Math.min(range.last, from + KEPT - 1);
          loaded.current = { first: from, last, end: range.end && last === range.last };
        } else {
          const last = from + more.length - 1;
          loaded.current = { first: Math.max(range.first, last - KEPT + 1), last, end: more.length < count };
        }
        const { first, last } = loaded.current;
        setBlocks((items) => (place === "new" ? more : place === "before" ? [...more, ...items] : [...items, ...more]).filter(({ at }) => at >= first && at <= last));
      },
      () => {
        if (mine !== turn.current) return;
        busy.current = false;
        setFailed(true);
      },
    );
  };
  const fill = () => {
    const box = scroller.current, range = loaded.current;
    if (!box || !range || busy.current) return;
    if (box.scrollTop < NEAR && range.first > 0) {
      const from = Math.max(0, range.first - STEP);
      load(from, range.first - from, "before");
    } else if (!range.end && box.scrollHeight - box.scrollTop - box.clientHeight < NEAR) load(range.last + 1, STEP, "after");
  };
  const go = (at: number, offset?: number, part?: number) => {
    keep();
    // Um salto começa outra leitura; o ponto da anterior continua guardado.
    scrolled.current = false;
    saved.current = undefined;
    turn.current++;
    busy.current = false;
    const range = loaded.current;
    if (range && at >= range.first && at <= range.last) {
      settle({ at, offset, part });
      rebase(true);
      return look();
    }
    next.current = { at, offset, part };
    jumped.current = true;
    const from = Math.max(0, at - STEP / 2);
    load(from, at - from + STEP, "new");
  };

  /** Guarda já o ponto que esperava a pausa. */
  const keep = () => {
    if (!saving.current) return;
    const { timer, at, offset } = saving.current;
    clearTimeout(timer);
    saving.current = undefined;
    const address = spot.current?.address ?? 0;
    // Um ponto que não se guardou não atrapalha a leitura.
    saved.current = (saved.current ?? Promise.resolve(undefined)).then((after) =>
      window.scriptorium.changeReading({ action: "save", id, at, offset, address, ...(after !== undefined && { after }) }).catch(() => after));
  };
  const note = () => {
    const top = scrolled.current ? measure() : undefined;
    if (!top) return;
    const height = element(top.at)!.offsetHeight;
    const offset = Math.min(1, Math.max(0, (line() - top.offset) / Math.max(1, height)));
    saving.current = { timer: saving.current?.timer ?? window.setTimeout(() => keepLatest.current(), PAUSE), at: top.at, offset };
  };
  const keepLatest = useRef(keep);
  keepLatest.current = keep;

  const refresh = () => window.scriptorium.readWork(id).then(setReading, () => setReading((before) => before ?? UNREAD));
  useEffect(() => {
    void refresh();
    let current = true;
    // Sem o sumário, o texto continua inteiro na rolagem.
    window.scriptorium.getWorkIndex(id).then((found) => current && setContents(found), () => {});
    const flush = () => keepLatest.current();
    // Restaurar uma cópia, em Configurações, traz marcas com o material aberto.
    window.addEventListener("reading-change", refresh);
    window.addEventListener("pagehide", flush);
    return () => {
      current = false;
      flush();
      window.removeEventListener("reading-change", refresh);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  const target = found === null ? places[index] : undefined;
  /** Onde está a linha que se lê; perto do começo do arquivo, ela sobe junto. */
  const line = () => Math.min(lead(), scroller.current!.scrollTop + GAP);
  /** O parágrafo que se lê. */
  const measure = () => {
    const items = scroller.current?.querySelectorAll<HTMLElement>("[data-at]");
    if (!items?.length) return undefined;
    const reading = line() + 4;
    let low = 0, high = items.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (topOf(items[middle]!) + items[middle]!.offsetHeight > reading) high = middle;
      else low = middle + 1;
    }
    const item = items[low]!;
    return { at: Number(item.dataset["at"]), offset: topOf(item), height: item.offsetHeight, line: line() };
  };
  /** Anota onde a pessoa está, e se o lugar procurado saiu da tela. */
  const look = () => {
    const box = scroller.current, top = measure();
    if (!box || !top) return;
    let { at } = top;
    spot.current = { id, address: spot.current?.id === id ? spot.current.address : address, ...top, wanted: spot.current?.wanted };
    let away = false;
    const goal = target ?? places[0];
    if (goal) {
      const item = element(goal.at), top = item ? topOf(item) : -1;
      const inside = !goal.cited && sameRange(rangeOf(blocks[at - (blocks[0]?.at ?? 0)]!), goal);
      const visible = item && top + item.offsetHeight > 0 && top < box.clientHeight - 40;
      away = !inside && !visible;
      // Perto do fim, o lugar aberto não chega ao topo: é nele que a pessoa está.
      if (visible && box.scrollTop + box.clientHeight >= box.scrollHeight - 2) at = goal.at;
    }
    setSeen((before) => (before?.at === at && before.away === away ? before : { at, away }));
  };

  useLayoutEffect(() => {
    if (blocks.length === 0) return;
    if (next.current) settle(next.current);
    next.current = undefined;
    rebase(jumped.current);
    jumped.current = false;
    size.current = sizeNow();
    look();
    fill();
  }, [blocks]);
  useLayoutEffect(() => {
    if (blocks.length > 0) look();
  }, [target, places]);

  const ready = reading !== undefined;
  useEffect(() => {
    if (!settled || !ready) return;
    const last = spot.current?.id === id ? spot.current : undefined;
    const led = sent.current;
    sent.current = undefined;
    if (led?.address === address && last && loaded.current) {
      const place = places.findIndex(({ at }) => at === led.at);
      spot.current = { ...last, address };
      setTouring(false);
      setIndex(Math.max(0, place));
      setFound(null);
      return;
    }
    const asked = (wanted?.id === id || wanted?.chapter) && spot.current?.wanted !== wanted ? wanted : undefined;
    const fresh = loaded.current === undefined;
    if (!asked && last?.address === address && !fresh) return;
    // Ao reabrir o app no mesmo texto, a leitura continua do ponto em que parou.
    const resumed = !asked && !last && reading.last?.address === address && !reading.last.lost ? reading.last : undefined;
    if (resumed) {
      spot.current = { id, at: resumed.at, offset: lead(), address, wanted: spot.current?.wanted };
      return go(resumed.at, undefined, resumed.offset);
    }
    const goal = asked?.at !== undefined ? { at: asked.at } : !asked && last?.address === address ? last : (places[0] ?? last);
    // Outro versículo do trecho que já se lê não interrompe a leitura.
    const within = !fresh && !asked && last && places[0] && !places[0].cited && sameRange(rangeOf(blocks[last.at - blocks[0]!.at]!), places[0]);
    const offset = goal === last && last ? last.offset : undefined;
    spot.current = { id, at: goal?.at ?? 0, offset: offset ?? lead(), address, wanted: asked ?? spot.current?.wanted };
    if (goal !== last || !last) {
      const place = places.findIndex(({ at }) => at === asked?.at);
      setTouring(false);
      setIndex(Math.max(0, place));
      setFound(place < 0 ? (asked?.at ?? null) : null);
    }
    if (within || (!fresh && goal === last)) return;
    go(goal?.at ?? 0, offset);
  }, [settled, ready, places, wanted]);

  // Mudar a largura ou a letra, ou a fonte que chega depois, não tira a pessoa do parágrafo que está lendo.
  useEffect(() => {
    const text = scroller.current!.firstElementChild!;
    const observer = new ResizeObserver(() => void reflow());
    observer.observe(text);
    return () => {
      turn.current++;
      observer.disconnect();
    };
  }, []);

  // As citações chamam sempre as ações de agora, sem refazer o texto a cada mudança do app.
  const latest = useRef(links);
  latest.current = links;
  const actions = useMemo((): Links => ({ canOpen: (bcv) => latest.current.canOpen(bcv), onGo: (bcv) => latest.current.onGo(bcv) }), []);

  const marked = useMemo(() => new Set(reading?.marks.flatMap(({ at, lost }) => (lost ? [] : [at]))), [reading]);
  const toggle = (at: number) => {
    const point = reading?.marks.find((mark) => mark.at === at && !mark.lost);
    void window.scriptorium.changeReading(point ? { action: "remove", point } : { action: "mark", id, at }).then(refresh, () => setUnsaved(true));
  };
  const [unsaved, setUnsaved] = useState(false);
  const mark = useRef(toggle);
  mark.current = toggle;
  const onMark = useMemo(() => (at: number) => mark.current(at), []);
  /** Vai a um lugar escolhido no menu, sem mover a Bíblia. */
  const jump = (at: number, part?: number) => {
    setTouring(false);
    setFound(at);
    go(at, undefined, part);
    scroller.current!.focus({ preventScroll: true });
  };
  /** Vai a um capítulo do sumário, e a Bíblia vai junto. */
  const open = (at: number, chapter: number) => {
    const before = spot.current;
    const led = onBible?.(chapter);
    if (led === undefined || led === address) {
      jump(at);
      const place = places.findIndex((place) => place.at === at);
      if (place < 0) return;
      setIndex(place);
      return setFound(null);
    }
    sent.current = { address: led, at };
    if (before) setOrigin({ address, at: before.at, offset: before.offset, led, introduction: chapter % 1_000_000 === 0 });
    setTouring(false);
    setFound(null);
    go(at);
    scroller.current!.focus({ preventScroll: true });
  };
  /** Desfaz a ida pelo sumário, nos dois lados. */
  const undo = ({ address, at, offset }: NonNullable<typeof origin>) => {
    setOrigin(undefined);
    const led = onBible?.(address);
    if (led === undefined) return;
    sent.current = { address: led, at };
    go(at, offset);
    scroller.current!.focus({ preventScroll: true });
  };
  /** O livro e o capítulo de que se lê agora. */
  const placeHere = () => {
    const block = seen && blocks.slice(0, blocks.findIndex(({ at }) => at === seen.at) + 1).findLast(({ refStart }) => refStart !== null);
    return decodeBcv(block?.refStart ?? address);
  };
  // O ponto da leitura precisa estar em dia quando o menu abre.
  useEffect(() => {
    if (!menu.open) return;
    keep();
    void saved.current?.then(refresh);
  }, [menu.open]);

  const chapterOnly = address % 1000 === 0;
  const { book, chapter } = decodeBcv(address);
  const subject = formatReference({ refStart: address, refEnd: chapterOnly ? address + 999 : address });
  const covered = target && !target.cited && (chapterOnly || (target.refStart <= address && target.refEnd >= address));
  const current = useMemo(() => (covered && target ? { refStart: target.refStart, refEnd: target.refEnd } : null), [covered, target?.refStart, target?.refEnd]);

  /** O trecho de que se lê, ou o título mais próximo, quando não há trecho. */
  const where = (): { text: string; start?: number } | undefined => {
    const from = seen ? blocks.findIndex(({ at }) => at === seen.at) : -1;
    const near = from < 0 ? undefined : (blocks.slice(0, from + 1).findLast(({ kind, refStart }) => refStart !== null || kind === "heading"));
    if (!near) return undefined;
    const range = rangeOf(near);
    if (!range) return { text: `“${near.text.length > 60 ? `${near.text.slice(0, 60).trimEnd()}…` : near.text}”` };
    return { text: formatReference(range), start: range.refStart };
  };
  const silent = settled && places.length === 0;
  const short = chapterOnly ? `${chapter === 0 ? subject : `capítulo ${chapter}`}` : shortReference({ refStart: address, refEnd: address });
  const away = seen?.away || (found !== null && places.length > 0);
  const here = away ? where() : undefined;
  const start = here?.start;
  /** A Bíblia não tem introdução: a de um livro leva ao capítulo 1, e com ele já aberto não há aonde ir. */
  const introduced = start !== undefined && start % 1_000_000 === 0 ? decodeBcv(start).book : undefined;
  const introducing = introduced === book && chapter <= 1;
  const destination = introduced === undefined ? here?.text : formatReference({ refStart: chapterRange(introduced, 1).start, refEnd: chapterRange(introduced, 1).end });
  const came = origin?.led === address && !touring && (!away || origin.introduction) ? origin : undefined;
  const cameFrom = came && (
    <Back to={formatReference({ refStart: came.address, refEnd: came.address % 1000 === 0 ? came.address + 999 : came.address })} onClick={() => undo(came)} />
  );
  const back = () => {
    setTouring(false);
    setFound(null);
    // Dos outros lugares, volta ao principal.
    setIndex(touring ? 0 : index);
    go((touring ? places[0]! : (target ?? places[0]!)).at);
    // O botão some: o teclado continua no texto.
    scroller.current!.focus({ preventScroll: true });
  };
  const step = (by: number) => {
    const place = places[index + by];
    if (!place) return;
    setIndex(index + by);
    go(place.at);
  };
  return (
    <>
      <Bar id={id} title={title} detail={contents ? coverageOf(contents) || work.author : ""} open={false} compact={compact} onList={onList} />
      <div className="sync">
        {silent ? (
          <p>Não fala de {short}</p>
        ) : touring ? (
          <>
            <div className="steps" role="group" aria-label={`Onde fala de ${subject}`}>
              <button type="button" className="quiet" aria-label="Lugar anterior" title="Lugar anterior" aria-disabled={index === 0} onClick={() => step(-1)}>
                <Icon name="left" />
              </button>
              <span role="status">{index + 1} de {places.length.toLocaleString("pt-BR")}</span>
              <button type="button" className="quiet" aria-label="Próximo lugar" title={`Próximo lugar em que fala de ${subject}`} aria-disabled={index === places.length - 1} onClick={() => step(1)}>
                <Icon name="right" />
              </button>
            </div>
            <Back to={short} onClick={back} />
          </>
        ) : away ? (
          <>
            <Icon name="book" />
            <p>
              {here && (onBible && start !== undefined && !came && !introducing ? (
                <button
                  type="button"
                  className="link open-here"
                  aria-label={`Abrir ${destination} na Bíblia`}
                  title={`Abrir ${destination} na Bíblia`}
                  onClick={() => {
                    const led = onBible(start, true);
                    if (led !== undefined && led !== address && spot.current) sent.current = { address: led, at: spot.current.at };
                  }}
                >
                  {destination}
                </button>
              ) : <b title={here.text}>{introducing ? "Introdução" : here.text}</b>)}
            </p>
            {cameFrom ?? <Back to={short} onClick={back} />}
          </>
        ) : (
          <>
            <Icon name="link" />
            <p title="Troque de versículo na Bíblia, e o material vai junto">Acompanha <b>{short}</b></p>
            {cameFrom}
          </>
        )}
        {contents && contents.chapters.length > 0 && <Contents chapters={contents.chapters} here={placeHere()} onJump={open} />}
      </div>
      {menu.slot && (
        <Markings
          slot={menu.slot}
          book={book}
          reading={reading ?? UNREAD}
          at={seen?.at ?? 0}
          others={places.length - 1}
          subject={short}
          onOthers={() => {
            setFound(null);
            setTouring(true);
            step(index + 1 < places.length ? 1 : 0);
            scroller.current!.focus({ preventScroll: true });
          }}
          // As notas de uma Bíblia são lidas com ela, e as chamadas no texto apontam para a posição de cada uma.
          onCorrect={onCorrect && !work.ofBible ? () => onCorrect(seen?.at ?? 0) : undefined}
          onJump={jump}
          onRemove={(point) => void window.scriptorium.changeReading({ action: "remove", point }).then(refresh, () => setUnsaved(true))}
        />
      )}
      {unsaved && <p className="failure" role="alert">Não foi possível guardar a marca. Tente de novo.</p>}
      <div
        ref={scroller}
        className="reading-scroll"
        tabIndex={0}
        role="region"
        aria-label={title}
        data-work={id}
        onWheel={() => (scrolled.current = true)}
        onPointerDown={() => (scrolled.current = true)}
        onKeyDown={(event) => {
          if (event.key.toLowerCase() === "m" && !event.metaKey && !event.ctrlKey && !event.altKey) {
            const top = measure();
            const block = top && blocks.find(({ at, kind }) => at >= top.at && kind !== "heading");
            if (block && !event.repeat) toggle(block.at);
          } else scrolled.current = true;
        }}
        onScroll={() => {
          // Uma rolagem pode chegar antes do aviso de que a letra mudou: medir agora perderia o lugar.
          if (!reflow()) {
            look();
            note();
            follow();
          }
          fill();
        }}
      >
        <div className="comment">
          {failed && <p role="alert">Não foi possível ler este material. Escolha o versículo de novo.</p>}
          <Blocks blocks={blocks} current={current} mark={found ?? (target?.cited ? target.at : null)} cited={target?.cited ? target.refStart : null} fallback={address} marked={marked} onMark={onMark} {...actions} />
        </div>
      </div>
    </>
  );
}
