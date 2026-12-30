import { expect, it } from "vitest";
import { findOnPage, type PageItem } from "./passage-on-page.ts";

const line = (text: string, top: number, left = 50): PageItem => ({ text, left, top, right: left + 200, bottom: top + 10 });
const PAGE = [line("412 ROMANOS", 10), line("Diz que Deus trabalha nelas para o bem da-", 50), line("queles que o amam, e esse bem tem nome.", 65), line("A pergunta tem a forma de um tribunal,", 90), line("e quem acusa não tem o que dizer.", 50, 300)];

it("acha o parágrafo, mesmo com a palavra partida no fim da linha", () => {
  expect(findOnPage(PAGE, "Diz que Deus trabalha nelas para o bem daqueles que o amam, e esse bem tem nome.")).toEqual([{ left: 50, top: 50, right: 250, bottom: 75 }]);
});

it("faz uma caixa por coluna", () => {
  expect(findOnPage(PAGE, "A pergunta tem a forma de um tribunal, e quem acusa não tem o que dizer.")).toEqual([{ left: 50, top: 90, right: 250, bottom: 100 }, { left: 300, top: 50, right: 500, bottom: 60 }]);
});

it("acha o que foi corrigido no começo e não inventa lugar", () => {
  expect(findOnPage(PAGE, "Afirma que Deus trabalha nelas para o bem daqueles que o amam, e esse bem tem nome.")).toHaveLength(1);
  expect(findOnPage(PAGE, "Outro texto, que não está nesta página do livro.")).toEqual([]);
  expect(findOnPage(PAGE, "…")).toEqual([]);
});
