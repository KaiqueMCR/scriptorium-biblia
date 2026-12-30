import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StrongSummary } from "../../shared/api.ts";
import { clickedHighlight } from "./highlights.ts";
import { placeNear } from "./VerseNotes.tsx";

/** Passar por cima lendo não abre nada; parar na palavra, sim. */
const DELAY = 220;

interface Props {
  reader: RefObject<HTMLElement | null>;
  /** A Bíblia de uma coluna, se ela existe. */
  bibleOf(column: number): number | undefined;
}

/** Ao parar o mouse numa palavra com número Strong: a palavra original e o significado curto. O clique abre o estudo dela. */
export function StrongTip({ reader, bibleOf }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ word: Element; summary: StrongSummary }>();
  const bible = useRef(bibleOf);
  bible.current = bibleOf;

  useEffect(() => {
    const element = reader.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      current = null;
      setTip(undefined);
    };
    const over = (event: PointerEvent) => {
      const word = (event.target as Element).closest(".strong");
      if (word === current) return;
      hide();
      // Com o botão apertado, a pessoa está selecionando um trecho.
      if (!word || event.pointerType === "touch" || event.buttons !== 0) return;
      const id = bible.current(Number(word.closest<HTMLElement>("[data-cell]")!.dataset["cell"]));
      if (id === undefined) return;
      current = word;
      timer = setTimeout(() => {
        window.scriptorium.getStrong((word as HTMLElement).dataset["strong"]!, id).then((summary) => {
          if (current === word && word.isConnected) setTip({ word, summary });
        }, () => {});
      }, DELAY);
    };
    element.addEventListener("pointerover", over);
    element.addEventListener("pointerleave", hide);
    element.addEventListener("pointerdown", hide);
    element.addEventListener("scroll", hide, { passive: true });
    addEventListener("keydown", hide);
    return () => {
      clearTimeout(timer);
      element.removeEventListener("pointerover", over);
      element.removeEventListener("pointerleave", hide);
      element.removeEventListener("pointerdown", hide);
      element.removeEventListener("scroll", hide);
      removeEventListener("keydown", hide);
    };
  }, []);

  useLayoutEffect(() => {
    if (tip && box.current) placeNear(box.current, tip.word, reader.current!);
  }, [tip]);

  if (!tip) return null;
  const { lemma, translit, language, meaning, total, renderings } = tip.summary;
  return (
    <div ref={box} className="strong-tip" role="tooltip">
      <p><b lang={language}>{lemma}</b> {translit}</p>
      {meaning ? <p lang={meaning.language}>{meaning.text}</p> : <p>Traduzida como {renderings.slice(0, 4).map(({ text }) => text).join(", ")}</p>}
      <p className="source">{total === 1 ? "Só aparece aqui" : `${total.toLocaleString("pt-BR")} vezes nesta Bíblia`} · {clickedHighlight(tip.word) ? "clique para mudar o grifo" : "clique para estudar"}</p>
    </div>
  );
}
