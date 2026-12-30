import { formatReference, type Passage } from "@scriptorium/core";
import type { Sermon } from "@scriptorium/db";
import { type Command, type EditorState, Selection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { activeIn, blank, type Citation, cite, citeWord, type OriginalWord, isBlank, outline, parseBody, start, toggleEm, toggleHeading, toggleList, toggleStrong } from "./draft.ts";
import { Icon } from "./icons.tsx";
import { keys, moveFocus } from "./keyboard.ts";
import { PassagePicker } from "./PassagePicker.tsx";
import { Preach, type Preaching } from "./Preach.tsx";
import type { Bible, SermonExported, SermonFormat } from "../../shared/api.ts";
import type { Appearance } from "../../shared/session.ts";
import { type Slash, slashAt, targetOf } from "./slash.ts";
import { type SlashKeys, SlashMenu } from "./SlashMenu.tsx";

export interface Draft {
  cite(source: Citation | OriginalWord): void;
}

interface Props {
  id: string;
  ref: Ref<Draft>;
  /** A passagem do sermão, ao abrir e ao mudar. */
  onBase(base: Passage | null): void;
  onSource(source: Citation | OriginalWord): void;
  /** De onde se cita com "/"; a que está em leitura vem primeiro. */
  bibles: Bible[];
  greek: boolean;
  /** Se alguma Bíblia traz números Strong. */
  numbered: boolean;
  appearance: Appearance;
  onAppearance(appearance: Appearance): void;
}

/** Reabrir neste tempo continua de onde parou: um Esc sem querer no meio da pregação não custa o lugar nem o relógio. */
const RESUME = 60_000;

/** O sermão, com o estudo ao lado. Um que ainda não foi guardado começa em branco. */
export function SermonScreen({ id, ...props }: Props) {
  const [sermon, setSermon] = useState<Sermon | null>();
  const [failed, setFailed] = useState(false);
  const { onBase } = props;
  const opened = useRef(onBase);
  useEffect(() => {
    let current = true;
    window.scriptorium.getSermon(id).then(
      (found) => {
        if (!current) return;
        if (found && !parseBody(found.body)) return setFailed(true);
        setSermon(found);
        opened.current(found?.refStart != null && found.refEnd != null ? { refStart: found.refStart, refEnd: found.refEnd } : null);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [id]);
  return (
    <main className="screen sermon-screen" aria-label="Sermão">
      {failed && <p role="alert" className="draft">Não foi possível abrir este sermão. Ele continua guardado: atualize o Scriptorium e tente de novo.</p>}
      {sermon !== undefined && <Editor id={id} sermon={sermon} {...props} />}
    </main>
  );
}

const ATTRIBUTES = { class: "draft-text", role: "textbox", "aria-multiline": "true", "aria-label": "Texto do sermão", lang: "pt-BR", spellcheck: "true" };

const TOOLS: readonly { name: keyof ReturnType<typeof activeIn>; label: string; keys?: string; run: Command }[] = [
  { name: "heading", label: "Título", run: toggleHeading },
  { name: "strong", label: "Negrito", keys: "Mod+B", run: toggleStrong },
  { name: "em", label: "Itálico", keys: "Mod+I", run: toggleEm },
  { name: "list", label: "Lista", run: toggleList },
];

function Editor({ id, sermon, ref, onBase, onSource, bibles, greek, numbered, appearance, onAppearance }: { sermon: Sermon | null } & Props) {
  const [title, setTitle] = useState(sermon?.title ?? "");
  const [base, setBase] = useState<Passage | null>(sermon?.refStart != null && sermon.refEnd != null ? { refStart: sermon.refStart, refEnd: sermon.refEnd } : null);
  const [state, setState] = useState<EditorState>(() => start((sermon && parseBody(sermon.body)) ?? blank()));
  const [status, setStatus] = useState<"" | "saved" | "failed">(sermon ? "saved" : "");
  const place = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLTextAreaElement>(null);
  const view = useRef<EditorView>(null);

  // A cada mudança, como as notas: fechar o app no meio de uma frase não perde nada.
  const { doc } = state;
  const saved = useRef({ title, base, doc });
  useEffect(() => {
    const last = saved.current;
    if (last.title === title && last.base === base && last.doc === doc) return;
    saved.current = { title, base, doc };
    window.scriptorium.saveSermon({ id, title: title.trim(), refStart: base?.refStart ?? null, refEnd: base?.refEnd ?? null, body: JSON.stringify(doc.toJSON()), updatedAt: Date.now() }).then(
      () => setStatus("saved"),
      () => setStatus("failed"),
    );
  }, [id, title, base, doc]);

  const insert = (source: Citation | OriginalWord, typed?: Slash) => {
    const editor = view.current!;
    editor.dispatch(source.kind === "original" ? citeWord(editor.state, source, typed) : cite(editor.state, source, typed));
    editor.focus();
  };

  const announce = (option: string | undefined) => {
    const editor = view.current;
    if (editor && !editor.isDestroyed) editor.setProps({ attributes: option ? { ...ATTRIBUTES, "aria-controls": "slash-menu", "aria-activedescendant": option } : ATTRIBUTES });
  };
  const [slash, setSlash] = useState<Slash | null>(null);
  /** O "/" que a pessoa fechou com Esc. */
  const closed = useRef<number>(undefined);
  const menu = useRef<SlashKeys>(null);
  const target = slash && targetOf(slash.query, base);
  const menuKey = useRef((_event: KeyboardEvent): boolean => false);
  menuKey.current = (event) => {
    if (!slash || !target) return false;
    if (event.key !== "Escape") return menu.current?.press(event.key) ?? false;
    closed.current = slash.from;
    setSlash(null);
    // Fecha o menu, não o sermão.
    event.stopPropagation();
    return true;
  };
  const menuPlace = () => {
    const at = view.current!.coordsAtPos(slash!.from), box = place.current!.getBoundingClientRect();
    return { left: Math.max(0, Math.min(at.left - box.left, box.width - 520)), top: at.bottom - box.top + 6 };
  };
  const startSlash = () => {
    const editor = view.current!;
    editor.focus();
    const { selection } = editor.state;
    const { tr } = editor.state;
    if (!selection.$to.parent.inlineContent) tr.setSelection(Selection.near(tr.doc.resolve(selection.to)));
    else if (!selection.empty) tr.setSelection(Selection.near(selection.$to));
    const { $from, from } = tr.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, null, "x").slice(-1);
    editor.dispatch(tr.insertText(before && !/\s/.test(before) ? " /" : "/", from).scrollIntoView());
  };

  const source = useRef(onSource);
  source.current = onSource;
  useLayoutEffect(() => {
    /** O botão da fonte é do app, não do texto: o editor não mexe com ele. */
    const button = (event: Event) => (event.target instanceof Element ? event.target.closest("blockquote > button, .original > button") : null);
    const editor = new EditorView(place.current, {
      state,
      attributes: ATTRIBUTES,
      dispatchTransaction: (transaction) => {
        const next = editor.state.apply(transaction);
        editor.updateState(next);
        setState(next);
        // Abre com o que a pessoa escreve, não com o cursor que passa por um "/" antigo; Esc vale até o próximo.
        const found = slashAt(next);
        if (!found) closed.current = undefined;
        else if (closed.current !== undefined && closed.current !== found.from) closed.current = undefined;
        setSlash((now) => (found && closed.current === undefined && (now || transaction.docChanged) ? found : null));
      },
      handleKeyDown: (_view, event) => {
        if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
        return menuKey.current(event);
      },
      handleDOMEvents: {
        blur: () => {
          setSlash(null);
          return false;
        },
        mousedown: (_view, event) => button(event) !== null,
        keydown: (_view, event) => button(event) !== null,
        click: (_view, event) => {
          const found = button(event);
          if (!found) return false;
          const { citation, original } = found.closest<HTMLElement>("[data-citation], [data-original]")!.dataset;
          source.current(JSON.parse((citation ?? original)!) as Citation | OriginalWord);
          return true;
        },
      },
    });
    view.current = editor;
    // Um sermão novo começa pelo título; um começado, por onde a pessoa clicar.
    if (sermon) editor.focus();
    else heading.current!.focus();
    return () => editor.destroy();
  }, []);

  useImperativeHandle(ref, () => ({
    cite: (source) => insert(source),
  }));

  const run = (command: Command) => {
    const editor = view.current!;
    command(editor.state, editor.dispatch, editor);
    editor.focus();
  };
  const active = activeIn(state);

  const exporting = useRef<HTMLDivElement>(null);
  /** O que saiu, ou por que não saiu; "busy" enquanto o arquivo é feito. */
  const [exported, setExported] = useState<SermonExported | "busy">();
  const exportTo = (format: SermonFormat) => {
    exporting.current!.hidePopover();
    if (exported === "busy") return;
    setExported("busy");
    window.scriptorium.exportSermon(id, format).then(
      (result) => setExported(result ?? undefined),
      () => setExported({ message: "Não foi possível exportar. Tente de novo." }),
    );
  };

  const [preaching, setPreaching] = useState<Preaching>();
  const stopped = useRef<{ preaching: Preaching; at: number }>(undefined);
  const preach = () => {
    const last = stopped.current;
    setPreaching(last && Date.now() - last.at < RESUME ? last.preaching : { since: Date.now(), block: 0, part: 0 });
    void window.scriptorium.setPreaching(true);
  };
  const stop = () => {
    stopped.current = { preaching: preaching!, at: Date.now() };
    setPreaching(undefined);
    void window.scriptorium.setPreaching(false);
  };

  return (
    <div className="draft">
      <div className="draft-tools">
        <div role="group" aria-label="Formatar">
          {TOOLS.map(({ name, label, keys: combination, run: command }) => (
            <button
              key={name}
              type="button"
              data-tool={name}
              aria-label={label}
              aria-pressed={active[name]}
              title={combination ? `${label} (${keys(combination)})` : label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => run(command)}
            >
              {name === "heading" ? "Título" : name === "strong" ? <b>N</b> : name === "em" ? <i>I</i> : <Icon name="list" />}
            </button>
          ))}
          <button type="button" className="cite-button" title="Citar um versículo ou uma palavra do original (digite / no texto)" onMouseDown={(event) => event.preventDefault()} onClick={startSlash}>
            Citar <kbd>/</kbd>
          </button>
        </div>
        {status === "failed" ? <p role="alert">Não foi possível guardar. Copie o texto e abra o app de novo.</p> : <p>{status && "Salvo"}</p>}
        {!isBlank(doc) && (
          <button type="button" className="export-button" popoverTarget="export-menu" title="Exportar para Word ou PDF" aria-label="Exportar" aria-disabled={exported === "busy"}>
            <Icon name="export" />
            <span>Exportar</span>
          </button>
        )}
        {!isBlank(doc) && (
          <button type="button" className="outlined preach-button" aria-label="Pregar" title="Pregar: só o texto, em tela cheia" onClick={preach}>
            <Icon name="play" />
            <span>Pregar</span>
          </button>
        )}
      </div>
      <div ref={exporting} popover="auto" id="export-menu" className="popover work-menu" onKeyDown={(event) => moveFocus(event)} onToggle={(event) => event.newState === "open" && exporting.current?.querySelector("button")?.focus()}>
        <button type="button" data-move onClick={() => exportTo("docx")}>Word (.docx)</button>
        <button type="button" data-move onClick={() => exportTo("pdf")}>PDF</button>
      </div>
      <div role="status">
        {exported && (
          <div className="strip exported">
            <p>{exported === "busy" ? "Exportando…" : "file" in exported ? <><b>{exported.file}</b> foi exportado.</> : exported.message}</p>
            {exported !== "busy" && "file" in exported && <button type="button" className="link" onClick={() => void window.scriptorium.showExported()}>Mostrar na pasta</button>}
            {exported !== "busy" && <button type="button" className="link" onClick={() => setExported(undefined)}>Fechar</button>}
          </div>
        )}
      </div>
      {preaching && <Preach title={title.trim()} base={base} doc={doc} preaching={preaching} appearance={appearance} onAppearance={onAppearance} onClose={stop} />}
      <textarea
        ref={heading}
        className="draft-title"
        rows={1}
        lang="pt-BR"
        aria-label="Título do sermão"
        placeholder="Título do sermão"
        value={title}
        onChange={(event) => setTitle(event.target.value.replaceAll("\n", " "))}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          view.current!.focus();
        }}
      />
      <PassagePicker
        label={base ? "Trocar a passagem do sermão" : "Escolher a passagem do sermão"}
        className="draft-base"
        passage={base}
        verb="Usar"
        onPick={(next) => {
          setBase(next);
          onBase(next);
        }}
      >
        {base ? formatReference(base) : "Escolher a passagem"}
        <Icon name="down" />
      </PassagePicker>
      <div className="draft-body">
        <div ref={place} className="draft-place" data-blank={isBlank(doc)} />
        {slash && target && <SlashMenu ref={menu} target={target} bibles={bibles} greek={greek} numbered={numbered} {...menuPlace()} onPick={(source) => insert(source, slash)} onActive={announce} onType={(text) => view.current!.dispatch(view.current!.state.tr.insertText(text))} />}
      </div>
      {isBlank(doc) && (
        <button type="button" className="link" onClick={() => run(outline)}>
          Começar com um esboço
        </button>
      )}
    </div>
  );
}
