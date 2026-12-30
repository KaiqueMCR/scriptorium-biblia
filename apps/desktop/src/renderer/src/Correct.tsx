import { chapterRange, decodeBcv, formatReference, getBook, type Passage, parseReference } from "@scriptorium/core";
import type { WorkBlock } from "@scriptorium/db";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Commentary, CorrectedBlock, CorrectionChange, Corrections } from "../../shared/api.ts";
import { Icon } from "./icons.tsx";
import { rangeOf, sameRange, shortReference } from "./Passage.tsx";
import { PassagePicker } from "./PassagePicker.tsx";
import { PdfPage } from "./PdfPage.tsx";

interface Props {
  work: Commentary;
  /** O parágrafo em que se estava lendo; daqui em diante, o escolhido. */
  at: RefObject<number>;
  onDone(): void;
}

/** Quantos parágrafos vêm de cada vez, e quantos ficam na tela. */
const STEP = 60;
const KEPT = 240;
/** A que distância da borda buscar mais, em px. */
const NEAR = 900;
/** O nível de um título posto à mão, o mesmo dos que a leitura reconhece pelo texto. */
const LEVEL = 6;

const isIntroduction = ({ refStart }: Passage) => decodeBcv(refStart).chapter === 0;
/** Um livro escolhido sem capítulo é a introdução dele. */
const chosen = (passage: Passage): Passage => {
  const { book, chapter } = decodeBcv(passage.refStart);
  if (chapter > 0) return passage;
  const { start, end } = chapterRange(book, 0);
  return { refStart: start, refEnd: end };
};
const describe = (range: Passage) => (isIntroduction(range) ? "Introdução" : shortReference(range));

/** Duas partes de uma frase; um hífen de fim de linha some. */
const join = (a: string, b: string) => (/\p{L}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : `${a} ${b}`.trim());

/** O que o app leu, para corrigir; se veio de um PDF, ao lado dele. */
export function Correct({ work: { id, title, pdf }, at: place, onDone }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [blocks, setBlocks] = useState<readonly WorkBlock[]>([]);
  const [corrections, setCorrections] = useState<Corrections>({ count: 0, missed: 0, places: [] });
  const [selected, setSelected] = useState<number>();
  /** O texto que se escreve, até a pessoa sair do parágrafo. */
  const [draft, setDraft] = useState<{ at: number; text: string }>();
  const [page, setPage] = useState<number | null>(null);
  const [follow, setFollow] = useState(true);
  const [failed, setFailed] = useState(false);
  /** A passagem procurada de que o material não fala. */
  const [nowhere, setNowhere] = useState<string>();
  const range = useRef({ first: 0, last: -1, end: false });
  const loading = useRef(false);
  /** O parágrafo que deve ficar na mesma altura depois da próxima pintura; sem altura, ele vem para a vista. */
  const hold = useRef<{ at: number; top?: number }>(undefined);
  const caret = useRef<number>(undefined);
  /** Uma mudança por vez: a segunda conta com as posições que a primeira deixou. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const row = (at: number) => scroller.current?.querySelector<HTMLElement>(`[data-at="${at}"]`);
  const topOf = (item: HTMLElement) => item.getBoundingClientRect().top - scroller.current!.getBoundingClientRect().top;
  const blockAt = (at: number) => blocks[at - (blocks[0]?.at ?? 0)];

  const load = async (first: number, count: number) => {
    const found = await window.scriptorium.getWorkBlocks(id, first, count);
    range.current = { first, last: first + found.length - 1, end: found.length < count };
    setBlocks(found);
    return found;
  };
  const choose = (block: WorkBlock | undefined, at?: number) => {
    setSelected(block?.at);
    setDraft(undefined);
    caret.current = at;
    if (!block) return;
    place.current = block.at;
    if (block.page !== null) setPage(block.page);
  };

  /** Mostra onde é, sem escolher o parágrafo: o cursor não aparece sem pedir. */
  const show = async (at: number) => {
    place.current = at;
    hold.current = { at };
    const found = await load(Math.max(0, at - STEP / 2), STEP);
    const block = found.find((item) => item.at >= at) ?? found.at(-1);
    setSelected(undefined);
    if (block?.page != null) setPage(block.page);
  };

  useEffect(() => {
    heading.current?.focus();
    Promise.all([show(place.current), window.scriptorium.getCorrections(id)]).then(([, corrections]) => setCorrections(corrections), () => setFailed(true));
  }, []);

  useLayoutEffect(() => {
    if (!hold.current) return;
    const { at, top } = hold.current;
    const item = row(at);
    if (!item) return;
    hold.current = undefined;
    const now = topOf(item), height = scroller.current!.clientHeight;
    if (top !== undefined) scroller.current!.scrollTop += now - top;
    else if (now < 0 || now + item.offsetHeight > height) scroller.current!.scrollTop += now - height * 0.25;
  }, [blocks, selected]);
  useLayoutEffect(() => {
    if (caret.current === undefined || !field.current) return;
    field.current.focus({ preventScroll: true });
    field.current.setSelectionRange(caret.current, caret.current);
    caret.current = undefined;
  }, [blocks, selected]);

  const more = () => {
    const box = scroller.current!, { first, last, end } = range.current;
    if (loading.current || last < first) return;
    const up = box.scrollTop < NEAR && first > 0;
    if (!up && (end || box.scrollHeight - box.scrollTop - box.clientHeight > NEAR)) return;
    loading.current = true;
    // Entra na fila: uma correção no meio mudaria as posições do que está chegando.
    queue.current = queue.current.then(async () => {
      const { first, last } = range.current;
      const from = up ? Math.max(0, first - STEP) : first;
      const top = [...box.querySelectorAll<HTMLElement>("[data-at]")].find((item) => topOf(item) + item.offsetHeight > 0);
      if (top) hold.current = { at: Number(top.dataset["at"]), top: topOf(top) };
      // O parágrafo que se escreve não sai da tela sem ser guardado.
      const kept = pending.current()?.at;
      const to = up ? Math.min(last, Math.max(from + KEPT - 1, kept ?? 0)) : last + STEP;
      const start = up ? from : Math.max(from, Math.min(to - KEPT + 1, kept ?? to));
      await load(start, to - start + 1);
    }).catch(() => setFailed(true)).finally(() => (loading.current = false));
  };

  const dirty = draft !== undefined && blockAt(draft.at) !== undefined && draft.text.trim() !== blockAt(draft.at)!.text;
  /** O que foi escrito e ainda não guardado. */
  const written = (): CorrectionChange | undefined => {
    const block = draft && blockAt(draft.at);
    if (!dirty || !block) return undefined;
    const text = draft.text.trim();
    return { at: block.at, count: 1, blocks: text ? [{ ...bare(block), text }] : [] };
  };
  const pending = useRef(written);
  pending.current = written;
  useEffect(() => {
    // Fechar a tela ou o app não perde o que se escreveu.
    const flush = () => {
      const change = pending.current();
      if (change) void window.scriptorium.correctWork(id, change);
      pending.current = () => undefined;
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  /** Faz uma mudança e mostra o material como ficou, sem o texto sair do lugar. */
  const run = (work: () => Promise<Corrections>, by: number, next: { at: number; caret?: number | undefined } | undefined, top?: number) => {
    queue.current = queue.current.then(async () => {
      const result = await work();
      const { first, last } = range.current;
      const target = result.undone ?? next?.at;
      if (target !== undefined) hold.current = { at: target, ...(top !== undefined && result.undone === undefined && { top }) };
      const far = target !== undefined && (target < first || target > last + by);
      const found = await load(far ? Math.max(0, target - STEP / 2) : first, far ? STEP : Math.max(STEP, last - first + 1 + by));
      setCorrections(result);
      setFailed(false);
      if (target !== undefined) choose(found.find(({ at }) => at === target) ?? found.at(-1), next?.caret);
    }).catch(() => setFailed(true));
  };
  const save = () => {
    const change = written();
    if (!change || !("blocks" in change)) return 0;
    const by = change.blocks.length - 1;
    setDraft(undefined);
    run(() => window.scriptorium.correctWork(id, change), by, undefined);
    return by;
  };
  /** Troca parágrafos seguidos, já com o que se escreveu. */
  const replace = (at: number, count: number, next: CorrectedBlock[], then: { at: number; caret?: number }) => {
    const item = row(selected ?? at);
    setDraft(undefined);
    run(() => window.scriptorium.correctWork(id, { at, count, blocks: next }), next.length - count, then, item ? topOf(item) : undefined);
  };

  const select = (block: WorkBlock, caret: number) => {
    if (block.at === selected) return;
    const from = draft?.at;
    const by = save();
    if (by === 0 || from === undefined || block.at < from) return choose(block, caret);
    // O parágrafo apagado fez os de baixo subirem.
    queue.current = queue.current.then(() => {
      hold.current = { at: block.at + by };
      choose({ ...block, at: block.at + by }, caret);
    });
  };

  /** Vai ao primeiro lugar que fala da passagem. */
  const go = (passage: Passage) => {
    save();
    queue.current = queue.current.then(async () => {
      const { book, chapter } = decodeBcv(passage.refStart);
      const address = chapter === 0 ? chapterRange(book, 1).start : passage.refStart;
      const found = (await window.scriptorium.listPlaces(address, id)).find(({ resourceId }) => resourceId === id)?.places[0];
      setNowhere(found ? undefined : formatReference(passage));
      if (found) await show(found.at);
    }).catch(() => setFailed(true));
  };

  const { count, missed } = corrections;
  const places = new Set(corrections.places);
  const total = count + Number(dirty);
  const edit = (block: WorkBlock) => {
    const { at } = block;
    const text = draft?.at === at ? draft.text : block.text;
    const current = { ...bare(block), text: text.trim() };
    const above = blockAt(at - 1), below = blockAt(at + 1);
    const title = block.kind === "heading";
    const joinBelow = () => below && replace(at, 2, [{ ...current, text: join(current.text, below.text) }], { at, caret: current.text.length });
    const remove = () => replace(at, 1, [], { at: below ? at : Math.max(0, at - 1) });
    return (
      <div className="edit">
        <textarea
          ref={field}
          lang="pt-BR"
          aria-label="Texto do parágrafo"
          className={title ? "title" : undefined}
          value={text}
          rows={1}
          // Um parágrafo não tem quebras; as de um texto colado viram espaços.
          onChange={(event) => setDraft({ at, text: event.target.value.replace(/\s*\n\s*/g, " ") })}
          onKeyDown={(event) => {
            const { selectionStart: start, selectionEnd: end } = event.currentTarget;
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              const [a, b] = [text.slice(0, start).trim(), text.slice(end).trim()];
              if (a && b) replace(at, 1, [{ ...current, text: a }, { ...current, text: b, ...(title && { kind: "paragraph" as const, level: null }) }], { at: at + 1, caret: 0 });
            } else if (event.key === "Backspace" && start === 0 && end === 0) {
              event.preventDefault();
              if (!current.text) remove();
              else if (above) replace(at - 1, 2, [{ ...bare(above), text: join(above.text, current.text) }], { at: at - 1, caret: above.text.length });
            } else if (event.key === "Escape") {
              // Quem escreve sai do parágrafo, e não da tela.
              event.stopPropagation();
              save();
              setSelected(undefined);
              scroller.current!.focus({ preventScroll: true });
            }
          }}
        />
        {/* O clique não tira o cursor do texto. */}
        <div className="edit-actions" onMouseDown={(event) => event.preventDefault()}>
          <button type="button" className="link" disabled={!below} onClick={joinBelow}>Juntar ao próximo</button>
          <button type="button" className="link" disabled={!current.text} onClick={() => replace(at, 1, [{ ...current, kind: title ? "paragraph" : "heading", level: title ? null : LEVEL }], { at, caret: current.text.length })}>
            {title ? "Virar parágrafo" : "Virar título"}
          </button>
          <button type="button" className="link" onClick={remove}>Excluir</button>
        </div>
      </div>
    );
  };

  /** Muda o trecho de que um parágrafo fala. */
  const link = (block: WorkBlock, passage: Passage | null, follow: boolean) => {
    if (sameRange(rangeOf(block), passage)) return;
    const item = row(block.at), from = draft?.at;
    // O texto escrito e não guardado vai antes, para a troca não o perder.
    const by = save();
    // Um texto apagado leva o parágrafo: não há mais o que ligar, e os de baixo sobem.
    if (by < 0 && from === block.at) return;
    const at = block.at + (from !== undefined && from < block.at ? by : 0);
    run(() => window.scriptorium.correctWork(id, { at, passage, follow }), 0, { at }, item ? topOf(item) : undefined);
  };

  const shown = blocks.find(({ at }) => at === (selected ?? place.current));
  return (
    <main className="screen correct" data-alone={pdf !== "kept" || undefined} aria-labelledby="screen-title">
      <header>
        <h2 id="screen-title" ref={heading} tabIndex={-1}>Corrigir a leitura</h2>
        <p>{title}</p>
        <div>
          <span role="status">{total === 0 ? "" : total === 1 ? "1 correção" : `${total.toLocaleString("pt-BR")} correções`}</span>
          {total > 0 && (
            <button
              type="button"
              className="link"
              onClick={() => {
                if (dirty) return setDraft(undefined);
                run(() => window.scriptorium.undoCorrection(id), 0, undefined);
              }}
            >
              Desfazer
            </button>
          )}
          <button type="button" className="ob-main" onClick={onDone}>Concluir</button>
        </div>
      </header>
      {failed && <p className="failure" role="alert">Não foi possível guardar ou ler o texto. Volte à leitura e abra a correção de novo.</p>}
      <section aria-label="Como aparece no app">
        <header>
          {pdf === "kept" && <h3>Como aparece no app</h3>}
          {pdf === "missing" && <p>Para ver o PDF ao lado, adicione este arquivo de novo na Biblioteca. As correções ficam.</p>}
          <PassagePicker className="go-to-passage" label="Ir para uma passagem neste material" passage={(shown && rangeOf(shown)) ?? null} verb="Ir para" onPick={go}>
            <span>Ir para</span>
            <Icon name="down" />
          </PassagePicker>
          {nowhere && <p role="status">Este material não fala de {nowhere}.</p>}
          {missed > 0 && <p>{missed === 1 ? "1 correção não encontrou mais o trecho dela." : `${missed.toLocaleString("pt-BR")} correções não encontraram mais o trecho delas.`}</p>}
        </header>
        <div ref={scroller} className="paragraphs" tabIndex={0} role="region" aria-label={title} onScroll={more}>
          {blocks.map((block) => {
            const range = rangeOf(block), next = blockAt(block.at + 1);
            const label = range ? describe(range) : "Sem versículo";
            const on = block.at === selected;
            return (
              <div key={block.id} data-at={block.at} data-kind={block.kind} data-corrected={places.has(block.at) || undefined} data-selected={on || undefined}>
                <PassagePicker
                  label={`Trecho: ${range ? formatReference(range) : "sem versículo"}. Trocar`}
                  passage={range && isIntroduction(range) ? parseReference(getBook(decodeBcv(range.refStart).book).name) : range}
                  verb="Usar"
                  className={range ? "verse-of" : "verse-of none"}
                  onPick={(passage) => link(block, chosen(passage), follow)}
                  more={(close) => (
                    <>
                      {next && sameRange(rangeOf(next), range) && (
                        <label>
                          <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} />
                          Também nos parágrafos seguintes que estão em “{label}”
                        </label>
                      )}
                      {range && (
                        <button type="button" className="link" onClick={() => {
                          close();
                          link(block, null, follow);
                        }}>
                          Deixar sem versículo
                        </button>
                      )}
                    </>
                  )}
                >
                  <span>{label}</span>
                  <Icon name="down" />
                </PassagePicker>
                {on ? edit(block) : (
                  <p onClick={(event) => select(block, document.caretPositionFromPoint(event.clientX, event.clientY)?.offset ?? 0)}>
                    {block.text}
                    <button type="button" className="edit-this" aria-label={`Editar: ${block.text.slice(0, 60)}`} onClick={(event) => {
                      event.stopPropagation();
                      select(block, 0);
                    }}>
                      <Icon name="note" />
                    </button>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
      {pdf === "kept" && (
        <section className="original-file" aria-label="Arquivo original">
          <PdfPage id={id} page={page} onPage={setPage} passage={shown?.text ?? ""} />
        </section>
      )}
    </main>
  );
}

const bare = ({ kind, level, text, refStart, refEnd }: WorkBlock): CorrectedBlock => ({ kind, level, text, refStart, refEnd });
