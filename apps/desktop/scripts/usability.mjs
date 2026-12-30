// Usa o app compilado como uma pessoa: cliques reais, em ordem variada e em vários tamanhos.
// Depois de cada ação, a tela inteira precisa continuar coerente.
// SCRIPTORIUM_LIBRARY=caminho/library.db usa uma cópia dessa biblioteca; SEED=n repete uma sequência.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importCommentary } from "@scriptorium/importer";
import { insertLexicon, insertTokens, insertVerses, openLibrary, replaceResource } from "@scriptorium/db";
import { openApp } from "./app.mjs";

const SIZES = [[1440, 900], [1150, 760], [900, 900], [720, 450], [480, 300]];
const STEPS = 60;
const SEED = Number(process.env.SEED ?? 1);

function seed(file) {
  const library = openLibrary(file);
  const add = (key, kind, language, fill) =>
    replaceResource(library, { key, kind, title: `Obra ${key}`, language, license: "", attribution: "", sourceUrl: "", hash: key }, fill);
  const verses = [1, 2, 3].flatMap((chapter) => Array.from({ length: 25 }, (_, i) => 45_000_000 + chapter * 1000 + i + 1));
  for (const key of ["um", "dois", "três"]) {
    add(key, "bible", "pt", (id) => insertVerses(library, id, verses.map((bcv) => ({
      bcv, text: `Obra ${key} ${bcv} `.repeat(6),
      // Uma delas traz números Strong; o G2 existe também no texto grego.
      ...(key === "três" && { strong: [{ start: 0, end: 4, strongId: "G0002" }, { start: 5, end: 9, strongId: "G0025" }] }),
    }))));
  }
  add("lex", "lexicon", "en", (id) =>
    insertLexicon(library, id, ["Παῦλος", "ἀντιστρατεύομαι"].map((lemma, i) => ({ strongId: `G${i + 1}`, lemma, translit: lemma, shortDef: "to wage war against", fullDef: "" }))),
  );
  add("grego", "original", "grc", (id) =>
    insertTokens(library, id, verses.flatMap((bcv) => [1, 2].map((n) => ({ bcv, position: n, part: 0, word: `λόγος${n}`, lemma: "", strongId: `G${n}`, morph: "", translit: "", gloss: "" })))),
  );
  const notes = ["## Romanos\n\nSobre o livro.", ...[1, 2, 3].flatMap((chapter) => [`## Romanos ${chapter}\n\nSobre o capítulo.`, ...Array.from({ length: 20 }, (_, i) =>
    `### ${chapter}:${i + 1}${i % 4 ? "" : `-${i + 3}`}\n\n${`Comentário longo; veja Rm ${chapter % 3 + 1}:${i + 1} e Jo 3:16. `.repeat(i % 5 * 4 + 1)}`)])];
  for (const name of ["Notas de Romanos", "Estudo sobre Romanos"]) {
    importCommentary(library, new TextEncoder().encode(`# ${name}\n\n${notes.join("\n\n")}`), `${name}.md`);
  }
  library.close();
}

/** Roda na página: devolve o que está incoerente. */
function inspect() {
  const wrong = [];
  const all = (query) => [...document.querySelectorAll(query)];
  const app = document.querySelector(".app").dataset;
  const heads = all(".head select").map((select) => select.selectedOptions[0]?.textContent);
  if (new Set(heads).size !== heads.length) wrong.push(`a mesma tradução em duas colunas: ${heads}`);
  if (heads.length < 1 || heads.length > 2) wrong.push(`${heads.length} colunas`);
  const rows = all(".verse");
  if (rows.length === 0) wrong.push("capítulo vazio");
  for (const row of rows) {
    const works = [...row.querySelectorAll(".work")].map((work) => work.textContent);
    if (String(works) !== String(heads)) { wrong.push(`cabeçalhos ${heads}, mas o versículo traz ${works}`); break; }
  }
  const chapter = Number(document.querySelector(".where-number").textContent);
  if (rows.some((row) => Math.floor(row.dataset.bcv / 1000) % 1000 !== chapter)) wrong.push("o header mostra outro capítulo");
  if (all(".missing").length > rows.length * 0.1) wrong.push(`${all(".missing").length} versículos faltando`);
  // Ao lado de um sermão, o estudo fala da passagem dele, e a Bíblia espera por trás.
  const sermon = document.querySelector(".sermon-screen");
  const selected = sermon ? undefined : document.querySelector(".selected button")?.value;
  // O que se diz do material tem de bater com o que está na tela.
  const said = document.querySelector(".sync p")?.textContent;
  if (said === "" && !document.querySelector(".back-to")) wrong.push("a faixa do material não diz onde a pessoa está");
  if (selected && said?.startsWith("Acompanha") && !said.endsWith(`:${selected % 1000}`)) wrong.push(`"${said}", mas ${selected} está escolhido`);
  if (document.querySelector(".reading-bar") && !document.querySelector(".reading-scroll")?.childElementCount) wrong.push("material vazio");
  const order = all(".comment [data-at]").map((item) => Number(item.dataset.at));
  if (order.some((at, i) => i > 0 && at !== order[i - 1] + 1)) wrong.push("falta um parágrafo no meio do material");
  if (selected && said?.startsWith("Acompanha") && all(".steps, .back-to").length > 0) wrong.push("acompanha a Bíblia, mas oferece a volta");
  if (all(".selected").length > 1) wrong.push("mais de um versículo escolhido");
  if (all("[data-chosen]").some((item) => !item.closest(".selected"))) wrong.push("palavra marcada fora do versículo escolhido");
  if (all("[data-chosen]").length > 0 && !document.querySelector(".word-panel .form")) wrong.push("palavra marcada no texto, mas não no painel dela");
  if (all(".word-panel, .word-strip").length > 1) wrong.push("a faixa das palavras e o painel ao mesmo tempo");
  if (selected && !all(".word-panel, .word-strip").length && !(app.layout === "cover" && app.study === "true")) wrong.push("sem caminho para as palavras do versículo");
  const title = document.querySelector(".study h2")?.textContent;
  if (selected && title && !title.endsWith(`:${selected % 1000}`)) wrong.push(`estudo em ${title}, mas ${selected} está escolhido`);
  if ((app.study === "true") !== !!document.querySelector(".study")) wrong.push("painel de estudo fora de sincronia");
  if (all(".topbar").length !== 1) wrong.push("header fora de lugar");
  if (all(".back").length !== all(".screen").filter((item) => !item.closest("[inert]")).length) wrong.push("não há como voltar ao texto");
  if (all(".screen").filter((item) => !item.closest("[inert]")).length > 1) wrong.push("duas telas abertas");
  const row = sermon ? null : document.querySelector(".verse.selected");
  const mark = document.querySelector(".mark-verse"), note = document.querySelector("#note");
  if (row && mark && (mark.ariaPressed === "true") !== !!row.querySelector(".flag[aria-pressed=true]")) wrong.push("a fita do texto não acompanha o estudo");
  if (row && note && all(".note textarea").some((field) => field.value) !== !!row.querySelector(".has-note")) wrong.push("o lápis do texto não acompanha a nota");
  if (document.querySelector(".annotated") && all(".annotated li").some((item) => !item.querySelector(".scripture"))) wrong.push("anotação sem o texto do versículo");
  const typed = document.querySelector(".search-field input")?.value.trim();
  const bar = document.querySelector(".highlight-bar")?.getBoundingClientRect(), area = document.querySelector(".reader").getBoundingClientRect();
  if (bar?.width && (bar.left < area.left - 1 || bar.right > area.right + 1)) wrong.push("a barra do grifo sai do texto");
  if (typed && document.querySelector(".screen.screen .results") && !document.querySelector(".results").innerText.trim()) wrong.push("busca sem resposta");
  for (const hit of all(".results mark")) if (typed.length > 1 && !typed.toLowerCase().includes(hit.textContent.toLowerCase().slice(0, 2))) { wrong.push(`"${hit.textContent}" destacado na busca "${typed}"`); break; }
  if (app.layout !== "cover") {
    const [text, study] = [".reader", ".study"].map((query) => document.querySelector(query)?.getBoundingClientRect());
    if (study && !document.querySelector(".study[inert]") && (study.width < 320 || study.height < 200)) wrong.push(`estudo pequeno demais: ${study.width}×${study.height}`);
    if (text.width < 380 || text.height < 150) wrong.push(`texto pequeno demais: ${text.width}×${text.height}`);
    if (!!study !== !!document.querySelector(".resizer:not(.word-resizer)")) wrong.push("divisa sem painel, ou painel sem divisa");
    const bar = document.querySelector(".topbar")?.getBoundingClientRect();
    if (bar && [text, study].some((box) => box && box.top < bar.bottom - 1)) wrong.push("texto ou estudo por cima do header");
  }
  if (sermon && !document.querySelector(".draft")) wrong.push("sermão sem a página de escrever");
  if (all(".draft-text blockquote").some((item) => !item.querySelector("button")?.textContent)) wrong.push("citação sem fonte");
  for (const query of [".app", ".sermon-screen", ".reader", ".study", ".screen", ".preach", ".preach-page"]) {
    for (const element of all(query)) if (element.scrollWidth > element.clientWidth + 2) wrong.push(`${query} passa da largura (${element.scrollWidth} > ${element.clientWidth})`);
  }
  // Controles sempre à vista precisam receber o clique.
  if (!document.querySelector(":popover-open")) {
    // A pregação cobre todo o resto, de propósito.
    for (const button of all(document.querySelector("dialog[open]") ? "dialog button" : ".topbar button:not(:disabled), .study-head button, .draft-tools button")) {
      const area = button.closest(".study, .screen");
      if (button.closest("[inert], [hidden]") || (area && area.scrollTop > 0) || button.getClientRects().length === 0) continue;
      const { left, top, width, height } = button.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      if (!button.contains(hit)) wrong.push(`"${button.ariaLabel ?? button.textContent}" está coberto por ${hit?.className || hit?.tagName}`);
      if (width < 28 || height < 28) wrong.push(`"${button.ariaLabel ?? button.textContent}" é pequeno demais`);
    }
    const controls = all(".head select, .head button, .topbar button, .topbar input").filter((element) => {
      if (!element.getClientRects().length || element.closest("[inert], [hidden]")) return false;
      // O que rolou para fora da leitura não aparece nem recebe cliques.
      const reader = element.closest(".reader")?.getBoundingClientRect();
      return !reader || element.getBoundingClientRect().top >= reader.top;
    });
    for (const [i, a] of controls.entries()) {
      for (const b of controls.slice(i + 1)) {
        const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
        if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) {
          wrong.push(`controles sobrepostos: ${a.ariaLabel ?? a.textContent} e ${b.ariaLabel ?? b.textContent}`);
        }
      }
    }
  }
  return wrong;
}

const ACTIONS = {
  "clicar num versículo": ".verse p",
  "trocar uma tradução": ".head select",
  "fechar uma coluna": ".head .quiet",
  "comparar": ".head .outlined",
  "capítulo anterior": '[aria-label="Capítulo anterior"]:not(:disabled)',
  "próximo capítulo": '[aria-label="Próximo capítulo"]:not(:disabled)',
  "abrir a lista de capítulos": ".where",
  "escolher um livro": ".books button",
  "escolher um capítulo": ".chapters button",
  "escolher um versículo na lista": ".verse-list button",
  "ler uma passagem relacionada": ".related li > button:first-child",
  "abrir uma passagem relacionada": ".related .go",
  "ver todas as relacionadas": ".related > .outlined",
  "seguir a Bíblia": ".sync .quiet, .sync .link:not(.back-to, .open-here)",
  "abrir ou fechar a lista de materiais": ".reading-bar h3 button",
  "escolher um material": ".material-list section button",
  "ir a outro lugar do material": ".steps button",
  "voltar ao lugar do versículo": ".back-to",
  "levar a Bíblia ao que se lê": ".open-here",
  "rolar o material": ".comment [data-at]",
  "ler um material": ".works .read",
  "abrir ou fechar pelo header": ".toggle-study",
  "arrastar a divisa": ".resizer",
  "fechar o estudo": ".close-study",
  "abrir o menu do estudo": ".study-more",
  "passar pelos outros lugares": ".other-places",
  "abrir o sumário": ".open-contents",
  "escolher no sumário": "#contents:popover-open button",
  "escolher uma palavra": ".words button",
  "tocar numa palavra do texto": ".verse .strong",
  "trocar entre português e grego": ".words-source .link",
  "trocar de aba no estudo": ".study .tabs button",
  "trocar de aba na Biblioteca": ".screen .tabs button",
  "seguir uma citação": ".comment a",
  "abrir o menu de um material": ".works .work-more",
  "escolher no menu de um material": ".work-menu:popover-open button",
  "salvar ou cancelar a correção": ".edit-work button",
  "abrir a correção da leitura": ".correct-work, .correct-text, .correct-verse, .correct-bible-button",
  "ir a uma passagem na correção": ".go-to-passage",
  "escolher um parágrafo para corrigir": ".paragraphs > div:not([data-selected]) > p",
  "mexer no parágrafo escolhido": ".edit-actions button:not(:disabled)",
  "desfazer ou concluir a correção": ".correct > header button",
  "abrir ou fechar as palavras": ".word-strip, .close-word, .show-words",
  "ver as ocorrências": ".choose-book, .counts button:not(:disabled), .renderings button",
  "escolher um livro nas ocorrências": ".bars button",
  "andar pelas ocorrências": ".stepper button:not(:disabled), .trail-links .link",
  "ir a outra ocorrência": ".occurrences li button",
  "mostrar todas as ocorrências": ".occurrences .outlined",
  "abrir ou fechar a Biblioteca": ".library-button",
  "marcar ou desmarcar todos": ".works-head .link",
  "abrir ou fechar configurações": ".settings-button",
  "mudar tema, cor ou comentários visíveis": '.screen input:not([type="search"])',
  "voltar ao texto": ".back",
  "abrir a busca": ".search-field input, .search-button",
  "digitar na busca": ".search-field input",
  "abrir um resultado": ".hits [data-move], .go-to",
  "mostrar mais resultados": ".results .more",
  "filtrar os resultados": ".found-books button, .results .tabs button:not(:disabled), .found-head input",
  "abrir outras traduções": ".results .also",
  "marcar pela margem": ".flag",
  "marcar um versículo": ".mark-verse",
  "escrever uma nota": "#note",
  "grifar arrastando": ".verse p [data-cell]",
  "abrir um grifo": ".verse mark",
  "usar a barra do grifo": ".highlight-bar button",
  "mudar um grifo no estudo": ".highlight-tools button",
  "escrever a nota de um grifo": ".highlights textarea",
  "abrir a nota pelo lápis": ".has-note",
  "abrir ou fechar Anotações": ".notes-button",
  "abrir uma anotação": ".open-verse",
  "remover na lista": ".remove-note",
  "desfazer a remoção": ".removed button",
  "mudar a cor na lista": ".annotated .pick-color, .annotated .colors button",
  "desmarcar na lista": ".unmark",
  "escrever na lista": ".written textarea",
  "ver todas as notas": ".note > .outlined",
  "trocar de seção nas Anotações": "[id^=notes-tab]",
  "começar um sermão": "#notes-panel .add-files",
  "abrir um sermão": ".sermon-name, .sermons .read",
  "remover um sermão": ".sermons .work-more, .sermons .work-menu:popover-open button, .sermons .confirm button",
  "escrever no sermão": ".draft-text, .draft-title",
  "formatar o sermão": ".draft-tools [data-tool], .draft > .link",
  "pregar": ".preach-button",
  "voltar a uma palavra vista": ".seen button",
  "guardar um estudo": ".keep-study, #notes-panel .save-study",
  "confirmar o nome do estudo": ".study-name-form .ob-main",
  "desistir do nome do estudo": ".study-name-form .plain",
  "ver os estudos guardados": "#notes-tab-studies, .keep .link",
  "abrir um estudo guardado": ".studies .read",
  "mudar ou remover um estudo": ".studies .work-more, .rename-study, .remove-study, .studies .confirm button",
  "abrir uma introdução": ".introductions button",
  "abrir o menu de exportar": ".export-button",
  "mudar a letra ao pregar": ".preach .outlined",
  "encerrar a pregação": ".preach-end",
  "escolher a passagem do sermão": ".address-button",
  "digitar a passagem": ".passage-picker:popover-open input",
  "marcar a passagem": ".passage-picker:popover-open button[data-move]",
  "usar a passagem": ".passage-picker:popover-open .ob-main",
  "citar com a barra": ".draft-text",
  "escolher o que citar": ".slash-menu [role=option]",
  "escolher um versículo do sermão": ".sermon-text li button[value]",
  "citar no sermão": ".cite, .cite-bar",
  "selecionar para citar": ".sermon-text li p, .study .comment p",
  "abrir a fonte de uma citação": ".draft-text blockquote button, .draft-text .original button",
  "apertar Esc": "body",
  "rolar o texto": ".reader",
};

const root = mkdtempSync(join(tmpdir(), "scriptorium-uso-"));
let random = SEED;
const pick = (length) => {
  random = (random * 48271) % 2147483647;
  return random % length;
};

let app;
try {
  mkdirSync(join(root, "data"));
  const file = join(root, "data", "library.db");
  if (process.env.SCRIPTORIUM_LIBRARY) copyFileSync(process.env.SCRIPTORIUM_LIBRARY, file);
  else seed(file);
  app = await openApp(root);
  const { evaluate, until, send, press } = app;
  await until(`document.querySelectorAll(".verse").length > 1`);
  // O teste não pode trocar o que a pessoa copiou.
  await evaluate(`navigator.clipboard.writeText = async () => {}`);
  const failures = [];
  const done = new Map();
  const gone = [];

  for (const [width, height] of SIZES) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    const history = [];
    for (let step = 0; step < STEPS; step++) {
      // Ninguém clica no meio de um movimento de 0,2 s: ele termina antes da próxima ação.
      await evaluate(`Promise.all(document.getAnimations().map((item) => item.finished.catch(() => {}))).then(() => true)`);
      // Só o que está na tela e recebe cliques.
      const available = await evaluate(`Object.entries(${JSON.stringify(ACTIONS)}).filter(([, query]) => [...document.querySelectorAll(query)].some((e) => !e.closest("[inert], [hidden]") && (e === document.body || !document.querySelector("dialog[open]") || e.closest("dialog")) && e.getClientRects().length)).map(([name]) => name)`);
      // Metade das vezes, o que menos foi feito até aqui.
      const rare = available.toSorted((a, b) => (done.get(a) ?? 0) - (done.get(b) ?? 0));
      const name = pick(2) ? rare[0] : available[pick(available.length)];
      history.push(name);
      done.set(name, (done.get(name) ?? 0) + 1);
      if (name === "apertar Esc") await press("Escape");
      else if (name === "digitar a passagem") {
        await evaluate(`document.querySelector(".passage-picker:popover-open input").select()`);
        await send("Input.insertText", { text: ["rm 1:3-9", "rm 2", "romanos", "jo 3", "xx"][pick(5)] });
        await press("Enter");
      } else if (name === "citar com a barra") {
        await evaluate(`document.querySelector(".draft-text").focus()`);
        await send("Input.insertText", { text: [" /", " /2", " /jo 3:16", " /rm 1:2 grego", " /zz"][pick(5)] });
        if (pick(2)) await press("Enter");
      } else if (name === "selecionar para citar") {
        // Só dentro de um sermão há o que citar.
        await evaluate(`(() => { const list = [...document.querySelectorAll(${JSON.stringify(ACTIONS[name])})].filter((e) => e.getClientRects().length); const item = list[${pick(997)} % list.length]; item.scrollIntoView({ block: "center" }); getSelection().selectAllChildren(item); })()`);
      }
      else if (name === "digitar na busca" || name === "escrever uma nota" || name === "escrever a nota de um grifo" || name === "escrever na lista" || name === "escrever no sermão") {
        const query = JSON.stringify(ACTIONS[name]);
        await evaluate(`(() => { const field = document.querySelector(${query}); field.focus(); field.select?.(); })()`);
        const texts = name.startsWith("escrever") ? ["Uma nota\ncom duas linhas", "Outra"] : ["obra", "comentário longo", '"obra um"', "rm 2:5", "jo 3:16", "nota", "zzz", "o"];
        await send("Input.insertText", { text: texts[pick(texts.length)] });
      } else if (name === "arrastar a divisa") {
        const at = await evaluate(`(() => { const b = document.querySelector(".resizer").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
        const to = { x: at.x + pick(1600) - 800, y: at.y + pick(900) - 450 };
        await send("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", clickCount: 1 });
        for (const part of [0.3, 0.7, 1]) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x + (to.x - at.x) * part, y: at.y + (to.y - at.y) * part, button: "left", buttons: 1 });
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...to, button: "left", clickCount: 1 });
      } else if (name === "grifar arrastando") {
        // De um ponto à vista até outro, talvez em outro versículo ou outra coluna.
        const [from, to] = await evaluate(`(() => {
          const area = document.querySelector(".reader").getBoundingClientRect(), top = area.top + document.querySelector(".heads").offsetHeight;
          const boxes = [...document.querySelectorAll(".verse p [data-cell]")].flatMap((e) => [...e.getClientRects()]).filter((b) => b.top > top && b.bottom < area.bottom);
          const at = (n) => { const b = boxes[n % boxes.length]; return b && { x: b.left + b.width * (n % 7 + 1) / 9, y: b.top + 12 }; };
          return [at(${pick(997)}), at(${pick(997)})];
        })()`);
        if (from) {
          await send("Input.dispatchMouseEvent", { type: "mousePressed", ...from, button: "left", clickCount: 1 });
          for (const part of [0.4, 1]) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, button: "left", buttons: 1 });
          await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...to, button: "left", clickCount: 1 });
        }
      } else if (name === "rolar o material") await evaluate(`document.querySelector(".study .reading-scroll")?.scrollBy(0, ${pick(6000) - 2500})`);
      else if (name === "rolar o texto") await evaluate(`document.querySelector(".reader").scrollBy(0, ${pick(900) - 300})`);
      else {
        const target = await evaluate(`(() => {
          const list = [...document.querySelectorAll(${JSON.stringify(ACTIONS[name])})].filter((e) => !e.closest("[inert], [hidden]") && e.getClientRects().length);
          const element = list[${pick(997)} % list.length];
          // Uma leitura do banco pode chegar entre a escolha da ação e o clique, e trocar o que estava na tela.
          if (!element) return { gone: true };
          if (element.tagName === "SELECT") {
            const option = element.options[${pick(997)} % element.options.length];
            if (option.disabled) return null;
            // O menu nativo do sistema não aparece para o teste; o efeito da escolha é o mesmo.
            Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(element, option.value);
            element.dispatchEvent(new Event("change", { bubbles: true }));
            return null;
          }
          element.scrollIntoView({ block: "center" });
          // Um link pode quebrar em duas linhas: o clique vai na primeira que se vê. Um espaço no fim da linha não tem largura.
          const boxes = [...element.getClientRects()];
          const box = boxes.find(({ width }) => width > 1) ?? boxes[0];
          const x = box.left + box.width / 2, y = box.top + box.height / 2;
          const hit = document.elementFromPoint(x, y);
          return { x, y, covered: element.contains(hit) || document.querySelector(":popover-open") || hit?.closest(".highlight-bar") ? null : hit?.getAttribute("class") || hit?.tagName };
        })()`);
        if (target?.gone) gone.push(`${name} (depois de ${history.at(-2)})`);
        if (target?.covered) failures.push(`${width}×${height}, ${name}: coberto por ${target.covered}`);
        if (target && !target.gone) {
          for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: target.x, y: target.y, button: "left", clickCount: 1 });
        }
      }
      // Espera a leitura do banco e a pintura.
      let wrong;
      for (let attempt = 0; attempt < 20; attempt++) {
        await evaluate(`new Promise((done) => requestAnimationFrame(() => setTimeout(done, 15)))`);
        wrong = await evaluate(`(${inspect})()`);
        if (wrong.length === 0) break;
      }
      if (wrong.length > 0) {
        failures.push(`${width}×${height}, depois de ${history.slice(-4).join(" → ")}:\n    ${wrong.join("\n    ")}`);
        break;
      }
    }
  }
  failures.push(...app.problems.map((problem) => `erro no console: ${problem}`));
  const never = Object.keys(ACTIONS).filter((name) => !done.has(name));
  if (gone.length > 0) console.log(`Sumiram antes do clique: ${gone.join("; ")}.`);
  // Uma ou outra é coincidência; muitas são uma tela que não para quieta.
  if (gone.length > 3) failures.push(`${gone.length} controles sumiram antes do clique`);
  if (failures.length > 0) {
    console.error(`FALHOU (SEED=${SEED}):\n- ${[...new Set(failures)].join("\n- ")}`);
    process.exitCode = 1;
  } else console.log(`OK: ${[...done.values()].reduce((a, b) => a + b)} ações em ${SIZES.length} tamanhos (SEED=${SEED}).${never.length ? ` Não exercitadas: ${never.join(", ")}.` : ""}`);
} finally {
  await app?.close();
  // O Windows demora a soltar os arquivos de um app que acabou de fechar.
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
