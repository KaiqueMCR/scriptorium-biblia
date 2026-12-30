import { formatReference } from "@scriptorium/core";
import { listCommentaries, listWorkPlaces, openLibrary } from "@scriptorium/db";
import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { importCommentary, linkBlocks, openFile, parseCommentary, toMaterial } from "./index.ts";

/** Parágrafos comuns de um HTML, EPUB ou DOCX, com o trecho a que cada um ficou ligado. */
async function anchors(name: string, ...lines: string[]) {
  const html = lines.map((line) => (line.startsWith("<") ? line : `<p>${line}</p>`)).join("");
  const { document } = await openFile({ name, bytes: strToU8(`<html><body>${html}</body></html>`) });
  return linkBlocks(toMaterial(document!), name).blocks.map(({ anchor }) => (anchor ? formatReference(anchor) : "-"));
}

describe("títulos que o arquivo não marca", () => {
  it("abre o trecho numa linha que só dá o endereço, com ou sem o assunto", async () => {
    expect(await anchors("estudo.html", "Prefácio do autor.", "Romanos 8:26-27", "O Espírito ajuda.", "Romanos 8:28-30 — A segurança", "Tudo coopera.", "Mais um parágrafo.")).toEqual([
      "-", "Romanos 8:26–27", "Romanos 8:26–27", "Romanos 8:28–30", "Romanos 8:28–30", "Romanos 8:28–30",
    ]);
  });

  it("segue capítulos e versículos dentro do livro", async () => {
    expect(await anchors("notas.html", "ROMANOS", "Sobre a carta.", "CAPÍTULO 8", "O capítulo.", "Versículos 28-30", "O trecho.", "CAPÍTULO 9", "Outro.")).toEqual([
      "Romanos (introdução)", "Romanos (introdução)", "Romanos 8", "Romanos 8", "Romanos 8:28–30", "Romanos 8:28–30", "Romanos 9", "Romanos 9",
    ]);
    expect(await anchors("Romanos.html", "Romanos 8:28", "O versículo.")).toEqual(["Romanos 8:28", "Romanos 8:28"]);
  });

  it("aceita o endereço no fim do título quando ele segue a ordem", async () => {
    expect(await anchors("f.html", "A vida no Espírito (Rm 8:1-11)", "A.", "A esperança (Rm 8:12-25)", "B.", "A segurança (Rm 8:26-39)", "C.").then((list) => list.slice(2, 4))).toEqual(["Romanos 8:12–25", "Romanos 8:12–25"]);
    expect(await anchors("g.html", "Deus nos ama (Rm 5:8)", "A.", "Ele cuida de nós (Sl 23:1)", "B.")).toEqual(Array(4).fill("-"));
  });

  it("na dúvida, encerra o trecho em vez de continuar nele", async () => {
    expect(await anchors("h.html", "Romanos 8:1-4", "A.", "Romanos 8:5-8", "B.", "Isaías 53:4", "C.", "Romanos 8:9-11", "D.")).toEqual([
      "Romanos 8:1–4", "Romanos 8:1–4", "Romanos 8:5–8", "Romanos 8:5–8", "-", "-", "Romanos 8:9–11", "Romanos 8:9–11",
    ]);
  });

  it("o título marcado embaixo do endereço dá nome ao trecho, sem encerrá-lo", async () => {
    const page = [
      "<h1>Romanos 8</h1>", "Há três coisas neste capítulo:", "I. Os privilégios, vv. 1-9.", "II. A predestinação, vv. 10-11.", "III. O triunfo, v. 12 até o fim.",
      "Versículos 1 a 9", "<h2>Os privilégios do crente</h2>", "A.", "Isto serve de exemplo do poder glorioso de Deus (Jó 9:9).", "Jó 28:5: “Dela vem o pão”, porque dela viemos.", "B.",
      "Versículos 10 a 11 (continuação)", "C.", "Versículo 12", "<h2>O triunfo</h2>", "D.",
      "<h1>Romanos 9</h1>", "E.",
    ];
    expect((await anchors("mh.html", ...page)).slice(5)).toEqual([
      ...Array(6).fill("Romanos 8:1–9"), "Romanos 8:10–11", "Romanos 8:10–11", ...Array(3).fill("Romanos 8:12"), "Romanos 9", "Romanos 9",
    ]);
  });

  it("encerra também depois de um trecho transcrito", async () => {
    expect(await anchors("i.html", "Romanos 7:7-13", "Antes.", "Romanos 7:14-25", "A.", "<blockquote>Miserável homem que sou! (7:24-25)</blockquote>", "B.", "Isaías 53:4", "C.").then((list) => list.slice(5))).toEqual(["Romanos 7:24–25", "-", "-"]);
  });

  it("separa o título de uma frase que começa pelo endereço", async () => {
    expect(await anchors("j.html", "Romanos 8:1-4", "A.", "Romanos 8:3 diz que Deus enviou o Filho", "B.", "Romanos 8:5-8: quem vive na carne?", "C.")).toEqual([
      ...Array(4).fill("Romanos 8:1–4"), "Romanos 8:5–8", "Romanos 8:5–8",
    ]);
  });

  it("um título marcado encerra o trecho", async () => {
    expect(await anchors("x.html", "<h2>Parte 1</h2>", "Romanos 8:1-4", "A.", "Romanos 8:5-8", "B.", "<h2>Apêndice</h2>", "C.").then((list) => list.slice(3))).toEqual(["Romanos 8:5–8", "Romanos 8:5–8", "-", "-"]);
  });

  it("não toma por título uma epígrafe, uma citação, uma assinatura nem um índice", async () => {
    // Um livro de teologia: endereços soltos, sem sequência.
    expect(await anchors("a-graca.html", "“Todas as coisas cooperam para o bem.”", "Romanos 8:28", "A graça vem antes.", "“O Senhor é o meu pastor.”", "Salmo 23:1", "O cuidado.", "Romanos 3:23", "Todos.")).toEqual(Array(8).fill("-"));
    expect(await anchors("b.html", "Romanos 8:26-27", "A.", "“Todas as coisas cooperam.”", "— Romanos 8:28", "B.", "Romanos 8:31", "C.")).toEqual([
      "Romanos 8:26–27", "Romanos 8:26–27", "Romanos 8:26–27", "Romanos 8:26–27", "Romanos 8:26–27", "Romanos 8:31", "Romanos 8:31",
    ]);
    expect(await anchors("c.html", "Um conto.", "João", "Ele saiu.", "Daniel", "Ele voltou.")).toEqual(Array(5).fill("-"));
    expect(await anchors("d.html", "Romanos 1:1-7", "Romanos 1:8-17", "Romanos 1:18-32", "Romanos 2:1-16", "Este livro nasceu de aulas.")).toEqual(Array(5).fill("-"));
    expect(await anchors("e.html", "<h1>Romanos 8</h1>", "A.", "Romanos 5:3", "B.")).toEqual(Array(4).fill("Romanos 8"));
  });
});

describe("idioma do material", () => {
  const mention = (text: string) => parseCommentary(text, "notes.md").blocks.flatMap(({ mentions }) => mentions.map(formatReference));
  it("vem das palavras do texto, mesmo sem declaração ou com a declaração errada", () => {
    const english = "The Word was made flesh and dwelt among us, and that was the glory of the Father (Jn 1:14).";
    expect(mention(english)).toEqual(["João 1:14"]);
    expect(mention(`---\nidioma: pt\n---\n\n${english}`)).toEqual(["João 1:14"]);
    expect(parseCommentary(english, "a.md").language).toBe("en");
  });
  it("continua português quando o texto é português, ainda que cite obras em inglês", () => {
    const text = "O profeta não quis ir e fugiu do Senhor em um navio (Jn 1:3). Veja também The Book of Jonah.";
    expect(mention(text)).toEqual(["Jonas 1:3"]);
    expect(mention(`---\nlanguage: en\n---\n\n${text}`)).toEqual(["Jonas 1:3"]);
    expect(mention("Jn 1:3")).toEqual(["Jonas 1:3"]);
  });
});

describe("materiais com o mesmo nome de arquivo", () => {
  const first = "Paulo consola a igreja em Rm 8:28. O sofrimento tem propósito. Nada nos separa.";
  const second = "João apresenta o amor de Deus em Jo 3:16. Nicodemos veio de noite. É preciso nascer de novo.";
  const setup = () => {
    const library = openLibrary(":memory:");
    return { library, add: (text: string) => importCommentary(library, strToU8(text), "capitulo-1.md"), titles: () => listCommentaries(library).map(({ title }) => title).sort() };
  };

  it("guarda os dois quando o conteúdo é outro, e atualiza cada um no seu lugar", () => {
    const { library, add, titles } = setup();
    const a = add(first);
    const b = add(second);
    expect([a.replaced, a.sameName, b.replaced, b.sameName]).toEqual([false, false, false, true]);
    expect(titles()).toEqual(["capitulo-1", "capitulo-1 (2)"]);
    expect(add(`${second} Um acréscimo.`)).toMatchObject({ key: b.key, replaced: true, sameName: false });
    expect(add(`${first} Outro acréscimo.`)).toMatchObject({ key: a.key, replaced: true, title: "capitulo-1" });
    expect(add(first)).toMatchObject({ key: a.key, replaced: true });
    expect(titles()).toEqual(["capitulo-1", "capitulo-1 (2)"]);
    expect(listWorkPlaces(library, 45008028)).toMatchObject([{ speaks: "cites" }]);
    library.close();
  });
});
