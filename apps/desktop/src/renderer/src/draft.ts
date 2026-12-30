import { formatReference, type Passage } from "@scriptorium/core";
import { baseKeymap, setBlockType, toggleMark } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { inputRules, textblockTypeInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { type Attrs, type MarkType, type Node, type NodeType, Schema } from "prosemirror-model";
import { liftListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { type Command, EditorState, Plugin, Selection, type Transaction } from "prosemirror-state";
import { type Citation, type OriginalWord, sourceOf, wordText } from "../../shared/citation.ts";

export { type Citation, type OriginalWord, sourceOf };

function isCitation(value: unknown): value is Citation {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  if (!["bible", "material"].includes(item["kind"] as string) || !["text", "work", "title", "author"].every((key) => typeof item[key] === "string")) return false;
  try {
    return formatReference(item as unknown as Passage) !== "";
  } catch {
    return false;
  }
}

function isOriginal(value: unknown): value is OriginalWord {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  if (item["kind"] !== "original" || !["text", "translit", "language", "strongId"].every((key) => typeof item[key] === "string") || !item["text"]) return false;
  try {
    return formatReference({ refStart: item["bcv"] as number, refEnd: item["bcv"] as number }) !== "";
  } catch {
    return false;
  }
}

const read = <T,>(json: string | undefined, is: (value: unknown) => value is T): T | null => {
  try {
    const value: unknown = JSON.parse(json!);
    return is(value) ? value : null;
  } catch {
    return null;
  }
};

export const wordOf = (node: Node): OriginalWord => node.attrs["word"] as OriginalWord;
export const citationOf = (node: Node): Citation => node.attrs["citation"] as Citation;

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*", parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] },
    heading: { group: "block", content: "inline*", defining: true, parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}` })), toDOM: () => ["h3", 0] },
    bullet_list: { group: "block", content: "list_item+", parseDOM: [{ tag: "ul" }], toDOM: () => ["ul", 0] },
    ordered_list: { group: "block", content: "list_item+", parseDOM: [{ tag: "ol" }], toDOM: () => ["ol", 0] },
    list_item: { content: "paragraph", defining: true, parseDOM: [{ tag: "li" }], toDOM: () => ["li", 0] },
    // Uma peça só: as palavras de outra pessoa não se misturam às de quem escreve.
    citation: {
      group: "block",
      atom: true,
      attrs: {
        citation: {
          validate: (value) => {
            if (!isCitation(value)) throw new RangeError("Citação estragada");
          },
        },
      },
      leafText: (node) => `“${citationOf(node).text}” (${sourceOf(citationOf(node))})`,
      parseDOM: [
        {
          tag: "blockquote[data-citation]",
          getAttrs: (element): Attrs | false => {
            const citation = read(element.dataset["citation"], isCitation);
            return citation ? { citation } : false;
          },
        },
      ],
      toDOM: (node) => {
        const citation = citationOf(node);
        return ["blockquote", { "data-citation": JSON.stringify(citation) }, ["p", citation.text], ["button", { type: "button", class: "link", title: "Ver de onde veio" }, sourceOf(citation)]];
      },
    },
    // Também uma peça só: um acento perdido faria outra palavra.
    original: {
      group: "inline",
      inline: true,
      atom: true,
      attrs: {
        word: {
          validate: (value) => {
            if (!isOriginal(value)) throw new RangeError("Palavra estragada");
          },
        },
      },
      leafText: (node) => wordText(wordOf(node)),
      parseDOM: [
        {
          tag: "span[data-original]",
          getAttrs: (element): Attrs | false => {
            const word = read(element.dataset["original"], isOriginal);
            return word ? { word } : false;
          },
        },
      ],
      toDOM: (node) => {
        const word = wordOf(node);
        const address = formatReference({ refStart: word.bcv, refEnd: word.bcv });
        return ["span", { class: "original", "data-original": JSON.stringify(word) }, ["button", { type: "button", title: `Ver no original de ${address}` }, ["span", { lang: word.language }, word.text], word.translit && ` (${word.translit})`]];
      },
    },
    text: { group: "inline" },
  },
  marks: {
    strong: { parseDOM: [{ tag: "strong" }, { tag: "b" }, { style: "font-weight=bold" }], toDOM: () => ["strong", 0] },
    em: { parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }], toDOM: () => ["em", 0] },
  },
});

const { paragraph, heading, bullet_list, ordered_list, list_item, citation, original } = schema.nodes;
const { strong, em } = schema.marks;

/** Null se o texto guardado não puder ser lido inteiro: abrir pela metade e gravar por cima perderia o resto. */
export function parseBody(body: string): Node | null {
  try {
    const doc = schema.nodeFromJSON(JSON.parse(body));
    doc.check();
    return doc;
  } catch {
    return null;
  }
}

export const blank = (): Node => schema.node("doc", null, [paragraph.create()]);
export const isBlank = (doc: Node): boolean => doc.childCount === 1 && doc.firstChild!.type === paragraph && doc.content.size === 2;

export const OUTLINE = ["Introdução", "Exposição", "Aplicação", "Conclusão"];
export const outline: Command = (state, dispatch) => {
  const doc = OUTLINE.flatMap((title) => [heading.create(null, schema.text(title)), paragraph.create()]);
  const tr = state.tr.replaceWith(0, state.doc.content.size, doc);
  // Pronto para escrever embaixo de "Introdução".
  dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(doc[0]!.nodeSize + 1))));
  return true;
};

const inList = (state: EditorState) => state.selection.$from.node(-1)?.type === list_item;
/** Marcas e blocos em que o cursor está, para os botões. */
export function activeIn(state: EditorState) {
  const { $from, from, to, empty } = state.selection;
  const has = (mark: MarkType) => (empty ? !!mark.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, mark));
  return { heading: $from.parent.type === heading, strong: has(strong), em: has(em), list: $from.depth > 1 && inList(state) };
}

export const toggleHeading: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.depth > 1) return false;
  return setBlockType($from.parent.type === heading ? paragraph : heading)(state, dispatch);
};
export const toggleStrong = toggleMark(strong);
export const toggleEm = toggleMark(em);
export const toggleList: Command = (state, dispatch) =>
  state.selection.$from.depth > 1 && inList(state) ? liftListItem(list_item)(state, dispatch) : wrapInList(bullet_list)(state, dispatch);

/** Tira o "/" e o que veio com ele; block tira também o espaço antes, que ficaria sobrando no fim da frase. */
function clear(state: EditorState, typed: { from: number; to: number } | undefined, block: boolean): Transaction {
  const { tr } = state;
  if (!typed) return tr;
  const spaced = block && typed.from > state.doc.resolve(typed.from).start() && /\s/.test(state.doc.textBetween(typed.from - 1, typed.from));
  tr.delete(spaced ? typed.from - 1 : typed.from, typed.to);
  return tr.setSelection(Selection.near(tr.doc.resolve(spaced ? typed.from - 1 : typed.from)));
}

/** No meio da frase, onde está o cursor. */
export function citeWord(state: EditorState, word: OriginalWord, typed?: { from: number; to: number }): Transaction {
  const tr = clear(state, typed, false);
  // Com uma citação inteira selecionada, a palavra entra depois dela, não no lugar.
  if (!tr.selection.$to.parent.inlineContent) tr.setSelection(Selection.near(tr.doc.resolve(tr.selection.to)));
  const { from, to, $from, $to } = tr.selection;
  const before = $from.parent.textBetween(0, $from.parentOffset, null, "x").slice(-1);
  const after = $to.parent.textBetween($to.parentOffset, $to.parent.content.size, null, "x")[0] ?? "";
  tr.replaceWith(from, to, [...(before && !/[\s(“"]/.test(before) ? [schema.text(" ")] : []), original.create({ word }), ...(/[\p{L}\p{N}]/u.test(after) ? [schema.text(" ")] : [])]);
  return tr.scrollIntoView();
}

/** Depois do bloco em que o cursor está, sem partir a frase; a linha seguinte fica pronta para escrever. */
export function cite(state: EditorState, source: Citation, typed?: { from: number; to: number }): Transaction {
  const tr = clear(state, typed, true);
  const { $from, to } = tr.selection;
  const node = citation.create({ citation: source });
  const free = $from.depth === 1 && $from.parent.type === paragraph && $from.parent.content.size === 0;
  const start = free ? $from.before(1) : $from.depth === 0 ? to : $from.after(1);
  const end = free ? $from.after(1) : start;
  const next = tr.doc.resolve(end).nodeAfter;
  const ready = next?.type === paragraph && next.content.size === 0;
  tr.replaceWith(start, end, ready ? [node] : [node, paragraph.create()]);
  return tr.setSelection(Selection.near(tr.doc.resolve(start + node.nodeSize + 1))).scrollIntoView();
}

/** Depois de uma citação no fim, sempre há onde continuar. */
const lineAtEnd = new Plugin({
  appendTransaction: (_transactions, _before, state) => (state.doc.lastChild?.type === citation ? state.tr.insert(state.doc.content.size, paragraph.create()) : null),
});

/** "12:40", ou "1:02:40" depois de uma hora. */
export function elapsed(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${two(minutes)}:${two(seconds % 60)}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(seconds % 60)}`;
}

const list = (pattern: RegExp, type: NodeType) => wrappingInputRule(pattern, type);

export const start = (doc: Node): EditorState =>
  EditorState.create({
    doc,
    plugins: [
      inputRules({ rules: [textblockTypeInputRule(/^#{1,3}\s$/, heading), list(/^\s*[-*]\s$/, bullet_list), list(/^1[.)]\s$/, ordered_list)] }),
      keymap({ "Mod-b": toggleStrong, "Mod-i": toggleEm, "Mod-z": undo, "Shift-Mod-z": redo, "Mod-y": redo, Enter: splitListItem(list_item) }),
      // Enter em um item vazio sai da lista.
      keymap({ Enter: (state, dispatch) => state.selection.$from.depth > 1 && state.selection.$from.parent.content.size === 0 && liftListItem(list_item)(state, dispatch) }),
      keymap(baseKeymap),
      history(),
      lineAtEnd,
    ],
  });
