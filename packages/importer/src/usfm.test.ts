import { describe, expect, it } from "vitest";
import { parseUsfm } from "./index.ts";

const text = (usfm: string) => parseUsfm(`\\id ROM teste\n\\c 1\n\\p\n${usfm}`).map((verse) => verse.text);

describe("parseUsfm", () => {
  it("lê capítulos e versículos e ignora títulos", () => {
    expect(parseUsfm("\uFEFF\\id ROM x\n\\h Romanos\n\\mt1 Aos Romanos\n\\c 1\n\\s1 Saudação\n\\p\n\\v 1 Paulo,\n\\v 2 servo.\n\\c 2\n\\p\n\\v 1 Portanto")).toEqual([
      { chapter: 1, verse: 1, text: "Paulo," },
      { chapter: 1, verse: 2, text: "servo." },
      { chapter: 2, verse: 1, text: "Portanto" },
    ]);
  });

  it("tira notas e mantém as palavras acrescentadas pelos tradutores", () => {
    expect(
      text("\\v 1  Paulo, servo de Jesus Cristo , \\f + \\fr 1:1 \\ft N4: Cristo Jesus \\f* chamado \\add para ser \\add* apóstolo,  "),
    ).toEqual(["Paulo, servo de Jesus Cristo, chamado para ser apóstolo,"]);
  });

  it("tira remissões", () => {
    expect(text("\\v 17 muitas nações”) \\rq Gênesis 17:5 \\rq* diante daquele")).toEqual(["muitas nações”) diante daquele"]);
    expect(text("\\v 24 of you,”\\x + \\xo 2:24 \\xt Isaiah 52:5\\x* just")).toEqual(["of you,” just"]);
  });

  it("fica só com a palavra de \\w, sem grudar nem separar letras", () => {
    expect(text('\\v 29 \\w only|strong="G3440"\\w*? Isn’\\w t|strong="G3588"\\w* \\w he|strong="G2532"\\w*')).toEqual(["only? Isn’t he"]);
  });

  it("separa versos poéticos com espaço", () => {
    expect(text("\\v 4 As it is written,\n\\q1 “That you\n\\q2 might prevail.”")).toEqual(["As it is written, “That you might prevail.”"]);
  });

  it("omite versículo que só tem nota", () => {
    expect(text("\\v 24 Amen.\n\\v 25 \\f + \\fr 16:25 \\ft TR places…\\f*")).toEqual(["Amen."]);
  });

  it("guarda o título do salmo no versículo 0", () => {
    expect(parseUsfm("\\id PSA x\n\\c 3\n\\d Salmo de Davi\\f + \\ft nota\\f*, quando fugia.\n\\q1\n\\v 1 SENHOR,\n\\qa Bet\n\\q1 como cresceram!\n\\p\n\\v 2 Muitos")).toEqual([
      { chapter: 3, verse: 0, text: "Salmo de Davi, quando fugia." },
      { chapter: 3, verse: 1, text: "SENHOR, como cresceram!" },
      { chapter: 3, verse: 2, text: "Muitos" },
    ]);
  });

  it("não toma por título a primeira de várias divisões", () => {
    expect(parseUsfm("\\id PSA x\n\\c 119\n\\d ÁLEFE\n\\q1\n\\v 1 Bem-aventurados\n\\d BETE\n\\q1\n\\v 9 Como")).toEqual([
      { chapter: 119, verse: 1, text: "Bem-aventurados" },
      { chapter: 119, verse: 9, text: "Como" },
    ]);
  });

  it("tira quem fala em Cânticos, mas não o texto que abre uma lista", () => {
    expect(text("\\v 1 Cântico.\n\\sp A Moça:\n\\p\n\\v 2 Beije-me\n\\lh Jacó teve doze filhos.\n\\li1 Rúben")).toEqual(["Cântico.", "Beije-me Jacó teve doze filhos. Rúben"]);
  });

  it("para diante do que não conhece", () => {
    expect(() => text("\\v 1 a \\zz b")).toThrow(/desconhecido: \\zz/);
    expect(() => text("\\v 1 a\n\\v 1 b")).toThrow(/repetido: 1:1/);
    expect(() => text("\\v 1-2 a\n\\v 2 b")).toThrow(/repetido: 1:2/);
    expect(() => text("\\v 2-1 a")).toThrow(/Número não reconhecido/);
    expect(() => text("solto \\v 1 a")).toThrow(/fora de versículo/);
  });

  it("lê todo o padrão: numeração alternativa, tabelas, marcos, destaques e quadros", () => {
    expect(text("\\v 1 \\va 2\\va* a \\vp 1b\\vp* b\n\\tr \\tc1 Judá \\tc2 74.600\n\\p\n\\v 2 o 1\\ord º\\ord* \\qt-s |who=\"Paulo\"\\*dia\\qt-e\\*")).toEqual(["a b Judá 74.600", "o 1º dia"]);
    expect(text("\\v 1 a \\rb b|gloss\\rb* \\sig Paulo\\sig*\n\\esb\n\\p Quadro\n\\esbe\n\\p\n\\v 2 b // c\n\\lit Nota")).toEqual(["a b Paulo", "b c"]);
    expect(text('\\v 1 \\zaln-s |x-strong="G1"\\*\\w Paulo|x-occurrence="1"\\w*\\zaln-e\\*, servo')).toEqual(["Paulo, servo"]);
  });

  it("recusa uma nota sem fim, que esconderia o resto do capítulo", () => {
    expect(() => text("\\v 1 a \\f + \\ft nota\n\\v 2 b")).toThrow(/Nota sem fim no capítulo 1, versículo 1/);
    expect(() => text("\\v 1 a \\zfoo b\\zfoo* c")).toThrow(/zfoo/);
  });
});
