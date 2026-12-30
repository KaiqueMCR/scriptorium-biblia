import { getChapter, listResources, openLibrary } from "@scriptorium/db";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { addBible, checkBible, looksLikeBible, NotBibleError, readBibleFiles, readTextBible } from "./index.ts";

const file = (text: string, name = "Minha_Bíblia.txt") => ({ name, bytes: strToU8(text) });
const read = (text: string) => readTextBible(text).verses.map(({ bcv, text }) => [bcv, text]);
const RUTH = "\\id RUT x\n\\ip Introdução.\n\\c 1\n\\p\n\\v 1 Nos dias em que os juízes não julgavam\n\\v 2 e o nome\\fig foto|x.jpg\\fig* dele\n\\v 4 em Moabe";

describe("readTextBible", () => {
  it("lê o endereço em cada linha ou só os números sob o capítulo", () => {
    expect(read("Romanos 8:28 E sabemos\nRm 8:29 Porque\n1 João 1:1 O que era")).toEqual([[45008028, "E sabemos"], [45008029, "Porque"], [62001001, "O que era"]]);
    expect(read("# Romanos\n\n## Capítulo 8\n\n### Nenhuma condenação\n\n**1** Portanto\n2. Porque a lei\n\n## 9\n\n1 Digo a verdade\n\nJUDAS\n\n1 Judas, servo")).toEqual([
      [45008001, "Portanto"], [45008002, "Porque a lei"], [45009001, "Digo a verdade"], [65001001, "Judas, servo"],
    ]);
  });

  it("junta linhas quebradas sem tomar números do texto por versículos", () => {
    const { verses, joined, loose } = readTextBible("Prefácio da edição.\nMarcos 6\n6 E percorreu\n7 E chamou os\n12 homens dali\n8 E ordenou\n12 E, saindo,\n13 E expulsavam");
    expect(verses.map(({ bcv, text }) => [bcv % 1000, text])).toEqual([[6, "E percorreu"], [7, "E chamou os 12 homens dali"], [8, "E ordenou"], [12, "E, saindo,"], [13, "E expulsavam"]]);
    expect([joined, loose]).toEqual([1, 1]);
  });
});

describe("checkBible", () => {
  it("diz o que encontrou, o que falta e mostra um trecho", () => {
    expect(checkBible([file(RUTH, "rute.usfm")])).toMatchObject({
      title: "rute", language: "pt", coverage: "Rute", books: 1, chapters: 1, verses: 3,
      missing: ["Rute 1:3", "Rute 1:5–22", "Rute 2", "Rute 3", "Rute 4"], missingTotal: 5, warnings: [],
      sample: { label: "Rute 1:1", text: "Nos dias em que os juízes não julgavam" },
    });
  });

  it("avisa de livros de fora, numeração diferente e linhas juntadas", () => {
    const zip = zipSync({ "a/rut.usfm": strToU8(RUTH), "tob.usfm": strToU8("\\id TOB x\n\\c 1\n\\p\n\\v 1 Tobias"), "frt.usfm": strToU8("\\id FRT x\n\\ip Olá") });
    expect(checkBible([{ name: "b.zip", bytes: zip }]).warnings).toEqual([expect.stringContaining("TOB")]);
    expect(checkBible([file("\\id JOL x\n" + [1, 2, 3, 4].map((c) => `\\c ${c}\n\\p\n\\v 1 a`).join("\n"), "j.sfm")]).warnings[0]).toContain("Joel vai até o capítulo 4");
    expect(checkBible([file("Rute 1:1 Um\ncontinua")]).warnings[0]).toContain("1 linha sem número foi juntada");
  });

  it("recusa com um motivo claro", () => {
    expect(() => checkBible([file("## Romanos 8:28\n\nUm comentário.")])).toThrow(NotBibleError);
    const twice = (text: string) => Array.from({ length: 40 }, (_, i) => `Salmos 119:${i + 1} ${text} ${i}`).join("\n");
    expect(() => checkBible([file(`${twice("Um")}\n${twice("Outro")}`)])).toThrow("duas Bíblias juntas");
    expect(() => checkBible([file("Rute 1:1 a", "a.txt"), file("Rute 1:1 b", "b.txt")])).toThrow("Escolha os arquivos de uma Bíblia só");
    expect(() => checkBible([file("\\id RUT\n\\c 1\n\\p\n\\v 1 a \\zz b", "r.usfm")])).toThrow(/Rute.*\\zz/);
    expect(() => checkBible([{ name: "b.zip", bytes: strToU8("x") }])).toThrow("incompleto");
    expect(() => checkBible([{ name: "b.zip", bytes: zipSync({ "a.txt": strToU8("x") }) }])).toThrow("USFM");
    expect(() => checkBible([file(RUTH, "a.usfm"), file("Rute 1:1 a")])).toThrow("um só tipo");
  });
});

it("separa Bíblia de comentário versículo a versículo", () => {
  const lines = (text: string) => Array.from({ length: 40 }, (_, i) => `Salmos 119:${i + 1} ${text}`).join("\n");
  expect(looksLikeBible(lines("Bem-aventurados os irrepreensíveis."))).toBe(true);
  expect(looksLikeBible(lines("Uma explicação bem mais longa. ".repeat(12)))).toBe(false);
  expect(looksLikeBible(lines("Texto.\nMais uma linha de explicação."))).toBe(false);
  expect(looksLikeBible("# A graça\n\nVeja Rm 8:28.")).toBe(false);
  // Solto no lado das Bíblias, o comentário volta para os materiais.
  expect(() => checkBible([file(lines("Uma explicação bem mais longa. ".repeat(20)))])).toThrow(NotBibleError);
  expect(checkBible([file(lines("Bem-aventurados os irrepreensíveis."))]).verses).toBe(40);
});

it("grava o que foi conferido e mantém a chave ao trocar o arquivo ou o nome", () => {
  const library = openLibrary(":memory:");
  const first = [file("Rute 1:1 Um")];
  const { hash } = checkBible(first);
  expect(() => addBible(library, [file("Rute 1:1 Outro")], { title: "A", language: "pt", hash })).toThrow("mudou");
  expect(() => addBible(library, first, { title: " ", language: "pt", hash })).toThrow("nome");
  expect(listResources(library)).toEqual([]);

  expect(addBible(library, first, { title: " Minha Bíblia ", language: "pt", hash })).toEqual({ title: "Minha Bíblia", replaced: false, notes: 0 });
  const next = [file("Rute 1:1 Corrigido")];
  expect(addBible(library, next, { title: "minha biblia", language: "pt", hash: checkBible(next).hash }).replaced).toBe(true);
  expect(addBible(library, next, { title: "Outro nome", language: "es", hash: checkBible(next).hash }).replaced).toBe(true);
  const [work, ...others] = listResources(library);
  expect(others).toEqual([]);
  expect(work).toMatchObject({ key: "biblia:minha biblia", title: "Outro nome", language: "es" });
  expect(getChapter(library, [work!.id], 8, 1)[0]!.text).toBe("Corrigido");
});

describe("um versículo repetido não impede a Bíblia de entrar", () => {
  const checked = (text: string) => {
    const { verses, notes, doubts } = readBibleFiles([file(text)]);
    return { verses: verses.map(({ bcv, end, text }) => `${bcv % 1_000_000}${end ? `-${end % 1000}` : ""} ${text}`), notes: notes.map(({ anchor, text }) => [anchor?.refStart, text]), doubts: doubts.length };
  };

  it("textos iguais viram um, e fica o mais completo", () => {
    expect(checked("Rute 1:1 Nos dias\nRute 1:2 O nome\nRute 1:1 NOS DIAS.")).toEqual({ verses: ["1001 Nos dias", "1002 O nome"], notes: [], doubts: 0 });
    expect(checked("Rute 1:1 Nos dias\nRute 1:1 Nos dias em que julgavam")).toMatchObject({ verses: ["1001 Nos dias em que julgavam"], doubts: 0 });
  });

  it("fica o que continua a contagem, em qualquer ordem, e o outro vira nota", () => {
    const right = "Rute 1:1 Nos dias\nRute 1:2 O nome\nRute 1:3 Morreu";
    const wrong = "Rute 1:1 Estas são outras";
    for (const text of [`${right}\n${wrong}`, `${wrong}\nRute 4:1 Boaz\n${right}`]) {
      const { verses, notes, doubts } = checked(text);
      expect(verses[0]).toBe("1001 Nos dias");
      expect(notes).toEqual([[8001001, "Outro texto para este versículo, no mesmo arquivo: “Estas são outras”"]]);
      expect(doubts).toBe(1);
    }
    expect(checkBible([file(`${right}\n${wrong}`)])).toMatchObject({ details: [], doubts: { total: 1, label: "Rute 1:1", kept: "Nos dias", other: "Estas são outras" } });
  });

  it("versículos unidos que se cruzam ficam cada um com o seu", () => {
    expect(checked("Rute 1:1-2 Nos dias\nRute 1:2-3 O nome").verses).toEqual(["1001 Nos dias", "1002-3 O nome"]);
  });

  it("grava a Bíblia com a nota no versículo", () => {
    const library = openLibrary(":memory:");
    const files = [file("Rute 1:1 Nos dias\nRute 1:2 O nome\nRute 1:1 Outro começo")];
    expect(addBible(library, files, { title: "A", language: "pt", hash: checkBible(files).hash }).notes).toBe(1);
    expect(getChapter(library, [listResources(library).find(({ kind }) => kind === "bible")!.id], 8, 1)[0]!.text).toBe("Nos dias");
  });
});

describe("Bíblias em texto de outras origens", () => {
  const labels = (text: string) => readTextBible(text).verses.map(({ bcv, end, text }) => `${bcv % 1_000_000}${end ? `-${end % 1000}` : ""} ${text}`);

  it("separa os versículos que vêm na mesma linha, com ou sem o número 1", () => {
    const expected = ["1001 Saiu com 2 homens.", "1002 E foi.", "1003-4 Voltou.", "1005 Fim."];
    expect(labels("OBADIAS\nCAPÍTULO 1\n1 Saiu com 2 homens. 2 E foi. 3-4 Voltou. 5 Fim.")).toEqual(expected);
    expect(labels("OBADIAS\nCAPÍTULO 1\nSaiu com 2 homens. 2 E foi. 3-4 Voltou.\n5 Fim.")).toEqual(expected);
  });

  it("não separa um número do texto quando a contagem já está completa", () => {
    expect(labels("MARCOS\nCAPÍTULO 3\n1 Chamou 2 deles.\n2 E 3 vieram.\n3 Fim.")).toHaveLength(3);
  });

  it("deixa de fora títulos e passagens paralelas, sem trocar de livro", () => {
    const { verses, titles } = readTextBible("MARCOS\nCAPÍTULO 1\n1 Princípio.\n2 Está escrito.\nA pregação de João\nMt 3.1-12; Lc 3.1-9\n3 Voz.");
    expect(verses.map(({ bcv, text }) => [bcv, text])).toEqual([[41001001, "Princípio."], [41001002, "Está escrito."], [41001003, "Voz."]]);
    expect(titles).toEqual(["A pregação de João", "Mt 3.1-12; Lc 3.1-9"]);
  });

  it("num texto quebrado em linhas, não toma um pedaço de frase por título nem por livro", () => {
    const { verses } = readTextBible("MATEUS\nCAPÍTULO 8\n1 Como disse o profeta\nIsaías:\n2 Então voltou à arca. Noé estendeu a mão. Ele\na trouxe\nPara dentro\n3 Fim.");
    expect(verses.map(({ bcv, text }) => [bcv, text])).toEqual([[40008001, "Como disse o profeta Isaías:"], [40008002, "Então voltou à arca. Noé estendeu a mão. Ele a trouxe Para dentro"], [40008003, "Fim."]]);
  });

  it("pula os livros que o app não tem e diz quais", () => {
    const { verses, skipped } = readTextBible("NEEMIAS\nCAPÍTULO 13\n1 Naquele dia.\nTOBIAS\nCAPÍTULO 1\n1 Tobit.\n2 Outro.\nESTER\nCAPÍTULO 1\n1 Assuero.");
    expect([verses.map(({ bcv }) => bcv), skipped]).toEqual([[16013001, 17001001], ["TOBIAS"]]);
    expect(checkBible([file("NEEMIAS\nCAPÍTULO 13\n1 Naquele dia.\nTOBIAS\nCAPÍTULO 1\n1 Tobit.")]).warnings[0]).toContain("TOBIAS");
  });
});

it("um capítulo por linha, sem o número 1, não depende da linha seguinte", () => {
  const { verses } = readTextBible("RUTE\nCAPÍTULO 1\nNos dias. 2 O nome. 3 Morreu. 4 Casaram.\nCAPÍTULO 2\n1 Tinha Noemi. 2 Disse Rute.");
  expect(verses.slice(0, 5).map(({ bcv }) => bcv)).toEqual([8001001, 8001002, 8001003, 8001004, 8002001]);
});
