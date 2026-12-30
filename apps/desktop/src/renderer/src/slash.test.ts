import type { Passage } from "@scriptorium/core";
import { expect, it } from "vitest";
import { blank, start } from "./draft.ts";
import { extend } from "./PassagePicker.tsx";
import { slashAt, targetOf } from "./slash.ts";

const at = (text: string) => {
  const state = start(blank());
  return slashAt(state.apply(state.tr.insertText(text)))?.query;
};
const base: Passage = { refStart: 45008026, refEnd: 45008027 };

it("só abre no começo da linha ou depois de um espaço", () => {
  expect(["/", "Diz /rm 8 28", "e/ou", "12/3", "um / outro", "/a/b"].map(at)).toEqual(["", "rm 8 28", undefined, undefined, undefined, undefined]);
});

it("entende o que vem depois da barra", () => {
  expect(targetOf("", base)).toEqual({ kind: "start", verses: [45008026, 45008027] });
  expect(targetOf("", null)).toEqual({ kind: "start", verses: [] });
  const passage = (refStart: number, refEnd = refStart) => ({ kind: "passage", passage: { refStart, refEnd } });
  expect(targetOf("28", base)).toEqual(passage(45008028));
  expect(targetOf("28-30", base)).toEqual(passage(45008028, 45008030));
  expect(targetOf("9:1", base)).toEqual(passage(45009001));
  expect(targetOf("jo 3:16-17", base)).toEqual(passage(43003016, 43003017));
  expect(targetOf("28 grego pro", base)).toEqual({ kind: "words", bcv: 45008028, filter: "pro" });
  expect(targetOf("sl 23:1 hebraico", base)).toEqual({ kind: "words", bcv: 19023001, filter: "" });
});

it("pede o que falta e desiste do que não é passagem", () => {
  for (const query of ["jo", "jo 3", "xx", "99", "sl 119:1-60"]) expect(targetOf(query, base)?.kind).toBe("hint");
  expect(targetOf("28", null)?.kind).toBe("hint");
  expect(targetOf("isto é só uma frase comum", base)).toBeNull();
});

it("o segundo versículo leva o trecho até ele; o terceiro começa outro", () => {
  const one = extend(null, 45008030), two = extend(one, 45008028);
  expect(two).toEqual({ refStart: 45008028, refEnd: 45008030 });
  expect(extend(two, 45008005)).toEqual({ refStart: 45008005, refEnd: 45008005 });
  expect(extend(one, 45009001)).toEqual({ refStart: 45009001, refEnd: 45009001 });
});
