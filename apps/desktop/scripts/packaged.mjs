// Percorre o app já empacotado como uma pessoa nova, com os downloads de verdade.
// Uso: SCRIPTORIUM_APP=<executável> node scripts/packaged.mjs [pasta para as imagens]
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { openApp } from "./app.mjs";

assert.ok(process.env.SCRIPTORIUM_APP, "falta SCRIPTORIUM_APP com o caminho do executável");
const images = process.argv[2];
if (images) mkdirSync(images, { recursive: true });
const folder = mkdtempSync(join(tmpdir(), "scriptorium-pacote-"));

/** Um PDF pequeno, montado à mão: um título e um parágrafo. */
function pdf(title, lines) {
  const text = [`BT /F1 20 Tf 72 760 Td (${title}) Tj ET`, ...lines.map((line, i) => `BT /F1 12 Tf 72 ${710 - i * 15} Td (${line}) Tj ET`)].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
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

async function withApp(folder, check) {
  const app = await openApp(folder);
  const shot = async (name) => {
    // As animações de entrada terminam antes da imagem.
    await wait(800);
    if (images) await app.screenshot(join(images, `${name}.png`));
  };
  const click = (text) => app.evaluate(`[...document.querySelectorAll("button")].find((item) => item.textContent.startsWith("${text}")).click()`);
  /** Um download de verdade pode passar do limite normal de espera. */
  const patiently = async (expression) => {
    for (let i = 0; i < 100 && !(await app.evaluate(`Boolean(${expression})`)); i++) await wait(1000);
    await app.until(expression);
  };
  try {
    await check({ ...app, shot, click, patiently });
    assert.deepEqual(app.problems, []);
  } finally {
    await app.close();
  }
}

try {
  // Sem internet: a Almeida com Strong, a lista de palavras e o arquivo dela vêm no pacote.
  await withApp(folder, async ({ until, evaluate, shot, click, patiently }) => {
    await until(`document.querySelector('[data-step="welcome"]')`);
    await shot("1-boas-vindas");
    await click("Começar");
    await until(`document.querySelector('[data-step="use"]')`);
    await shot("2-uso");
    await click("Continuar");
    await until(`document.querySelector('[data-step="source"]')`);
    await shot("3-caminhos");
    await click("Começar com a");
    await patiently(`document.querySelector(".first-verse")`);
    await shot("4-pronto");
    await click("Abrir");
    await until(`document.querySelectorAll(".verse").length === 51 && document.querySelectorAll(".strong").length > 100`);
    await evaluate(`[...document.querySelectorAll('[data-bcv="43001001"] .strong')].find((word) => word.textContent === "Verbo").click()`);
    await until(`document.querySelector(".word-panel .counts") && document.querySelector(".word-panel").innerText.includes("λόγος")`);
    await shot("5-palavra");
    await evaluate(`window.scriptorium.saveNote(43001001, "nota do teste")`);
  });
  await withApp(join(folder, "baixar"), async ({ until, evaluate, shot, click, patiently }) => {
    for (const [step, text] of [["welcome", "Começar"], ["use", "Continuar"], ["source", "Baixar outra"]]) {
      await until(`document.querySelector('[data-step="${step}"]')`);
      await click(text);
    }
    await until(`document.querySelector('[data-step="texts"]')`);
    await shot("6-biblias");
    await click("Baixar");
    // Só confere falhas quando não resta download; ler enquanto baixa é com o smoke.
    const settled = `!document.querySelector("progress") && (document.querySelector(".first-verse") || document.body.innerText.includes("Tentar de novo"))`;
    await patiently(settled);
    // O site pode recusar um pedido por um momento: tenta de novo, como a pessoa faria.
    for (let i = 0; i < 3 && (await evaluate(`document.body.innerText.includes("Não baixou")`)); i++) {
      console.log("Um texto não baixou:", await evaluate(`document.querySelector("[role=alert]")?.textContent`));
      await wait(20_000);
      await click("Tentar de novo");
      await patiently(settled);
    }
    await click("Abrir");
    await until(`document.querySelectorAll(".verse").length === 51`);
    await shot("7-baixada");
  });
  await withApp(folder, async ({ until, evaluate, send, shot }) => {
    await until(`document.querySelectorAll(".verse").length === 51`);
    assert.ok((await evaluate(`window.scriptorium.listAnnotated(1).then(JSON.stringify)`)).includes("nota do teste"), "a nota se perdeu ao reabrir");
    await shot("8-reaberto");
    // A leitura de PDF depende de como o app foi empacotado: só aqui se vê se ela funciona.
    const file = join(folder, "Material de teste.pdf");
    writeFileSync(file, pdf("Romanos 8:28", ["Todas as coisas cooperam para o bem, diz o material", "de teste, que cita Jo 3:16 no fim do texto."]), "latin1");
    const event = { x: 200, y: 400, data: { items: [], files: [file], dragOperationsMask: 1 } };
    const over = `document.querySelector('[data-drop="material"]')?.dataset.over === "true"`;
    await send("Input.dispatchDragEvent", { type: "dragEnter", ...event });
    for (let i = 0; i < 100 && !(await evaluate(over)); i++) await send("Input.dispatchDragEvent", { type: "dragOver", ...event });
    await send("Input.dispatchDragEvent", { type: "drop", ...event });
    await until(`document.querySelector(".works b") || document.querySelector(".strip [data-failed=true]")`);
    assert.equal(await evaluate(`document.querySelector(".strip [data-failed=true]")?.textContent ?? ""`), "", "o PDF não entrou");
    const found = await evaluate(`window.scriptorium.listPlaces(45008028).then(([work]) => (work ? window.scriptorium.getWorkBlocks(work.resourceId, work.places[0]?.at ?? 0, 5) : [])).then(JSON.stringify)`);
    assert.ok(found.includes("Todas as coisas cooperam"), `o PDF entrou sem o vínculo com Romanos 8:28: ${found}`);
    // Os dados das passagens relacionadas vão num arquivo à parte, dentro do pacote.
    const related = await evaluate(`window.scriptorium.listRelated(45008028, 1).then((list) => list.length)`);
    assert.ok(related > 10, `o pacote saiu sem as passagens relacionadas: ${related}`);
    await shot("9-biblioteca");
    // A página do PDF é desenhada por outra parte do pacote, que só se testa aqui.
    await evaluate(`document.querySelector(".works .correct-text").click()`);
    await until(`document.querySelector('.sheet[data-page="1"] canvas')`);
    const ink = await evaluate(`(() => { const page = document.querySelector(".sheet canvas"); return page.getContext("2d").getImageData(0, 0, page.width, page.height).data.some((value, i) => i % 4 === 0 && value < 100); })()`);
    assert.ok(ink, "a página do PDF saiu em branco");
    assert.ok(await evaluate(`document.querySelector(".paragraphs").innerText.includes("Todas as coisas cooperam")`));
    await shot("10-correcao");
    console.log("Atalhos:", await evaluate(`[...document.querySelectorAll("header [title]")].map(({ title }) => title).join(" | ")`));
  });
  console.log("OK: Almeida de fábrica, palavra com Strong, download, nota, retomada, PDF ao lado e passagens relacionadas no app empacotado.");
} finally {
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
