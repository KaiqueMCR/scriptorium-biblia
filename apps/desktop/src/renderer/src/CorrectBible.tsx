import { type Bcv, decodeBcv, encodeBcv, formatReference, getBook, type Passage } from "@scriptorium/core";
import type { VerseText } from "@scriptorium/db";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Bible, BibleChapter } from "../../shared/api.ts";
import { Icon } from "./icons.tsx";
import { PassagePicker } from "./PassagePicker.tsx";

interface Props {
  bible: Bible;
  /** Onde a pessoa estava lendo. */
  start: Bcv;
  onDone(): void;
}

const shortOf = (bcv: Bcv) => {
  const { chapter, verse } = decodeBcv(bcv);
  return verse === 0 ? "Título" : `${chapter}:${verse}`;
};
const nameOf = (bcv: Bcv) => (decodeBcv(bcv).verse === 0 ? "o título" : formatReference({ refStart: bcv, refEnd: bcv }));

/** O texto de uma Bíblia, um capítulo por vez, para corrigir o que a importação leu errado. */
export function CorrectBible({ bible: { id, title }, start, onDone }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [data, setData] = useState<BibleChapter>();
  const [selected, setSelected] = useState<Bcv>();
  /** O texto que se escreve, até a pessoa sair do versículo. */
  const draft = useRef<VerseText>(undefined);
  const [text, setText] = useState("");
  const [follow, setFollow] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [failed, setFailed] = useState(false);
  /** Onde pôr o cursor, ou que versículo trazer para a vista, depois da próxima pintura. */
  const caret = useRef<number>(undefined);
  const reveal = useRef<Bcv>(undefined);
  /** Uma mudança por vez: a segunda conta com o que a primeira deixou. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const verses = data?.verses ?? [];
  const { book, chapter } = decodeBcv(data?.at ?? start);

  const load = async (at: Bcv, common = false) => {
    const next = await window.scriptorium.getBibleChapter(id, at, common);
    setData(next);
    return next;
  };
  const run = (task: () => Promise<unknown>) => {
    queue.current = queue.current.then(task).catch(() => setFailed(true));
  };
  const open = (at: Bcv, common = false) => {
    save();
    setSelected(undefined);
    setNotice(undefined);
    run(async () => {
      const found = await load(at, common);
      reveal.current = found.at;
      scroller.current?.scrollTo({ top: 0 });
    });
  };
  useEffect(() => {
    heading.current?.focus();
    open(start, true);
  }, []);

  // Quem sai por um atalho, no meio da escrita, não perde o que escreveu. Vai sem fila, antes de a leitura se atualizar.
  useEffect(() => () => {
    if (draft.current) void window.scriptorium.correctVerses(id, [draft.current.bcv], [draft.current]);
  }, []);

  useLayoutEffect(() => {
    const at = reveal.current;
    reveal.current = undefined;
    if (at !== undefined && at % 1000 > 1) scroller.current?.querySelector(`[data-bcv="${at}"]`)?.scrollIntoView({ block: "center" });
    if (caret.current === undefined || !field.current) return;
    field.current.focus({ preventScroll: true });
    field.current.setSelectionRange(caret.current, caret.current);
    field.current.scrollIntoView({ block: "nearest" });
    caret.current = undefined;
  }, [data, selected]);

  /** Troca versículos e mostra o capítulo de novo; then: o que fica escolhido. */
  const replace = (from: Bcv[], to: VerseText[], then?: { bcv: Bcv; caret: number }) => {
    draft.current = undefined;
    setNotice(undefined);
    run(async () => {
      const refused = await window.scriptorium.correctVerses(id, from, to);
      if (refused) return setNotice(`Esta Bíblia já tem ${nameOf(refused.taken)}. Junte os dois ou mude o outro antes.`);
      const next = await load(then?.bcv ?? from[0]!);
      if (!then) return;
      const verse = next.verses.find(({ bcv }) => bcv === then.bcv);
      if (!verse) return setSelected(undefined);
      caret.current = then.caret;
      setSelected(then.bcv);
      setText(verse.text);
    });
  };
  const save = () => {
    const written = draft.current;
    if (written && verses.find(({ bcv }) => bcv === written.bcv)?.text !== written.text.replace(/\s+/g, " ").trim()) replace([written.bcv], [written]);
    draft.current = undefined;
  };
  const select = (verse: VerseText, at: number) => {
    if (verse.bcv === selected) return;
    save();
    caret.current = at;
    setText(verse.text);
    setSelected(verse.bcv);
  };
  const undo = (bcv?: Bcv) => {
    draft.current = undefined;
    setNotice(undefined);
    setSelected(undefined);
    run(async () => {
      const at = await window.scriptorium.undoVerses(id, bcv);
      if (at !== null) reveal.current = (await load(at)).at;
    });
  };

  /** Muda o número de um versículo e, se pedido, o dos seguintes do capítulo. */
  const renumber = (verse: VerseText, passage: Passage) => {
    const { chapter, verse: number } = decodeBcv(passage.refStart);
    if (chapter === 0 || number === 0 || passage.refStart !== passage.refEnd) return setNotice("Escolha um versículo só, como 8:29.");
    if (passage.refStart === verse.bcv) return;
    const written = draft.current;
    const run = (follow ? verses.filter(({ bcv }) => bcv >= verse.bcv) : [verse]).map((item) => (written?.bcv === item.bcv ? written : item));
    const by = passage.refStart - verse.bcv;
    if (run.some(({ bcv }) => (bcv % 1000) + (passage.refStart % 1000) - (verse.bcv % 1000) > 999)) return;
    setSelected(undefined);
    reveal.current = passage.refStart;
    replace(run.map(({ bcv }) => bcv), run.map(({ bcv, text }) => ({ bcv: bcv + by, text })), { bcv: passage.refStart, caret: 0 });
  };

  const edit = (index: number) => {
    const { bcv, answers } = verses[index]!, above = verses[index - 1], below = verses[index + 1];
    /** O número que vem a seguir; um texto que une versículos responde por todos. */
    const next = bcv + Math.max(1, answers);
    const taken = below?.bcv === next ? below : undefined;
    const number = next % 1000;
    const divide = () => {
      const at = field.current!.selectionStart;
      // O número que ficou no meio do texto já virou o número do versículo.
      const a = text.slice(0, at).trim(), b = text.slice(at).trim().replace(new RegExp(`^${number}(?!\\d)[.:]?\\s*`), "");
      if (!a || !b) return setNotice("Ponha o cursor onde o próximo versículo começa.");
      replace(taken ? [bcv, next] : [bcv], [{ bcv, text: a }, { bcv: next, text: taken ? `${b} ${taken.text}` : b }], { bcv: next, caret: 0 });
    };
    return (
      <div className="edit">
        <textarea
          ref={field}
          aria-label={`Texto de ${nameOf(bcv)}`}
          value={text}
          rows={1}
          onChange={(event) => {
            const now = event.target.value.replace(/\s*\n\s*/g, " ");
            draft.current = { bcv, text: now };
            setText(now);
          }}
          onBlur={save}
          onKeyDown={(event) => {
            const { selectionStart: from, selectionEnd: to } = event.currentTarget;
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              divide();
            } else if (event.key === "Backspace" && from === 0 && to === 0 && above) {
              event.preventDefault();
              replace([above.bcv, bcv], [{ bcv: above.bcv, text: `${above.text} ${text}` }], { bcv: above.bcv, caret: above.text.length });
            } else if (event.key === "Escape") {
              // Quem escreve sai do versículo, e não da tela.
              event.stopPropagation();
              save();
              setSelected(undefined);
              scroller.current!.focus({ preventScroll: true });
            }
          }}
        />
        {/* O clique não tira o cursor do texto. */}
        <div className="edit-actions" onMouseDown={(event) => event.preventDefault()}>
          <button type="button" className="link divide" onClick={divide}>Dividir aqui: o resto {taken ? "vai para" : "vira"} o {number}</button>
          <button type="button" className="link join" disabled={!below} onClick={() => replace([bcv, below!.bcv], [{ bcv, text: `${text} ${below!.text}` }], { bcv, caret: text.length })}>Juntar ao próximo</button>
          {data!.corrected.includes(bcv) && <button type="button" className="link restore" onClick={() => undo(bcv)}>Voltar ao texto do arquivo</button>}
        </div>
      </div>
    );
  };

  const count = data?.count ?? 0, missed = data?.missed ?? 0;
  const { name, chapters } = getBook(book);
  return (
    <main className="screen correct correct-bible" data-alone aria-labelledby="screen-title">
      <header>
        <h2 id="screen-title" ref={heading} tabIndex={-1}>Corrigir a Bíblia</h2>
        <p>{title}</p>
        <div>
          <span role="status">{count === 0 ? "" : count === 1 ? "1 correção" : `${count.toLocaleString("pt-BR")} correções`}</span>
          {count > 0 && <button type="button" className="link" onClick={() => undo()}>Desfazer</button>}
          <button type="button" className="ob-main" onClick={() => {
            save();
            void queue.current.then(onDone);
          }}>Concluir</button>
        </div>
      </header>
      {failed && <p className="failure" role="alert">Não foi possível guardar ou ler o texto. Volte à leitura e abra a correção de novo.</p>}
      <section aria-label="Texto da Bíblia">
        <header>
          <h3>{name} {chapter}</h3>
          <PassagePicker className="go-to-passage" label="Ir para uma passagem nesta Bíblia" passage={{ refStart: data?.at ?? start, refEnd: data?.at ?? start }} verb="Ir para" onPick={({ refStart }) => open(refStart % 1_000_000 < 1000 ? encodeBcv(decodeBcv(refStart).book, 1, 0) : refStart)}>
            <span>Ir para</span>
            <Icon name="down" />
          </PassagePicker>
          {notice && <p role="alert">{notice}</p>}
          {missed > 0 && <p>{missed === 1 ? "1 correção não encontrou mais o versículo dela." : `${missed.toLocaleString("pt-BR")} correções não encontraram mais os versículos delas.`}</p>}
        </header>
        <div ref={scroller} className="paragraphs" tabIndex={0} role="region" aria-label={`${name} ${chapter}`}>
          {verses.map((verse, index) => {
            const { bcv, answers } = verse, on = bcv === selected, label = answers > 1 ? `${shortOf(bcv)}–${(bcv % 1000) + answers - 1}` : shortOf(bcv);
            return (
              <div key={bcv} data-bcv={bcv} data-corrected={data!.corrected.includes(bcv) || undefined} data-selected={on || undefined}>
                {bcv % 1000 === 0 ? <span className="verse-of">{label}</span> : (
                  <PassagePicker
                    label={`Número: ${nameOf(bcv)}. Trocar`}
                    passage={{ refStart: bcv, refEnd: bcv }}
                    verb="Usar"
                    className="verse-of"
                    onPick={(passage) => renumber(verse, passage)}
                    more={() => index < verses.length - 1 && (
                      <label>
                        <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} />
                        Mudar junto os versículos seguintes do capítulo
                      </label>
                    )}
                  >
                    <span>{label}</span>
                    <Icon name="down" />
                  </PassagePicker>
                )}
                {on ? edit(index) : (
                  <p onClick={(event) => select(verse, document.caretPositionFromPoint(event.clientX, event.clientY)?.offset ?? 0)}>
                    {verse.text}
                    <button type="button" className="edit-this" aria-label={`Editar ${nameOf(bcv)}`} onClick={(event) => {
                      event.stopPropagation();
                      select(verse, 0);
                    }}>
                      <Icon name="note" />
                    </button>
                  </p>
                )}
              </div>
            );
          })}
          {data && (
            <nav aria-label="Capítulos">
              {chapter > 1 && <button type="button" className="outlined" onClick={() => open(encodeBcv(book, chapter - 1, 0))}>{name} {chapter - 1}</button>}
              {chapter < chapters && <button type="button" className="outlined" onClick={() => open(encodeBcv(book, chapter + 1, 0))}>{name} {chapter + 1}</button>}
            </nav>
          )}
        </div>
      </section>
    </main>
  );
}
