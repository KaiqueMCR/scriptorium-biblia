import { formatReference } from "@scriptorium/core";

/** Um trecho citado: guarda de onde veio, para mostrar a fonte e voltar a ela. */
export interface Citation {
  kind: "bible" | "material";
  text: string;
  /** A chave da obra: continua a mesma se ela for importada de novo. */
  work: string;
  title: string;
  author: string;
  refStart: number;
  refEnd: number;
}

/** Uma palavra do texto original, dentro da frase de quem escreve. */
export interface OriginalWord {
  kind: "original";
  /** Como está no versículo. */
  text: string;
  translit: string;
  language: string;
  /** Com o versículo, leva de volta à palavra no estudo. */
  strongId: string;
  bcv: number;
}

/** "Romanos 8:28 · Bíblia Livre", ou o autor e a obra antes do trecho comentado. */
export function sourceOf({ kind, title, author, ...passage }: Citation): string {
  const address = formatReference(passage);
  return kind === "bible" ? `${address} · ${title}` : [[author, title].filter(Boolean).join(", "), address].join(" · ");
}

/** "πρόθεσιν (prothesin)". */
export const wordText = ({ text, translit }: OriginalWord): string => [text, translit && `(${translit})`].filter(Boolean).join(" ");
