import { chapterRange, decodeBcv, formatReference, getBook, parseReference } from "@scriptorium/core";
import type { WorkBlock } from "@scriptorium/db";
import { memo, type ReactNode } from "react";
import { Icon } from "./icons.tsx";

export interface Links {
  /** Se a biblioteca tem o capítulo de uma citação. */
  canOpen(bcv: number): boolean;
  onGo(bcv: number): void;
}

interface Range {
  refStart: number;
  refEnd: number;
}

/** O trecho de que um parágrafo fala, ou null. */
export const rangeOf = ({ refStart, refEnd }: WorkBlock): Range | null => (refStart === null || refEnd === null ? null : { refStart, refEnd });
export const sameRange = (a: Range | null | undefined, b: Range | null | undefined) => a?.refStart === b?.refStart && a?.refEnd === b?.refEnd;

/** "8:28–30", para quando o livro já está à vista. */
export const shortReference = (range: Range) => formatReference(range).replace(`${getBook(decodeBcv(range.refStart).book).name} `, "");

/** Um título que é só o endereço do trecho, como "8:28-30" ou "Capítulo 8". */
function repeats(range: Range, text: string): boolean {
  const { name } = getBook(decodeBcv(range.refStart).book);
  return sameRange(text === formatReference(range) ? range : (parseReference(text) ?? parseReference(`${name} ${text}`)), range);
}

/** Como o endereço aparece no começo de um trecho: antes do título, no lugar dele ou, se já está nele, em lugar nenhum. */
function addressOf(range: Range, { kind, text }: WorkBlock): { label: string; alone: boolean } | null {
  const { chapter, verse } = decodeBcv(range.refStart);
  const heading = kind === "heading";
  if (verse === 0) return heading ? null : { label: formatReference(range), alone: true };
  if (!heading || repeats(range, text)) return { label: shortReference(range), alone: true };
  return new RegExp(`\\b${chapter}\\s*[:.,]\\s*${verse}\\b|^(vers[íi]culos?|vv?\\.)\\s*${verse}\\b`, "i").test(text) ? null : { label: shortReference(range), alone: false };
}

interface Props extends Links {
  blocks: readonly WorkBlock[];
  /** O lugar que a pessoa procura: um trecho inteiro ou, em mark, um parágrafo só. */
  current: Range | null;
  mark: number | null;
  /** O endereço em estudo, para destacá-lo dentro do parágrafo que só o cita. */
  cited: number | null;
  /** De que falar quando o parágrafo não tem trecho. */
  fallback: number;
  /** Os parágrafos com fita. */
  marked: ReadonlySet<number>;
  onMark(at: number): void;
}

/** O texto do autor, na ordem dele. O endereço aparece onde cada trecho começa. */
export const Blocks = memo(function Blocks({ blocks, current, mark, cited, fallback, marked, onMark, ...links }: Props) {
  let before: Range | null = null;
  return blocks.map((block) => {
    const range = rangeOf(block);
    const address = range && !sameRange(range, before) ? addressOf(range, block) : null;
    const starts = range !== null && !sameRange(range, before);
    if (range) before = range;
    const about = range?.refStart ?? block.mentions[0]?.refStart ?? fallback;
    const attributes = {
      "data-at": block.at,
      "data-passage": `${about}-${range?.refEnd ?? about}`,
      "aria-current": block.at === mark || (starts && current !== null && sameRange(range, current)) ? ("location" as const) : undefined,
    };
    const text = withLinks(block, links, block.at === mark && cited !== null ? cited : undefined);
    if (block.kind === "heading") {
      return <h5 key={block.id} {...attributes}>{address?.alone ? address.label : <>{address && `${address.label} · `}{text}</>}</h5>;
    }
    const on = marked.has(block.at);
    // Com centenas de parágrafos, o Tab só para nas fitas postas; a tecla M põe uma no parágrafo do topo.
    const ribbon = (
      <button type="button" className="paragraph-mark" tabIndex={on ? 0 : -1} aria-pressed={on} aria-label="Marcar parágrafo" title={on ? "Desmarcar parágrafo" : "Marcar parágrafo"} onClick={() => onMark(block.at)}>
        <Icon name="ribbon" />
      </button>
    );
    const content = block.kind === "quote" ? <blockquote>{text}{ribbon}</blockquote> : <p className={block.kind !== "list-item" ? undefined : /^\d+\. /.test(block.text) ? "item" : "item bullet"}>{text}{ribbon}</p>;
    return (
      <div key={block.id} {...attributes}>
        {address && <h5>{address.label}</h5>}
        {content}
      </div>
    );
  });
});

/** Citações viram links quando a biblioteca tem o capítulo; as outras ficam como texto. A do versículo em estudo (here) só se destaca. */
function withLinks({ text, mentions }: WorkBlock, { canOpen, onGo }: Links, here?: number): ReactNode[] {
  const parts: ReactNode[] = [];
  let end = 0;
  for (const mention of mentions) {
    const { book, chapter, verse } = decodeBcv(mention.refStart);
    const target = verse === 0 ? chapterRange(book, chapter).start + 1 : mention.refStart;
    if (mention.start < end) continue;
    if (mention.refStart === here) {
      parts.push(text.slice(end, mention.start), <b key={mention.start}>{text.slice(mention.start, mention.end)}</b>);
      end = mention.end;
      continue;
    }
    if (!canOpen(target)) continue;
    parts.push(
      text.slice(end, mention.start),
      <a
        key={mention.start}
        href={`#${target}`}
        onClick={(event) => {
          event.preventDefault();
          onGo(target);
        }}
      >
        {text.slice(mention.start, mention.end)}
      </a>,
    );
    end = mention.end;
  }
  return [...parts, text.slice(end)];
}
