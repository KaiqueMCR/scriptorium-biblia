import { getChapter, listResources, openLibrary } from "@scriptorium/db";
import { formatReference } from "@scriptorium/core";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { formalTitle } from "./html-bible.ts";
import { addBible, checkBible, linkBlocks, looksLikeBible, openFile, parseUsfm, readMarkedBible, readTextBible, toMaterial, importCommentary } from "./index.ts";

const html = (body: string, head = "") => openFile({ name: "livro.html", bytes: strToU8(`<html lang="pt"><head>${head}</head><body>${body}</body></html>`) });
const material = async (body: string) => toMaterial((await html(body)).document!).blocks.map(({ kind, text }) => `${kind} | ${text}`);
const verses = async (body: string) => {
  const { verses, titles, dropped } = readMarkedBible((await html(body)).document!, "pt");
  return { verses: verses.map(({ bcv, end, text }) => `${formatReference({ refStart: bcv, refEnd: end ?? bcv })} | ${text}`), titles, dropped };
};

function epub(pages: Record<string, string>, extra: Record<string, string> = {}) {
  const names = Object.keys(pages);
  const files = {
    "META-INF/container.xml": '<container><rootfiles><rootfile full-path="OPS/livro.opf"/></rootfiles></container>',
    "OPS/livro.opf": `<package xmlns:dc="x"><metadata><dc:title>Romanos hoje</dc:title><dc:creator>Ana</dc:creator><dc:language>pt-BR</dc:language></metadata><manifest>${names.map((name, i) => `<item id="i${i}" href="${encodeURI(name)}"/>`).join("")}</manifest><spine>${names.map((_, i) => `<itemref idref="i${i}"/>`).join("")}</spine></package>`,
    ...Object.fromEntries(names.map((name) => [`OPS/${name}`, pages[name]!])),
    ...extra,
  };
  return { name: "livro.epub", bytes: zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))) };
}

function docx(body: string) {
  const paragraph = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>';
  return {
    name: "Notas.docx",
    bytes: zipSync({
      "[Content_Types].xml": strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      "_rels/.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      "word/styles.xml": strToU8('<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Ttulo1"><w:name w:val="heading 1"/></w:style></w:styles>'),
      "word/_rels/document.xml.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
      "word/document.xml": strToU8(`${paragraph}${body}</w:body></w:document>`),
    }),
  };
}
const p = (text: string, style = "") => `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}${text}</w:p>`;
const run = (text: string, up = false) => `<w:r>${up ? '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>' : ""}<w:t xml:space="preserve">${text}</w:t></w:r>`;

describe("capítulos que o arquivo confunde", () => {
  const chapter = (count: number, text: string) => Array.from({ length: count }, (_, i) => `<p><sup>${i + 1}</sup>${text} ${i + 1}.</p>`).join("");

  it("uma passagem parecida embaixo do salmo não troca o salmo", async () => {
    const psalm = (number: number, other: string) => `<h2>Salmo ${number}</h2><h3>Um assunto</h3>${other}<p>Salmo de Davi</p>${chapter(3, `S${number}`)}`;
    const { verses: found } = await verses(`<h1>Salmos</h1>${psalm(13, "")}${psalm(14, "<h4>Sl 53</h4>")}${psalm(15, "")}${psalm(53, "<h4>Sl 14</h4>")}`);
    expect(found.filter((text) => /[:.]1 \|/.test(text))).toEqual(["Salmos 13:1 | S13 1.", "Salmos 14:1 | S14 1.", "Salmos 15:1 | S15 1.", "Salmos 53:1 | S53 1."]);
  });

  it("um número que sobrou do índice não vira o capítulo", async () => {
    const { verses: found } = await verses(`<h1>Números</h1><p>36</p><p>Números 1</p>${chapter(3, "Um")}<p>Números 2</p>${chapter(3, "Dois")}<p>Números 36</p>${chapter(3, "Fim")}`);
    expect(found.filter((_, i) => i % 3 === 0)).toEqual(["Números 1:1 | Um 1.", "Números 2:1 | Dois 1.", "Números 36:1 | Fim 1."]);
  });

  it("um capítulo que falta no arquivo não prende o seguinte", async () => {
    const { verses: found } = await verses(`<h1>Rute</h1><h2>1</h2>${chapter(2, "Um")}<h2>2</h2><h2>3</h2>${chapter(2, "Três")}`);
    expect(found).toEqual(["Rute 1:1 | Um 1.", "Rute 1:2 | Um 2.", "Rute 3:1 | Três 1.", "Rute 3:2 | Três 2."]);
  });

  it("subtítulos ficam fora do versículo também quando quase todos abrem o capítulo", async () => {
    const book = (name: string, chapters: number) => Array.from({ length: chapters }, (_, i) => `<p class="cap">${name} ${i + 1}</p><p class="sub">${name}, assunto de Davi ${i + 1}</p>${chapter(3, "Texto")}`).join("");
    const { verses: found, titles } = await verses(`<h1>Rute</h1>${book("Rute", 4)}<h1>Salmos</h1>${book("Salmos", 4)}`);
    expect(found.every((text) => /\| Texto \d\.$/.test(text))).toBe(true);
    expect([found.length, titles.length]).toEqual([24, 8]);
  });
});

describe("materiais", () => {
  it("separa blocos, listas, citações e tabelas, sem menus nem scripts", async () => {
    expect(await material('<nav>Menu</nav><h2>Romanos&nbsp;8</h2><script>x</script><div>Solto<p>Um <em>dois</em><br>três</p></div><blockquote><p>Citado</p></blockquote><ol start="3"><li>A</li><li><p>B</p></li></ol><table><tr><td>x</td><td>y</td></tr></table>')).toEqual([
      "heading | Romanos 8", "paragraph | Solto", "paragraph | Um dois três", "quote | Citado", "list-item | 3. A", "list-item | 4. B", "paragraph | x | y",
    ]);
    expect(await material('<p class="subtitulo-2">Romanos 8:28</p><p class="texto">Fim.</p>')).toEqual(["heading | Romanos 8:28", "paragraph | Fim."]);
  });

  it("põe a nota depois de quem a chama e não cola números às referências", async () => {
    expect(await material('<p>Graça<sup><a href="#n1" id="c1">1</a></sup> em Rm 8:28<sup>3</sup>.</p><p>Outro.</p><p id="n1"><sup><a href="#c1">1</a></sup> Ver Jo 3:16.</p>')).toEqual([
      "paragraph | Graça[1] em Rm 8:28³.", "paragraph | [1] Ver Jo 3:16.", "paragraph | Outro.",
    ]);
    expect(await material("<p><sup>28</sup>E sabemos.<sup>29</sup>Porque</p>")).toEqual(["paragraph | 28 E sabemos. 29 Porque"]);
  });

  it("lê um EPUB na ordem do livro e liga os trechos", async () => {
    const file = await openFile(epub({ "cap 1.xhtml": "<html><body><h1>Romanos 8:28</h1><p>Todas as coisas.<a epub:type='noteref' href='notas.xhtml#n'>1</a></p></body></html>", "notas.xhtml": "<html><body><aside id='n'><p>1. Ver Gn 50:20.</p></aside></body></html>" }));
    const library = openLibrary(":memory:");
    expect(importCommentary(library, file.bytes, file.name, undefined, file.document)).toMatchObject({ title: "Romanos hoje", passages: 1, citations: 1, unlinked: 0 });
  });

  it("junta ao capítulo o nome do livro que vem na linha de cima, sem as linhas de navegação", async () => {
    const page = (above: string, title: string, body: string) => `<html><body><main><p class="eyebrow">${above}</p><h1>${title}</h1>${body}</main><div class="paging"><a href="sumario.xhtml">Sumário</a> <a href="r8.xhtml">Romanos 8</a></div></body></html>`;
    const file = await openFile(epub({
      "r0.xhtml": page("Volume VI", "Romanos", '<h2>Capítulos</h2><div><a href="r8.xhtml">8</a></div><h2>Introdução</h2><p>A carta.</p>'),
      "r8.xhtml": page("Romanos", "Capítulo 8", "<p>Consolo.</p><h2>Versículos 1–9</h2><p>Nenhuma condenação.</p>"),
      "s23.xhtml": page("Salmos", "Salmo 23", "<p>O pastor.</p>"),
    }));
    const { blocks } = linkBlocks(toMaterial(file.document!), file.name);
    expect(blocks.map(({ text, anchor }) => `${text} | ${anchor ? formatReference(anchor) : ""}`)).toEqual([
      "Volume VI | ", "Romanos | Romanos (introdução)", "Introdução | Romanos (introdução)", "A carta. | Romanos (introdução)",
      "Romanos — Capítulo 8 | Romanos 8", "Consolo. | Romanos 8", "Versículos 1–9 | Romanos 8:1–9", "Nenhuma condenação. | Romanos 8:1–9",
      "Salmo 23 | Salmos 23", "O pastor. | Salmos 23",
    ]);
    expect(await material('<h2>Romanos 8</h2><p><a href="outro.html">Um link sozinho</a></p><p><a href="gn.html#v1">Gn 1:1</a> <a href="jo.html#v1">Jo 1:1</a></p><p><a href="gn.html">Gn 1:1</a> <a href="jo.html">Jo 1:1</a></p>')).toEqual([
      "heading | Romanos 8", "paragraph | Um link sozinho", "paragraph | Gn 1:1 Jo 1:1", "paragraph | Gn 1:1 Jo 1:1",
    ]);
  });

  it("deixa de fora o índice de capítulos em lista, com os links soltos da mesma página", async () => {
    const list = (...items: string[]) => `<ol>${items.map((item) => `<li>${item}</li>`).join("")}</ol>`;
    const link = (page: string, text: string) => `<a href="${page}.html">${text}</a>`;
    const chapters = [link("a", "Capítulo 1"), link("b", "Capítulo 2"), link("c", "Capítulo 3")];
    expect(await material(`<h1>Mateus</h1><p>${link("i", "Introdução")}</p><h2>Capítulos</h2>${list(...chapters)}<p>Uma observação.</p>`)).toEqual(["heading | Mateus", "paragraph | Uma observação."]);
    expect(await material(`<h1>Mateus</h1>${list(link("p", "Prefácio"), link("i", "Introdução"), `${link("a", "Parte 1")}${list(...chapters)}`)}<p>Texto.</p>`)).toEqual(["heading | Mateus", "paragraph | Texto."]);
    // Uma lista com texto é do autor.
    expect(await material(`<h1>Mateus</h1>${list(...chapters, "Leia com calma.")}`)).toHaveLength(5);
  });

  it("recusa EPUB protegido, mas não por causa das fontes", async () => {
    const lock = (path: string) => ({ "META-INF/encryption.xml": `<encryption><enc:EncryptedData xmlns:enc="x"><enc:CipherData><enc:CipherReference URI="${path}"/></enc:CipherData></enc:EncryptedData></encryption>` });
    const pages = { "a.xhtml": "<p>Texto</p>" };
    await expect(openFile(epub(pages, lock("OPS/a.xhtml")))).rejects.toThrow("DRM");
    expect((await openFile(epub(pages, lock("OPS/fonte.ttf")))).document!.blocks).toHaveLength(1);
    await expect(openFile({ name: "a.epub", bytes: strToU8("x") })).rejects.toThrow("incompleto");
    await expect(openFile({ name: "a.epub", bytes: zipSync({ "a.txt": strToU8("x") }) })).rejects.toThrow("EPUB válido");
    await expect(openFile(epub({ "a.xhtml": "<p><img src='1.jpg'/></p>" }))).rejects.toThrow("imagens");
  });

  it("lê um documento do Word com os títulos em português", async () => {
    const { document } = await openFile(docx(p(run("Romanos 8:28"), "Ttulo1") + p(run("Veja Jo 3:16") + run("2", true) + run("."))));
    expect(toMaterial(document!).blocks.map(({ kind, text }) => [kind, text])).toEqual([["heading", "Romanos 8:28"], ["paragraph", "Veja Jo 3:16²."]]);
    await expect(openFile({ name: "a.docx", bytes: zipSync({ "x.xml": strToU8("x") }) })).rejects.toThrow("Word");
  });
});

describe("Bíblias com números marcados", () => {
  const v = (n: number | string, text: string) => `<sup class="v">${n}</sup>${text}`;

  it("usa a contagem para achar capítulo e versículo, sem notas nem títulos", async () => {
    const body = `<h1>Rute</h1><p><a href="#c1">1</a> • <a href="#c2">2</a></p>
      <h3>A fome</h3><p><b class="cap" id="c1">1</b>Nos dias dos juízes<sup><a href="#n1" id="r1">1</a></sup>, ${v(2, "Elimeleque")} ${v("3-4", "morreu;")}</p><p>ficaram 2 filhos.</p>
      <h3>A volta</h3><p>${v(5, "Então")}</p>
      <p><b class="cap" id="c2">2</b>Tinha Noemi ${v(2, "um parente.")}</p>
      <p id="n1"><sup><a href="#r1">1</a></sup> Nota.</p>`;
    expect(await verses(body)).toEqual({
      verses: ["Rute 1:1 | Nos dias dos juízes,", "Rute 1:2 | Elimeleque", "Rute 1:3–4 | morreu; ficaram 2 filhos.", "Rute 1:5 | Então", "Rute 2:1 | Tinha Noemi", "Rute 2:2 | um parente."],
      titles: ["A volta"],
      dropped: [],
    });
  });

  it("guarda o título do salmo e deixa fora a divisão dos livros", async () => {
    expect((await verses(`<h1>Salmos</h1><h2>Salmo 41</h2><p>De Davi.</p><p>${v(1, "Feliz.")} ${v(2, "Amém.")}</p><p>LIVRO II (Salmos 42–72)</p><h2>42</h2><p>${v(1, "Como")} ${v(2, "tem")}</p>`)).verses).toEqual([
      "Salmos 41, título | De Davi.", "Salmos 41:1 | Feliz.", "Salmos 41:2 | Amém.", "Salmos 42:1 | Como", "Salmos 42:2 | tem",
    ]);
  });

  it("não toma por versículos uma contagem que recomeça depois do livro", async () => {
    const plan = Array.from({ length: 6 }, (_, i) => `<p>${v(i + 1, "Gn 1")}</p>`).join("");
    expect((await verses(`<h1>Judas</h1><p>${v(1, "Judas")} ${v(2, "Paz")} <sup class="v">1</sup><sup class="v">0</sup></p><p>${v(3, "Amados")}</p><h2>Plano</h2>${plan}`)).verses).toEqual(["Judas 1 | Judas", "Judas 2 | Paz", "Judas 3 | Amados"]);
  });

  it("continua o versículo na página seguinte e não junta o que não é dele", async () => {
    const { document } = await openFile(epub({
      "a.xhtml": `<h1>Rute</h1><p class="t">${v(1, "x")}</p><h2>Rute 1</h2><p class="t">${v(1, "Um.")} ${v(2, "Dois.")}</p>`,
      "b.xhtml": `<p class="t">Segue o dois.</p><p class="t">${v(3, "Três.")}</p>`,
      "c.xhtml": `<p class="topo">RUTE EM CASA</p><p class="t">${v(4, "Quatro.")}</p>`,
    }));
    const { verses: found, dropped } = readMarkedBible(document!, "pt");
    expect(found.map(({ text }) => text)).toEqual(["Um.", "Dois. Segue o dois.", "Três.", "Quatro."]);
    expect(dropped).toEqual(["RUTE EM CASA"]);
  });

  it("lê também versículos sem marca, um por linha, e reconhece uma Bíblia", async () => {
    const lines = Array.from({ length: 30 }, (_, i) => `${i + 1} Texto do versículo.`);
    const file = await html(`<h2>Romanos 1</h2><p>${lines.join("<br>")}</p>`, "<title>Minha</title>");
    expect(checkBible([file])).toMatchObject({ title: "Minha", coverage: "Romanos", verses: 30 });
    expect(looksLikeBible(file.document!)).toBe(true);
    const study = await html(`<h2>Romanos 1</h2><p>${lines.map((line, i) => v(i + 1, line)).join(" ")}</p>${"<p>Uma longa explicação do capítulo inteiro, com muitas palavras.</p>".repeat(60)}`);
    expect(looksLikeBible(study.document!)).toBe(false);
  });
});

it("versículos unidos respondem por todos, em qualquer formato", () => {
  expect(parseUsfm("\\c 1\n\\p\n\\v 1a Um\n\\v 1b e meio\n\\v 2-3 Dois")).toEqual([{ chapter: 1, verse: 1, text: "Um e meio" }, { chapter: 1, verse: 2, text: "Dois", end: 3 }]);
  expect(readTextBible("Rute 1\n1-2 Um\n3 Três\nRute 2:1-3 Outro").verses).toEqual([{ bcv: 8001001, text: "Um", end: 8001002 }, { bcv: 8001003, text: "Três" }, { bcv: 8002001, text: "Outro", end: 8002003 }]);

  const library = openLibrary(":memory:");
  const files = [{ name: "r.txt", bytes: strToU8("Rute 1\n1 Um\n2-3 Dois\n4 Quatro") }];
  const check = checkBible(files);
  expect(check).toMatchObject({ verses: 4, missing: ["Rute 1:5–22", "Rute 2", "Rute 3", "Rute 4"] });
  addBible(library, files, { title: "R", language: "pt", hash: check.hash });
  expect(getChapter(library, [listResources(library)[0]!.id], 8, 1).map(({ bcv, text }) => [bcv % 1000, text])).toEqual([[1, "Um"], [2, "Dois"], [3, "Dois"], [4, "Quatro"]]);
});

it("um livro de outro cânon não entra no livro anterior", async () => {
  const chapter = (n: number, word: string) => `<h2>${n}</h2><p><sup>1</sup>${word} um. <sup>2</sup>${word} dois. <sup>3</sup>${word} três.</p>`;
  const { document } = await html(`<h1>Neemias</h1>${chapter(13, "Neemias")}<h1>Tobias</h1>${chapter(1, "Tobias")}${chapter(14, "Tobias")}<h1>Ester</h1>${chapter(1, "Ester")}`);
  const { verses, skipped } = readMarkedBible(document!, "pt");
  expect([verses.map(({ bcv }) => bcv), skipped]).toEqual([[16013001, 16013002, 16013003, 17001001, 17001002, 17001003], ["Tobias"]]);
});

it("mantém o número que o autor deu a cada item da lista", async () => {
  expect(await material("<ol><li>1. a</li><li><p><span>2.&nbsp;</span><span>b</span></p></li><li>10 homens</li></ol>")).toEqual(["list-item | 1. a", "list-item | 2. b", "list-item | 3. 10 homens"]);
  expect(await material('<ol start="3"><li>a</li><li value="28">b</li><li>c</li></ol>')).toEqual(["list-item | 3. a", "list-item | 28. b", "list-item | 29. c"]);
});

describe("notas reunidas no fim do livro", () => {
  const sup = (n: number, text: string) => `<sup class="v">${n}</sup> ${text} `;
  const read = async (calls: [string, string, string], end: string) =>
    verses(`<h1>Rute</h1><h2>1</h2><p>${sup(1, `Houve${calls[0]} fome [e] peste.`)}${sup(2, `Noemi,${calls[1]}a sogra.`)}${sup(3, "Fim.")}</p><h2>2</h2><p>${sup(1, `Um parente${calls[2]}.`)}${sup(2, "Boaz.")}</p>${end}`);
  const clean = ["Rute 1:1 | Houve fome [e] peste.", "Rute 1:2 | Noemi, a sogra.", "Rute 1:3 | Fim.", "Rute 2:1 | Um parente.", "Rute 2:2 | Boaz."];

  it("saem do versículo, com as chamadas, e as palavras da tradução ficam", async () => {
    const link = (label: string) => `<a href="#n${label}" id="r${label}">[${label}]</a>`;
    const separate = ["a", "b", "c"].map((label, i) => `<p><a href="#r${label}" id="n${label}">[ ${label} ]</a> ${["1:1", "1:1-2", "2:1"][i]} Ou outra coisa.</p>`).join("");
    expect((await read([link("a"), link("b"), link("c")], separate)).verses).toEqual(clean);
    expect((await read(["[a]", "[b]", " [ c ]"], "<p>[ a ] 1:1 Ou. [ b ] 1:2 Hebraico: x. [ c ] 2:1 Ou.</p>")).verses).toEqual(clean);
    expect((await read(["[a]", "[b]", "[c]"], "<p>[a] Ou.</p><p>[b] Hebraico: x.</p><p>[c] Ou.</p>")).verses).toEqual(clean);
    expect((await read(["[y]", "[z]", "[aa]"], "<p>[y] 1:1 Ou. [z] 1:2 Ou. [aa] 2:1 Ou.</p>")).verses).toEqual(clean);
  });

  it("um link que vai e volta diz o que é nota, com qualquer rótulo e em qualquer ordem", async () => {
    const call = (label: string) => `<span id="b${label}"><a href="#n${label}">[ ${label} ]</a></span>`;
    const note = (label: string, text: string) => `<div id="n${label}"><p><a class="_idFootnoteAnchor" href="#b${label}">[ ${label} ]</a> <span>${text}</span></p></div>`;
    const found = await verses(`<h1>Rute</h1><h2>1</h2><p>${sup(1, `Houve${call("aaaaap")} fome [e] peste.`)}${sup(2, `“Noemi${call("c")} ”, a sogra.`)}${sup(3, "Fim.")}</p>${note("c", "1:2 Ou.")}${note("aaaaap", "Sem endereço.")}`);
    expect(found).toEqual({ verses: ["Rute 1:1 | Houve fome [e] peste.", "Rute 1:2 | “Noemi”, a sogra.", "Rute 1:3 | Fim."], titles: [], dropped: [] });
  });

  it("não toma por notas palavras entre colchetes", async () => {
    const { verses: found } = await verses(`<h1>Rute</h1><h2>1</h2><p>${sup(1, "Foi [a] casa [e] viu.")}${sup(2, "Disse. [a] mulher [e] saiu.")}${sup(3, "Era [o] fim. [a] paz.")}</p>`);
    expect(found).toEqual(["Rute 1:1 | Foi [a] casa [e] viu.", "Rute 1:2 | Disse. [a] mulher [e] saiu.", "Rute 1:3 | Era [o] fim. [a] paz."]);
  });

  it("valem também numa página só de notas e em TXT", async () => {
    const { document } = await openFile(epub({
      "a.xhtml": `<h1>Rute</h1><h2>1</h2><p>${sup(1, "Um[a].")}${sup(2, "Dois[b].")}${sup(3, "Três[c].")}</p>`,
      "b.xhtml": "<p>[a] 1:1 Ou.</p><p>[b] 1:2 Ou.</p><p>[c] 1:3 Ou.</p>",
    }));
    const marked = readMarkedBible(document!, "pt");
    expect([marked.verses.map(({ text }) => text), marked.notes.length, marked.dropped]).toEqual([["Um.", "Dois.", "Três."], 3, []]);
    expect(readTextBible("Rute 1\n1 Um[a].\n2 Dois[b].\n3 Três.\n[a] 1:1 Ou.\n[b] 1:2 Ou.").verses.map(({ text }) => text)).toEqual(["Um.", "Dois.", "Três."]);
  });

  it("a conferência acusa o versículo que ainda parece trazer texto a mais", async () => {
    const file = await html(`<h1>Rute</h1><h2>1</h2><p>${sup(1, "Um.")}${sup(2, "Dois.")}${sup(3, "Três.")}</p><p>${"Uma explicação longa. ".repeat(60)}</p>`);
    expect(checkBible([file]).suspect).toMatchObject({ total: 1, label: "Rute 1:3", ending: true, others: [], text: expect.stringMatching(/^….*Uma explicação longa\.$/) });
    const calls = await html(`<h1>Rute</h1><h2>1</h2><p>${sup(1, "Um [e] dois [e] três [o] mais [a] fim.")}${sup(2, "Dois.")}${sup(3, "Três.")}</p>`);
    expect(checkBible([calls]).suspect).toEqual({ total: 1, label: "Rute 1:1", ending: false, others: [], text: "Um [e] dois [e] três [o] mais [a] fim." });
    expect(checkBible([await html(`<h1>Rute</h1><h2>1</h2><p>${sup(1, "Um.")}${sup(2, "Dois.")}${sup(3, "Três.")}</p>`)]).suspect).toBeNull();
  });

  it("um título só em negrito não fica no versículo", async () => {
    expect(await verses(`<h1>Rute</h1><h2>1</h2><p>${sup(1, "Um.")}${sup(2, "Dois.")}</p><p><b>A volta para casa</b></p><p>${sup(3, "Três.")}</p>`)).toEqual({ verses: ["Rute 1:1 | Um.", "Rute 1:2 | Dois.", "Rute 1:3 | Três."], titles: ["A volta para casa"], dropped: [] });
  });
});

it("separa a faixa de versículos do título que veio colado", async () => {
  expect(await material("<h3><span>Versículos 26–28</span><span>Os Privilégios dos Crentes</span></h3><h3>Romanos 8:1-9A Vida no Espírito</h3><h3>1Co 13 e o amor</h3>")).toEqual([
    "heading | Versículos 26–28 — Os Privilégios dos Crentes", "heading | Romanos 8:1-9 — A Vida no Espírito", "heading | 1Co 13 e o amor",
  ]);
  const library = openLibrary(":memory:");
  const file = await html("<h1>Romanos 8</h1><h3><span>Versículos 26–28</span><span>Os Privilégios</span></h3><p>Texto.</p>");
  expect(importCommentary(library, file.bytes, file.name, undefined, file.document)).toMatchObject({ passages: 2, unlinked: 0 });
});

it("tira os títulos de uma classe só deles, mesmo no meio de um versículo, com as passagens paralelas", async () => {
  const v = (n: number, text: string) => `<sup class="v">${n}</sup> ${text} `;
  const title = (text: string) => `<p class="t8"><span>${text}</span></p>`;
  const body = [1, 2, 3, 4, 5, 6].map((n) => `${title(`Assunto ${"abcdef"[n - 1]}`)}<p class="x7">(Mt 3.${n}; Lc 4.1-${n + 1})</p><p class="x">${v(n, `Frase ${n}.`)}</p>`).join("");
  const found = await verses(`<h1>Rute</h1><p><a href="#c1">1</a> <a href="#c2">2</a> <a href="#c3">3</a> <a href="#c4">4</a></p><h2>1</h2>${body}${title("O casamento")}<p class="x">Já fazia um mês. ${v(7, "Outra (Mt 3.1).")}</p>`);
  expect(found.verses).toEqual(["Rute 1:1 | Frase 1.", "Rute 1:2 | Frase 2.", "Rute 1:3 | Frase 3.", "Rute 1:4 | Frase 4.", "Rute 1:5 | Frase 5.", "Rute 1:6 | Frase 6. Já fazia um mês.", "Rute 1:7 | Outra (Mt 3.1)."]);
  expect(found.titles).toHaveLength(13);
  expect(found.dropped).toEqual([]);
});

it("separa a faixa de um título que começa com número", async () => {
  expect(await material("<h3>Versículos 169–17022. Tau</h3><h3>Versículos 9–162. Bete</h3><h3>Versículos 1–81. Álefe</h3>")).toEqual([
    "heading | Versículos 169–170 — 22. Tau", "heading | Versículos 9–16 — 2. Bete", "heading | Versículos 1–8 — 1. Álefe",
  ]);
});

describe("Bíblias com índices, títulos por extenso e números partidos", () => {
  const verse = (n: number, text: string, id = "") => `<a class="v" ${id && `id="${id}"`} href="#i${id}">${n}</a> ${text} `;

  it("não toma por nota o versículo que um índice de links aponta, nem repete o capítulo", async () => {
    const psalm = (n: number) => `<h2>Salmo ${n}</h2><p class="d">Salmo de Davi</p><p class="q">${[1, 2, 3].map((v) => verse(v, "Texto.", `s${n}v${v}`)).join("")}</p>`;
    const index = (n: number) => `<h3>Salmo ${n}</h3><p>Versículos:</p><p>${[1, 2, 3].map((v) => `<a id="is${n}v${v}" href="#s${n}v${v}">${v}</a>`).join(" • ")}</p>`;
    const chapters = [1, 2, 3, 4, 5, 6];
    const { verses: found } = await verses(`<h1>Salmos</h1>${chapters.map(psalm).join("")}<h1>Índices</h1><h1>Salmos</h1>${chapters.map(index).join("")}`);
    expect(found).toHaveLength(24);
    expect(found.slice(0, 4)).toEqual(["Salmos 1, título | Salmo de Davi", "Salmos 1:1 | Texto.", "Salmos 1:2 | Texto.", "Salmos 1:3 | Texto."]);
  });

  it("reconhece o nome do livro por extenso, também em dois títulos", () => {
    const names = ["O Primeiro Livro de Moisés, chamado GÊNESIS", "O Segundo Livro das CRÔNICAS", "As LAMENTAÇÕES de Jeremias", "O Evangelho Segundo JOÃO", "Os ATOS dos Apóstolos", "Primeira Carta do Apóstolo Paulo aos CORÍNTIOS", "A Segunda Carta do Apóstolo Paulo a TIMÓTEO", "Segunda Epístola do Apóstolo João", "O APOCALIPSE de João"];
    expect(names.map((name) => formalTitle(name, "pt"))).toEqual([1, 14, 25, 43, 44, 46, 55, 63, 66]);
    expect(["Também chamado de Primeiro Livro dos Reis", "Livro I", "Segunda Epístola do Apóstolo", "João"].map((name) => formalTitle(name, "pt"))).toEqual([null, null, null, null]);
  });

  it("separa 2 João do Evangelho quando o título vem em duas linhas", async () => {
    const text = [1, 2, 3].map((n) => `<sup>${n}</sup> Texto.`).join(" ");
    expect((await verses(`<h1>Segunda Epístola do Apóstolo</h1><h3>João</h3><p>${text}</p>`)).verses[0]).toBe("2 João 1 | Texto.");
  });

  it("junta o capítulo partido em dois algarismos e aceita um versículo com outra classe", async () => {
    const chapter = (n: string) => `<p>${n} Um.</p>${[2, 3, 4, 5].map((v) => `<p><span class="${n.includes("1</b><b") && v === 4 ? "outra" : "v"}">${v}</span> ¶ Texto.</p>`).join("")}`;
    const big = (n: number) => [...String(n)].map((digit) => `<b class="c">${digit}</b>`).join("");
    const { verses: found } = await verses(`<h1>Romanos</h1>${Array.from({ length: 12 }, (_, i) => chapter(big(i + 1))).join("")}`);
    expect(found).toHaveLength(60);
    expect(found.slice(-5)).toEqual(["Romanos 12:1 | Um.", ...[2, 3, 4, 5].map((v) => `Romanos 12:${v} | Texto.`)]);
  });
});
