import { describe, expect, it } from "vitest";
import { parseTagnt, parseTbesg } from "./index.ts";

// Linhas do STEPBible (CC BY 4.0), reduzidas às colunas usadas.
const lexiconSource = [
  "Cabeçalho ignorado",
  "G0846\tG0846 =\tG0846\tαὐτός\tautos\tG:P\the/she/it/self\tx",
  "G1161\tG1161 =\tG1161\tδέ\tde\tG:Conj\tbut/and\tx",
  "G1438\tG1438 =\tG1438\tἑαυτοῦ\theautou\tG:RefP\tmy/your/him-self\tx",
  "G1473\tG1473 =\tG1473\tἐγώ\tegō\tG:P\tI/we\tx",
  "G2424\tG2424G =\tG2424G\tἸησοῦς\tIēsous\tN:N-M-P\tJesus\tx",
  "G2453\tG2453G = the Greek of\tH3064G\tἸουδαῖος\tIoudaios\tN:N--PG\tJew\t<b>Ἰουδαῖος</b>",
  "G2532\tG2532 =\tG2532\tκαί\tkai\tG:Conj\tand\tx",
  "G3700\tG3700 = a Meaning of\tG1492H\tὀπτάνομαι\toptanomai\tG:V\tto appear\tx",
  "G5547\tG5547 =\tG5547\tΧριστός\tChristos\tN:N-M-T\tChrist\tx",
].join("\n");

const lexicon = new Map(parseTbesg(lexiconSource).map((entry) => [entry.strongId, entry]));
const NA = "NA28+NA27+Tyn+SBL+WH+Treg";

const parse = (rows: string[][], order = {}) =>
  parseTagnt(rows.map((row) => row.join("\t")).join("\r\n"), { book: 45, code: "Rom", edition: "TR", lexicon, order });
const read = (...rows: string[][]) => parse(rows);

describe("parseTbesg", () => {
  it("usa o código que separa os sentidos", () => {
    expect(lexicon.get("G2453G")).toEqual({
      strongId: "G2453G",
      lemma: "Ἰουδαῖος",
      translit: "Ioudaios",
      shortDef: "Jew",
      fullDef: "<b>Ἰουδαῖος</b>",
    });
    expect(lexicon.size).toBe(9);
  });
});

describe("parseTagnt", () => {
  it("devolve a ordem das palavras da edição pedida", () => {
    const tokens = read(
      ["Rom.1.1#03=NKO", "Χριστοῦ (Christou)", "of Christ", "G5547=N-GSM-T", "", "NA28+TR»1+Byz»1", "", ""],
      ["Rom.1.1#04=NKO", "Ἰησοῦ,¶ (Iēsou)", "Jesus", "G2424G=N-GSM-P", "", "NA28+TR+Byz", "", ""],
    );
    expect(tokens.map(({ word, position }) => [word, position])).toEqual([["Ἰησοῦ,", 1], ["Χριστοῦ", 2]]);
    expect(tokens[0]).toMatchObject({ bcv: 45001001, strongId: "G2424G", lemma: "Ἰησοῦς", translit: "Iēsou", gloss: "Jesus", morph: "N-GSM-P" });
  });

  it("move palavras para trás até logo depois da linha indicada", () => {
    const row = (n: number, word: string, editions: string) => [`Rom.8.14#0${n}=NKO`, `${word} (x)`, "", "G2532=X", "", editions, "", ""];
    const tokens = read(row(6, "οὗτοι", "TR"), row(7, "υἱοὶ", "TR"), row(8, "θεοῦ", "TR"), row(9, "εἰσιν.", "NA28+TR«3"));
    expect(tokens.map(({ word }) => word)).toEqual(["οὗτοι", "εἰσιν.", "υἱοὶ", "θεοῦ"]);
  });

  it("aceita a ordem corrigida e recusa a que não serve no versículo", () => {
    const rows = [
      ["Rom.15.8#03=NKO", "Χριστὸν (x)", "", "G5547=X", "", "TR", "", ""],
      ["Rom.15.8#04=NKO", "Ἰησοῦν (x)", "", "G2424G=X", "", "TR", "", ""],
      ["Rom.15.9#01=NKO", "καὶ (x)", "", "G2532=X", "", "TR", "", ""],
    ];
    expect(parse(rows, { 45015008: [2, 1] }).map(({ word, position }) => [word, position])).toEqual([["Ἰησοῦν", 1], ["Χριστὸν", 2], ["καὶ", 1]]);
    expect(() => parse(rows, { 45015008: [2, 1, 3] })).toThrow(/45015008/);
  });

  it("lê o código Strong composto pelo primeiro número", () => {
    expect(read(["Heb.10.34#04=NKO", "μου (mou)", "my", "G0846|G3165«G3450=P-1GS", "", "TR", "", ""]).length).toBe(0);
    expect(read(["Rom.1.9#04=NKO", "μου (mou)", "my", "G0846|G3165«G3450=P-1GS", "", "TR", "", ""])[0]?.strongId).toBe("G0846");
  });

  it("ignora palavras de outras edições", () => {
    expect(read(["Rom.8.28#10=O", "ὁ (ho)", "<the>", "G0846=T-NSM", "", "WH", "", ""])).toEqual([]);
  });

  it("usa a variante quando a edição traz outra palavra", () => {
    const [token, ...rest] = read([
      "Rom.1.24#21=N(k)O", "αὐτοῖς, (autois)", "them", "G0846=P-DPM", "", NA,
      "ἑαυτοῖς (t=he'autois) themselves - G1438=F-3DPM in: TR+Byz", "",
    ]);
    expect(rest).toEqual([]);
    expect(token).toMatchObject({ word: "ἑαυτοῖς", strongId: "G1438", gloss: "themselves", morph: "F-3DPM" });
  });

  it("escolhe entre várias variantes", () => {
    const row = ["Rom.6.1#04=N(k)(o)", "αὐτοῖς (a)", "x", "G0846=A", "", NA, "δὲ (t=de) now - G1161=B in: TR ¦ καὶ (o=kai) and - G2532=C in: Byz", ""];
    expect(read(row)[0]).toMatchObject({ word: "δὲ", strongId: "G1161" });
  });

  it("usa a grafia da edição", () => {
    const row = ["Rom.1.3#09=NKO", "Δαυὶδ (Dauid)", "David", "G2424G=N", "", `${NA}+TR+Byz`, "", "Tyn+WH: Δαυεὶδ ; +TR: Δαβὶδ ; "];
    expect(read(row)[0]).toMatchObject({ word: "Δαβὶδ", translit: "" });
  });

  it("segue a numeração tradicional entre colchetes", () => {
    const row = (reference: string) => ["", "καὶ (kai)", "and", "G2532=CONJ", "", "TR", "", ""].with(0, reference);
    expect(read(row("Rom.7.10[7.9]#01=NKO"))[0]!.bcv).toBe(45007009);
    expect(read(row("Rom.16.25{14.24}#01=NKO"))[0]!.bcv).toBe(45016025);
    expect(read(row("Rom.3.25(3.26)#01=NKO"))[0]!.bcv).toBe(45003025);
  });

  it("divide contrações em partes da mesma palavra", () => {
    expect(read(["Rom.3.7#18=NKO", "κἀγὼ (kagō)", "also I", "G1473=P-1NS + G2532=CONJ", "", "TR", "", ""])).toMatchObject([
      { position: 1, part: 0, word: "κἀγὼ", strongId: "G1473" },
      { position: 1, part: 1, word: "", strongId: "G2532" },
    ]);
  });

  it("concilia códigos com e sem letra, e para se não houver verbete", () => {
    const row = (strong: string) => ["Rom.1.16#1=NKO", "x (x)", "x", `${strong}=A`, "", "TR", "", ""];
    expect(read(row("G2453"))[0]!.strongId).toBe("G2453G");
    expect(read(row("G3700G"))[0]!.strongId).toBe("G3700");
    expect(() => read(row("G9999"))).toThrow(/sem verbete: G9999/);
  });
});
