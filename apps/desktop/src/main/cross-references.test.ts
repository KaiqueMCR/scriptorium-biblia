import { insertVerses, openLibrary, replaceResource } from "@scriptorium/db";
import { expect, it } from "vitest";
import { listRelated } from "./cross-references.ts";

const library = openLibrary(":memory:");
let bible = 0;
replaceResource(library, { key: "um", kind: "bible", title: "Um", language: "pt", license: "", attribution: "", sourceUrl: "", hash: "um" }, (id) => {
  bible = id;
  insertVerses(library, id, [1050020, 45005003, 45005004, 45005005, 45008028, 59001012, 60005010].map((bcv) => ({ bcv, text: `t${bcv}` })));
});

it("traz as passagens da mais votada à menos, com o texto da Bíblia em leitura", () => {
  expect(listRelated(library, 45008028, bible)).toEqual([
    { refStart: 60005010, refEnd: 60005010, text: "t60005010" },
    { refStart: 59001012, refEnd: 59001012, text: "t59001012" },
    { refStart: 1050020, refEnd: 1050020, text: "t1050020" },
    { refStart: 45005003, refEnd: 45005005, text: "t45005003 t45005004 t45005005" },
  ]);
});

it("não inventa nada para um título de salmo nem para outra Bíblia", () => {
  expect(listRelated(library, 19051000, bible)).toEqual([]);
  expect(listRelated(library, 45008028, bible + 1)).toEqual([]);
});
