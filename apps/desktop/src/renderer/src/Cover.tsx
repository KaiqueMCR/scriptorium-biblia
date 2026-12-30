import { foldText } from "@scriptorium/core";
import { useEffect, useState } from "react";
import { COLORS } from "../../shared/session.ts";

/** As capas já pedidas, para a lista não piscar a cada abertura. */
const loaded = new Map<number, string>();

const SMALL = new Set("a o as os e de da do das dos em no na para por com um uma the of and to in on for".split(" "));

/** A capa de um material mudou. */
export function refreshCover(id: number): void {
  loaded.delete(id);
  dispatchEvent(new CustomEvent("cover-change", { detail: id }));
}

/** "Comentário Bíblico de Matthew Henry" vira "CB". */
function initials(title: string): string {
  const words = title.split(/[^\p{L}\p{N}]+/u).filter((word) => word && !SMALL.has(foldText(word)));
  return words.slice(0, 2).map((word) => word[0]!.toUpperCase()).join("");
}

/** A mesma obra tem sempre a mesma cor. */
const colorOf = (title: string) => COLORS[[...foldText(title)].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 9973, 7) % COLORS.length]!;

/** A capa da pessoa, a do arquivo ou, sem elas, uma desenhada com as iniciais do título. shown: esta imagem no lugar da guardada; null mostra a desenhada. */
export function Cover({ id, title, shown }: { id: number; title: string; shown?: string | null }) {
  const [saved, setImage] = useState<string | null | undefined>(loaded.get(id));
  const [change, setChange] = useState(0);
  const image = shown === undefined ? saved : shown;
  useEffect(() => {
    const listener = (event: Event) => (event as CustomEvent<number>).detail === id && setChange((times) => times + 1);
    addEventListener("cover-change", listener);
    return () => removeEventListener("cover-change", listener);
  }, [id]);
  useEffect(() => {
    if (loaded.has(id)) return;
    let current = true;
    window.scriptorium.getCover(id).then(
      (found) => {
        if (found) loaded.set(id, found);
        if (current) setImage(found);
      },
      () => current && setImage(null),
    );
    return () => {
      current = false;
    };
  }, [id, change]);
  return (
    <span className="book-cover" aria-hidden="true">
      {image ? <img src={image} alt="" /> : image === null && <i data-color={colorOf(title)}>{initials(title)}</i>}
    </span>
  );
}
