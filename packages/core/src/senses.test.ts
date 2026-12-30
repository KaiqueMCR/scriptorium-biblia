import { expect, it } from "vitest";
import { baseStrong, needsDetails, readSenses } from "./senses.ts";

it("separa os sentidos principais dos detalhes", () => {
  expect(readSenses("1) ver\n1a) com os olhos\n1a1) de perto\n2) conhecer\n3b) sem o três")).toEqual([
    { number: "1", text: "ver", details: [{ label: "a", text: "com os olhos" }, { label: "a1", text: "de perto" }] },
    { number: "2", text: "conhecer", details: [] },
    { number: "3", text: "", details: [{ label: "b", text: "sem o três" }] },
  ]);
});

it("sabe quando o sentido só diz algo com os detalhes", () => {
  const empty = (text: string, details = [{ label: "a", text: "x" }]) => needsDetails({ number: "1", text, details });
  for (const text of ["equivalente a 264", "com respeito às pessoas", "metáf.", "(plural)", "de separação", ""]) expect(empty(text), text).toBe(true);
  for (const text of ["propósito", "ver", "de homens que geraram filhos"]) expect(empty(text), text).toBe(false);
  expect(empty("equivalente a 264", [])).toBe(false);
});

it("junta os sentidos que o texto original separa por letra", () => {
  expect(["G0435G", "G4286", "H0430"].map(baseStrong)).toEqual(["G0435", "G4286", "H0430"]);
});
