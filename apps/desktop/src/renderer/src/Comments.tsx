import { decodeBcv, formatReference } from "@scriptorium/core";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Bible, Commentary, RelatedPassage, WorkPlaces } from "../../shared/api.ts";
import { Cover } from "./Cover.tsx";
import { Icon } from "./icons.tsx";
import { moveFocus } from "./keyboard.ts";
import { type Links, shortReference } from "./Passage.tsx";
import { type Spot, type StudyMenu, type Wanted, WorkReader } from "./WorkReader.tsx";

/** O que está aberto quando não é um material: as passagens relacionadas. */
export const RELATED = "relacionadas";

/** A lista de passagens de um versículo, que espera no estudo enquanto a pessoa as visita. */
export interface Pin {
  bcv: number;
  /** Até onde a lista foi rolada. */
  top: number;
}

export interface MaterialProps extends Links {
  /** O versículo escolhido ou, com o versículo 0, o capítulo na tela. */
  address: number | null;
  /** Em que tradução mostrar as passagens relacionadas. */
  bible: Bible;
  commentaries: Commentary[];
  /** O que a pessoa abriu, pela chave: vale para os próximos versículos. */
  material: string | undefined;
  onMaterial(key: string): void;
  wanted: Wanted | undefined;
  spot: RefObject<Spot | undefined>;
  pin: Pin | undefined;
  onPin(pin: Pin | undefined): void;
  /** As opções do material aberto entram no menu do estudo. */
  menu: StudyMenu;
  onLibrary(): void;
  /** Muda quando a leitura foi corrigida: o material é lido outra vez. */
  version: number;
  onCorrect: ((key: string, at: number) => void) | undefined;
  /** Leva a Bíblia a um lugar do material, que continua à vista. */
  onBible: ((address: number, show?: boolean) => number | undefined) | undefined;
}

/** Quantas passagens aparecem antes de "Ver as 43". */
const FIRST = 10;

/** O material de um lado, a Bíblia do outro, os dois no mesmo texto. Um por vez; o nome troca. */
export function Comments({ address: selected, bible, commentaries, material, onMaterial, wanted, spot, pin, onPin, menu, onLibrary, version, onCorrect, onBible, ...links }: MaterialProps) {
  const address = pin?.bcv ?? selected;
  const root = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<{ address: number; places: WorkPlaces[]; related: RelatedPassage[] }>();
  const [failed, setFailed] = useState(false);
  const [listing, setListing] = useState(false);
  /** O que a pessoa abriu na lista de passagens de um versículo. */
  const [look, setLook] = useState<{ bcv: number | null; all: boolean; at: number | null }>({ bcv: null, all: false, at: null });

  const shown = commentaries.filter(({ id, visible }) => visible || (wanted?.hidden && wanted.id === id));
  const guest = shown.find(({ visible }) => !visible)?.id;
  useEffect(() => {
    if (address === null) return;
    let current = true;
    setFailed(false);
    // Sem as passagens relacionadas, os materiais continuam úteis.
    const related = address % 1000 === 0 ? [] : window.scriptorium.listRelated(address, bible.id).catch(() => []);
    Promise.all([window.scriptorium.listPlaces(address, guest), related]).then(
      ([places, related]) => current && setFound({ address, places, related }),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [address, bible.id, commentaries, guest, version]);

  // Abrir a lista ou escolher nela troca o botão de lugar: o foco vai junto.
  const focus = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (!focus.current) return;
    const item = root.current?.querySelector<HTMLElement>(focus.current);
    if (item) focus.current = undefined;
    item?.focus({ preventScroll: true });
  });
  const list = (open: boolean) => {
    focus.current = open ? '.material-list [tabindex="0"]' : ".reading-bar h3 button";
    setListing(open);
  };

  const invite = !commentaries.some(({ visible }) => visible) && (
    <div className="invite">
      <p>
        {commentaries.length === 0
          ? "Traga comentários, sermões e estudos para a Biblioteca e leia aqui o que eles dizem de cada versículo."
          : "Nenhum material está marcado para aparecer no estudo."}
      </p>
      <button type="button" className="outlined" onClick={onLibrary}>
        <Icon name="library" />
        {commentaries.length === 0 ? "Abrir a Biblioteca" : "Escolher na Biblioteca"}
      </button>
    </div>
  );
  if (address === null) return invite || <p>Escolha uma passagem para ver o que seus materiais dizem dela.</p>;
  if (failed) return <p role="alert">Não foi possível ler seus materiais. Escolha o versículo de novo.</p>;
  if (!found) return null;

  const { related } = found;
  const works = shown.flatMap((work) => {
    const place = found.places.find(({ resourceId }) => resourceId === work.id);
    return place ? [{ ...work, ...place }] : [];
  });
  const saying = (speaks: WorkPlaces["speaks"]) => works.filter((work) => work.speaks === speaks);
  const first = saying("about")[0] ?? saying("cites")[0] ?? (related.length > 0 ? undefined : works[0]);
  // O escolhido continua aberto mesmo onde não fala do texto; sem escolha, abre o primeiro que fala.
  const work = pin || (material === RELATED && related.length > 0) ? undefined : (shown.find(({ key }) => key === material) ?? shown.find(({ id }) => id === first?.id));

  if (listing) {
    const open = work?.key ?? RELATED;
    const listed = shown.some(({ key }) => key === open) || (open === RELATED && related.length > 0) ? open : (works[0]?.key ?? RELATED);
    const groups: [string, ReactNode[]][] = [
      [`Falam de ${formatReference(chapterOf(found.address))}`, saying("about").map((item) => row(item, `Comenta ${aboutOf(item, found.address)}`))],
      [found.address % 1000 === 0 ? "Só citam o capítulo" : "Só citam o versículo", saying("cites").map((item) => row(item, item.places.length === 1 ? "1 citação" : `${item.places.length.toLocaleString("pt-BR")} citações`))],
      ["Na Bíblia", related.length === 0 ? [] : [row({ key: RELATED, title: "Passagens relacionadas" }, `${related.slice(0, 3).map(formatReference).join(", ")}${related.length > 3 ? ` e mais ${related.length - 3}` : ""}`)]],
      ["Só apresentam o livro", saying("introduces").map((item) => row(item, "Introdução"))],
      [works.length > 0 ? "Seus outros materiais" : "Seus materiais", shown.filter(({ id }) => !works.some((work) => work.id === id)).map((item) => row(item, ["Não fala deste texto", item.author].filter(Boolean).join(" · ")))],
    ];
    function row({ key, title, id }: Pick<Commentary, "key" | "title"> & { id?: number }, about: string) {
      return (
        <button
          key={key}
          type="button"
          data-move
          data-key={key}
          tabIndex={key === listed ? 0 : -1}
          aria-current={key === open ? "true" : undefined}
          onClick={() => {
            onPin(undefined);
            onMaterial(key);
            list(false);
          }}
        >
          {id === undefined ? <span className="book-cover plain"><Icon name="link" /></span> : <Cover id={id} title={title} />}
          <span>
            <b>{title}</b>
            <small>{about}</small>
          </span>
        </button>
      );
    }
    return (
      <div ref={root} className="materials">
        <Bar id={work?.id} title={work?.title ?? "Passagens relacionadas"} detail="Escolha o que ler ao lado da Bíblia" open onList={() => list(false)} />
        <div
          className="reading-scroll material-list"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              list(false);
            } else moveFocus(event);
          }}
        >
          {groups.map(([title, items]) => items.length > 0 && (
            <section key={title} aria-label={title}>
              <h4>{title}</h4>
              {items}
            </section>
          ))}
          {invite}
        </div>
      </div>
    );
  }

  if (work) {
    return (
      <div ref={root} className="materials">
        <WorkReader
          key={`${work.id}-${version}`}
          onCorrect={onCorrect && ((at) => onCorrect(work.key, at))}
          work={work}
          address={address}
          places={found.places.find(({ resourceId }) => resourceId === work.id)?.places ?? NOWHERE}
          settled={found.address === address}
          wanted={wanted}
          spot={spot}
          menu={menu}
          onBible={onBible}
          onList={() => list(true)}
          {...links}
        />
      </div>
    );
  }

  if (related.length === 0) return invite || <p>Os materiais marcados na Biblioteca não falam deste texto.</p>;
  const seen = look.bcv === found.address ? look : { bcv: found.address, all: false, at: null };
  const origin = formatReference({ refStart: found.address, refEnd: found.address });
  /** A linha que se lia não pode pular quando a lista passa a esperar, ou deixa de esperar. */
  const release = () => {
    onMaterial(RELATED);
    onPin(undefined);
  };
  return (
    <div ref={root} className="materials">
      <Bar title="Passagens relacionadas" detail={`${related.length} de ${origin}`} open={false} onList={() => list(true)} />
      {pin && (
          <div className="sync">
            <button
              type="button"
              className="link"
              onClick={() => {
                release();
                links.onGo(pin.bcv);
                focus.current = ".reading-bar h3 button";
              }}
            >
              Voltar a {shortReference({ refStart: pin.bcv, refEnd: pin.bcv })}
            </button>
            <button
              type="button"
              className="quiet"
              aria-label="Seguir a Bíblia"
              title={`Deixar a lista de ${origin} e seguir a Bíblia`}
              onClick={() => {
                release();
                focus.current = ".reading-bar h3 button";
              }}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
      <RelatedScroll key={found.address} pin={pin}>
        <Related
          items={related}
          language={bible.language}
          all={seen.all}
          onAll={() => setLook({ ...seen, all: true })}
          at={seen.at}
          onLook={(at) => setLook({ ...seen, at })}
          current={pin ? selected : null}
          onOpen={(refStart) => {
            // A lista espera no estudo enquanto a pessoa visita as passagens dela.
            if (!pin) onPin({ bcv: found.address, top: root.current!.querySelector(".reading-scroll")!.scrollTop });
            links.onGo(refStart);
          }}
        />
        {invite}
      </RelatedScroll>
    </div>
  );
}

const NOWHERE: WorkPlaces["places"] = [];

const chapterOf = (address: number) => {
  const start = address - (address % 1000);
  return { refStart: start, refEnd: start + 999 };
};

/** "8:26–30" para quem comenta o versículo; "capítulo 8" para quem fala só do que está em volta. */
function aboutOf({ places }: WorkPlaces, address: number): string {
  const place = places[0]!;
  return address % 1000 > 0 && place.refStart <= address && place.refEnd >= address && place.refStart % 1000 > 0 ? shortReference(place) : `capítulo ${decodeBcv(address).chapter}`;
}

interface BarProps {
  /** Sem ele, não é um material, e não há capa. */
  id?: number | undefined;
  title: string;
  detail: string;
  open: boolean;
  /** Só o nome, numa linha: a pessoa está lendo. */
  compact?: boolean;
  onList(): void;
}

/** O que está aberto; clicar no nome abre a lista. */
export function Bar({ id, title, detail, open, compact = false, onList }: BarProps) {
  return (
    <div className="reading-bar" data-compact={compact}>
      {id !== undefined && <Cover key={id} id={id} title={title} />}
      <h3>
        <button type="button" aria-expanded={open} title={compact ? `${title} · Trocar de material` : "Trocar de material"} onClick={onList}>
          <span>{title}</span>
          <Icon name="down" />
        </button>
        <small>{detail || "\u00A0"}</small>
      </h3>
    </div>
  );
}

/** Volta ao ponto em que a lista estava quando a pessoa saiu da aba. */
function RelatedScroll({ pin, children }: { pin: Pin | undefined; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (pin) box.current!.scrollTop = pin.top;
  }, []);
  return (
    <div ref={box} className="reading-scroll" onScroll={(event) => pin && (pin.top = event.currentTarget.scrollTop)}>
      {children}
    </div>
  );
}

interface RelatedProps {
  items: RelatedPassage[];
  language: string;
  all: boolean;
  onAll(): void;
  /** A passagem com o texto inteiro à vista. */
  at: number | null;
  onLook(at: number | null): void;
  /** O versículo que a Bíblia mostra agora. */
  current: number | null;
  onOpen(refStart: number): void;
}

/** As passagens de um versículo: um clique mostra o texto inteiro ali mesmo; outro abre na Bíblia. */
function Related({ items, language, all, onAll, at, onLook, current, onOpen }: RelatedProps) {
  const list = useRef<HTMLUListElement>(null);
  const place = items.findIndex(({ refStart, refEnd }) => current !== null && current >= refStart && current <= refEnd);
  const whole = all || place >= FIRST || items.length <= FIRST + 2;
  return (
    <div className="occurrences related">
      <ul ref={list}>
        {(whole ? items : items.slice(0, FIRST)).map(({ refStart, refEnd, text }, index) => (
          <li key={`${refStart}-${refEnd}`} data-whole={at === index} aria-current={place === index || undefined}>
            <button type="button" aria-expanded={at === index} onClick={() => onLook(at === index ? null : index)}>
              <b>{formatReference({ refStart, refEnd })}</b>
              <span lang={language}>{text}</span>
            </button>
            {at === index && (
              <button type="button" className="outlined go" onClick={() => onOpen(refStart)}>
                Abrir na Bíblia
              </button>
            )}
          </li>
        ))}
      </ul>
      {!whole && (
        <button
          type="button"
          className="outlined"
          onClick={() => {
            onAll();
            // O botão some: o foco segue para a primeira passagem nova.
            requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>("li > button")[FIRST]?.focus());
          }}
        >
          Ver as {items.length}
        </button>
      )}
      <p className="source">Fonte: OpenBible.info, CC BY 4.0</p>
    </div>
  );
}
