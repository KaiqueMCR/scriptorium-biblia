import { describe, expect, it } from "vitest";
import { findReferences, formatReference, type ParseOptions, parseHeading, parseReference, parseRoman } from "./index.ts";

const romans8 = { context: { book: 45, chapter: 8 } };
/** "trecho do texto => referência", uma por achado. */
const read = (text: string, options?: ParseOptions) =>
  findReferences(text, options).map((found) => `${text.slice(found.start, found.end)} => ${formatReference(found)}`);

describe("findReferences", () => {
  it.each([
    // Formas básicas e separadores
    ["Romanos 8:28–30, Rm. 8.28 e I Coríntios 12.12", ["Romanos 8:28–30 => Romanos 8:28–30", "Rm. 8.28 => Romanos 8:28", "I Coríntios 12.12 => 1 Coríntios 12:12"]],
    ["Leia Romanos 8:28.", ["Romanos 8:28 => Romanos 8:28"]],
    ["rm 3.4, 1Co 13.4, Mt12:40 e II Tm 3.16", ["rm 3.4 => Romanos 3:4", "1Co 13.4 => 1 Coríntios 13:4", "Mt12:40 => Mateus 12:40", "II Tm 3.16 => 2 Timóteo 3:16"]],
    ["Gênesis1:1 e II Timóteo 2,1", ["Gênesis1:1 => Gênesis 1:1", "II Timóteo 2,1 => 2 Timóteo 2:1"]],
    ["GÁLATAS 2:20; galatas 2:20", ["GÁLATAS 2:20 => Gálatas 2:20", "galatas 2:20 => Gálatas 2:20"]],
    ["Veja 1ª Coríntios 13 e Primeira Carta aos Coríntios 13:4", ["1ª Coríntios 13 => 1 Coríntios 13", "Primeira Carta aos Coríntios 13:4 => 1 Coríntios 13:4"]],
    ["Romans 8:28 and 1 John 4:8", ["Romans 8:28 => Romanos 8:28", "1 John 4:8 => 1 João 4:8"]],
    ["(Rm.\n5:1-3)", ["Rm.\n5:1-3 => Romanos 5:1–3"]],
    ["(cons. Mt.\n\n5:13) e I Co.\n\n1:6, 8", ["Mt.\n\n5:13 => Mateus 5:13", "I Co.\n\n1:6 => 1 Coríntios 1:6", "8 => 1 Coríntios 1:8"]],
    ["(Lucas. 22:20); ver Atos. 10:41", ["Lucas. 22:20 => Lucas 22:20", "Atos. 10:41 => Atos 10:41"]],
    ["Pentecostes (At 2), (Is 36 - 37; 38:1) e o salmo 23", ["At 2 => Atos 2", "Is 36 - 37 => Isaías 36–37", "38:1 => Isaías 38:1", "salmo 23 => Salmos 23"]],
    ["(ver Rm 2. 12 - 16)", ["Rm 2. 12 - 16 => Romanos 2:12–16"]],
    // Intervalos
    ["Rm 1:18–3:20", ["Rm 1:18–3:20 => Romanos 1:18–3:20"]],
    ["Rm 1.18-3.20 e Rm 8,28-9,5", ["Rm 1.18-3.20 => Romanos 1:18–3:20", "Rm 8,28-9,5 => Romanos 8:28–9:5"]],
    ["Gn 1-3 e Gn 1–2:3", ["Gn 1-3 => Gênesis 1–3", "Gn 1–2:3 => Gênesis 1:0–2:3"]],
    ["Sl 119:105-7", ["Sl 119:105-7 => Salmos 119:105–107"]],
    ["De Rm 8:28 a 30 vemos", ["Rm 8:28 a 30 => Romanos 8:28–30"]],
    ["Jo 12:10ss, Jo 12:10s e Rm 8:28a", ["Jo 12:10ss => João 12:10–12", "Jo 12:10s => João 12:10–11", "Rm 8:28a => Romanos 8:28"]],
    // Listas
    ["Rm 8:28, 30-32; 9:1 e 5", ["Rm 8:28 => Romanos 8:28", "30-32 => Romanos 8:30–32", "9:1 => Romanos 9:1", "5 => Romanos 9:5"]],
    ["Rm 8,28.30", ["Rm 8,28 => Romanos 8:28", "30 => Romanos 8:30"]],
    ["Ap 21,22 e Rm 14,1–23", ["Ap 21 => Apocalipse 21", "22 => Apocalipse 22", "Rm 14,1–23 => Romanos 14:1–23"]],
    ["Rm 8, 9 e 12", ["Rm 8 => Romanos 8", "9 => Romanos 9", "12 => Romanos 12"]],
    ["(Jo 3:16,17) — 1. O nome", ["Jo 3:16 => João 3:16", "17 => João 3:17"]],
    ["Rm 8:1, 2 Co 4:6 e 3 Jo 4", ["Rm 8:1 => Romanos 8:1", "2 Co 4:6 => 2 Coríntios 4:6", "3 Jo 4 => 3 João 4"]],
    ["Jo 3:5 9 e 1 Sm 1:1 2 Co 4:6", ["Jo 3:5 => João 3:5", "1 Sm 1:1 => 1 Samuel 1:1", "2 Co 4:6 => 2 Coríntios 4:6"]],
    // Por extenso
    ["Romanos, capítulo 8, versículo 28", ["Romanos, capítulo 8, versículo 28 => Romanos 8:28"]],
    ["Rm cap. VIII", ["Rm cap. VIII => Romanos 8"]],
    ["no capítulo 5 de Mateus", ["capítulo 5 de Mateus => Mateus 5"]],
    ["o versículo 3 do Salmo 23", ["versículo 3 do Salmo 23 => Salmos 23:3"]],
    ["os vv. 3 a 5 do capítulo 2 de Efésios", ["vv. 3 a 5 do capítulo 2 de Efésios => Efésios 2:3–5"]],
    // Livros de um capítulo
    ["Jd 3, Judas 1:3, Fm 10-12 e 2 Jo 5", ["Jd 3 => Judas 3", "Judas 1:3 => Judas 3", "Fm 10-12 => Filemom 10–12", "2 Jo 5 => 2 João 5"]],
  ])("%s", (text, expected) => expect(read(text)).toEqual(expected));

  it("separa Jó de João e Jonas de João em inglês", () => {
    expect(read("Jó 3:1, Jo 3:1, JÓ 3:1, JO 3:1, Job 3:1")).toEqual([
      "Jó 3:1 => Jó 3:1", "Jo 3:1 => João 3:1", "JÓ 3:1 => Jó 3:1", "JO 3:1 => João 3:1", "Job 3:1 => Jó 3:1",
    ]);
    expect(read("Jn 3:16")).toEqual(["Jn 3:16 => João 3:16"]);
    expect(read("Jn 3:5 e Jn 20:1")).toEqual(["Jn 3:5 => Jonas 3:5", "Jn 20:1 => João 20:1"]);
    expect(read("Jn 3:5", { language: "en" })).toEqual(["Jn 3:5 => João 3:5"]);
  });

  it.each([
    "Os 12 discípulos e os 3.5 milhões. Na 3ª hora, na 2.1.",
    "Os 2.150 homens",
    "o que disse João.\n\n3:2 O Rei; chamado Êxodo. 13:19 e",
    "do salmo. 89:19-37. A aliança; (os 12)",
    "O sofrimento de Jó.\n3:1 Amaldiçoou o dia",
    "0 a 10. 2026, 22.5, 3.14. III. A oração",
    "Romanos 99:1, Rm 8:200, Sl 151, Rm 0:1",
    "os romanos 12 vezes; Eclo 3:1; Sb 3:1; 3 Pedro 1:1",
    "às 10:30, v. 31, cap. 5",
    "Coríntios 13:4",
    "programa 3:16, Atomos 3:1",
  ])("não marca: %s", (text) => expect(read(text)).toEqual([]));

  it("não toma por versículo um número que conta outra coisa", () => {
    expect(read("Em Rm 8:28, 40 anos depois")).toEqual(["Rm 8:28 => Romanos 8:28"]);
    expect(read("Rm 8:28 — 30 razões; 9")).toEqual(["Rm 8:28 => Romanos 8:28"]);
    expect(read("Jr 40:7―41:18")).toEqual(["Jr 40:7―41:18 => Jeremias 40:7–41:18"]);
    expect(read("Rm 8 e 10% deles")).toEqual(["Rm 8 => Romanos 8"]);
  });

  it("completa referências relativas com o trecho comentado", () => {
    expect(read("No v. 31, nos vv. 3-5, 7 e no versículo 9", romans8)).toEqual([
      "v. 31 => Romanos 8:31", "vv. 3-5 => Romanos 8:3–5", "7 => Romanos 8:7", "versículo 9 => Romanos 8:9",
    ]);
    expect(read("cap. 5, capítulo 5, v. 3 e (5:3; 6:1); cf. 7:4", romans8)).toEqual([
      "cap. 5 => Romanos 5", "capítulo 5, v. 3 => Romanos 5:3", "5:3 => Romanos 5:3", "6:1 => Romanos 6:1", "7:4 => Romanos 7:4",
    ]);
    expect(read("capítulo 5 da carta; capítulo 5 das Institutas; às 10:30", romans8)).toEqual(["capítulo 5 => Romanos 5"]);
    expect(findReferences("v. 3 e Jo 3:16", romans8).map(({ relative }) => relative)).toEqual([true, false]);
    // Sem capítulo conhecido, "v. 3" não tem endereço.
    expect(read("v. 3 e cap. 5", { context: { book: 45 } })).toEqual(["cap. 5 => Romanos 5"]);
  });

  it("fica rápido num texto longo sem referências válidas", () => {
    const text = "Os 12 v. cap. 1 João disse: Rm, 3 ".repeat(20_000);
    const start = Date.now();
    findReferences(text);
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

describe("parseReference", () => {
  it.each([
    ["rm 8 28", "Romanos 8:28"], ["os 6", "Oseias 6"], ["Romanos", "Romanos"], ["1 co 13", "1 Coríntios 13"],
    [" jó 1 ", "Jó 1"], ["jo 1", "João 1"], ["i pedro 1:3-5", "1 Pedro 1:3–5"], ["Joa\u0303o 3:16", "João 3:16"], ["jd 3", "Judas 3"],
  ])("%s", (input, expected) => expect(formatReference(parseReference(input)!)).toBe(expected));

  it.each(["", "graça", "Romanos 99:1", "Rm 8:28 e mais", "Rm 8:28, 30", "8:28"])("recusa %j", (input) =>
    expect(parseReference(input)).toBeNull(),
  );
});

describe("parseHeading", () => {
  const heading = (title: string, options: ParseOptions = romans8) => {
    const passage = parseHeading(title, options);
    return passage && formatReference(passage);
  };
  it.each([
    ["Cap.1", "Romanos 1"], ["CAP.II", "Romanos 2"], ["3º capítulo", "Romanos 3"], ["capítulo quarto", "Romanos 4"],
    ["CAPÍTULO 5.º", "Romanos 5"], ["C A P Í T U L O V I", "Romanos 6"], ["capítulo 7 — 9:2", "Romanos 7"],
    ["Capítulo segundo", "Romanos 2"], ["Cap. II — Promessa", "Romanos 2"], ["Versículo 28", "Romanos 8:28"],
    ["1:1-7 — Saudação", "Romanos 1:1–7"], ["Introdução", "Romanos (introdução)"],
    ["Romanos — Capítulo I", "Romanos 1"], ["ROMANOS", "Romanos (introdução)"], ["## Rm 3.1–8 — O juízo", "Romanos 3:1–8"],
    ["Romanos 1:1–2:3", "Romanos 1:1–2:3"], ["Efésios: capítulo 2", "Efésios 2"], ["Salmo 23", "Salmos 23"],
    ["Introdução à Primeira Carta aos Coríntios", "1 Coríntios (introdução)"], ["Introdução à Carta aos Romanos", "Romanos (introdução)"],
    ["Evangelho segundo João", "João (introdução)"], ["Comentário de Romanos", "Romanos (introdução)"],
    ["Vida no Espírito (Rm 8:1-17)", "Romanos 8:1–17"], ["Vida no Espírito — v. 28", "Romanos 8:28"],
  ])("%s", (title, expected) => expect(heading(title)).toBe(expected));

  it("não inventa trecho", () => {
    for (const title of ["A graça de Deus", "O amor em João 3:16 e nós", "Sumário", "2. A justificação"]) expect(heading(title)).toBeNull();
    expect(heading("Introdução", {})).toBeNull();
    expect(heading("Capítulo 2", {})).toBeNull();
  });
});

it("lê numerais romanos", () => {
  expect(["I", "II", "IV", "IX", "XXII", "CXLIX", "IIX", ""].map(parseRoman)).toEqual([1, 2, 4, 9, 22, 149, 0, 0]);
});

it("tolera pontos soltos entre capítulo e versículo e partes de versículo em títulos", () => {
  const read = (text: string) => findReferences(text).map(formatReference);
  expect(read("(Mt 10:. 24-38; Rom. 5:... 2; 1 Tm 5.: 20)")).toEqual(["Mateus 10:24–38", "Romanos 5:2", "1 Timóteo 5:20"]);
  expect(findReferences("E nós sabemos (8: 28a)", { context: { book: 45, chapter: 8 } }).map(formatReference)).toEqual(["Romanos 8:28"]);
  const heading = (text: string) => formatReference(parseHeading(text)!);
  expect(heading("58. Os Homens do Mestre (Mateus 10: 3-A)")).toBe("Mateus 10:3");
  expect(heading("2. A revelação a Zacarias (Lucas 1: 5-14, 18-25)")).toBe("Lucas 1:5–25");
  expect(heading("26. Os atos (Uma visão geral de Mateus 5: 21-48)")).toBe("Mateus 5:21–48");
});

it("não aceita versículo que o capítulo não tem", () => {
  const read = (text: string, context?: { book: number; chapter: number }) => findReferences(text, context ? { context } : {}).map(formatReference);
  expect(read("Rm 8:39; Rm 8:40; Sl 119:176; Jd 25; 3 Jo 15; Ap 12:18")).toEqual(["Romanos 8:39", "Salmos 119:176", "Judas 25", "3 João 15", "Apocalipse 12:18"]);
  expect(read("Rm 8:38ss")).toEqual(["Romanos 8:38–39"]);
  expect(read("(v. 41)", { book: 45, chapter: 13 })).toEqual([]);
});

it("aceita pontos soltos entre os itens, numeral romano e a dupla numeração dos Salmos", () => {
  const read = (text: string) => findReferences(text).map(formatReference);
  expect(read("(Mt 6:20. ; 19:21 ; Lc 12:33)")).toEqual(["Mateus 6:20", "Mateus 19:21", "Lucas 12:33"]);
  expect(read("Is 35: 5-6.; 42: 7; cf. Mt 10:22;. 24:13")).toEqual(["Isaías 35:5–6", "Isaías 42:7", "Mateus 10:22", "Mateus 24:13"]);
  expect(read("(Jer . 22:30); Gal . 1: 15-16")).toEqual(["Jeremias 22:30", "Gálatas 1:15–16"]);
  expect(read("(cf. 23:3; Esdras. 9: 2)")).toEqual(["Esdras 9:2"]);
  expect(read("Rm VIII, 28; Mt V.3-5")).toEqual(["Romanos 8:28", "Mateus 5:3–5"]);
  expect(read("Salmo 23(22):1 e Sl 23 (22)")).toEqual(["Salmos 23:1", "Salmos 23"]);
  expect(read("Orava Daniel 3 vezes ao dia; João 5 anos depois; Daniel 3 mostra")).toEqual(["Daniel 3"]);
  expect(read("Fim de Rm 8:28. 9 homens. João X. 5 pães")).toEqual(["Romanos 8:28"]);
});
