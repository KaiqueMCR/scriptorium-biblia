import { expect, it } from "vitest";
import { insertBlocks, listIntroductions, openLibrary, replaceResource } from "./index.ts";

it("diz que materiais apresentam o livro, sem os que só comentam capítulos", () => {
  const library = openLibrary(":memory:");
  const add = (key: string, refStart: number, refEnd: number) => {
    let found = 0;
    replaceResource(library, { key, kind: "commentary", title: key, author: "", language: "pt", license: "", attribution: "", sourceUrl: "", hash: key }, (id) => {
      found = id;
      insertBlocks(library, id, [{ kind: "paragraph", level: 0, text: "Texto", anchor: { refStart, refEnd }, mentions: [] }]);
    });
    return found;
  };
  const intro = add("a", 45000000, 45000999);
  add("b", 45001000, 45001999);
  expect(listIntroductions(library, 45)).toEqual([{ resourceId: intro, at: 0 }]);
  expect(listIntroductions(library, 46)).toEqual([]);
  library.close();
});
