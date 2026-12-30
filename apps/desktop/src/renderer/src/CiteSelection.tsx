import { type RefObject, useEffect, useState } from "react";
import type { Bible, Commentary } from "../../shared/api.ts";
import type { Citation } from "./draft.ts";

interface Props {
  study: RefObject<HTMLElement | null>;
  bible: Bible;
  commentaries: Commentary[];
  onCite(citation: Citation): void;
}

const up = (node: Node, query: string) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(query) ?? null;

/** O que está selecionado no estudo, com a fonte; undefined fora de um versículo ou de um material. */
function read(study: HTMLElement, { bible, commentaries }: Pick<Props, "bible" | "commentaries">): { citation: Citation; range: Range } | undefined {
  const selection = getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return undefined;
  const range = selection.getRangeAt(0);
  if (!study.contains(range.commonAncestorContainer)) return undefined;

  const verses = [...study.querySelectorAll<HTMLElement>("[data-verse]")].flatMap((element) => {
    if (!range.intersectsNode(element)) return [];
    const part = document.createRange();
    part.selectNodeContents(element);
    if (element.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
    if (element.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
    const text = part.toString().trim();
    return text ? [{ bcv: Number(element.dataset["verse"]), text }] : [];
  });
  if (verses.length > 0) {
    return { range, citation: { kind: "bible", text: verses.map(({ text }) => text).join(" "), work: bible.key, title: bible.title, author: "", refStart: verses[0]!.bcv, refEnd: verses.at(-1)!.bcv } };
  }

  // De um trecho ao outro do mesmo autor, a fonte vai do primeiro ao último.
  const material = up(range.commonAncestorContainer, "[data-work]");
  const texts = [...(material?.querySelectorAll<HTMLElement>("[data-passage]") ?? [])].filter((element) => range.intersectsNode(element));
  const work = commentaries.find(({ id }) => id === Number(material?.dataset["work"]));
  const text = selection.toString().trim().replace(/\n{2,}/g, "\n");
  if (texts.length === 0 || !work || !text) return undefined;
  const [refStart] = texts[0]!.dataset["passage"]!.split("-").map(Number), refEnd = Number(texts.at(-1)!.dataset["passage"]!.split("-")[1]);
  return { range, citation: { kind: "material", text, work: work.key, title: work.title, author: work.author, refStart: refStart!, refEnd: Math.max(refStart!, refEnd) } };
}

/** Selecionar um trecho no estudo oferece levá-lo para o sermão. */
export function CiteSelection({ study, bible, commentaries, onCite }: Props) {
  const [found, setFound] = useState<{ citation: Citation; top: number; left: number }>();
  useEffect(() => {
    let pressed = false;
    const update = () => {
      const element = study.current;
      const item = element && read(element, { bible, commentaries });
      if (!item) return setFound(undefined);
      // Aparece quando a pessoa solta o mouse, para não correr atrás dele.
      if (pressed) return;
      const box = element.getBoundingClientRect(), lines = item.range.getClientRects(), last = lines[lines.length - 1]!;
      setFound({ citation: item.citation, top: last.bottom - box.top + element.scrollTop + 6, left: Math.min(Math.max(12, last.right - box.left - 90), element.clientWidth - 192) });
    };
    const down = (event: PointerEvent) => (pressed = !(event.target instanceof Element && event.target.closest(".cite-bar")));
    const release = () => {
      pressed = false;
      // O navegador ainda pode desfazer a seleção neste clique.
      requestAnimationFrame(update);
    };
    document.addEventListener("selectionchange", update);
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", release);
    // O material rola dentro do painel, e o botão vai com o trecho.
    document.addEventListener("scroll", update, true);
    return () => {
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", release);
      document.removeEventListener("scroll", update, true);
    };
  }, [study, bible, commentaries]);
  if (!found) return null;
  return (
    <button
      type="button"
      className="cite-bar"
      style={{ top: found.top, left: found.left }}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        getSelection()?.removeAllRanges();
        setFound(undefined);
        onCite(found.citation);
      }}
    >
      Citar no sermão
    </button>
  );
}
