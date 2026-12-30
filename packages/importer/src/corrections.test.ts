import { type BlockInput, correct, correctedPlaces, correctorOf, getWorkBlocks, listCorrections, openLibrary, openUser, parseBackup, readBackup, readBlocks, restoreBackup, restoreCorrections, undoCorrection } from "@scriptorium/db";
import { beforeEach, expect, it } from "vitest";
import { importCommentary, rereadWork } from "./index.ts";

const NAME = "Notas sobre Romanos.md";
const TEXT = `# Romanos 8

## 8:28-30

A promessa não diz que tudo é bom.

Diz que Deus trabalha para o

bem daqueles que o amam, como em Rm 5:3.

## 8:31-34

Quem poderá acusar?
`;
const bytes = (text: string) => new TextEncoder().encode(text);

let library: ReturnType<typeof openLibrary>, user: ReturnType<typeof openUser>, id: number, key: string;
const texts = () => getWorkBlocks(library, id, 0, 100).map(({ text }) => text);
const find = (text: string) => texts().findIndex((item) => item.startsWith(text));
const workId = () => library.prepare("SELECT id FROM resources WHERE key = ?").pluck().get(key) as number;

beforeEach(() => {
  library = openLibrary(":memory:");
  user = openUser(":memory:");
  key = importCommentary(library, bytes(TEXT), NAME).key;
  id = workId();
});

/** Junta a frase partida em duas. */
function join() {
  const at = find("Diz que"), [a, b] = readBlocks(library, id, at, 2) as [BlockInput, BlockInput];
  correct(library, user, id, at, 2, [{ ...a, text: `${a.text} ${b.text}`, mentions: [] }]);
  return at;
}

it("junta, exclui e desfaz, sem deixar buracos na ordem", () => {
  const before = getWorkBlocks(library, id, 0, 100).map(({ id: _, ...block }) => block);
  const at = join();
  expect(texts()[at]).toBe("Diz que Deus trabalha para o bem daqueles que o amam, como em Rm 5:3.");
  correct(library, user, id, 0, 1, []);
  expect(getWorkBlocks(library, id, 0, 100).map(({ at }) => at)).toEqual(texts().map((_, i) => i));
  expect(correctedPlaces(listCorrections(user, key))).toEqual([at - 1]);
  expect(undoCorrection(library, user, id)).toBe(0);
  expect(undoCorrection(library, user, id)).toBe(at);
  expect(undoCorrection(library, user, id)).toBeUndefined();
  expect(getWorkBlocks(library, id, 0, 100).map(({ id: _, ...block }) => block)).toEqual(before);
});

it("refaz as correções quando o arquivo é lido ou trazido de novo", () => {
  join();
  const fixed = texts();
  const file = { name: NAME, bytes: bytes(TEXT) };
  expect(rereadWork(library, key, [file], [], correctorOf(user))).toBe("same");
  // Uma versão nova do arquivo, com um parágrafo a mais no começo.
  importCommentary(library, bytes(TEXT.replace("A promessa", "Um parágrafo novo.\n\nA promessa")), NAME, undefined, undefined, correctorOf(user));
  id = workId();
  expect(texts()).toEqual([...fixed.slice(0, 2), "Um parágrafo novo.", ...fixed.slice(2)]);
  expect(listCorrections(user, key)[0]).toMatchObject({ missed: false, at: find("Diz que") });
});

it("guarda sem efeito a correção de um trecho que sumiu", () => {
  join();
  importCommentary(library, bytes(TEXT.replace("Diz que Deus trabalha para o", "Afirma que Deus age para o")), NAME, undefined, undefined, correctorOf(user));
  id = workId();
  expect(find("bem daqueles")).toBeGreaterThan(0);
  expect(listCorrections(user, key)).toMatchObject([{ missed: true }]);
  // O arquivo de antes volta, e a correção também.
  importCommentary(library, bytes(TEXT), NAME, undefined, undefined, correctorOf(user));
  id = workId();
  expect(find("bem daqueles")).toBe(-1);
  expect(listCorrections(user, key)).toMatchObject([{ missed: false }]);
});

it("vai na cópia de segurança e vale também para o material que já está lá", () => {
  join();
  const fixed = texts();
  const copy = parseBackup(JSON.stringify(readBackup(user, 1)));
  expect(copy.format).toBe(5);
  const other = openLibrary(":memory:"), mine = openUser(":memory:");
  importCommentary(other, bytes(TEXT), NAME);
  const there = other.prepare("SELECT id FROM resources WHERE key = ?").pluck().get(key) as number;
  for (let times = 0; times < 2; times++) {
    restoreBackup(mine, copy);
    restoreCorrections(other, mine, copy.corrections!);
    expect(getWorkBlocks(other, there, 0, 100).map(({ text }) => text)).toEqual(fixed);
    expect(listCorrections(mine, key)).toHaveLength(1);
  }
  expect(() => parseBackup(JSON.stringify({ ...copy, corrections: [{ id: "x" }] }))).toThrow();
});
