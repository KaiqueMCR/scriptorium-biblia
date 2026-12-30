// Teste de ponta a ponta do app compilado, com dados temporários.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { BOOKS } from "@scriptorium/core";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { importCommentary, openFile } from "@scriptorium/importer";
import { insertLexicon, insertTokens, insertVerses, notesKey, openLibrary, openUser, replaceResource, saveHighlight, setSetting } from "@scriptorium/db";
import { openApp } from "./app.mjs";

const root = mkdtempSync(join(tmpdir(), "scriptorium-smoke-"));

function seed(folder) {
  mkdirSync(join(folder, "data"), { recursive: true });
  const library = openLibrary(join(folder, "data", "library.db"));
  const add = (key, kind, language, fill) =>
    replaceResource(library, { key, kind, title: `Obra ${key}`, language, license: "", attribution: "", sourceUrl: "", hash: key }, (id) => fill(id));
  for (const key of ["um", "dois"]) {
    add(key, "bible", "pt", (id) =>
      insertVerses(library, id, [45001001, 45001002, 45001003, 45002001].map((bcv) => ({ bcv, text: `Texto ${key} ${bcv}` }))),
    );
  }
  add("lex", "lexicon", "en", (id) =>
    insertLexicon(library, id, [{ strongId: "G3972", lemma: "Παῦλος", translit: "Paulos", shortDef: "Paul", fullDef: "" }]),
  );
  add("grego", "original", "grc", (id) =>
    insertTokens(library, id, [
      ...[45001002, 45002001].map((bcv) => ({ bcv, position: 1, part: 0, word: "Παῦλος", lemma: "Παῦλος", strongId: "G3972", morph: "N-NSM-P", translit: "", gloss: "" })),
    ]),
  );
  library.close();
  // Como se a Bíblia que vem com o app já tivesse entrado e saído: ela tem o seu próprio teste.
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "bundledReady", true);
  user.close();
}

async function withApp(folder, check, env) {
  const app = await openApp(folder, env);
  try {
    await check(app);
    assert.deepEqual(app.problems, [], "erros no console");
  } finally {
    await app.close();
  }
}

const CODES = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");

/** Uma Bíblia completa, com três versículos por capítulo, no formato de quem publica. */
const bibleZip = (name) =>
  Buffer.from(zipSync(Object.fromEntries(BOOKS.map(({ chapters }, i) => [
    `${CODES[i]}.usfm`,
    strToU8(`\\id ${CODES[i]}\n` + Array.from({ length: chapters }, (_, c) => `\\c ${c + 1}\n\\p\n${[1, 2, 3].map((v) => `\\v ${v} ${name} ${v}\n`).join("")}`).join("")),
  ]))));

/** Do app vazio à leitura: sem conexão, com uma obra que falha e com a segunda Bíblia chegando depois. */
async function firstOpen() {
  const files = { "/porbr2018_usfm.zip": bibleZip("Livre"), "/poronbv_usfm.zip": bibleZip("Viva") };
  let online = false, busy = true, release;
  const second = new Promise((resolve) => (release = resolve));
  const server = createServer(async (request, response) => {
    if (!online) return request.socket.destroy();
    // Ocupado na primeira vez: o app insiste sozinho.
    if (busy) return (busy = false), response.writeHead(429).end();
    if (request.url === "/poronbv_usfm.zip") await second;
    response.writeHead(files[request.url] ? 200 : 404).end(files[request.url]);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const own = join(root, "Da_casa.txt");
  writeFileSync(own, `ROMANOS\n\nCAPÍTULO 1\n${Array.from({ length: 32 }, (_, i) => `${i + 1} Da casa ${i + 1}`).join("\n")}`);
  const env = { SCRIPTORIUM_MIRROR: `http://127.0.0.1:${server.address().port}`, SCRIPTORIUM_BIBLE_FILE: own };
  const folder = join(root, "vazia");
  const heading = (text) => `document.activeElement === document.querySelector("h1") && document.querySelector("h1").textContent === "${text}"`;
  const button = (text) => `[...document.querySelectorAll("button")].find((item) => item.textContent.startsWith("${text}"))`;

  // Só com a Bíblia da pessoa, sem internet: abre no começo dela, que não tem João. A Almeida entra por trás, sem tomar o lugar.
  await withApp(join(root, "so-a-propria"), async ({ until, evaluate }) => {
    for (const text of ["Começar", "Continuar", "Usar um arquivo", "Escolher arquivo"]) {
      await until(button(text));
      await evaluate(`${button(text)}.click()`);
    }
    await until(`document.querySelector(".ob-own [type=submit]")`);
    await evaluate(`document.querySelector(".ob-own [type=submit]").click()`);
    await until(`${button("Começar a ler")} === document.activeElement`);
    // Trazer outra não tira nada da tela; só espera a decisão sobre ela.
    await evaluate(`${button("Adicionar outra")}.click()`);
    await until(`document.querySelector(".ob-own .review") && document.querySelector(".ob-main[aria-disabled=true]")`);
    await evaluate(`${button("Cancelar")}.click()`);
    await until(`document.querySelector(".ob-main").ariaDisabled === "false"`);
    await evaluate(`document.querySelector(".ob-main").focus()`);
    await evaluate(`document.activeElement.click()`);
    await until(`document.querySelector(".where-book")?.textContent === "Romanos" && document.querySelectorAll(".verse").length === 32`);
    assert.equal(await evaluate(`document.querySelector(".head select").selectedOptions[0].textContent`), "Da casa");
  }, env);
  // Sem internet nem arquivo: a Almeida, que vem com o app e já traz os números Strong.
  const ready = join(root, "so-a-almeida");
  await withApp(ready, async ({ until, evaluate }) => {
    for (const text of ["Começar", "Continuar", "Começar com a Almeida 1911"]) {
      await until(button(text));
      await evaluate(`${button(text)}.click()`);
    }
    // Gravar a Bíblia inteira leva mais que o limite normal numa máquina lenta; até lá, a tela avisa.
    const verse = `document.querySelector(".first-verse blockquote")?.textContent.startsWith("No princípio era o Verbo")`;
    for (const limit = Date.now() + 60_000; !(await evaluate(verse)); await wait(250)) assert.ok(Date.now() < limit, "a Almeida não entrou em um minuto");
    await evaluate(`document.querySelector(".ob-main").click()`);
    await until(`document.querySelector(".where-book")?.textContent === "João" && document.querySelectorAll(".verse").length === 51 && document.querySelectorAll(".strong").length > 100`);
    // Os números dela foram postos com ajuda de IA: o app avisa onde eles aparecem.
    await until(`document.querySelector(".word-strip")?.textContent.includes("João 1:1")`);
    await evaluate(`document.querySelector(".word-strip").click()`);
    await until(`document.querySelector(".words-source")?.textContent.includes("Almeida 1911, versão experimental")`);
    await evaluate(`document.querySelector(".library-button").click()`);
    await until(`document.querySelector(".texts")`);
    // O texto grego continua na Biblioteca, entre os gratuitos.
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(".own b")].map((item) => item.textContent)`), ["Almeida 1911"]);
    assert.match(await evaluate(`document.querySelector(".own").textContent`), /Versão experimental.*IA/);
    assert.ok(await evaluate(`document.querySelector(".free").textContent.includes("Textus Receptus")`));
  });
  await withApp(folder, async ({ until, evaluate, press }) => {
    await until(`document.querySelector('[data-step="welcome"] .ob-main')`);
    assert.ok(await evaluate(`typeof require === "undefined" && typeof process === "undefined"`), "a interface tem acesso ao Node");
    assert.ok(await evaluate(`!!document.querySelector('meta[http-equiv="Content-Security-Policy"]')`), "sem política de segurança");
    await evaluate(`document.querySelector(".ob-main").focus()`);
    await press("Enter");
    await until(heading("Como você pretende usar?"));
    // Só com o teclado: a última opção, e Enter segue.
    await press("Tab"); await press("Tab");
    await press("ArrowDown");
    await until(`document.querySelectorAll(".ob-uses input")[2].checked`);
    await press("Enter");
    await until(heading("Com qual Bíblia você quer começar?"));
    // Com uma Bíblia do computador, dá para começar sem baixar nada.
    await evaluate(`${button("Usar um arquivo")}.click()`);
    await until(heading("Usar um arquivo meu"));
    assert.equal(await evaluate(`document.querySelector(".ob-main")`), null, "dá para começar sem nenhuma Bíblia");
    await evaluate(`${button("Escolher arquivo")}.click()`);
    await until(`document.querySelector(".ob-own .review")`);
    await evaluate(`document.querySelector(".ob-own [type=submit]").click()`);
    await until(`document.querySelector(".ob-own .strip b")?.textContent === "Da casa" && document.activeElement === document.querySelector(".ob-main") && document.activeElement.textContent === "Começar a ler"`);
    await evaluate(`${button("Tirar")}.click()`);
    await until(`document.querySelector(".ob-own .strip b").textContent.startsWith("Escolha") && !document.querySelector(".ob-main")`);
    // O outro caminho: só a sugestão à vista, e o resto a um clique.
    await evaluate(`${button("Voltar")}.click()`);
    await until(heading("Com qual Bíblia você quer começar?"));
    await evaluate(`${button("Baixar outra")}.click()`);
    await until(heading("Baixar outra Bíblia gratuita"));
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(".ob-works input")].map((item) => item.checked)`), [true, true]);
    await evaluate(`${button("Ver outros textos (3)")}.click()`);
    await until(`document.querySelectorAll(".ob-works input").length === 5 && document.activeElement.matches(".ob-works input:not(:checked)")`);
    assert.equal(await evaluate(`document.querySelectorAll(".ob-works :checked").length`), 2);
    // A Almeida entra desde a abertura, e os downloads esperam por ela: numa máquina lenta, passa do limite normal.
    const since = Date.now();
    while (await evaluate(`window.scriptorium.open().then(({ toInstall }) => toInstall !== null)`)) {
      assert.ok(Date.now() - since < 60_000, "a Almeida não entrou em um minuto");
      await wait(250);
    }
    console.log(`Almeida pronta ${((Date.now() - since) / 1000).toFixed(1)} s depois de chegar aos downloads.`);
    await evaluate(`${button("Baixar")}.click()`);
    await until(`document.querySelector("h1").textContent === "Não deu para baixar"`);
    await until(`document.querySelector(".ob-downloads [role=alert]")?.textContent.includes("conexão")`);
    online = true;
    await evaluate(`${button("Tentar")}.click()`);
    await until(`document.querySelector(".first-verse blockquote")?.textContent === "Livre 1"`);
    await until(`document.activeElement === document.querySelector(".ob-main")`);
    await press("Enter");
    await until(`document.querySelector(".study h2")?.textContent === "João 1:1" && document.querySelectorAll(".head").length === 1`);
    // Lendo, dá para ver na barra que ainda falta uma. A Almeida, que já vem com o app, entra sem aviso e explica as palavras.
    await until(`document.querySelector(".library-button").textContent.startsWith("Baixando") && document.querySelector(".library-button progress")`);
    await evaluate(`document.querySelector(".word-strip").click()`);
    for (const limit = Date.now() + 60_000; !(await evaluate(`Boolean(document.querySelector(".words-source")?.textContent.includes("Palavras da Almeida 1911"))`)); await wait(250)) assert.ok(Date.now() < limit, "as palavras da Almeida não chegaram");
    // A segunda chega com a pessoa já lendo, e entra ao lado.
    release();
    await until(`document.querySelectorAll(".head").length === 2 && document.querySelector(".verse:first-child").innerText.includes("Viva 1")`);
    // O texto grego é um extra da Biblioteca. Se falha, a barra avisa até a pessoa passar por lá.
    await evaluate(`document.querySelector(".library-button").click()`);
    await until(`document.querySelector('.free [aria-label^="Baixar Novo Testamento grego"]')`);
    await evaluate(`document.querySelector('.free [aria-label^="Baixar Novo Testamento grego"]').click()`);
    await evaluate(`document.querySelector(".library-button").click()`);
    await until(`!document.querySelector(".screen") && document.querySelector(".library-button").textContent === "Não baixou"`);
    // Entre telas, a nova cobre o texto desde o primeiro quadro; só ao sair da leitura ela esmaece.
    await until(`document.documentElement.dataset.motion === "on"`);
    const opacity = (query) => evaluate(`(async () => { document.querySelector("${query}").click(); await new Promise((done) => requestAnimationFrame(done)); const screen = document.querySelector(".screen"); return { now: Number(getComputedStyle(screen).opacity), fading: screen.getAnimations().some((item) => item.transitionProperty === "opacity") }; })()`);
    const { fading } = await opacity(".notes-button");
    // O efeito dura 0,2 s ou menos: na máquina lenta do GitHub, ele acaba antes de ser visto.
    if (!process.env.CI) assert.ok(fading, "a tela não esmaece ao sair da leitura");
    for (const query of [".library-button", ".settings-button", ".notes-button", ".library-button", ".notes-button"]) assert.deepEqual(await opacity(query), { now: 1, fading: false }, `o texto aparece ao trocar para ${query}`);
    await evaluate(`document.querySelector(".notes-button").click()`);
    await until(`!document.querySelector(".screen")`);
    // Ali estão o motivo e o botão de tentar de novo.
    await evaluate(`document.querySelector(".library-button").click()`);
    await until(`document.querySelector(".texts [role=alert]")?.textContent.includes("não respondeu")`);
    // O que já foi baixado não se mistura ao que falta.
    const titles = (query) => evaluate(`[...document.querySelectorAll("${query} b")].map((e) => e.textContent)`);
    assert.equal(await evaluate(`document.querySelector(".library-button").textContent`), "Biblioteca", "a falha já vista continua na barra");
    assert.deepEqual(await titles(".own"), ["Almeida 1911", "Bíblia Livre", "Nova Bíblia Viva", "Novo Testamento grego (Textus Receptus)"]);
    assert.equal((await titles(".free")).length, 3);
    assert.equal(await evaluate(`document.querySelector(".free").open`), false);
    await evaluate(`document.querySelector('[aria-label="Remover Nova Bíblia Viva"]').click()`);
    await until(button("Remover mesmo"));
    await evaluate(`${button("Remover mesmo")}.click()`);
    await until(`document.querySelectorAll(".head").length === 1 && !document.querySelector('[aria-label="Remover Nova Bíblia Viva"]')`);
    assert.deepEqual(await titles(".own"), ["Almeida 1911", "Bíblia Livre", "Novo Testamento grego (Textus Receptus)"]);
    // Quem tira a Almeida não a recebe de volta ao abrir o app, mas pode readicioná-la sem internet.
    await evaluate(`document.querySelector('[aria-label="Remover Almeida 1911"]').click()`);
    await until(button("Remover mesmo"));
    await evaluate(`${button("Remover mesmo")}.click()`);
    await until(`document.querySelector('.free [aria-label="Adicionar Almeida 1911"]')`);
    assert.ok((await titles(".free")).includes("Nova Bíblia Viva"));
  }, env);
  server.close();
  await withApp(folder, async ({ until, evaluate }) => {
    await until(`document.querySelectorAll(".verse").length === 3 && document.querySelector(".where-book").textContent === "João"`);
    assert.equal(await evaluate(`window.scriptorium.open().then(({ toInstall }) => toInstall)`), null);
  });
}

async function reading() {
  const folder = join(root, "cheia");
  seed(folder);
  await withApp(folder, async ({ until, evaluate, press }) => {
    await until(`document.querySelectorAll(".verse").length === 3`);
    assert.equal(await evaluate(`document.querySelectorAll(".verse:first-child p").length`), 2);
    // O app abre no tamanho da tela e só depois toma o do teste: as medidas esperam por isso.
    await until(`document.querySelector(".app").dataset.layout === "side"`);

    // Só pelo teclado: versículo, original e próximo capítulo.
    await evaluate(`document.querySelector('.verse button[tabindex="0"]').focus()`);
    await press("ArrowDown");
    await until(`document.querySelector(".study h2")?.textContent === "Romanos 1:2"`);
    // As palavras do versículo se abrem embaixo do texto, com o foco nelas.
    await evaluate(`document.querySelector(".word-strip").click()`);
    await until(`document.activeElement?.closest(".words")`);
    await evaluate(`document.activeElement.click()`);
    await until(`document.querySelector(".entries")?.innerText.includes("Paul")`);
    assert.ok(await evaluate(`document.querySelector(".entries").innerText.includes("substantivo masculino, nominativo singular")`));
    // A divisa responde ao teclado, respeita o mínimo e volta ao padrão.
    const width = () => evaluate(`Math.round(document.querySelector(".study").getBoundingClientRect().width)`);
    const standard = await width();
    await evaluate(`document.querySelector(".resizer").focus()`);
    await press("ArrowLeft");
    await until(`Math.round(document.querySelector(".study").getBoundingClientRect().width) === ${standard + 24}`);
    await press("Home");
    await until(`Math.round(document.querySelector(".study").getBoundingClientRect().width) === 320`);
    await press("Enter");
    await until(`Math.round(document.querySelector(".study").getBoundingClientRect().width) === ${standard}`);
    await press("ArrowRight");
    await until(`Math.round(document.querySelector(".study").getBoundingClientRect().width) === ${standard - 24}`);
    // O painel da palavra também muda de altura, e o app a guarda.
    const height = () => evaluate(`Math.round(document.querySelector(".word-panel").getBoundingClientRect().height)`);
    const usual = await height();
    await evaluate(`document.querySelector(".word-resizer").focus()`);
    await press("ArrowUp");
    await until(`Math.round(document.querySelector(".word-panel").getBoundingClientRect().height) === ${usual + 24}`);
    assert.equal(await evaluate(`window.scriptorium.open().then(({ session }) => session.panel.word)`), usual + 24);
    await press("Enter");
    await until(`Math.round(document.querySelector(".word-panel").getBoundingClientRect().height) === ${usual}`);
    // A palavra leva a outro versículo do livro, anda pelas ocorrências e volta.
    await until(`document.querySelector(".counts")`);
    await evaluate(`document.querySelector(".counts button:nth-child(2)").click()`);
    await until(`document.querySelectorAll(".occurrences li button").length === 2`);
    await evaluate(`document.querySelector(".occurrences li:last-child button").click()`);
    await until(`document.querySelector("h1").textContent === "Romanos 2" && document.querySelector(".study h2").textContent === "Romanos 2:1"`);
    await until(`document.querySelector(".stepper")?.textContent === "Versículo 2 de 2"`);
    await evaluate(`document.querySelector('[aria-label="Ocorrência anterior"]').click()`);
    await until(`document.querySelector("h1").textContent === "Romanos 1" && document.querySelector(".stepper").textContent === "Versículo 1 de 2"`);
    await evaluate(`document.querySelector('[aria-label="Próxima ocorrência"]').click()`);
    await until(`document.querySelector(".trail-links")?.textContent.startsWith("Voltar a Romanos 1:2") && document.querySelector("h1").textContent === "Romanos 2"`);
    await press("ArrowLeft", 1);
    await until(`document.querySelectorAll(".verse").length === 3`);
    await evaluate(`document.querySelector('.verse button[value="45001002"]').focus()`);
    await evaluate(`document.querySelector('.verse button[value="45001002"]').click()`);
    await until(`document.querySelector(".study h2")?.textContent === "Romanos 1:2"`);
    // Esc fecha primeiro a palavra, depois o estudo.
    await press("Escape");
    await until(`!document.querySelector(".word-panel") && document.querySelector(".study")`);
    await press("Escape");
    await until(`!document.querySelector(".study") && document.activeElement.value === "45001002"`);
    await press("ArrowRight", 1);
    await until(`document.querySelector("h1").textContent === "Romanos 2" && document.querySelectorAll(".verse").length === 1`);
    // A letra da Bíblia cresce sozinha, sem mexer na dos comentários nem no resto.
    const letter = () => evaluate(`parseFloat(getComputedStyle(document.querySelector(".verse")).fontSize)`);
    const normal = await letter();
    assert.deepEqual(await evaluate(`window.scriptorium.stepText("bibleSize", 1).then(({ zoom, bibleSize, commentSize }) => [zoom, bibleSize, commentSize])`), [1, 1.15, 1]);
    await until(`Math.round(parseFloat(getComputedStyle(document.querySelector(".verse")).fontSize)) === ${Math.round(normal * 1.15)}`);
    await evaluate(`window.scriptorium.setTheme("dark")`);
    await evaluate(`window.scriptorium.setColor("wine")`);
    await until(`matchMedia("(prefers-color-scheme: dark)").matches`);
    await evaluate(`document.querySelector('[aria-label="Fechar Obra um"]').click()`);
    await until(`document.querySelectorAll(".verse p").length === 1`);
  });
  // Reabre onde parou.
  await withApp(folder, async ({ until, evaluate }) => {
    await until(`document.querySelectorAll(".verse").length === 1`);
    assert.equal(await evaluate(`document.querySelector(".verse p").innerText.includes("Texto dois 45002001")`), true);
    assert.equal(await evaluate(`!!document.querySelector(".study")`), false);
    assert.equal(await evaluate(`matchMedia("(prefers-color-scheme: dark)").matches`), true);
    assert.equal(await evaluate(`document.documentElement.dataset.color`), "wine");
    await evaluate(`document.querySelector(".toggle-study").click()`);
    await until(`document.querySelector(".study")?.getBoundingClientRect().width === parseFloat(document.querySelector(".work-area").style.getPropertyValue("--study-width"))`);
  });
}

async function commentary() {
  const folder = join(root, "comentario");
  seed(folder);
  const file = join(root, "Notas de Romanos.md");
  const other = join(root, "Outro.txt");
  writeFileSync(file, "Abertura.\n\n## Romanos 1\n\nO capítulo.\n\n## 1:2\n\nSobre o dois; veja 2:1 e Jo 3:16.\n\n## Fim\n\nSem versículo.");
  await withApp(folder, async ({ until, evaluate, send, press }) => {
    const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const texts = (query) => evaluate(`[...document.querySelectorAll(${JSON.stringify(query)})].map((e) => e.innerText.trim())`);
    /** Arrasta arquivos de verdade até uma das metades da janela, que só aparecem nessa hora, e solta. */
    const dropOn = (kind, ...files) => dropFiles(kind, files, 3);
    const dropFiles = async (kind, files, tries) => {
      assert.equal(await evaluate(`document.querySelector(".drop-zones")`), null, "área de soltar à vista sem arquivo");
      const event = { x: kind === "bible" ? 1100 : 300, y: 400, data: { items: [], files, dragOperationsMask: 1 } };
      await send("Input.dispatchDragEvent", { type: "dragEnter", ...event });
      // Um arraste de verdade repete o evento enquanto dura.
      const over = `document.querySelector('[data-drop="${kind}"]')?.dataset.over === "true"`;
      // O limite é de tempo: com a máquina ocupada, cem eventos podem passar antes de a tela ser desenhada.
      let reached = false;
      for (const end = Date.now() + 10_000; !(reached = await evaluate(over)) && Date.now() < end; await wait(20)) await send("Input.dispatchDragEvent", { type: "dragOver", ...event });
      assert.ok(reached, "a metade da janela não reage ao arraste");
      await evaluate(`window.dropped = false; addEventListener("drop", () => (window.dropped = true), { capture: true, once: true })`);
      await send("Input.dispatchDragEvent", { type: "drop", ...event });
      await until(`!document.querySelector(".drop-zones")`);
      // Se o gesto simulado não chegou à página, repete. Se chegou e o app o ignorou, o teste falha adiante.
      if (await evaluate(`window.dropped`)) return;
      assert.ok(tries > 1, "o navegador não entregou o arquivo solto");
      console.log("O navegador não entregou o arquivo solto; repetindo o gesto.");
      await dropFiles(kind, files, tries - 1);
    };
    await until(`document.querySelectorAll(".verse").length === 3`);
    await click('.verse button[value="45001002"]');
    await until(`document.querySelector("#tab-comments")`);
    await click("#tab-comments");
    await click("#study-view .outlined");
    await until(`document.querySelector("#library-tab-material[aria-selected=true]")`);
    await click(".add-files");
    await until(`document.querySelectorAll(".works li").length === 1`);
    await until(`document.querySelector(".works .new")`);
    // Entrou sem autor: corrige-se ali mesmo, e o nome vale em todo o app.
    assert.equal(await evaluate(`document.querySelector(".works small").textContent`), "Sem autor");
    await evaluate(`[...document.querySelectorAll(".strip .link")].find((e) => e.textContent === "Conferir").click()`);
    await until(`document.activeElement?.closest(".check-work") && document.querySelector(".check-work blockquote")`);
    assert.ok((await texts(".check-work .hint"))[0].startsWith("Arquivo: "));
    assert.ok((await texts(".check-work cite"))[0].includes("Romanos"));
    for (const [index, text] of ["Romanos em notas", "Fulano"].entries()) {
      await evaluate(`(() => { const field = document.querySelectorAll(".check-work input")[${index}]; field.focus(); field.select(); })()`);
      await send("Input.insertText", { text });
    }
    await click(".check-work [type=submit]");
    await until(`document.querySelector(".works b")?.textContent === "Romanos em notas" && document.querySelector(".works small").textContent === "Fulano" && document.activeElement?.matches(".work-more") && !document.querySelector(".strip")`);
    await click(".library-button");
    await until(`document.querySelector(".reading-bar h3 button")?.textContent === "Romanos em notas"`);
    // O arquivo inteiro, na ordem do autor, com o lugar do versículo marcado e o que não tem versículo no lugar dele.
    await until(`document.querySelector(".sync p")?.textContent === "Acompanha 1:2" && document.querySelector(".reading-bar small").textContent === "Romanos"`);
    // Sem capa no arquivo, uma desenhada; com um capítulo só, nenhum sumário.
    await until(`document.querySelector(".reading-bar .book-cover i")?.textContent === "RN"`);
    assert.equal(await evaluate(`document.querySelector(".open-contents")`), null);
    assert.deepEqual(await texts(".comment > *"), ["Romanos (introdução)\n\nAbertura.", "Romanos 1", "O capítulo.", "1:2", "Sobre o dois; veja 2:1 e Jo 3:16.", "Fim", "Sem versículo."].slice(0));
    assert.deepEqual(await texts(".comment [aria-current]"), ["1:2"]);
    // O nome abre a lista; Esc e a escolha voltam ao texto.
    await click(".reading-bar h3 button");
    await until(`document.activeElement?.closest(".material-list")`);
    assert.deepEqual(await texts(".material-list h4"), ["Falam de Romanos 1"]);
    assert.deepEqual(await texts(".material-list section button :is(b, small)"), ["Romanos em notas", "Comenta 1:2"]);
    await press("Escape");
    await until(`document.querySelector(".study .comment") && document.activeElement?.closest(".reading-bar h3")`);
    await click(".reading-bar h3 button");
    await until(`document.querySelector(".material-list")`);
    await click(".material-list section button");
    await until(`document.querySelector(".comment [aria-current]") && document.activeElement?.closest(".reading-bar h3")`);
    // "Ler", na Biblioteca, abre o material ao lado da Bíblia.
    await click("#tab-note");
    await click(".library-button");
    await until(`document.querySelector(".works .read")`);
    await click(".works .read");
    await until(`!document.querySelector(".screen") && document.querySelector(".comment [aria-current]")?.textContent === "1:2"`);
    // Livro, capítulo e versículo: o capítulo abre com a lista ainda na tela; o versículo fecha.
    await click(".where");
    await until(`document.activeElement?.ariaLabel === "Capítulo 1" && document.querySelector("#chapters:popover-open")`);
    assert.equal(await evaluate(`document.querySelector(".verse-list [aria-current]").textContent`), "2");
    await click('.chapters [aria-label="Capítulo 2"]');
    await until(`document.querySelector(".where-number").textContent === "2" && document.querySelector('.verse button[value="45002001"]') && document.querySelector("#chapters:popover-open")`);
    await click('.chapters [aria-label="Capítulo 1"]');
    await until(`document.querySelector('.verse button[value="45001002"]')`);
    await click('.verse-list [aria-label="Versículo 2"]');
    await until(`!document.querySelector("#chapters:popover-open") && document.querySelector(".study h2").textContent === "Romanos 1:2" && document.activeElement?.value === "45001002"`);
    // A introdução de um material abre da própria lista; o número 1 continua sendo o capítulo.
    await click(".where");
    await until(`document.querySelector("#chapters:popover-open .introductions button")`);
    await click(".introductions button");
    await until(`!document.querySelector("#chapters:popover-open") && document.querySelector(".comment [aria-current]")?.textContent.startsWith("Romanos (introdução)")`);
    assert.equal(await evaluate(`document.querySelector(".study h2").textContent`), "Romanos 1:2");
    // Só vira link o que a biblioteca tem; seguir um leva a Bíblia, e o material, ao lugar que cita o versículo novo.
    assert.deepEqual(await texts(".comment a"), ["2:1"]);
    await click(".comment a");
    await until(`document.querySelector(".study h2").textContent === "Romanos 2:1" && document.querySelector(".comment [aria-current] b")?.textContent === "2:1"`);
    await click("#tab-note");
    await click("#tab-comments");
    await until(`document.querySelector(".comment [aria-current] b")`);
    await click(".reading-bar h3 button");
    await until(`document.querySelector(".material-list")`);
    assert.deepEqual(await texts(".material-list h4"), ["Só citam o versículo"]);
    assert.deepEqual(await texts(".material-list small"), ["1 citação"]);

    const drop = (...files) => dropOn("material", ...files);
    const button = (text) => `[...document.querySelectorAll(".screen button")].find((item) => item.textContent === "${text}")`;

    // Soltar vários na leitura abre a Biblioteca; um arquivo ruim não impede os outros.
    writeFileSync(file, "## 1:2\n\nSobre o dois; veja 2:1 e Jo 3:16.\n\n## 2:1\n\nTexto novo.");
    writeFileSync(other, "ROMANOS\n\nCAPÍTULO 2\n\nOutro texto.");
    writeFileSync(join(root, "livro.pdf"), "x");
    writeFileSync(join(root, "vazio.md"), " ");
    await drop(file, join(root, "livro.pdf"), join(root, "vazio.md"), other);
    await until(`document.querySelectorAll(".failures li").length === 2`);
    assert.equal((await texts(".strip b"))[0], "2 de 4 materiais adicionados");
    assert.deepEqual(await texts(".failures b"), ["livro.pdf", "vazio.md"]);
    assert.ok((await texts(".strip .link")).includes("Tentar os 2 de novo"));
    // Sem autor vem primeiro; conferir sem mudar nada só volta ao aviso.
    assert.deepEqual(await texts(".added span"), ["Outro · sem autor", "Romanos em notas · Fulano"]);
    await click(".added li:nth-child(2) .link");
    await until(`document.querySelector(".check-work blockquote")?.textContent.includes("Texto novo") || document.querySelector(".check-work blockquote")?.textContent.includes("Sobre o dois")`);
    await click(".check-work [type=submit]");
    await until(`!document.querySelector(".check-work") && document.activeElement?.closest(".added li:nth-child(2)")`);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(".works .new")].map((e) => e.closest("li").querySelector("b").textContent)`), ["Outro"]);
    assert.deepEqual(await texts(".works b"), ["Outro", "Romanos em notas"]);
    // 2:1: um comenta; o outro fala do capítulo.
    await until(`document.querySelectorAll(".material-list section button").length === 2`);
    // Desmarcar tira do estudo na hora, sem remover.
    await click(".works li:nth-child(1) input");
    await until(`document.querySelectorAll(".material-list section button").length === 1`);
    assert.equal(await evaluate(`document.querySelectorAll(".works li").length`), 2);
    assert.equal(await evaluate(`document.querySelectorAll(".notices li").length`), 4, "as mensagens da importação sumiram");
    // Ao sair, o resultado some; o que falhou espera até a pessoa fechar.
    await click(".library-button");
    await until(`!document.querySelector(".screen")`);
    await click(".library-button");
    await until(`document.querySelector(".strip b")?.textContent === "2 arquivos não entraram" && document.querySelectorAll(".failures li").length === 2`);
    assert.equal(await evaluate(`document.querySelector(".works .new")`), null);
    // Tentar de novo lê só os que falharam, como estão agora.
    writeFileSync(join(root, "vazio.md"), "Sem nenhum versículo.");
    await click(".strip .link");
    await until(`document.querySelectorAll(".failures li").length === 2 && document.querySelector(".failures").textContent.includes("Não encontrei nenhum versículo")`);
    await click(".strip .link:nth-last-of-type(1)");
    await until(`!document.querySelector(".strip")`);
    // Uma Bíblia com texto a mais avisa antes de ser gravada.
    const odd = join(root, "Estranha.txt");
    writeFileSync(odd, `ROMANOS 1\n1 Um.\n2 Dois.\n3 Três. ${"Uma explicação longa. ".repeat(60)}\nRomanos 1:2 Texto repetido.`);
    await dropOn("bible", odd);
    await until(`document.querySelector(".suspect:not(.doubts)")?.textContent.includes("Romanos 1:3 termina assim")`);
    // Um versículo repetido não impede de adicionar: o outro texto é mostrado e vira nota.
    assert.ok((await evaluate(`document.querySelector(".doubts").textContent`)).includes("“Texto repetido.”"), "a conferência não mostra o texto repetido");
    await click(".review .plain");
    await until(`!document.querySelector(".review")`);
    await click("#library-tab-material");

    // Arquivo demorado: a barra anda e cancelar não deixa nada.
    const slow = join(root, "Demorado.md");
    writeFileSync(slow, `# Romanos\n\n${"## Romanos 1:1\n\nTexto *comum* de comentário (Rm 8.28). ".repeat(3)}\n\n`.repeat(40_000));
    await drop(slow);
    await until(`document.querySelector("progress")?.value > 5`);
    await click(".strip .link");
    await until(`document.querySelector(".notices")?.innerText.includes("cancelada")`);
    assert.equal(await evaluate(`document.querySelectorAll(".works li").length`), 2);

    // Uma Bíblia solta em Materiais: o app desconfia, a pessoa confere e só então ela é gravada.
    const own = join(root, "Minha_Bíblia.txt");
    const lines = (text) => Array.from({ length: 30 }, (_, i) => i === 4 ? "" : `${i + 1} ${text} ${i + 1}`).join("\n");
    writeFileSync(own, `ROMANOS\n\nCAPÍTULO 1\n${lines("Da pessoa")}`);
    await drop(own);
    await until(`document.querySelector(".ask h3")?.textContent.includes("parece uma Bíblia")`);
    assert.ok(await evaluate(`document.activeElement === ${button("Adicionar como Bíblia")}`), "a pergunta não recebe o foco");
    await evaluate(`${button("Adicionar como Bíblia")}.click()`);
    await until(`document.querySelector(".review")`);
    assert.ok(await evaluate(`document.activeElement.id === "review-title"`), "a conferência não recebe o foco");
    const review = await evaluate(`document.querySelector(".review").textContent`);
    for (const text of ["Romanos", "29 versículos", "Romanos 1:5"]) assert.ok(review.includes(text), `a conferência não diz ${text}`);
    assert.equal(await evaluate(`document.querySelector(".review input").value`), "Minha Bíblia");
    assert.equal(await evaluate(`document.querySelectorAll(".own li").length`), 0, "gravou antes da conferência");
    await evaluate(`${button("Cancelar")}.click()`);
    await until(`!document.querySelector(".review") && document.activeElement.id === "library-panel"`);

    // Pelo botão, com outro nome; a mesma obra de novo toma o lugar da anterior.
    for (const done of ["adicionada", "atualizada"]) {
      await click(".add-files");
      await until(`document.querySelector(".review")`);
      await click(".review input");
      await evaluate(`document.querySelector(".review input").select()`);
      await evaluate(`document.querySelector(".review input").focus()`);
      await send("Input.insertText", { text: "A da pessoa" });
      await until(`document.querySelector(".review [type=submit]").textContent === "${done === "adicionada" ? "Adicionar Bíblia" : "Substituir Bíblia"}"`);
      await click(".review [type=submit]");
      await until(`document.querySelector(".texts .notices")?.textContent.includes("“A da pessoa” ${done}")`);
      assert.deepEqual(await texts(".own b"), ["A da pessoa"]);
    }

    // Um comentário no lugar da Bíblia vai para Materiais, se a pessoa quiser.
    await dropOn("bible", other);
    await until(`document.querySelector(".ask h3")?.textContent.includes("não parece uma Bíblia")`);
    await evaluate(`${button("Não adicionar")}.click()`);
    await until(`!document.querySelector(".ask")`);

    // Uma Bíblia em EPUB, com os números marcados e dois versículos unidos.
    const epub = join(root, "biblia.epub");
    writeFileSync(epub, zipSync(Object.fromEntries(Object.entries({
      "META-INF/container.xml": '<container><rootfile full-path="l.opf"/></container>',
      "l.opf": '<package><metadata><dc:title>Bíblia em EPUB</dc:title></metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>',
      "a.xhtml": `<html><body><h1>Romanos</h1><h2>8</h2><p>${Array.from({ length: 26 }, (_, i) => `<sup>${i + 1}</sup>Do EPUB ${i + 1}. `).join("")}<sup>27-28</sup>Do EPUB, unidos.</p></body></html>`,
    }).map(([name, text]) => [name, strToU8(text)]))));
    await dropOn("bible", epub);
    await until(`document.querySelector(".review")`);
    assert.equal(await evaluate(`document.querySelector(".review input").value`), "Bíblia em EPUB");
    assert.ok((await evaluate(`document.querySelector(".review").textContent`)).includes("28 versículos"));
    await click(".review [type=submit]");
    await until(`document.querySelectorAll(".own b").length >= 2 && [...document.querySelectorAll(".own b")].some((e) => e.textContent === "Bíblia em EPUB")`);

    // Aparece na leitura, ao lado da outra.
    await click(".library-button");
    await until(`[...document.querySelectorAll(".head option")].some((item) => item.textContent === "A da pessoa")`);
    assert.ok(await evaluate(`[...document.querySelectorAll(".head option")].some((item) => item.textContent === "Bíblia em EPUB")`));
  }, { SCRIPTORIUM_IMPORT_FILE: file, SCRIPTORIUM_BIBLE_FILE: join(root, "Minha_Bíblia.txt") });
  // Reabre nos comentários, com a mesma escolha; remover pede confirmação.
  await withApp(folder, async ({ until, evaluate }) => {
    await until(`document.querySelector(".comment")?.textContent.includes("Texto novo.")`);
    assert.deepEqual(await evaluate(`[document.querySelector(".reading-bar h3 button").textContent, document.querySelectorAll(".comment").length]`), ["Romanos em notas", 1]);
    await evaluate(`document.querySelector(".library-button").click()`);
    await until(`document.querySelectorAll(".works .work-more").length === 2`);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(".works input")].map((e) => e.checked)`), [false, true]);
    await evaluate(`document.querySelectorAll(".works .work-more")[1].click()`);
    await until(`document.activeElement?.closest(".work-menu:popover-open")`);
    await evaluate(`document.querySelector(".work-menu:popover-open button:last-child").click()`);
    await until(`document.querySelector(".confirm .outlined")`);
    await evaluate(`document.querySelector(".confirm .outlined").click()`);
    await until(`document.querySelectorAll(".works li").length === 1 && !document.querySelector(".comment")`);
    await evaluate(`document.querySelector("#library-tab-bible").click()`);
    await until(`document.querySelectorAll(".own .remove").length > 1`);
    for (const left of [1, 0]) {
      await evaluate(`document.querySelector(".own .remove").click()`);
      await until(`document.querySelector(".own .confirm .outlined")`);
      await evaluate(`document.querySelector(".own .confirm .outlined").click()`);
      await until(`document.querySelectorAll(".own li").length === ${left}`);
    }
  });
}

/** Guardar em um computador, restaurar em outro vazio e juntar com o que já havia. */
async function backup() {
  const file = join(root, "copia.json");
  const env = { SCRIPTORIUM_BACKUP_FILE: file };
  const texts = (evaluate, query) => evaluate(`[...document.querySelectorAll(${JSON.stringify(query)})].map((e) => e.innerText.trim())`);
  const mine = (evaluate) => evaluate(`window.scriptorium.open().then(({ annotations, highlights }) => ({ annotations, highlights }))`);
  const open = async ({ until, evaluate }) => {
    await until(`document.querySelectorAll(".verse").length === 3`);
    await evaluate(`document.querySelector(".settings-button").click()`);
    await until(`document.querySelector(".backup .source")`);
  };
  let before;
  const from = join(root, "copia-de");
  seed(from);
  await withApp(from, async (app) => {
    const { until, evaluate } = app;
    await until(`window.scriptorium`);
    await evaluate(`Promise.all([
      window.scriptorium.saveNote(45001002, "Nota da cópia"), window.scriptorium.setMarked(45001003, true),
      ...["um", "ausente"].map((work) => window.scriptorium.saveHighlight({ id: work, work, refStart: 45001001, refEnd: 45001001, quote: "Texto", before: "", after: " um", color: "yellow", note: "" }, [])),
    ]).then(() => true)`);
    before = await mine(evaluate);
    await open(app);
    assert.deepEqual(await texts(evaluate, ".backup .source"), ["Você ainda não guardou nenhuma cópia."]);
    await evaluate(`document.querySelector(".backup .outlined").click()`);
    await until(`document.querySelector(".backup .strip")?.textContent === "Cópia guardada, com 1 nota, 2 grifos e 1 fita."`);
    assert.match((await texts(evaluate, ".backup .source"))[0], /^Última cópia: .+, às \d\d:\d\d\.$/);
  }, env);
  const to = join(root, "copia-para");
  seed(to);
  await withApp(to, async (app) => {
    const { until, evaluate } = app;
    const restore = async () => {
      await evaluate(`document.querySelector(".backup .plain").click()`);
      await until(`document.activeElement === document.querySelector("#restore-title")`);
    };
    await open(app);
    await restore();
    // Cancelar não muda nada.
    await evaluate(`document.querySelector(".backup .review .plain").click()`);
    await until(`!document.querySelector(".backup .review")`);
    assert.deepEqual(await mine(evaluate), { annotations: [], highlights: [] });
    await restore();
    assert.ok((await texts(evaluate, ".backup .review p"))[0].endsWith("Aqui, hoje: 0 notas, 0 grifos e 0 fitas."));
    await evaluate(`document.querySelector(".backup .review .outlined").click()`);
    await until(`document.querySelector(".backup .strip")?.textContent.startsWith("Cópia restaurada. 1 grifo é de uma Bíblia")`);
    assert.deepEqual(await mine(evaluate), before);
    // O texto por trás já mostra tudo, sem reabrir.
    await evaluate(`document.querySelector(".back").click()`);
    await until(`document.querySelector(".verse mark") && document.querySelector('[data-bcv="45001002"] .has-note, [data-bcv="45001002"].has-note') && document.querySelector('[data-bcv="45001003"] .flag[aria-pressed=true]')`);
    // Um arquivo estragado não muda nada.
    writeFileSync(file, "{");
    await evaluate(`document.querySelector(".settings-button").click()`);
    await until(`document.querySelector(".backup .source")`);
    await evaluate(`document.querySelector(".backup .plain").click()`);
    await until(`document.querySelector('.backup .strip[data-failed="true"]')?.textContent.includes("incompleto")`);
    assert.deepEqual(await mine(evaluate), before);
  }, env);
}

/** Escrever com o estudo ao lado, citar, reabrir, levar na cópia e remover. */
async function sermons() {
  const folder = join(root, "sermao"), file = join(root, "Estudo de Romanos.md"), copy = join(root, "copia-sermao.json");
  seed(folder);
  writeFileSync(file, "## Romanos 1\n\nO capítulo.\n\n## 1:2\n\nSobre o dois; veja 2:1.");
  const tools = ({ evaluate, send }) => ({
    click: (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`),
    texts: (query) => evaluate(`[...document.querySelectorAll(${JSON.stringify(query)})].map((e) => e.innerText.trim())`),
    type: (text) => send("Input.insertText", { text }),
  });
  const openList = async ({ evaluate, until }) => {
    await evaluate(`document.querySelector(".notes-button").click()`);
    await until(`document.querySelector("#notes-tab-sermons")`);
    await evaluate(`document.querySelector("#notes-tab-sermons").click()`);
    await until(`document.querySelector("#notes-panel .add-files")`);
  };
  await withApp(folder, async (app) => {
    const { until, evaluate, press } = app;
    const { click, texts, type } = tools(app);
    const stored = () => evaluate(`window.scriptorium.listSermons().then(([first]) => first && window.scriptorium.getSermon(first.id)).then((found) => found && { ...found, body: JSON.parse(found.body).content })`);
    await until(`document.querySelectorAll(".verse").length === 3`);
    await click('.verse button[value="45001003"]');
    await click(".library-button");
    await click("#library-tab-material");
    await until(`document.querySelector(".add-files")`);
    await click(".add-files");
    await until(`document.querySelectorAll(".works li").length === 1`);
    await openList(app);
    await click("#notes-panel .add-files");
    await until(`document.activeElement?.matches(".draft-title")`);
    // Um sermão em que nada foi escrito não fica na lista.
    assert.equal(await stored(), undefined);
    await type("A graça");
    await press("Enter");
    await until(`document.activeElement?.matches(".draft-text")`);
    await type("Primeira frase.");
    await click(".draft-base");
    const field = ".passage-picker:popover-open input", confirm = ".passage-picker:popover-open .ob-main";
    await until(`document.activeElement?.matches(${JSON.stringify(field)})`);
    await type("lugar nenhum");
    await press("Enter");
    await until(`document.querySelector(${JSON.stringify(field)}).getAttribute("aria-invalid") === "true"`);
    // Esc fecha o seletor, não o sermão.
    await press("Escape");
    await until(`!document.querySelector(".passage-picker:popover-open") && document.querySelector(".sermon-screen")`);
    await click(".draft-base");
    await until(`document.activeElement?.matches(${JSON.stringify(field)})`);
    // Um clique no capítulo o escolhe inteiro; nos versículos, do primeiro ao segundo.
    const book = `[...document.querySelectorAll(".passage-picker:popover-open .books button")].find((e) => e.textContent === "Romanos").click()`;
    await evaluate(book);
    await until(`document.querySelector(${JSON.stringify(confirm)}).textContent === "Usar Romanos"`);
    await click(".passage-picker:popover-open .chapters button");
    await until(`document.querySelector(${JSON.stringify(confirm)}).textContent === "Usar Romanos 1" && document.querySelectorAll(".passage-picker:popover-open .verse-list button").length === 32`);
    await click('.passage-picker:popover-open [aria-label="Versículo 2"]');
    await until(`document.querySelector(${JSON.stringify(confirm)}).textContent === "Usar Romanos 1:2"`);
    await click('.passage-picker:popover-open [aria-label="Versículo 1"]');
    await until(`document.querySelector(${JSON.stringify(confirm)}).textContent === "Usar Romanos 1:1–2" && document.querySelectorAll(".passage-picker:popover-open .verse-list [aria-current]").length === 2`);
    await click(confirm);
    await until(`document.querySelector(".study h2").textContent === "Romanos 1:1–2" && document.querySelectorAll(".sermon-text li").length === 2`);
    // Um versículo inteiro, pelo botão.
    await click('.sermon-text button[value="45001002"]');
    await until(`document.querySelector(".cite")`);
    await click(".cite");
    await until(`document.querySelector(".draft-text blockquote button")?.textContent === "Romanos 1:2 · Obra um" && document.activeElement?.matches(".draft-text")`);
    await type("Depois da citação.");
    // Um trecho do material, pela seleção.
    await click("#tab-comments");
    await until(`document.querySelector(".comment [aria-current] p, .comment [aria-current] + * p")`);
    await evaluate(`(() => { const node = document.querySelector(".comment [aria-current] p, .comment [aria-current] + * p").firstChild; getSelection().setBaseAndExtent(node, 0, node, 12); })()`);
    await until(`document.querySelector(".cite-bar")`);
    await click(".cite-bar");
    await until(`document.querySelectorAll(".draft-text blockquote").length === 2 && !document.querySelector(".cite-bar")`);
    assert.deepEqual(await texts(".draft-text > *"), ["Primeira frase.", "Texto um 45001002\n\nRomanos 1:2 · Obra um", "Depois da citação.", "Sobre o dois\n\nEstudo de Romanos · Romanos 1:2", ""]);
    // As fontes voltam ao original; outra passagem se consulta sem sair do sermão.
    await click(".draft-text blockquote button");
    await until(`document.querySelector('.sermon-text li[aria-current="true"] button').value === "45001002"`);
    await evaluate(`document.querySelectorAll(".draft-text blockquote button")[1].click()`);
    await until(`document.querySelector(".study .comment a")`);
    await click(".study .comment a");
    await until(`document.querySelector(".study h2").textContent === "Romanos 2" && document.querySelector('.sermon-text li[aria-current="true"]')`);
    await click(".sermon-text-head > button:last-child");
    await until(`document.querySelector(".study h2").textContent === "Romanos 1:1–2"`);
    // Outra tela se abre por cima e devolve ao sermão; Esc no meio da escrita não o fecha.
    await click(".library-button");
    await until(`document.querySelector(".back span").textContent === "Voltar ao sermão"`);
    await click(".back");
    await until(`document.querySelector(".back span").textContent === "Voltar ao texto"`);
    await evaluate(`document.querySelector(".draft-text").focus()`);
    await press("Escape");
    await press("b", process.platform === "darwin" ? 4 : 2);
    await type("forte");
    await until(`document.querySelector(".draft-text strong")?.textContent === "forte" && document.querySelector(".draft-tools p").textContent === "Salvo"`);
    const { title, refStart, refEnd, body } = await stored();
    assert.deepEqual([title, refStart, refEnd, body.map(({ type }) => type)], ["A graça", 45001001, 45001002, ["paragraph", "citation", "paragraph", "citation", "paragraph"]]);
    // Pregar: só o texto por cima de tudo, com a letra e o tempo próprios.
    await click(".preach-button");
    await until(`document.querySelector(".preach[open]") && document.activeElement?.matches(".preach-page")`);
    assert.deepEqual(await texts(".preach h1, .preach-base, .preach-text cite"), ["A graça", "Romanos 1:1–2", "Romanos 1:2 · Obra um", "Estudo de Romanos · Romanos 1:2"]);
    assert.equal(await evaluate(`document.querySelectorAll(".preach-page button").length`), 0);
    const letter = () => evaluate(`parseFloat(getComputedStyle(document.querySelector(".preach article")).fontSize)`);
    assert.equal(await letter(), 32);
    for (let i = 0; i < 6; i++) await click(".preach .outlined:last-child");
    await until(`document.querySelector(".preach .outlined:last-child").getAttribute("aria-disabled") === "true"`);
    assert.equal(await letter(), 64);
    // Os atalhos do app não valem aqui.
    await press("g", process.platform === "darwin" ? 4 : 2);
    await press("End");
    await until(`document.querySelector(".preach-page").scrollTop > 200 && document.querySelector('.preach [role="timer"]').textContent !== "00:00" && !document.querySelector(":popover-open")`);
    await wait(300);
    // Diminuir a letra não perde a frase; fechar sem querer e reabrir, nem ela nem o tempo.
    const top = `(() => { const page = document.querySelector(".preach-page"); return [...document.querySelector(".preach-text").children].findIndex((e) => e.offsetTop + e.offsetHeight > page.scrollTop + 1); })()`;
    const at = await evaluate(top);
    await click(".preach .outlined");
    await until(`parseFloat(getComputedStyle(document.querySelector(".preach article")).fontSize) === 56 && ${top} === ${at}`);
    await press("Escape");
    await until(`!document.querySelector(".preach") && document.querySelector(".sermon-screen")`);
    await click(".preach-button");
    await until(`document.querySelector(".preach[open]") && ${top} === ${at} && document.querySelector('.preach [role="timer"]').textContent !== "00:00"`);
    await click(".preach-end");
    await until(`!document.querySelector(".preach")`);
    // "/" cita sem sair do texto: um versículo do sermão, outra tradução, outra passagem.
    const menu = ".slash-menu [role=option]";
    const quotes = () => evaluate(`[...document.querySelectorAll(".draft-text blockquote button")].map((e) => e.textContent)`);
    await evaluate(`document.querySelector(".draft-text").focus()`);
    await press("End", process.platform === "darwin" ? 0 : 2);
    if (process.platform === "darwin") await press("ArrowDown", 4);
    await press("Enter");
    await type("e/ou");
    await wait(150);
    assert.equal(await evaluate(`document.querySelector(".slash-menu")`), null);
    await type(" /");
    await until(`document.querySelectorAll(${JSON.stringify(menu)}).length === 2`);
    await press("Escape");
    await until(`!document.querySelector(".slash-menu") && document.querySelector(".sermon-screen") && document.activeElement?.matches(".draft-text")`);
    await type("3");
    await wait(150);
    assert.equal(await evaluate(`document.querySelector(".slash-menu")`), null);
    await type(" /3");
    await until(`document.querySelectorAll(${JSON.stringify(menu)}).length === 2 && document.querySelector(".draft-text").getAttribute("aria-activedescendant") === "slash-0"`);
    await press("ArrowDown");
    await until(`document.querySelector('.slash-menu [aria-selected="true"]').innerText.startsWith("Obra dois")`);
    await press("Enter");
    await until(`!document.querySelector(".slash-menu") && document.querySelectorAll(".draft-text blockquote").length === 3`);
    assert.equal((await quotes()).at(-1), "Romanos 1:3 · Obra dois");
    // Enter antes de o texto chegar vale quando ele chega.
    await type("/rm 2:1");
    await press("Enter");
    await until(`document.querySelectorAll(".draft-text blockquote").length === 4`);
    assert.equal((await quotes()).at(-1), "Romanos 2:1 · Obra um");
    // Uma palavra em grego, no meio da frase.
    await type("Chamado /1:2 grego");
    await until(`document.querySelector(".slash-menu b")?.textContent === "Παῦλος"`);
    await press("Enter");
    await until(`document.querySelector(".draft-text .original")`);
    await type(", o apóstolo.");
    await until(`document.querySelector(".draft-text > p:last-child").textContent === "Chamado Παῦλος (Paulos), o apóstolo."`);
    await click(".draft-text .original button");
    await until(`document.querySelector(".word-panel .form")?.textContent === "Παῦλος"`);
    await click(".cite-word");
    await until(`document.querySelectorAll(".draft-text .original").length === 2`);
    await click(".preach-button");
    await until(`document.querySelector(".preach[open]")`);
    assert.equal(await evaluate(`document.querySelector(".preach-text > p:last-child").textContent`), "Chamado Παῦλος (Paulos), o apóstolo. Παῦλος (Paulos)");
    assert.equal(await evaluate(`document.querySelectorAll(".preach-page button").length`), 0);
    await click(".preach-end");
    await until(`!document.querySelector(".preach") && document.querySelector(".draft-tools p").textContent === "Salvo"`);
    // Word e PDF, com o texto, as fontes das citações e o grego.
    for (const [index, kind] of [[1, "docx"], [2, "pdf"]]) {
      await click(".export-button");
      await until(`document.querySelector("#export-menu:popover-open")`);
      await click(`#export-menu button:nth-child(${index})`);
      const began = Date.now();
      await until(`document.querySelector(".exported b")?.textContent === "A graça.${kind}"`);
      console.log(`Exportar em ${kind}: ${Date.now() - began} ms`);
      const bytes = new Uint8Array(readFileSync(join(root, `A graça.${kind}`)));
      const all = kind === "docx" ? strFromU8(unzipSync(bytes)["word/document.xml"]) : JSON.stringify((await openFile({ name: "a.pdf", bytes })).document);
      for (const part of ["A graça", "Texto dois 45001003", "Obra dois", "Chamado", "(Paulos)"]) assert.ok(all.includes(part), `${kind} sem “${part}”`);
      await click(".exported .link:last-child");
      await until(`!document.querySelector(".exported")`);
    }
    // A leitura continua onde estava.
    await click(".back");
    await until(`!document.querySelector(".sermon-screen") && document.querySelector(".verse.selected").dataset.bcv === "45001003" && document.querySelector(".study h2").textContent === "Romanos 1:3"`);
    await evaluate(`window.scriptorium.saveBackup()`);
  }, { SCRIPTORIUM_IMPORT_FILE: file, SCRIPTORIUM_BACKUP_FILE: copy, SCRIPTORIUM_EXPORT_DIR: root });
  await withApp(folder, async (app) => {
    const { until } = app;
    const { click, texts } = tools(app);
    await until(`document.querySelectorAll(".verse").length === 3`);
    await openList(app);
    await until(`document.querySelector(".sermons li")`);
    assert.deepEqual(await texts(".sermons .sermon-name"), ["A graça\nRomanos 1:1–2 · editado hoje"]);
    await click(".sermons .read");
    await until(`document.querySelectorAll(".draft-text blockquote").length === 4 && document.querySelectorAll(".draft-text .original").length === 2 && document.querySelector(".draft-title").value === "A graça" && document.querySelectorAll(".sermon-text li").length === 2`);
    // Cada fonte abre a sua: citações seguidas, a primeira já no começo do texto.
    const quote = (bcv) => ({ type: "citation", attrs: { citation: { kind: "bible", text: "Texto", work: "um", title: "Obra um", author: "", refStart: bcv, refEnd: bcv } } });
    const quotes = { id: "seguidas", title: "Seguidas", refStart: 45001001, refEnd: 45001003, body: JSON.stringify({ type: "doc", content: [quote(45001001), quote(45001003), { type: "paragraph" }] }), updatedAt: Date.now() };
    await app.evaluate(`window.scriptorium.saveSermon(${JSON.stringify(quotes)})`);
    await click(".notes-button");
    await until(`document.querySelectorAll(".sermons li").length === 2`);
    await click(".sermons .read");
    await until(`document.querySelector(".draft-title")?.value === "Seguidas" && document.querySelectorAll(".sermon-text li").length === 3`);
    for (const [index, bcv] of [[1, 45001003], [0, 45001001]]) {
      await app.evaluate(`document.querySelectorAll(".draft-text blockquote button")[${index}].click()`);
      await until(`document.querySelector('.sermon-text li[aria-current="true"] button')?.value === "${bcv}"`);
    }
    await app.evaluate(`window.scriptorium.removeSermon("seguidas")`);
    await click(".notes-button");
    await until(`document.querySelectorAll(".sermons li").length === 1 && document.querySelector(".sermons .work-more")`);
    await click(".sermons .work-more");
    await click(".sermons .work-menu button");
    await until(`document.querySelector(".sermons .confirm")`);
    await click(".sermons .confirm .outlined");
    await until(`!document.querySelector(".sermons") && document.querySelector("#notes-tab-sermons span").textContent === "0"`);
  });
  const other = join(root, "sermao-outro");
  seed(other);
  await withApp(other, async (app) => {
    const { until, evaluate } = app;
    await until(`document.querySelectorAll(".verse").length === 3`);
    await evaluate(`document.querySelector(".settings-button").click()`);
    await until(`document.querySelector(".backup .plain")`);
    // A versão em uso aparece; o endereço dos downloads só abre no clique, fora do app.
    const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    await until(`document.querySelector(".version p")?.textContent === ${JSON.stringify(`Você usa o Scriptorium ${version}.`)}`);
    assert.equal(await evaluate(`document.querySelector(".version button").textContent`), "Ver se há versão nova");
    await evaluate(`document.querySelector(".backup .plain").click()`);
    await until(`document.querySelector(".backup .review p")?.textContent.includes("1 sermão")`);
    await evaluate(`document.querySelector(".backup .review .outlined").click()`);
    await until(`document.querySelector(".backup .strip")`);
    await openList(app);
    await until(`document.querySelector(".sermons b")?.textContent === "A graça"`);
  }, { SCRIPTORIUM_BACKUP_FILE: copy });
}

async function searchAndNotes() {
  const folder = join(root, "busca");
  seed(folder);
  const field = `document.querySelector(".search-field input")`;
  await withApp(folder, async ({ until, evaluate, press, send }) => {
    const type = (text) => send("Input.insertText", { text });
    await until(`document.querySelectorAll(".verse").length === 3`);
    // Focar a busca mantém o texto; digitar mostra os resultados; apagar ou voltar traz o texto.
    await press("f", 4);
    await until(`document.activeElement === ${field}`);
    assert.equal(await evaluate(`!!document.querySelector(".screen")`), false);
    await type("obra");
    await until(`document.querySelector(".screen")`);
    await evaluate(`document.querySelector(".back").click()`);
    await until(`!document.querySelector(".screen") && document.querySelector('[aria-label="Próximo capítulo"]')`);
    await evaluate(`${field}.focus()`);
    await evaluate(`${field}.select()`);
    await type("texto");
    await until(`document.querySelector(".results li")`);
    await evaluate(`document.execCommand("selectAll") && document.execCommand("delete")`);
    await until(`!document.querySelector(".screen") && document.activeElement === ${field}`);
    // Enter vai ao endereço.
    await type("rm 1 2");
    await until(`document.querySelector(".go-to")?.textContent === "Ir para Romanos 1:2"`);
    await press("Enter");
    await until(`!document.querySelector(".screen") && document.querySelector(".study h2").textContent === "Romanos 1:2"`);
    // A nota se guarda a cada tecla, e o texto mostra a fita e o lápis.
    await evaluate(`document.querySelector("#tab-note").click()`);
    await until(`document.querySelector("#note")`);
    await evaluate(`document.querySelector("#note").focus()`);
    await type("Sobre a Graça");
    await type(" e a paz");
    await until(`document.querySelector(".note-field [role=status]").textContent === "Salvo"`);
    await evaluate(`document.querySelector(".mark-verse").click()`);
    await until(`document.querySelector(".selected .flag[aria-pressed=true]") && document.querySelector(".selected .has-note")`);
    // A margem marca outro versículo sem trocar o escolhido.
    await evaluate(`document.querySelector('[data-bcv="45001003"] .flag').click()`);
    await until(`document.querySelectorAll('.flag[aria-pressed=true]').length === 2`);
    assert.equal(await evaluate(`document.querySelector(".study h2").textContent`), "Romanos 1:2");
    await evaluate(`document.querySelector('[data-bcv="45001003"] .flag').click()`);
    // Grifar pelo teclado: uma palavra, depois a cor; o foco volta ao versículo.
    const marks = (query = ".verse mark") => evaluate(`[...document.querySelectorAll(${JSON.stringify(query)})].map((e) => e.dataset.marker + ":" + e.textContent)`);
    await evaluate(`document.querySelector('.verse button[value="45001002"]').focus()`);
    await press("d", 12);
    await until(`document.activeElement.ariaLabel === "Amarelo"`);
    await press("ArrowRight");
    await press("ArrowRight", 8);
    await press("Enter");
    await until(`document.querySelector(".verse mark") && document.activeElement.value === "45001002"`);
    assert.deepEqual(await marks(), ["yellow:Texto um"]);
    // Clicar no grifo abre a barra: outra cor, e uma nota só dele.
    await evaluate(`document.querySelector(".verse mark").click()`);
    await until(`document.querySelector(".highlight-bar")`);
    await evaluate(`document.querySelector('.highlight-bar [data-marker="pink"]').click()`);
    await until(`document.querySelector('.verse mark[data-marker="pink"]')`);
    await evaluate(`[...document.querySelectorAll(".highlight-bar button")].find((e) => e.textContent === "Anotar").click()`);
    await until(`document.activeElement.id.startsWith("note-") && !document.querySelector(".highlight-bar")`);
    await type("Do trecho");
    // Esc fecha só a barra, não o estudo.
    await evaluate(`document.querySelector(".verse mark").click()`);
    await until(`document.querySelector(".highlight-bar")`);
    await press("Escape");
    await until(`!document.querySelector(".highlight-bar") && document.querySelector(".study")`);
    // Setas para trocar de capítulo não valem dentro do texto.
    await evaluate(`document.querySelector("#note").focus()`);
    await press("ArrowRight", 1);
    assert.equal(await evaluate(`document.querySelector("h1").textContent`), "Romanos 1");
    // A nota aparece na busca, sem acento e por parte da palavra.
    await evaluate(`${field}.focus()`);
    await evaluate(`${field}.select()`);
    await type("grac");
    await until(`document.querySelector(".results mark")?.textContent === "Graça"`);
    await evaluate(`${field}.select()`);
    await type("texto");
    // Um resultado por versículo; as outras traduções abrem embaixo.
    await until(`document.querySelectorAll(".results li").length === 4 && document.querySelectorAll(".results mark").length === 4`);
    await evaluate(`document.querySelector(".also").click()`);
    await until(`document.querySelectorAll(".others mark").length === 1`);
    // Livro, palavra exata e abas mudam a lista sem mudar a busca.
    const head = `document.querySelector(".found-head").innerText.replace(/\\s+/g, " ")`;
    await evaluate(`[...document.querySelectorAll(".found-books button")].find((e) => e.textContent === "Romanos 4").click()`);
    await until(`${head}.startsWith("Romanos 4 versículos")`);
    await evaluate(`document.querySelector(".found-books .part").click()`);
    await until(`${head}.startsWith("Toda a Bíblia 4 versículos")`);
    await evaluate(`${field}.select()`);
    await type("tex");
    await until(`document.querySelectorAll(".results li").length === 4`);
    await evaluate(`document.querySelector(".found-head input").click()`);
    await until(`document.querySelector(".results").innerText.includes("Nenhum resultado para esta busca")`);
    await evaluate(`${field}.focus()`);
    await evaluate(`document.execCommand("selectAll") && document.execCommand("delete")`);
    await until(`!document.querySelector(".screen")`);
    await type("texto");
    await until(`document.querySelectorAll(".results li").length === 4 && !document.querySelector(".found-head input").checked`);
    // Só pelo teclado: do campo ao segundo resultado, de volta ao campo, e abrir.
    await press("ArrowDown");
    await until(`document.activeElement === document.querySelector(".results li button")`);
    await press("ArrowUp");
    await until(`document.activeElement === ${field}`);
    // Enter leva ao primeiro resultado, sem abri-lo.
    await press("Enter");
    await until(`document.activeElement === document.querySelector(".results li button")`);
    await press("ArrowUp");
    await until(`document.activeElement === ${field}`);
    // Um resultado aberto deixa a busca a um clique; voltar ao texto a encerra.
    await evaluate(`document.querySelector(".results li button").click()`);
    await until(`!document.querySelector(".screen")`);
    await evaluate(`${field}.click()`);
    await until(`document.querySelector(".results li")`);
    await evaluate(`${field}.focus()`);
    await press("Escape");
    await until(`!document.querySelector(".screen") && document.activeElement.value === "45001001" && ${field}.value === ""`);
    await evaluate(`document.querySelector('.verse button[value="45001002"]').click()`);
    await until(`document.querySelector(".study h2").textContent === "Romanos 1:2"`);
  });
  await withApp(folder, async ({ until, evaluate, press, send }) => {
    await until(`document.querySelector("#note")?.value === "Sobre a Graça e a paz" && document.querySelector(".selected .flag[aria-pressed=true]")`);
    // O grifo volta com a cor e a nota; removê-lo com nota pede um segundo clique.
    await until(`document.querySelector('.verse mark[data-marker="pink"][data-note]')?.textContent === "Texto um"`);
    await evaluate(`document.querySelector(".note > .outlined").click()`);
    // A lista mostra o texto grifado como na leitura, com as notas embaixo.
    await until(`document.querySelector('.annotated mark[data-marker="pink"][data-note]')?.textContent === "Texto um"`);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(".written textarea")].map((e) => e.value)`), ["Do trecho", "Sobre a Graça e a paz"]);
    assert.equal(await evaluate(`document.querySelectorAll(".annotated li").length`), 1);
    // Tudo se edita ali: cor, nota e marca; o que se remove pode voltar.
    await evaluate(`document.querySelector(".pick-color").click()`);
    await until(`document.querySelector(".annotated .colors")`);
    await evaluate(`document.querySelector(".pick-color").focus()`);
    await press("Escape");
    await until(`document.querySelector(".annotated") && !document.querySelector(".annotated .colors")`);
    await evaluate(`document.querySelector(".pick-color").click()`);
    await until(`document.querySelector(".annotated .colors")`);
    await evaluate(`document.querySelector('.annotated .colors [data-marker="blue"]').click()`);
    await until(`document.querySelector('.annotated mark[data-marker="blue"]')`);
    await evaluate(`document.querySelector(".written textarea").focus()`);
    await evaluate(`document.activeElement.setSelectionRange(99, 99)`);
    await send("Input.insertText", { text: " grifado" });
    await until(`document.querySelector(".written textarea").value === "Do trecho grifado"`);
    await evaluate(`document.querySelector(".remove-note").click()`);
    await until(`!document.querySelector("mark") && document.activeElement.textContent === "Desfazer"`);
    assert.equal((await evaluate(`window.scriptorium.open().then((s) => s.highlights.length)`)), 0);
    await press("Enter");
    await until(`document.querySelector('.annotated mark[data-marker="blue"][data-note]') && document.activeElement.value === "Do trecho grifado"`);
    await evaluate(`[...document.querySelectorAll(".remove-note")].at(-1).click()`);
    await until(`document.querySelector(".removed")?.textContent.startsWith("Nota removida.")`);
    await evaluate(`document.querySelector(".removed button").click()`);
    await until(`!document.querySelector(".removed") && [...document.querySelectorAll(".written textarea")].at(-1).value === "Sobre a Graça e a paz"`);
    await evaluate(`document.querySelector(".unmark").click()`);
    await until(`document.querySelector('.unmark[aria-pressed="false"]')`);
    await evaluate(`document.querySelector(".unmark").click()`);
    await until(`document.querySelector('.unmark[aria-pressed="true"]')`);
    assert.deepEqual(await evaluate(`window.scriptorium.open().then((s) => [s.highlights[0].color, s.highlights[0].note, s.annotations[0].note, s.annotations[0].marked])`), ["blue", "Do trecho grifado", "Sobre a Graça e a paz", true]);
    await press("e", 12);
    await until(`!document.querySelector(".screen")`);
    await evaluate(`document.querySelector(".notes-button").click()`);
    await until(`document.querySelector(".annotated .ribbon")`);
    await evaluate(`document.querySelector(".back").click()`);
    await until(`!document.querySelector(".screen")`);
    await evaluate(`document.querySelector(".remove-highlight").click()`);
    await until(`document.querySelector(".remove-highlight")?.textContent === "Remover com a nota?"`);
    await evaluate(`document.querySelector(".remove-highlight").click()`);
    await until(`!document.querySelector("mark")`);
    await evaluate(`document.querySelector(".note > .outlined").click()`);
    await until(`document.querySelector(".annotated li") && !document.querySelector(".annotated mark")`);
    await evaluate(`document.querySelector(".annotated button").click()`);
    await until(`!document.querySelector(".screen")`);
    await evaluate(`document.querySelector(".mark-verse").click()`);
    await until(`!document.querySelector(".flag[aria-pressed=true]")`);
  });
}

/** Um dicionário Strong inventado, em PDF, com o texto grego e em pedaços como o de verdade. */
function dictionaryPdf(entries) {
  const hex = (text) => [...text].map((letter) => letter.codePointAt(0).toString(16).padStart(4, "0")).join("");
  const put = (text, size, x, y) => `BT /F1 ${size} Tf ${x} ${y} Td <${hex(text)}> Tj ET`;
  const text = entries.flatMap(([number, word, ...senses], i) => {
    const top = 4000 - i * 80;
    return [put(number, 14, 85, top), put(word, 14, 120, top), put("de origem incerta", 12, 85, top - 16), ...senses.map((sense, n) => put(sense, 12, 66, top - 32 - n * 14))];
  }).join("\n");
  const map = "/CIDInit /ProcSet findresource begin begincmap /CMapName /X def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap end";
  const stream = (content) => `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 4100] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    stream(text),
    "<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>",
    "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /X /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 /FontDescriptor 8 0 R >>",
    stream(map),
    "<< /Type /FontDescriptor /FontName /X /Flags 4 /FontBBox [0 0 500 500] /ItalicAngle 0 /Ascent 500 /Descent 0 /CapHeight 500 /StemV 80 >>",
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`;
  return `${file}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

/** Um dicionário em português: de Materiais ao painel da palavra, e de volta ao inglês ao remover. */
async function related() {
  const folder = join(root, "relacionadas");
  seed(folder);
  const library = openLibrary(join(folder, "data", "library.db"));
  // Parte das passagens de Romanos 8:28; uma delas tem três versículos.
  const verses = [1050020, 5008002, 5008003, 5008016, 45005003, 45005004, 45005005, 45008028, 45008030, 45008035, 46002009, 59001012, 60005010, 59001003, 59001004, 60001007, 60001008, 58012006, 24024005, 19046001, 24029011, 65001021, 49001011];
  replaceResource(library, { key: "tres", kind: "bible", title: "Obra tres", language: "pt", license: "", attribution: "", sourceUrl: "", hash: "tres" }, (id) => insertVerses(library, id, verses.map((bcv) => ({ bcv, text: `Passagem ${bcv}` }))));
  library.close();
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 8, verse: 45008028, top: 45008028, columns: ["tres"], study: true, view: "comments", panel: { side: null, below: null } });
  user.close();
  await withApp(folder, async ({ evaluate, until }) => {
    const press = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const texts = (query) => evaluate(`[...document.querySelectorAll(${JSON.stringify(query)})].map((e) => e.textContent)`);
    // Sem nenhum material, a linha já vem aberta, com o convite para a Biblioteca embaixo.
    await until(`document.querySelector(".related li") && document.querySelector(".invite")`);
    assert.deepEqual((await texts(".related li b")).slice(0, 4), ["1 Pedro 5:10", "Tiago 1:12", "Gênesis 50:20", "Romanos 5:3–5"]);
    const total = Number.parseInt((await texts(".reading-bar small"))[0]);
    assert.ok(total > 12, `só ${total} passagens: não testa "Ver as"`);
    assert.equal((await texts(".related li")).length, 10);
    await press(".related > .outlined");
    await until(`document.querySelectorAll(".related li").length === ${total} && document.activeElement?.closest(".related li")`);
    // A prévia não sai do lugar; abrir leva a Bíblia, e a lista espera com a volta.
    await press(".related li:nth-child(4) > button");
    await until(`document.querySelector(".related li:nth-child(4) .go")`);
    assert.equal(await evaluate(`document.querySelector(".related li:nth-child(4) span").textContent`), "Passagem 45005003 Passagem 45005004 Passagem 45005005");
    assert.equal(await evaluate(`document.querySelector(".where-number").textContent`), "8");
    await press(".related li:nth-child(4) .go");
    await until(`document.querySelector(".where-number").textContent === "5" && document.querySelector(".sync .link")?.textContent === "Voltar a 8:28"`);
    await until(`document.querySelector(".related li[aria-current] b")?.textContent === "Romanos 5:3–5"`);
    await press(".related li:nth-child(3) > button");
    await until(`document.querySelector(".related li:nth-child(3) .go")`);
    await press(".related li:nth-child(3) .go");
    await until(`document.querySelector(".where-book").textContent === "Gênesis" && document.querySelector(".related li[aria-current] b")?.textContent === "Gênesis 50:20"`);
    await press(".sync .link");
    await until(`document.querySelector(".where-number").textContent === "8" && !document.querySelector(".sync") && document.querySelector(".study h2").textContent === "Romanos 8:28" && document.querySelector(".related li")`);
    // Seguir a Bíblia deixa a lista e fica onde a pessoa está.
    await press(".related li:nth-child(1) > button");
    await until(`document.querySelector(".related li:nth-child(1) .go")`);
    await press(".related li:nth-child(1) .go");
    await until(`document.querySelector(".sync .quiet") && document.querySelector(".where-book").textContent === "1 Pedro"`);
    await press(".sync .quiet");
    await until(`!document.querySelector(".sync") && document.querySelector(".study h2").textContent === "1 Pedro 5:10"`);
  });
}

/** O arquivo importado fica guardado; quando o leitor melhora, o app o relê sozinho e a tela acompanha. */
async function originals() {
  const folder = join(root, "originais");
  seed(folder);
  const kept = join(folder, "data", "originais");
  const file = join(folder, "Notas.md");
  writeFileSync(file, "# Notas\n\n## Romanos 1:2\n\nLeitura nova.");
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 1, verse: 45001002, top: 45001001, columns: ["um"], study: true, view: "comments", panel: { side: null, below: null } });
  user.close();
  await withApp(folder, async ({ evaluate, until }) => {
    await until(`document.querySelector(".library-button")`);
    const { outcomes } = await evaluate(`window.scriptorium.importCommentaries()`);
    assert.equal(outcomes[0].summary?.title, "Notas");
    assert.equal(readdirSync(kept).length, 1);
  }, { SCRIPTORIUM_IMPORT_FILE: file });
  // Como se uma versão antiga do leitor tivesse gravado outro texto; e o arquivo da pessoa já não existe.
  rmSync(file);
  const library = openLibrary(join(folder, "data", "library.db"));
  library.exec("UPDATE resources SET reader = 0, title = 'Meu nome' WHERE kind = 'commentary'; UPDATE blocks SET text = 'Leitura velha.', text_fold = 'leitura velha.' WHERE kind = 'paragraph'");
  library.close();
  writeFileSync(join(kept, "0".repeat(64)), "de uma obra que já saiu");
  await withApp(folder, async ({ evaluate, until }) => {
    // A releitura pode terminar antes de a tela mostrar o texto antigo.
    await until(`document.querySelector(".comment")?.textContent.includes("Leitura nova.")`);
    assert.equal(await evaluate(`document.querySelector(".reading-bar h3 button").textContent`), "Meu nome");
    assert.equal(readdirSync(kept).length, 1);
    // Remover a obra leva o arquivo.
    await evaluate(`window.scriptorium.open().then(({ commentaries }) => window.scriptorium.removeCommentary(commentaries[0].id))`);
    assert.equal(readdirSync(kept).length, 0);
  });
}

/** Quando o app traz a Almeida corrigida, quem já a tinha recebe o texto novo, com os grifos no lugar. */
async function newAlmeida() {
  const folder = join(root, "almeida-nova");
  seed(folder);
  const library = openLibrary(join(folder, "data", "library.db"));
  // Como se um arquivo anterior a tivesse gravado, com um erro de digitação. Um versículo basta: a troca traz a Bíblia inteira.
  replaceResource(library, { key: "almeida1911", kind: "bible", title: "Almeida 1911", language: "pt", license: "", attribution: "", sourceUrl: "", hash: "anterior" }, (id) =>
    insertVerses(library, id, [{ bcv: 45008025, text: "Mas, se esperamos o que não vemos, esperamo-lo compaciencia." }]));
  library.close();
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 8, verse: 45008025, top: 45008025, columns: ["almeida1911"], study: false, view: "original", panel: { side: null, below: null } });
  saveHighlight(user, { id: "g", work: "almeida1911", refStart: 45008025, refEnd: 45008025, quote: "esperamo-lo compaciencia", before: "vemos, ", after: ".", color: "yellow", note: "" });
  user.close();
  await withApp(folder, async ({ evaluate, until }) => {
    const verse = `document.querySelector('[data-bcv="45008025"]')`;
    await until(verse);
    // Trocar a Bíblia inteira leva alguns segundos, e mais numa máquina lenta.
    for (const limit = Date.now() + 60_000; !(await evaluate(`${verse}?.textContent.includes("com paciência")`)); await wait(250)) assert.ok(Date.now() < limit, "a Almeida não foi atualizada");
    await until(`[...${verse}.querySelectorAll("mark")].map((item) => item.textContent).join("") === "esperamo-lo com paciência"`);
  });
}

/** As notas de uma Bíblia ficam em Materiais, no versículo da chamada, e saem com ela. */
async function bibleNotes() {
  const folder = join(root, "notas-da-biblia");
  seed(folder);
  const file = join(folder, "Minha.html");
  writeFileSync(file, `<h1>Romanos</h1><h2>1</h2><p><sup>1</sup>Um. <sup>2</sup>Dois.<sup><a id="c1" href="#n1">a</a></sup> <sup>3</sup>Três.</p><p id="n1"><a href="#c1">a</a> 1.2 Ou segundo.</p>`);
  await withApp(folder, async ({ evaluate, until, press }) => {
    await until(`document.querySelector(".library-button")`);
    await evaluate(`document.querySelector(".library-button").click()`);
    await until(`document.querySelector(".texts")`);
    await evaluate(`[...document.querySelectorAll(".texts button")].find((item) => item.textContent.includes("Adicionar")).click()`);
    await until(`document.querySelector(".review")?.textContent.includes("1 nota vem junto")`);
    await evaluate(`document.querySelector(".review [type=submit]").click()`);
    await until(`document.querySelector(".notices")?.textContent.includes("1 nota dela ficou em Materiais")`);
    await evaluate(`document.querySelector("#library-tab-material").click()`);
    await until(`document.querySelector(".works")?.textContent.includes("Notas: Minha")`);
    assert.equal(await evaluate(`document.querySelector(".works small").textContent`), "Vem com a Bíblia");
    assert.equal(await evaluate(`document.querySelector(".work-menu").textContent.includes("Remover")`), false);
    await evaluate(`document.querySelector(".works .read").click()`);
    await evaluate(`document.querySelector('[data-bcv="45001002"] button').click()`);
    await until(`document.querySelector(".comment")?.textContent.includes("Ou segundo.")`);
    // Na leitura, o asterisco abre a nota ali mesmo; ele não entra no texto.
    const titles = await evaluate(`[...document.querySelectorAll(".head option")].map(({ value, textContent }) => [value, textContent])`);
    await evaluate(`(() => { const select = document.querySelector(".head select"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(titles.find(([, title]) => title === "Minha")[0])}); select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until(`document.querySelectorAll(".call").length === 1`);
    assert.equal(await evaluate(`document.querySelector('[data-bcv="45001002"] [data-cell]').textContent`), "Dois.");
    await evaluate(`document.querySelector(".call").click()`);
    await until(`document.querySelector(".note-window")?.textContent.includes("Ou segundo.") && document.querySelector(".call").ariaExpanded === "true"`);
    await press("Escape");
    await until(`!document.querySelector(".note-window") && document.activeElement?.matches(".call")`);
    await press("Enter");
    await until(`document.querySelector(".note-window .link")`);
    await evaluate(`document.querySelector(".note-window .link").click()`);
    await until(`!document.querySelector(".note-window") && document.querySelector('.study [aria-current="location"]')?.textContent.includes("Ou segundo.")`);
    // Em Configurações, os asteriscos se desligam.
    const signs = `[...document.querySelectorAll(".setting label")].find((item) => item.textContent.includes("asterisco"))?.querySelector("input")`;
    await evaluate(`document.querySelector('[aria-label="Configurações"]').click()`);
    await until(signs);
    await evaluate(`${signs}.click()`);
    await until(`!document.querySelector(".call")`);
    await evaluate(`${signs}.click()`);
    await until(`document.querySelector(".call")`);
    await evaluate(`document.querySelector(".library-button").click()`);
    await until(`document.querySelector(".works")`);
    await evaluate(`document.querySelector("#library-tab-bible").click()`);
    await until(`document.querySelector('[aria-label="Remover Minha"]')`);
    await evaluate(`document.querySelector('[aria-label="Remover Minha"]').click()`);
    await until(`document.querySelector(".own .confirm")`);
    await evaluate(`document.querySelector(".own .confirm button").click()`);
    await until(`!document.querySelector('[aria-label="Remover Minha"]')`);
    await evaluate(`document.querySelector("#library-tab-material").click()`);
    await until(`!document.querySelector(".works") && document.querySelector("#library-panel").textContent.includes("Traga os seus comentários")`);
  }, { SCRIPTORIUM_BIBLE_FILE: file });
}

/** Tocar numa palavra com número Strong: a janelinha, o estudo dela e as mesmas palavras ao ler outra Bíblia. */
async function strongWords() {
  const folder = join(root, "palavras-strong");
  seed(folder);
  const library = openLibrary(join(folder, "data", "library.db"));
  const mark = (start, end, strongId) => ({ start, end, strongId });
  replaceResource(library, { key: "numerada", kind: "bible", title: "Numerada", language: "pt", license: "", attribution: "", sourceUrl: "", hash: "n" }, (id) =>
    insertVerses(library, id, [
      { bcv: 1001001, text: "Deus criou.", strong: [mark(5, 10, "H1254")] },
      { bcv: 45001001, text: "Sem número." },
      { bcv: 45001002, text: "Paulo, amou a Deus.", strong: [mark(0, 5, "G3972"), mark(7, 11, "G0025"), mark(14, 18, "G2316")] },
      { bcv: 45001003, text: "Amai uns aos outros.", strong: [mark(0, 4, "G0025")] },
    ]),
  );
  replaceResource(library, { key: "segunda", kind: "bible", title: "Segunda", language: "pt", license: "", attribution: "", sourceUrl: "", hash: "s" }, (id) =>
    insertVerses(library, id, [1, 2, 3].map((verse) => ({ bcv: 45001000 + verse, text: "Graça.", strong: [mark(0, 5, "G5485")] }))),
  );
  library.close();
  // Sem sessão guardada, abriria em Gênesis.
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 1, verse: 45001002, top: null, columns: ["um"], study: true, view: "original", material: null, panel: { side: null, below: null } });
  saveHighlight(user, { id: "g", work: "numerada", refStart: 45001002, refEnd: 45001002, quote: "a Deus", before: "Paulo, amou ", after: ".", color: "yellow", note: "" });
  user.close();
  await withApp(folder, async ({ evaluate, until, send, press }) => {
    await until(`document.querySelectorAll(".verse").length === 3`);
    const read = (title) => evaluate(`(() => { const select = document.querySelector(".head select"); const value = [...select.options].find(({ textContent }) => textContent === "${title}").value; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, value); select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    const word = (text) => `[...document.querySelectorAll('[data-bcv="45001002"] .strong')].find((item) => item.textContent === "${text}")`;
    const study = `document.querySelector(".word-panel")`;
    assert.equal(await evaluate(`document.querySelectorAll(".strong").length`), 0);
    await evaluate(`[...document.querySelectorAll(".head button")].find((item) => item.getAttribute("aria-label")?.startsWith("Fechar"))?.click()`);
    await read("Numerada");
    await until(`document.querySelectorAll(".strong").length === 4`);
    assert.equal(await evaluate(`document.querySelector('[data-bcv="45001002"] [data-cell]').textContent`), "Paulo, amou a Deus.");

    // A faixa e o painel da palavra começam onde começa o texto, também com a barra de rolagem do Windows.
    const start = `(() => { const text = document.querySelector(".verse [data-cell]").getBoundingClientRect().left; const strip = document.querySelector(".word-strip > span, .word-head"); return Math.abs(strip.getBoundingClientRect().left + parseFloat(getComputedStyle(strip).paddingLeft) - text); })()`;
    await until(`document.querySelector(".word-strip") && ${start} <= 1`);
    // Duas traduções ocupam mais largura, e o começo muda junto.
    await evaluate(`[...document.querySelectorAll(".head button")].find(({ textContent }) => textContent.trim() === "Comparar").click()`);
    await until(`document.querySelector(".columns-2")`);
    for (const width of [1900, 1200]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 860, deviceScaleFactor: 1, mobile: false });
      await until(`innerWidth === ${width} && ${start} <= 1`);
    }
    await send("Emulation.clearDeviceMetricsOverride");
    await evaluate(`[...document.querySelectorAll(".head button")].findLast((item) => item.getAttribute("aria-label")?.startsWith("Fechar")).click()`);
    await until(`document.querySelector(".columns-1") && ${start} <= 1`);

    // Aberto, o X fica tão longe da direita quanto o texto da esquerda.
    await evaluate(`document.querySelector(".word-strip").click()`);
    await until(`(() => { const panel = document.querySelector(".word-panel")?.getBoundingClientRect(); const icon = document.querySelector(".close-word path")?.getBoundingClientRect(); return panel && icon && Math.abs(panel.right - icon.right - (document.querySelector(".verse [data-cell]").getBoundingClientRect().left - panel.left)) <= 3 + parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--scrollbar") || 0); })()`);
    await evaluate(`document.querySelector(".close-word").click()`);

    // Com o mouse de verdade: parar abre a janelinha, sair fecha.
    // Antes, o estudo termina de abrir: a palavra ainda pode mudar de lugar.
    await until(`document.querySelector(".word-strip")`);
    await wait(300);
    const { x, y } = await evaluate(`(() => { const box = ${word("amou")}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
    // O cursor do computador pode estar sobre a janela e disputar com o do teste: só o do teste vale.
    await evaluate(`(() => {
      window.onlyTest = (event) => Math.hypot(event.clientX - ${x}, event.clientY - ${y}) > 2 && event.stopImmediatePropagation();
      for (const type of ["pointerover", "pointerleave"]) addEventListener(type, window.onlyTest, true);
    })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x - 1, y });
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await until(`document.querySelector(".strong-tip")?.textContent.includes("ἀγαπάω")`);
    // Sem dicionário, ela diz como a palavra foi traduzida.
    assert.match(await evaluate(`document.querySelector(".strong-tip").textContent`), /Traduzida como (amou, Amai|Amai, amou).*2 vezes/);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`!document.querySelector(".strong-tip") && ${study}?.textContent.includes("Como foi traduzida")`);
    await evaluate(`["pointerover", "pointerleave"].forEach((type) => removeEventListener(type, window.onlyTest, true))`);
    await until(`${word("amou")}.dataset.chosen === "true" && document.querySelectorAll("[data-chosen]").length === 1`);
    assert.equal(await evaluate(`document.querySelector(".word-panel .form").textContent`), "ἀγαπάω");
    assert.ok(await evaluate(`${study}.textContent.includes("adicione um dicionário Strong") && !!document.querySelector(".study")`), "a palavra tirou o estudo da tela");
    // As contagens, o filtro por forma e a lista, com a palavra marcada.
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(".counts button")].map((item) => item.innerText.replace(/\\s+/g, " "))`), ["2 no capítulo", "2 em Romanos", "2 na Numerada"]);
    await evaluate(`[...document.querySelectorAll(".renderings button")].find((item) => item.textContent.startsWith("Amai")).click()`);
    await until(`document.querySelectorAll(".occurrences li").length === 1 && document.querySelector(".occurrences mark").textContent === "Amai"`);
    await evaluate(`document.querySelector(".uses .renderings button").click()`);
    await until(`document.querySelectorAll(".occurrences li").length === 2 && document.querySelector("#verses-title").textContent === "2 vezes em Romanos"`);
    await evaluate(`document.querySelector(".occurrences li:last-child button").click()`);
    await until(`document.querySelector(".stepper")?.textContent === "Versículo 2 de 2" && document.querySelector('[data-bcv="45001003"] [data-chosen]')?.textContent === "Amai"`);
    await evaluate(`document.querySelector(".trail-links .link").click()`);
    await until(`${word("amou")}.dataset.chosen === "true" && document.querySelector(".show-words")`);

    // Grifada, a palavra continua abrindo o original; com ela já aberta, ou fora dela, o clique é do grifo.
    const bar = `document.querySelector('.highlight-bar[aria-label="Grifo"]')`;
    await until(`${word("Deus")}.closest("mark")`);
    await evaluate(`${word("Deus")}.click()`);
    await until(`${word("Deus")}.dataset.chosen === "true" && document.querySelector(".word-panel .form").textContent === "θεός"`);
    assert.equal(await evaluate(`!!${bar}`), false, "o grifo tomou o clique da palavra");
    await evaluate(`${word("Deus")}.click()`);
    await until(bar);
    await press("Escape");
    await until(`!${bar}`);
    await evaluate(`${word("Deus")}.closest("mark").click()`);
    await until(bar);
    await press("Escape");
    await until(`!${bar}`);

    await evaluate(`document.querySelector(".show-words").click()`);
    await until(`document.querySelector(".words")`);
    // Escolher no painel marca no texto, e o grego instalado diz a forma exata.
    await evaluate(`[...document.querySelectorAll(".words button")].find((item) => item.textContent === "Paulo").click()`);
    await until(`${word("Paulo")}.dataset.chosen === "true"`);
    assert.ok(await evaluate(`document.querySelector(".exact").textContent.includes("Παῦλος, ")`));
    const swap = (label) => evaluate(`[...document.querySelectorAll(".words-source .link")].find((item) => item.textContent === "${label}").click()`);
    await swap("Ver todas em grego");
    await until(`document.querySelector(".words").lang === "grc"`);
    await swap("Ver em português");
    await until(`document.querySelector(".words").lang === "pt"`);

    // Com outra Bíblia numerada ao lado, o estudo é o da coluna clicada, mesmo que a primeira não tenha a palavra.
    await evaluate(`[...document.querySelectorAll(".head button")].find((item) => item.textContent.includes("Comparar")).click()`);
    await until(`document.querySelectorAll(".head select").length === 2`);
    await evaluate(`(() => { const select = document.querySelectorAll(".head select")[1]; const value = [...select.options].find(({ textContent }) => textContent === "Segunda").value; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, value); select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until(`${word("Graça")}`);
    await evaluate(`${word("Graça")}.click()`);
    await until(`document.querySelector(".word-panel .form")?.textContent === "χάρις"`);
    await evaluate(`document.querySelector('.show-words[aria-expanded="false"]')?.click()`);
    await until(`document.querySelector(".words-source")?.textContent === "Romanos 1:2 · Segunda " + "Ver todas em grego" && document.querySelector('.words [aria-pressed="true"]')?.textContent === "Graça"`);
    await evaluate(`${word("amou")}.click()`);
    await until(`document.querySelector(".word-panel .form")?.textContent === "ἀγαπάω"`);
    await evaluate(`document.querySelector('.show-words[aria-expanded="false"]')?.click()`);
    await until(`document.querySelector('.words [aria-pressed="true"]')?.textContent === "amou"`);
    await evaluate(`[...document.querySelectorAll(".head button")].filter((item) => item.getAttribute("aria-label")?.startsWith("Fechar")).at(-1).click()`);

    // No sermão, "/" oferece estas palavras também no Antigo Testamento, onde não há texto original instalado.
    const words = await evaluate(`window.scriptorium.getStudy(1001001, 0).then((texts) => texts.map(({ words }) => words.map(({ word }) => word)))`);
    assert.deepEqual(words, [["criou"]]);
    await evaluate(`document.querySelector(".notes-button").click()`);
    await until(`document.querySelector("[id^=notes-tab]")`);
    await evaluate(`[...document.querySelectorAll("[id^=notes-tab]")].find((item) => item.textContent.startsWith("Sermões")).click()`);
    await until(`document.querySelector("#notes-panel .add-files")`);
    await evaluate(`document.querySelector("#notes-panel .add-files").click()`);
    await until(`document.querySelector(".draft-text")`);
    await evaluate(`document.querySelector(".draft-text").focus()`);
    await send("Input.insertText", { text: "/gn 1:1" });
    await until(`[...document.querySelectorAll(".slash-menu b")].some((item) => item.textContent === "Uma palavra em hebraico")`);
    await send("Input.insertText", { text: " hebraico cri" });
    await until(`document.querySelectorAll(".slash-menu [role=option]").length === 1 && document.querySelector(".slash-menu b").lang === "hbo" && document.querySelector(".slash-menu [role=option]").textContent.includes("criou")`);
    await press("Enter");
    await until(`/[\\u05d0-\\u05ea]/.test(document.querySelector(".draft-text .original")?.textContent)`);
    await evaluate(`document.querySelector(".notes-button").click()`);
    await until(`!document.querySelector(".sermon-screen")`);
    if (await evaluate(`!!document.querySelector(".screen")`)) await evaluate(`document.querySelector(".notes-button").click()`);
    await until(`!document.querySelector(".screen") && document.querySelector(".verse")`);

    // Um versículo sem número volta ao grego ou ao aviso, e outra Bíblia usa as palavras desta.
    await read("Obra um");
    await until(`!document.querySelector(".strong") && document.querySelector(".word-panel, .word-strip")`);
    await evaluate(`document.querySelector('.word-strip, .show-words[aria-expanded="false"]')?.click()`);
    await until(`document.querySelector(".words-source")?.textContent.includes("Palavras da Numerada")`);
    assert.ok(await evaluate(`document.querySelector(".words-source").textContent.includes("a tradução Obra um não traz")`));
  });
}

/** Um material longo vem aos poucos, sem falhas nem saltos, e a busca acha o que não tem versículo. */
async function longMaterial() {
  const folder = join(root, "longo");
  seed(folder);
  const library = openLibrary(join(folder, "data", "library.db"));
  const lines = (name, count) => Array.from({ length: count }, (_, i) => `${name} ${i + 1}. ${"Texto do autor. ".repeat(12)}`).join("\n\n");
  importCommentary(library, new TextEncoder().encode(`# Longo\n\n## Romanos 1:1\n\n${lines("Um", 300)}\n\n## Romanos 1:2\n\n${lines("Dois", 300)}\n\n## Romanos 1:3\n\nTrês.\n\n## Romanos 1:2\n\nOutra vez.\n\n## Glossário\n\nQuerigma: anúncio.`), "Longo.md");
  library.close();
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 1, verse: 45001002, top: 45001001, columns: ["um"], study: true, view: "comments", panel: { side: null, below: null } });
  user.close();
  await withApp(folder, async ({ evaluate, until, send }) => {
    const bar = `document.querySelector(".sync p")?.textContent`;
    const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    await until(`${bar} === "Acompanha 1:2" && document.querySelector(".other-places")?.textContent === "Outro lugar que fala de 1:2" && document.querySelector(".reading-scroll [data-at]")`);
    const jumps = await evaluate(`(async () => {
      const box = document.querySelector(".reading-scroll"), found = [];
      const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const all = () => [...box.querySelectorAll("[data-at]")];
      for (const by of [500, -500]) for (let i = 0; i < 70; i++) {
        const item = all().find((e) => e.getBoundingClientRect().bottom > 400), at = item.dataset.at, top = item.getBoundingClientRect().top, before = box.scrollTop;
        box.scrollBy(0, by);
        const moved = box.scrollTop - before;
        await frame();
        const now = box.querySelector('[data-at="' + at + '"]');
        if (!now || Math.abs(now.getBoundingClientRect().top - top + moved) > 2) found.push(at);
        if (all().some((e, n, list) => n > 0 && Number(e.dataset.at) !== Number(list[n - 1].dataset.at) + 1)) found.push("falha em " + at);
      }
      return found;
    })()`);
    assert.deepEqual(jumps, [], "o texto saltou ou perdeu um parágrafo ao rolar");
    // Longe do versículo, o caminho de volta; perto, os outros lugares.
    await evaluate(`document.querySelector(".reading-scroll").scrollBy(0, -9000)`);
    await until(`${bar} === "Romanos 1:1" && document.querySelector(".back-to")?.ariaLabel === "Voltar a 1:2"`);
    await click(".back-to");
    await until(`${bar} === "Acompanha 1:2" && document.activeElement?.matches(".reading-scroll")`);
    await click(".other-places");
    await until(`document.querySelector(".comment").textContent.includes("Outra vez.") && document.querySelector(".steps span").textContent === "2 de 2"`);
    await click(".back-to");
    await until(`${bar} === "Acompanha 1:2" && !document.querySelector(".steps")`);
    // O que não fala de um versículo também se acha, e abre no lugar dele, sem mover a Bíblia.
    await evaluate(`document.querySelector(".search-field input").focus()`);
    await send("Input.insertText", { text: "querigma" });
    await until(`document.querySelector(".hits button")`);
    assert.ok(await evaluate(`document.querySelector(".found-books").textContent.includes("Sem versículo 1")`));
    await click(".hits button");
    await until(`!document.querySelector(".screen") && document.querySelector(".comment [aria-current]")?.textContent.startsWith("Querigma") && document.querySelector(".study h2").textContent === "Romanos 1:2"`);
  });
}

async function markings() {
  const folder = join(root, "marcacoes");
  seed(folder);
  const library = openLibrary(join(folder, "data", "library.db"));
  const lines = (name, count) => Array.from({ length: count }, (_, i) => `${name} ${i}, parágrafo de exemplo com texto que ocupa mais de uma linha na coluna do estudo, para rolar.`).join("\n\n");
  importCommentary(library, new TextEncoder().encode(`# Marcado\n\n## Introdução a Romanos\n\n${lines("Abertura", 20)}\n\n## Romanos 1:1-3\n\n${lines("Um", 150)}\n\n## Romanos 2:1\n\n${lines("Dois", 60)}`), "Marcado.md");
  library.close();
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 1, verse: 45001002, top: 45001001, columns: ["um"], study: true, view: "comments", panel: { side: null, below: null } });
  user.close();
  const bar = `document.querySelector(".sync p")?.textContent`;
  /** O parágrafo na linha que se lê, um pouco abaixo do topo. */
  const top = `(() => { const box = document.querySelector(".reading-scroll"), y = box.getBoundingClientRect().top + 4 + Math.max(28, Math.min(118, Math.round(box.clientHeight * 0.18))); return [...box.querySelectorAll("[data-at]")].find((e) => e.getBoundingClientRect().bottom > y)?.textContent.slice(0, 7) ?? ""; })()`;
  const helpers = ({ evaluate, until }) => ({
    click: (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`),
    menu: async () => {
      await evaluate(`document.querySelector(".study-more").click()`);
      await until(`document.querySelector("#study-menu:popover-open .study-slot section")`);
    },
    mark: (text) => evaluate(`[...document.querySelectorAll(".comment [data-at]")].find((e) => e.textContent.startsWith(${JSON.stringify(text)})).querySelector(".paragraph-mark").click()`),
  });
  let stopped;
  await withApp(folder, async (app) => {
    const { evaluate, until, press, send } = app;
    const { click, menu, mark } = helpers(app);
    await until(`${bar} === "Acompanha 1:2"`);
    // Um título aberto na janela pequena continua no topo quando ela cresce, sem mostrar o que vem antes dele.
    const title = `(() => { const box = document.querySelector(".reading-scroll"); const item = [...box.querySelectorAll("[data-at]")].find((e) => e.textContent.startsWith("1:1")); return item && Math.round(item.getBoundingClientRect().top - box.getBoundingClientRect().top); })()`;
    await send("Emulation.setDeviceMetricsOverride", { width: 980, height: 780, deviceScaleFactor: 0, mobile: false });
    await send("Page.reload");
    await wait(300);
    await until(`document.querySelector(".comment [data-at]") && document.querySelector(".reading-scroll").clientHeight < 300 && ${title} === 28`);
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 0, mobile: false });
    await until(`document.querySelector(".reading-scroll").clientHeight > 500`);
    await wait(300);
    assert.equal(await evaluate(title), 28, "a janela cresceu e o título saiu do topo");
    // Abrir num versículo não é ler: não há o que retomar, nem marcas.
    await menu();
    assert.equal(await evaluate(`Boolean(document.querySelector(".resume, .study-slot li"))`), false);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(".contents .numbers button")].map((e) => e.textContent)`), ["Introdução", "1", "2"]);
    // O sumário leva ao capítulo no material, e a Bíblia vai junto; "Voltar" desfaz nos dois.
    await click(".open-contents");
    await until(`document.activeElement?.closest("#contents:popover-open") && document.activeElement.textContent === "1"`);
    await click(".contents .numbers button:last-child");
    await until(`${bar} === "Acompanha capítulo 2" && document.querySelector(".back-to")?.ariaLabel === "Voltar a Romanos 1:2" && !document.querySelector("#contents:popover-open") && document.querySelector(".where-number").textContent === "2"`);
    // Um título abre no topo: o que vem antes dele, como um sumário, não aparece.
    await until(`(() => { const box = document.querySelector(".reading-scroll").getBoundingClientRect(); const first = [...document.querySelectorAll(".reading-scroll [data-at]")].find((e) => e.getBoundingClientRect().bottom > box.top + 2); return first?.textContent === "Romanos 2:1" || first?.textContent === "2:1"; })()`);
    await mark("Dois 1,");
    await until(`document.querySelectorAll(".study-slot li").length === 1`);
    await click(".back-to");
    await until(`${bar} === "Acompanha 1:2" && document.querySelector(".where-number").textContent === "1" && document.querySelector(".study h2").textContent === "Romanos 1:2" && /^(Romanos|Um 0)/.test(${top})`);
    // A introdução abre o capítulo 1, que já está na tela: o versículo escolhido fica.
    await click(".contents .introduction");
    await until(`${bar} === "Introdução" && !document.querySelector(".open-here") && document.querySelector(".study h2").textContent === "Romanos 1:2"`);
    await click(".back-to");
    await until(`${bar} === "Acompanha 1:2"`);
    // Do capítulo 2, a introdução leva a Bíblia ao 1; rolar o material não a move, e "Abrir" a leva ao que se lê.
    await click(".contents .numbers button:last-child");
    await until(`document.querySelector(".where-number").textContent === "2" && ${bar} === "Acompanha capítulo 2"`);
    await click(".contents .introduction");
    await until(`document.querySelector(".where-number").textContent === "1" && ${bar} === "Introdução" && document.querySelector(".back-to").ariaLabel === "Voltar a Romanos 2" && /^(Abertur|Introdu)/.test(${top})`);
    await click(".back-to");
    await until(`document.querySelector(".where-number").textContent === "2" && ${bar} === "Acompanha capítulo 2" && !document.querySelector(".back-to") && /^(Romanos|2:1|Dois 0)/.test(${top})`);
    await evaluate(`document.querySelector(".reading-scroll").scrollTop -= 1500`);
    await until(`${bar} === "Romanos 1:1–3" && document.querySelector(".where-number").textContent === "2"`);
    const kept = await evaluate(top);
    await click(".open-here");
    await until(`${bar} === "Acompanha 1:1" && document.querySelector(".study h2").textContent === "Romanos 1:1"`);
    assert.equal(await evaluate(top), kept, "o material saiu do lugar quando a Bíblia foi até ele");
    await evaluate(`document.querySelector('[data-bcv="45001002"] button').click()`);
    await until(`${bar} === "Acompanha 1:2"`);
    // Na lista, o capítulo já aberto volta ao começo quantas vezes a pessoa clicar, na Bíblia e no material.
    for (const verse of [2, 3]) {
      await evaluate(`document.querySelector('[data-bcv="4500100${verse}"] button').click()`);
      await until(`${bar} === "Acompanha 1:${verse}"`);
      await evaluate(`document.querySelector(".reading-scroll").scrollTop += 900`);
      for (let i = 0; i < 2; i++) {
        await click('.chapters [aria-label="Capítulo 1"]');
        await until(`${bar} === "Acompanha capítulo 1" && /^(Romanos|1:1|Um 0)/.test(${top}) && !document.querySelector(".verse [aria-current]") && document.querySelector(".reader").scrollTop === 0`);
        await evaluate(`document.querySelector(".reading-scroll").scrollTop += 900`);
      }
    }
    await evaluate(`document.querySelector('[data-bcv="45001002"] button').click()`);
    await until(`${bar} === "Acompanha 1:2"`);
    // Do meio do trecho, o sumário volta ao começo do capítulo.
    await click(".contents .numbers button:nth-last-child(2)");
    await until(`${bar} === "Acompanha 1:2" && /^(Romanos|1:1|Um 0)/.test(${top})`);
    await evaluate(`document.querySelector(".reading-scroll").focus()`);
    await press("m");
    await until(`document.querySelectorAll(".study-slot li").length === 2`);
    // Rolar com a roda conta como leitura, e o ponto se guarda sozinho.
    const { x, y } = await evaluate(`(() => { const r = document.querySelector(".reading-scroll").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 2400 });
    await until(`document.querySelector(".reading-scroll").scrollTop > 0 && Number(/Um (\\d+)/.exec(${top})?.[1]) > 5`);
    // Ler para a frente encolhe o topo; voltar um pouco traz a capa. O texto não salta em nenhum dos dois.
    const head = `document.querySelector(".reading-bar").dataset.compact`;
    await until(`${head} === "true" && !document.querySelector(".reading-bar .book-cover").offsetHeight`);
    await wait(700);
    const below = `(() => { const box = document.querySelector(".reading-scroll").getBoundingClientRect(); const e = [...document.querySelectorAll(".comment [data-at]")].find((e) => e.getBoundingClientRect().top > box.top + 160); return { at: e.dataset.at, y: e.getBoundingClientRect().top }; })()`;
    const before = await evaluate(below);
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: -100 });
    await until(`${head} === "false"`);
    await wait(400);
    const moved = await evaluate(`document.querySelector('.comment [data-at="${before.at}"]').getBoundingClientRect().top - ${before.y}`);
    assert.ok(Math.abs(moved - 100) < 3, `o texto saltou ${moved} px ao abrir o topo`);
    // No meio de um parágrafo: no limite entre dois, o app e este teste arredondam para lados diferentes.
    await evaluate(`(() => { const box = document.querySelector(".reading-scroll"), y = box.getBoundingClientRect().top + 4 + Math.max(28, Math.min(118, Math.round(box.clientHeight * 0.18))); const e = [...box.querySelectorAll("[data-at]")].find((e) => e.getBoundingClientRect().bottom > y); box.scrollTop += e.getBoundingClientRect().bottom - y - e.offsetHeight / 2; })()`);
    await wait(900);
    stopped = await evaluate(top);
    // Um parágrafo que encolhe, como quando a letra certa chega depois, não passa a leitura para o seguinte.
    const text = `document.querySelector(".reading-scroll").firstElementChild`;
    await evaluate(`${text}.style.width = "45%"`);
    await wait(400);
    // Duas vezes: a primeira rolagem pode encolher o topo, que muda a linha da leitura.
    for (let i = 0; i < 2; i++) {
      await evaluate(`(() => { const box = document.querySelector(".reading-scroll"), y = box.getBoundingClientRect().top + 4 + Math.max(28, Math.min(118, Math.round(box.clientHeight * 0.18))); const e = [...box.querySelectorAll("[data-at]")].find((e) => e.getBoundingClientRect().bottom > y); box.scrollTop += e.getBoundingClientRect().bottom - y - e.offsetHeight * 0.2; })()`);
      await wait(400);
    }
    const narrow = await evaluate(top);
    await evaluate(`${text}.style.width = ""`);
    await wait(900);
    assert.equal(await evaluate(top), narrow, "o texto encolheu e a leitura mudou de parágrafo");
    stopped = narrow;
  });
  // Reaberto no mesmo texto, volta sozinho ao ponto; as fitas continuam.
  await withApp(folder, async (app) => {
    const { evaluate, until } = app;
    const { click, menu } = helpers(app);
    await until(`document.querySelector(".comment [data-at]") && ${top} === ${JSON.stringify(stopped)}`).catch(async (error) => { throw new Error(`Reabriu em ${await evaluate(top)}. ${error.message}`); });
    // Num computador ocupado, a janela nasce pequena, com o estudo embaixo, e só depois ganha o tamanho dela.
    const size = await evaluate("({ width: innerWidth, height: innerHeight })");
    await app.send("Emulation.setDeviceMetricsOverride", { width: 980, height: 700, deviceScaleFactor: 0, mobile: false });
    await app.send("Page.reload");
    await wait(300);
    await until(`document.querySelector(".comment [data-at]") && ${top} === ${JSON.stringify(stopped)}`);
    const small = await evaluate(`document.querySelector(".reading-scroll").clientHeight`);
    await app.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 0, mobile: false });
    await until(`document.querySelector(".reading-scroll").clientHeight > ${small} + 200`);
    await wait(300);
    assert.equal(await evaluate(top), stopped, "a janela cresceu e a leitura mudou de parágrafo");
    await until(`document.querySelectorAll(".study-slot li").length === 2`);
    await menu();
    assert.equal(await evaluate(`Boolean(document.querySelector(".resume"))`), false, "retomar o lugar em que já se está");
    await click(".study-slot li:last-child .go-mark");
    await until(`${bar} === "Romanos 2:1" && ${top}.startsWith("Dois 1") && document.querySelector('.comment [aria-current] .paragraph-mark[aria-pressed="true"]')`);
    // De lá, Retomar devolve à leitura.
    await menu();
    await until(`document.querySelector(".resume")`);
    await click(".resume .go-mark");
    await until(`${top} === ${JSON.stringify(stopped)}`);
    await menu();
    await click(".study-slot li:last-child .quiet");
    await until(`document.querySelectorAll(".study-slot li").length === 1`);
  });
}

async function studies() {
  const folder = join(root, "estudos");
  const file = join(root, "copia-estudos.json");
  const env = { SCRIPTORIUM_BACKUP_FILE: file };
  seed(folder);
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 1, verse: 45001002, top: 45001001, columns: ["dois", "um"], study: true, view: "comments", panel: { side: null, below: null } });
  user.close();
  const library = openLibrary(join(folder, "data", "library.db"));
  importCommentary(library, new TextEncoder().encode("# Notas\n\n## Romanos 1:2\n\nSobre o dois."), "Notas.md");
  library.close();
  const helpers = ({ evaluate, until }) => ({
    click: (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`),
    texts: (query) => evaluate(`[...document.querySelectorAll(${JSON.stringify(query)})].map((e) => e.textContent)`),
    // Anotações, já na aba Estudos.
    list: async () => {
      await evaluate(`[...document.querySelectorAll(".top button, header button")].find((e) => /Anotações/.test(e.ariaLabel ?? e.textContent)).click()`);
      await until(`document.querySelector("#notes-tab-studies")`);
      await evaluate(`document.querySelector("#notes-tab-studies").click()`);
      await until(`document.querySelector("#notes-panel .save-study")`);
    },
  });
  // O ponto guardado: duas traduções, a aba e o comentário fixado, com a Bíblia no versículo.
  const back = `document.querySelector(".where-number").textContent === "1" && document.querySelector(".study h2")?.textContent === "Romanos 1:2" && document.querySelector(".comment [aria-current]")?.textContent === "1:2" && document.querySelectorAll(".head").length === 2`;
  await withApp(folder, async (app) => {
    const { evaluate, until, press, send } = app;
    const { click, texts, list } = helpers(app);
    await until(`document.querySelector(".comment")`);
    // O material escolhido é guardado com o ponto.
    await click(".reading-bar h3 button");
    await until(`document.querySelector(".material-list")`);
    await click(".material-list section button");
    await until(back);
    await click(".keep-study");
    await until(`document.activeElement?.closest(".study .study-name-form") && document.activeElement.value === "Romanos 1:2"`);
    // Esc desiste do nome, e o painel continua aberto.
    await press("Escape");
    await until(`document.activeElement?.matches(".study-more") && !document.querySelector(".study-name-form")`);
    await click(".keep-study");
    await until(`document.activeElement?.closest(".study-name-form")`);
    await send("Input.insertText", { text: "Promessa" });
    await press("Enter");
    await until(`document.querySelector(".keep p")?.textContent === "Estudo guardado. Ver em Anotações" && document.activeElement?.matches(".keep .link")`);
    await click(".keep .link");
    await until(`document.querySelector("#notes-tab-studies[aria-selected=true]")`);
    assert.deepEqual(await texts(".studies .sermon-name"), ["PromessaRomanos 1:2 · Obra dois e Obra um · Materiais · guardado hoje"]);
    await click(".back");
    // Outro ponto, com outra aba, guardado com o painel fechado.
    await click('.chapters [aria-label="Capítulo 2"]');
    await until(`document.querySelector(".where-number").textContent === "2" && !document.querySelector(".keep")`);
    await click("#tab-note");
    await click('[aria-label="Fechar estudo"]');
    await list();
    await click(".save-study");
    await until(`document.activeElement?.value === "Romanos 2"`);
    await press("Enter");
    await until(`document.querySelectorAll(".studies > li").length === 2 && document.activeElement?.matches(".sermon-name")`);
    await click(".studies > li:nth-child(2) .read");
    await until(`!document.querySelector(".studies") && ${back}`);
    // Andar pela Bíblia não muda o que foi guardado.
    await list();
    await click(".studies > li:nth-child(1) .sermon-name");
    await until(`document.querySelector(".where-number").textContent === "2" && !document.querySelector(".study") && !document.querySelector(".studies")`);
    // Um nome repetido avisa e troca o ponto.
    await list();
    await click(".save-study");
    await until(`document.activeElement?.closest(".study-name-form")`);
    await send("Input.insertText", { text: "romanos 2" });
    await until(`document.querySelector(".study-name-form .ob-main").textContent === "Trocar" && document.querySelector(".study-name-form p").textContent.startsWith("Já existe")`);
    await press("Enter");
    await until(`document.querySelectorAll(".studies > li").length === 2 && document.querySelector(".studies b").textContent === "romanos 2"`);
    // Renomear não aceita um nome já usado.
    await click('[aria-label="Mais opções de romanos 2"]');
    await until(`document.activeElement?.matches(".rename-study")`);
    await click(".rename-study");
    await until(`document.activeElement?.closest(".studies .study-name-form")`);
    await send("Input.insertText", { text: "promessa" });
    await until(`document.querySelector(".studies .ob-main").disabled`);
    await evaluate(`document.activeElement.select()`);
    await send("Input.insertText", { text: "Capítulo dois" });
    await press("Enter");
    await until(`document.querySelector(".studies b").textContent === "Capítulo dois" && document.activeElement?.matches(".work-more")`);
    await click('[aria-label="Mais opções de Capítulo dois"]');
    await until(`document.activeElement?.matches(".rename-study")`);
    await click(".remove-study");
    await until(`document.querySelector(".studies .confirm")`);
    await click(".studies .confirm .outlined");
    await until(`document.querySelectorAll(".studies > li").length === 1 && document.activeElement?.matches(".save-study")`);
    // Vai na cópia de segurança.
    await click(".settings-button");
    await until(`document.querySelector(".backup .source")`);
    await click(".backup .outlined");
    await until(`document.querySelector(".backup .strip")?.textContent === "Cópia guardada, com 0 notas, 0 grifos, 0 fitas e 1 estudo guardado."`);
  }, env);
  await withApp(folder, async (app) => {
    const { until } = app;
    const { click, list } = helpers(app);
    await until(`document.querySelector(".where-number")?.textContent === "2"`);
    await list();
    await click(".studies .read");
    await until(back);
  });
  const other = join(root, "estudos-outro");
  seed(other);
  await withApp(other, async (app) => {
    const { until } = app;
    const { click, list } = helpers(app);
    await until(`document.querySelectorAll(".verse").length === 3`);
    await click(".settings-button");
    await until(`document.querySelector(".backup .source")`);
    await click(".backup .plain");
    await until(`document.querySelector(".backup .review .outlined")`);
    await click(".backup .review .outlined");
    await until(`document.querySelector(".backup .strip")?.textContent.startsWith("Cópia restaurada")`);
    await click(".back");
    await list();
    await click(".studies .read");
    // Aqui não há o comentário: o resto abre, sem nada fixado.
    await until(`document.querySelector(".study h2")?.textContent === "Romanos 1:2" && document.querySelector("#tab-comments[aria-selected=true]") && document.querySelectorAll(".head").length === 2`);
  }, env);
}

/** Um dicionário sem o texto grego: o app diz o que falta e onde baixar. */
async function dictionaryAlone() {
  const folder = join(root, "dicionario-sem-grego");
  seed(folder);
  const library = openLibrary(join(folder, "data", "library.db"));
  library.prepare("DELETE FROM resources WHERE kind = 'original'").run();
  library.close();
  const file = join(root, "strong-sozinho.pdf");
  writeFileSync(file, dictionaryPdf(Array.from({ length: 30 }, (_, i) => [String(100 + i), "λογος logos", "1) palavra"])), "latin1");
  await withApp(folder, async ({ evaluate, until }) => {
    const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const original = async () => {
      await click('.verse button[value="45001002"]');
      await until(`document.querySelector(".word-strip, .word-panel")`);
      if (await evaluate(`Boolean(document.querySelector(".word-strip"))`)) await click(".word-strip");
      await until(`document.querySelector(".missing")`);
      return evaluate(`document.querySelector(".missing").textContent`);
    };
    await until(`document.querySelectorAll(".verse").length === 3`);
    assert.ok((await original()).includes("Veja cada palavra em grego"));
    await click(".library-button");
    await until(`document.querySelector("#library-tab-material")`);
    await click("#library-tab-material");
    await click(".add-files");
    await until(`document.querySelector(".ask")`);
    await evaluate(`[...document.querySelectorAll("button")].find((item) => item.textContent === "Adicionar como dicionário").click()`);
    await until(`document.querySelector(".review [type=submit]")`);
    await click(".review [type=submit]");
    await until(`[...document.querySelectorAll(".texts .strip")].some((item) => item.textContent.includes("Falta o texto grego") && item.querySelector("button"))`);
    await click(".library-button");
    await until(`!document.querySelector(".screen")`);
    const text = await original();
    for (const part of ["Falta o texto grego para usar o seu dicionário", "estão em Romanos 1:2", "Baixar o texto grego"]) assert.ok(text.includes(part), `falta ${part}: ${text}`);
    // Sem conexão, o motivo aparece ali mesmo.
    await click(".missing button");
    await until(`document.querySelector(".missing [role=alert]")?.textContent.includes("conexão") && document.querySelector(".missing button").textContent === "Tentar de novo"`);
  }, { SCRIPTORIUM_IMPORT_FILE: file, SCRIPTORIUM_MIRROR: "http://127.0.0.1:9" });
}

/** Um PDF entra com o aviso de que esse formato falha mais; os outros, sem ele. */
/** Um PDF com páginas de verdade: cada linha tem fonte (F1 comum, F2 negrito), tamanho, altura e texto. */
function bookPdf(pages) {
  const stream = (content) => `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  const font = (name) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    font("Times-Roman"),
    font("Times-Bold"),
    ...pages.flatMap((lines, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      stream(lines.map(([name, size, y, text, x = 50]) => `BT /${name} ${size} Tf ${x} ${y} Td (${text.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n")),
    ]),
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`;
  return `${file}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

/** Corrigir a leitura de um PDF, com ele ao lado, e reencontrar as correções depois. */
async function correcting() {
  const folder = join(root, "corrigir");
  seed(folder);
  const file = join(root, "Notas sobre Romanos.pdf");
  writeFileSync(file, bookPdf([
    [["F2", 16, 520, "ROMANOS 1:1"], ["F1", 11, 490, "Paulo se apresenta como servo antes de se apresentar como ap\xf3stolo,"], ["F1", 11, 476, "e a ordem das palavras n\xe3o \xe9 um acaso."], ["F1", 11, 440, "A carta tem um remetente e um destino."]],
    [["F2", 16, 520, "ROMANOS 1:2"], ["F1", 11, 490, "A promessa vem de antes, pelos profetas, e n\xe3o nasceu com o"], ["F1", 11, 476, "ap\xf3stolo, que s\xf3 a anuncia."], ["F1", 11, 440, "Quem l\xea os profetas reconhece o Filho que eles anunciaram."]],
  ]), "latin1");
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 1, verse: 45001002, top: 45001001, columns: ["um"], study: true, view: "comments", panel: { side: null, below: null } });
  user.close();
  const rows = `[...document.querySelectorAll(".paragraphs > div")].map((item) => [item.querySelector(".verse-of").textContent, item.querySelector("textarea")?.value ?? item.querySelector(":scope > p").textContent])`;
  const count = `document.querySelector('.correct > header [role="status"]').textContent`;
  await withApp(folder, async ({ evaluate, until }) => {
    await until(`document.querySelector(".library-button")`);
    const { outcomes } = await evaluate(`window.scriptorium.importCommentaries()`);
    assert.ok(outcomes[0].summary, JSON.stringify(outcomes));
    // Logo depois de importar, o Conferir leva à correção.
    await evaluate(`document.querySelector(".library-button").click()`);
    await until(`document.querySelector("#library-tab-material")`);
    await evaluate(`document.querySelector("#library-tab-material").click()`);
    await evaluate(`document.querySelector(".add-files").click()`);
    await until(`document.querySelector(".strip [data-check]")`);
    await evaluate(`document.querySelector(".strip [data-check]").click()`);
    await until(`document.querySelector(".check-work .correct-text")`);
    await evaluate(`document.querySelector(".check-work .correct-text").click()`);
    await until(`document.querySelector(".sheet[data-page] .here")`);
  }, { SCRIPTORIUM_IMPORT_FILE: file });
  await withApp(folder, async ({ evaluate, until, press, send }) => {
    const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const button = (text) => evaluate(`[...document.querySelectorAll(".correct button")].find((item) => item.textContent === "${text}").click()`);
    await until(`document.querySelector(".comment")?.textContent.includes("A promessa vem")`);
    await click(".study-more");
    await until(`document.querySelector(".correct-work")`);
    await click(".correct-work");
    // Abre na página do que se lia, com o trecho contornado.
    await until(`document.querySelector('.sheet[data-page="2"] .here')`);
    const before = await evaluate(rows);
    assert.deepEqual(before.map(([verse]) => verse), ["1:1", "1:1", "1:1", "1:2", "1:2", "1:2"]);
    assert.equal(await evaluate(count), "");

    // O texto se edita ali mesmo, e a página acompanha o parágrafo.
    const at = (n) => `.paragraphs > div:nth-child(${n})`;
    await click(`${at(2)} > p`);
    await until(`document.activeElement.matches(".edit textarea") && document.querySelector('.sheet[data-page="1"] .here')`);
    await evaluate(`document.activeElement.setSelectionRange(5, 5)`);
    await send("Input.insertText", { text: " mesmo" });
    await until(`${count} === "1 correção"`);
    await button("Juntar ao próximo");
    await until(`document.querySelectorAll(".paragraphs > div").length === 5`);
    const joined = "Paulo mesmo se apresenta como servo antes de se apresentar como apóstolo, e a ordem das palavras não é um acaso. A carta tem um remetente e um destino.";
    assert.equal((await evaluate(rows))[1][1], joined);
    assert.equal(await evaluate(count), "1 correção");
    // Enter separa; Desfazer volta uma correção por vez.
    await until(`document.activeElement.selectionStart === ${joined.indexOf(" A carta")}`);
    await press("Enter");
    await until(`document.querySelectorAll(".paragraphs > div").length === 6 && document.activeElement.value === "A carta tem um remetente e um destino."`);
    await button("Virar título");
    await until(`document.activeElement.matches(".title")`);
    assert.equal(await evaluate(count), "3 correções");
    await button("Desfazer");
    await until(`${count} === "2 correções" && !document.querySelector(".edit .title")`);

    // O trecho leva junto os parágrafos seguintes que estavam nele.
    await click(`${at(4)} > .verse-of`);
    await until(`document.querySelector(".passage-picker:popover-open .more input")?.checked`);
    await evaluate(`(() => { const field = document.querySelector(".passage-picker:popover-open input[type=text]"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "Rm 1:3"); field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await until(`document.querySelector(".passage-picker:popover-open .ob-main")?.textContent === "Usar Romanos 1:3"`);
    await click(".passage-picker:popover-open .ob-main");
    await until(`${rows}.slice(3).every(([verse]) => verse === "1:3")`);
    await evaluate(`document.querySelector("${at(6)} > .verse-of").click()`);
    await until(`document.querySelector(".passage-picker:popover-open .more .link")`);
    await click(".passage-picker:popover-open .more .link");
    await until(`${rows}[5][0] === "Sem versículo"`);
    // Concluir volta à leitura, já com o texto novo; o que se escrevia vai junto.
    await until(`document.querySelector("${at(6)} textarea")`);
    await evaluate(`(() => { const text = document.querySelector("${at(6)} textarea"); text.focus(); text.setSelectionRange(0, 0); })()`);
    await send("Input.insertText", { text: "Pois " });
    await button("Concluir");
    await until(`!document.querySelector(".screen") && document.querySelector(".comment")?.textContent.includes("Pois Quem lê os profetas")`);
  });
  // O arquivo lido de novo, por uma versão nova do leitor, mantém as correções.
  const library = openLibrary(join(folder, "data", "library.db"));
  library.exec("UPDATE resources SET reader = 0 WHERE kind = 'commentary'; UPDATE blocks SET page = NULL");
  library.close();
  await withApp(folder, async ({ evaluate, until }) => {
    await until(`document.querySelector(".comment")`);
    const work = `window.scriptorium.open().then(({ commentaries }) => commentaries[0].id)`;
    for (const limit = Date.now() + 10_000; !(await evaluate(`${work}.then((id) => window.scriptorium.getWorkBlocks(id, 0, 1)).then(([block]) => block?.page === 1)`)); await new Promise((resolve) => setTimeout(resolve, 50))) assert.ok(Date.now() < limit, "não releu o arquivo");
    const blocks = await evaluate(`${work}.then((id) => window.scriptorium.getWorkBlocks(id, 0, 20)).then((blocks) => blocks.map(({ text, page }) => [page, text]))`);
    assert.equal(blocks.length, 6);
    assert.ok(blocks[1][1].startsWith("Paulo mesmo") && blocks[5][1].startsWith("Pois Quem") && blocks[5][0] === 2);

    // Da Biblioteca também se corrige: abre no que se lia, vai a uma passagem e volta para lá.
    const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const goTo = async (text) => {
      await click(".go-to-passage");
      await until(`document.querySelector(".passage-picker:popover-open .ob-main")`);
      await evaluate(`(() => { const field = document.querySelector(".passage-picker:popover-open input[type=text]"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "${text}"); field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await until(`document.querySelector(".passage-picker:popover-open .ob-main").textContent === "Ir para ${text}"`);
      await click(".passage-picker:popover-open .ob-main");
    };
    await click(".library-button");
    await until(`document.querySelector("#library-tab-material")`);
    await click("#library-tab-material");
    await click(".work-more");
    await until(`document.querySelector(".work-menu:popover-open .correct-text")`);
    await click(".work-menu .correct-text");
    await until(`document.querySelector('.sheet[data-page] .here')`);
    await goTo("Romanos 1:1");
    await until(`document.querySelector('.sheet[data-page="1"] .here')`);
    await goTo("Marcos 2:1");
    await until(`document.querySelector(".correct").textContent.includes("Este material não fala de Marcos 2:1.")`);
    await click(".correct > header .ob-main");
    await until(`document.querySelector(".works") && !document.querySelector(".correct") && document.activeElement.matches(".work-more")`);
  });
}

/** O texto de uma Bíblia se corrige por versículo, e a capa de um material se troca. */
async function correctingBible() {
  const folder = join(root, "corrigir-biblia");
  seed(folder);
  const library = openLibrary(join(folder, "data", "library.db"));
  // Como as que a pessoa importa: são as que a Biblioteca lista.
  library.prepare("UPDATE resources SET key = 'biblia:um' WHERE key = 'um'").run();
  const bytes = strToU8("# Romanos 1:2\n\nA promessa vem de antes.");
  importCommentary(library, bytes, "Notas.md", undefined, (await openFile({ name: "Notas.md", bytes })).document);
  library.close();
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 1, verse: 45001002, top: 45001001, columns: ["biblia:um"], study: true, view: "comments", panel: { side: null, below: null } });
  user.close();
  const verses = `[...document.querySelectorAll(".correct-bible [data-bcv]")].map((item) => [item.querySelector(".verse-of").textContent, item.querySelector("textarea")?.value ?? item.querySelector("p").textContent])`;
  const count = `document.querySelector('.correct > header [role="status"]').textContent`;
  const at = (bcv) => `.correct-bible [data-bcv="${bcv}"]`;
  const image = join(root, "capa.png");
  await withApp(folder, async ({ evaluate, until, press, send }) => {
    const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const number = async (bcv, text, name) => {
      await click(`${at(bcv)} > .verse-of`);
      await until(`document.querySelector(".passage-picker:popover-open .more input")`);
      await evaluate(`(() => { const field = document.querySelector(".passage-picker:popover-open input[type=text]"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "${text}"); field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await until(`document.querySelector(".passage-picker:popover-open .ob-main")?.textContent === "Usar ${name}"`);
    };
    await until(`document.querySelector(".verses [data-bcv='45001002']") && document.querySelector(".study-more")`);
    await click(".study-more");
    await until(`document.querySelector(".correct-verse")`);
    assert.match(await evaluate(`document.querySelector(".correct-verse").textContent`), /Corrigir Romanos 1:2 na Obra um/);
    await click(".correct-verse");
    await until(`document.querySelector('${at(45001002)} > p')`);
    assert.deepEqual(await evaluate(verses), [["1:1", "Texto um 45001001"], ["1:2", "Texto um 45001002"], ["1:3", "Texto um 45001003"]]);

    // O versículo que veio grudado: o número no meio do texto some, e o resto vai para o seguinte.
    await click(`${at(45001003)} > p`);
    await until(`document.activeElement.matches(".edit textarea")`);
    await evaluate(`document.activeElement.setSelectionRange(99, 99)`);
    await send("Input.insertText", { text: " 4 Que ficou grudado" });
    await evaluate(`document.activeElement.setSelectionRange(17, 17)`);
    await press("Enter");
    await until(`${verses}.length === 4 && document.activeElement.value === "Que ficou grudado"`);
    assert.deepEqual((await evaluate(verses)).slice(2), [["1:3", "Texto um 45001003"], ["1:4", "Que ficou grudado"]]);
    assert.equal(await evaluate(count), "1 correção");

    // Um número já ocupado é recusado; com os seguintes junto, todos andam.
    await number(45001002, "Rm 1:3", "Romanos 1:3");
    await click(".passage-picker:popover-open .ob-main");
    await until(`document.querySelector('.correct [role="alert"]')?.textContent.startsWith("Esta Bíblia já tem Romanos 1:3.")`);
    await number(45001002, "Rm 1:5", "Romanos 1:5");
    await click(".passage-picker:popover-open .more input");
    await click(".passage-picker:popover-open .ob-main");
    await until(`${verses}.map(([verse]) => verse).join() === "1:1,1:5,1:6,1:7"`);
    await evaluate(`[...document.querySelectorAll(".correct > header button")].find((item) => item.textContent === "Desfazer").click()`);
    await until(`${verses}.map(([verse]) => verse).join() === "1:1,1:2,1:3,1:4" && ${count} === "1 correção"`);

    // Sair por um atalho guarda o que se escrevia, e a leitura mostra o texto novo.
    await click(`${at(45001002)} > p`);
    await until(`document.activeElement.matches(".edit textarea")`);
    await evaluate(`document.activeElement.setSelectionRange(0, 0)`);
    await send("Input.insertText", { text: "Novo " });
    await press("Escape");
    await until(`!document.querySelector(".edit") && ${count} === "2 correções"`);
    await evaluate(`document.querySelector(".correct .ob-main").click()`);
    await until(`!document.querySelector(".screen") && document.querySelector(".verses [data-bcv='45001002']").textContent.includes("Novo Texto um") && document.querySelector(".verses [data-bcv='45001004']")?.textContent.includes("Que ficou grudado")`);

    // A capa: uma imagem escolhida aparece na hora, e só fica depois de salvar.
    const png = await evaluate(`(() => { const canvas = document.createElement("canvas"); canvas.width = 90; canvas.height = 130; canvas.getContext("2d").fillRect(0, 0, 90, 130); return canvas.toDataURL("image/png").split(",")[1]; })()`);
    writeFileSync(image, Buffer.from(png, "base64"));
  });
  await withApp(folder, async ({ evaluate, until, send }) => {
    const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const button = (text) => evaluate(`[...document.querySelectorAll(".edit-work button")].find((item) => item.textContent === "${text}").click()`);
    const edit = async () => {
      await click(".work-more");
      await until(`document.querySelector(".work-menu:popover-open button")`);
      await click(".work-menu:popover-open button");
      await until(`document.querySelector(".cover-field .book-cover")`);
    };
    const own = `window.scriptorium.open().then(({ commentaries }) => commentaries[0].ownCover)`;
    await until(`document.querySelector(".verses [data-bcv='45001002']")?.textContent.includes("Novo Texto um")`);
    await click(".library-button");
    await until(`document.querySelector("#library-tab-material")`);
    await click("#library-tab-material");
    await edit();
    assert.equal(await evaluate(`document.querySelector(".edit-work").textContent.includes("Voltar à capa original")`), false);
    const { root: page } = await send("DOM.getDocument");
    const { nodeId } = await send("DOM.querySelector", { nodeId: page.nodeId, selector: ".cover-field input[type=file]" });
    await send("DOM.setFileInputFiles", { nodeId, files: [image] });
    await until(`document.querySelector(".cover-field .book-cover img")`);
    assert.equal(await evaluate(own), false);
    await button("Salvar");
    await until(`!document.querySelector(".edit-work")`);
    assert.equal(await evaluate(own), true);
    await edit();
    await until(`document.querySelector(".cover-field .book-cover img")`);
    await button("Voltar à capa original");
    await until(`!document.querySelector(".cover-field .book-cover img")`);
    await button("Salvar");
    await until(`!document.querySelector(".edit-work")`);
    assert.equal(await evaluate(own), false);

    // Da Biblioteca também se corrige, e Concluir volta ao mesmo botão.
    await click("#library-tab-bible");
    await until(`document.querySelector('[data-bible="biblia:um"]')`);
    await click('[data-bible="biblia:um"]');
    await until(`document.querySelector('${at(45001002)}[data-corrected]')`);
    await click(".correct .ob-main");
    await until(`document.activeElement.matches('[data-bible="biblia:um"]')`);
  });
}

/** Os outros formatos se corrigem sem o original ao lado; as notas de uma Bíblia, não. */
async function correctingOthers() {
  const folder = join(root, "corrigir-outros");
  seed(folder);
  const page = (body) => `<!doctype html><html lang="pt"><head><title>Notas</title></head><body>${body}</body></html>`;
  const files = [
    ["Em texto.md", "# Romanos 1:2\n\nA promessa vem de antes."],
    ["Em página.html", page("<h1>Romanos 1:2</h1><p>A promessa vem de antes.</p>")],
    ["Em livro.epub", zipSync({
      "META-INF/container.xml": strToU8('<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="a.opf"/></rootfiles></container>'),
      "a.opf": strToU8('<package xmlns="http://www.idpf.org/2007/opf"><metadata/><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>'),
      "a.xhtml": strToU8(page("<h1>Romanos 1:2</h1><p>A promessa vem de antes.</p>")),
    })],
    ["Em PDF.pdf", Buffer.from(bookPdf([[["F2", 16, 520, "ROMANOS 1:2"], ["F1", 11, 490, "A promessa vem de antes."]]]), "latin1")],
  ];
  const library = openLibrary(join(folder, "data", "library.db"));
  for (const [name, content] of files) {
    const bytes = typeof content === "string" ? strToU8(content) : content;
    const { key } = importCommentary(library, bytes, name, undefined, (await openFile({ name, bytes })).document);
    library.prepare("UPDATE resources SET title = ? WHERE key = ?").run(name.replace(/\.\w+$/, ""), key);
  }
  const [{ id: notes }] = library.prepare("SELECT id FROM resources WHERE title = 'Em texto'").all();
  library.close();
  const user = openUser(join(folder, "data", "user.db"));
  setSetting(user, "session", { book: 45, chapter: 1, verse: 45001002, top: 45001001, columns: ["um"], study: true, view: "comments", panel: { side: null, below: null } });
  user.close();
  const correct = async ({ evaluate, until, send }, name) => {
    const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const open = `document.querySelector(".reading-bar h3 button")`;
    await until(`${open}`);
    if (!(await evaluate(`${open}.textContent.includes("${name}") && Boolean(document.querySelector(".comment p"))`))) {
      if ((await evaluate(`${open}.getAttribute("aria-expanded")`)) !== "true") await evaluate(`${open}.click()`);
      const item = `[...document.querySelectorAll(".material-list section button")].find((item) => item.textContent.includes("${name}"))`;
      await until(item);
      await evaluate(`${item}.click()`);
      await until(`${open}.textContent.includes("${name}") && document.querySelector(".comment p")`);
    }
    await click(".study-more");
    await until(`document.querySelector(".correct-work")`);
    await click(".correct-work");
    await until(`document.querySelectorAll(".paragraphs > div").length === 2`);
    // Sem o arquivo, o PDF não aparece, e a tela diz como tê-lo de volta.
    assert.equal(await evaluate(`Boolean(document.querySelector(".original-file"))`), false);
    assert.equal(await evaluate(`document.querySelector(".correct").textContent.includes("adicione este arquivo de novo")`), name === "Em PDF");
    await click(".paragraphs > div:nth-child(2) > p");
    await until(`document.activeElement.matches(".edit textarea")`);
    await evaluate(`document.activeElement.setSelectionRange(0, 0)`);
    await send("Input.insertText", { text: "Sim. " });
    await click(".correct .ob-main");
    await until(`!document.querySelector(".screen") && document.querySelector(".comment")?.textContent.includes("Sim. A promessa vem de antes.")`);
  };
  await withApp(folder, async (app) => {
    for (const [name] of files) await correct(app, name.replace(/\.\w+$/, ""));
  });
  // As mesmas linhas, agora como as notas de uma Bíblia.
  const again = openLibrary(join(folder, "data", "library.db"));
  again.prepare("UPDATE resources SET key = ? WHERE id = ?").run(notesKey("um"), notes);
  again.prepare("DELETE FROM resources WHERE kind = 'commentary' AND id <> ?").run(notes);
  again.close();
  await withApp(folder, async ({ evaluate, until }) => {
    await until(`document.querySelector(".comment p")`);
    await evaluate(`document.querySelector(".study-more").click()`);
    await until(`document.querySelector("#study-menu:popover-open, .study-menu:popover-open")`);
    assert.equal(await evaluate(`Boolean(document.querySelector(".correct-work"))`), false);
  });
}

async function pdfWarning() {
  const folder = join(root, "aviso-pdf");
  seed(folder);
  const file = join(root, "Notas de Romanos.pdf");
  const note = join(root, "Notas de Judas.md");
  writeFileSync(file, dictionaryPdf([["ROMANOS 1:1", "", "Paulo se apresenta aos leitores de Roma."], ["ROMANOS 1:2", "", "A promessa vem de antes."]]), "latin1");
  writeFileSync(note, "# Judas 1:3\n\nBatalhar pela fé.");
  for (const [path, warned] of [[file, true], [note, false]]) {
    await withApp(folder, async ({ evaluate, until }) => {
      const click = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
      await until(`document.querySelectorAll(".verse").length === 3`);
      await click(".library-button");
      await until(`document.querySelector("#library-tab-material")`);
      await click("#library-tab-material");
      await click(".add-files");
      await until(`document.querySelector(".strip [data-check]")`);
      assert.equal(await evaluate(`document.querySelector(".strip .hint")?.textContent.startsWith("Em PDF, a leitura pode ter falhas") ?? false`), warned);
    }, { SCRIPTORIUM_IMPORT_FILE: path });
  }
}

async function dictionary() {
  const folder = join(root, "dicionario");
  seed(folder);
  const file = join(root, "strong.pdf");
  const filler = Array.from({ length: 30 }, (_, i) => [String(100 + i), "λογος logos", "1) palavra"]);
  writeFileSync(file, dictionaryPdf([...filler, ["3972", "Πα Paulos", "1) metáf.", `1a) ${"um detalhe que sempre aparece ".repeat(6)}`, "2) pequeno", `2a) ${"um detalhe longo ".repeat(12)}`, `3) ${"um ensaio ".repeat(6)}`, "ainda ".repeat(20), "ainda ".repeat(20), "ainda e fim"]]), "latin1");
  const few = join(root, "poucos.pdf");
  writeFileSync(few, dictionaryPdf(filler.slice(0, 5)), "latin1");
  await withApp(folder, async ({ evaluate, until }) => {
    const press = (query) => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
    const button = (text) => `[...document.querySelectorAll("button")].find((item) => item.textContent === "${text}")`;
    const study = async () => {
      await press(".library-button");
      await until(`document.querySelectorAll(".verse").length === 3 && !document.querySelector(".screen")`);
      if (!(await evaluate(`Boolean(document.querySelector(".study h2")?.textContent.includes("1:2"))`))) await press('.verse button[value="45001002"]');
      await until(`document.querySelector(".word-strip, .word-panel")`);
      if (await evaluate(`Boolean(document.querySelector(".word-strip"))`)) await press(".word-strip");
      await until(`document.querySelector(".words button")`);
      await press(".words button");
    };
    await until(`document.querySelectorAll(".verse").length === 3`);
    await press(".library-button");
    await until(`document.querySelector("#library-tab-material")`);
    await press("#library-tab-material");
    await press(".add-files");
    await until(`document.querySelector(".ask h3")?.textContent.includes("parece um dicionário Strong")`);
    await evaluate(`${button("Adicionar como dicionário")}.click()`);
    await until(`document.querySelector(".review")`);
    const review = await evaluate(`document.querySelector(".review").textContent`);
    for (const text of ["31 palavras gregas", "Explica 100%"]) assert.ok(review.includes(text), `a conferência não diz ${text}: ${review}`);
    await press(".review [type=submit]");
    await until(`document.querySelector(".texts .notices")?.textContent.includes("“Dicionário Strong” adicionado")`);
    await study();
    await until(`document.querySelector(".senses")`);
    const entry = () => evaluate(`document.querySelector(".entries").innerText`);
    assert.ok(!(await entry()).includes("um detalhe longo"), "o verbete longo não veio resumido");
    assert.match(await entry(), /ainda…/, "um sentido longo não veio cortado");
    for (const text of ["Παῦλος", "um detalhe que sempre aparece", "pequeno", "Dicionário Strong", "Em inglês: Paul"]) assert.ok((await entry()).includes(text), `falta ${text}: ${await entry()}`);
    await evaluate(`${button("Ver o verbete inteiro")}.click()`);
    await until(`document.querySelector(".entries").innerText.includes("um detalhe longo") && document.querySelector(".entries").innerText.includes("ainda e fim")`);

    // Outro PDF não entra como Bíblia. Sem o dicionário, volta o que veio com o texto grego.
    await press(".library-button");
    await until(`document.querySelector("#library-tab-bible")`);
    await press("#library-tab-bible");
    await press(".add-files");
    await until(`document.querySelector(".texts .notices")?.textContent.includes("uma Bíblia em PDF ainda não é aceita")`);
    await evaluate(`document.querySelector('[aria-label="Remover Dicionário Strong"]').click()`);
    await until(`document.querySelector(".own .confirm")`);
    await evaluate(`document.querySelector(".own .confirm button").click()`);
    await until(`![...document.querySelectorAll(".own b")].some((item) => item.textContent === "Dicionário Strong")`);
    await study();
    await until(`document.querySelector(".entries .meaning")?.textContent === "Paul"`);
  }, { SCRIPTORIUM_IMPORT_FILE: file, SCRIPTORIUM_BIBLE_FILE: few });
}

try {
  // Espera todos: um app que ficasse aberto impediria apagar os dados temporários.
  const parts = [firstOpen, reading, commentary, searchAndNotes, backup, dictionary, dictionaryAlone, pdfWarning, sermons, related, longMaterial, originals, newAlmeida, strongWords, bibleNotes, markings, studies, correcting, correctingBible, correctingOthers];
  // Quatro apps por vez: com todos juntos, uma máquina lenta passa do limite de espera sem haver defeito.
  const failed = [];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let part = parts.shift(); part; part = parts.shift()) await part().catch((error) => failed.push(error));
  }));
  if (failed.length > 0) throw new AggregateError(failed);
  console.log("OK: biblioteca vazia, leitura, teclado, palavras, tema, cor, retomada, materiais, passagens relacionadas, estudos guardados, marcações, busca, notas, grifos, cópia de segurança, dicionário, sermões e correção da leitura.");
} finally {
  // O Windows demora a soltar os arquivos de um app que acabou de fechar.
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
