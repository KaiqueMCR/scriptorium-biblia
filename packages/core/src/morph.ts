/** Análise de uma palavra grega em português, a partir do código de Robinson que acompanha o texto. */

const KINDS: Record<string, string> = {
  N: "substantivo", A: "adjetivo", T: "artigo", P: "pronome pessoal", R: "pronome relativo", C: "pronome recíproco", D: "pronome demonstrativo",
  K: "pronome correlativo", I: "pronome interrogativo", X: "pronome indefinido", Q: "pronome correlativo ou interrogativo", F: "pronome reflexivo", S: "pronome possessivo",
  ADV: "advérbio", CONJ: "conjunção", COND: "conjunção condicional", PRT: "partícula", PREP: "preposição", INJ: "interjeição", ARAM: "palavra aramaica", HEB: "palavra hebraica",
};
const CASES: Record<string, string> = { N: "nominativo", V: "vocativo", G: "genitivo", D: "dativo", A: "acusativo" };
const NUMBERS: Record<string, string> = { S: "singular", P: "plural" };
const GENDERS: Record<string, string> = { M: "masculino", F: "feminino", N: "neutro" };
const TENSES: Record<string, string> = { P: "presente", I: "imperfeito", F: "futuro", A: "aoristo", R: "perfeito", L: "mais-que-perfeito" };
const VOICES: Record<string, string> = {
  A: "voz ativa", M: "voz média", P: "voz passiva", E: "voz média ou passiva", D: "voz média (depoente)", O: "voz passiva (depoente)", N: "voz média ou passiva (depoente)", Q: "impessoal",
};
const MOODS: Record<string, string> = { I: "indicativo", S: "subjuntivo", O: "optativo", M: "imperativo", N: "infinitivo", P: "particípio" };
/** O que vem depois da flexão. Os demais sufixos (tipo de nome, variante ática) não ajudam a leitura. */
const EXTRAS: Record<string, string> = { "A-C": "comparativo", "A-S": "superlativo", "ADV-C": "comparativo", "ADV-S": "superlativo", "PRT-N": "de negação", "PRT-I": "interrogativa", "ADV-I": "interrogativo" };
const FIXED: Record<string, string> = { NUI: "numeral indeclinável", LI: "letra", PRI: "nome próprio indeclinável" };

const person = (digit: string) => `${digit}ª pessoa`;

/** "N-ASF" vira "substantivo feminino, acusativo singular". Vazio quando o código não é conhecido. */
export function describeMorph(code: string): string {
  const [kind = "", form = "", extra = ""] = code.split("-");
  if (kind === "V") return describeVerb(form, extra);
  const name = KINDS[kind];
  if (!name) return "";
  if (!form) return name;
  if (FIXED[form]) return FIXED[form];
  if (EXTRAS[`${kind}-${form}`]) return `${name} ${EXTRAS[`${kind}-${form}`]}`;
  const parts = /^([123])?([SP](?=[NVGDA][SP]))?([NVGDA])([SP])([MFN])?$/.exec(form);
  // Classes sem flexão podem trazer um sufixo que não descrevemos.
  if (!parts) return kind.length > 1 ? name : "";
  const [, who, owner, gramCase = "", number = "", gender = ""] = parts;
  const degree = EXTRAS[`${kind}-${extra}`];
  return [
    [name, GENDERS[gender], degree].filter(Boolean).join(" "),
    who && person(who) + (owner ? ` do ${NUMBERS[owner]}` : ""),
    `${CASES[gramCase]} ${NUMBERS[number]}`,
  ].filter(Boolean).join(", ");
}

function describeVerb(form: string, ending: string): string {
  const [, tense = "", voice = "", mood = ""] = /^2?([PIFARL])([AMPEDONQ])([ISOMNP])$/.exec(form) ?? [];
  if (!mood) return "verbo";
  const finite = /^([123])([SP])$/.exec(ending);
  const participle = /^([NVGDA])([SP])([MFN])$/.exec(ending);
  return [
    `verbo no ${MOODS[mood]}`,
    TENSES[tense],
    VOICES[voice],
    finite && `${person(finite[1]!)} do ${NUMBERS[finite[2]!]}`,
    participle && `${CASES[participle[1]!]} ${NUMBERS[participle[2]!]} ${GENDERS[participle[3]!]}`,
  ].filter(Boolean).join(", ");
}
