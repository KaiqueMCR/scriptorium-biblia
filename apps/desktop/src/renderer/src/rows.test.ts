import { expect, it } from "vitest";
import { toRows } from "./rows.ts";

const verse = (resourceId: number, bcv: number, text: string, sourceBcv = bcv) => ({ resourceId, bcv, sourceBcv, text });

it("alinha as colunas na ordem pedida e marca ausência e numeração própria", () => {
  const rows = toRows(
    [verse(2, 45016026, "b", 45014025), verse(1, 45016024, "a24"), verse(1, 45016026, "a")],
    [2, 1],
  );
  expect(rows).toEqual([
    { bcv: 45016024, verse: 24, cells: [null, { text: "a24", printedAt: "" }] },
    { bcv: 45016026, verse: 26, cells: [{ text: "b", printedAt: "14:25" }, { text: "a", printedAt: "" }] },
  ]);
});

it("mostra uma vez só o texto que une versículos", () => {
  const rows = toRows([verse(1, 8001002, "dois e três", 8001002), verse(1, 8001003, "dois e três", 8001002)], [1]);
  expect(rows).toEqual([
    { bcv: 8001002, verse: 2, cells: [{ text: "dois e três", printedAt: "1:2–3" }] },
    { bcv: 8001003, verse: 3, cells: [null], joined: { 0: "2" } },
  ]);
});

it("junta dois versículos da obra que caem no mesmo endereço", () => {
  const [row] = toRows([verse(1, 19003001, "um", 19003001), verse(1, 19003001, "dois", 19003002)], [1]);
  expect(row!.cells).toEqual([{ text: "um dois", printedAt: "3:2" }]);
});
