/** "G0435G" é um dos sentidos de "G0435", que é como os dicionários impressos numeram. */
export const baseStrong = (strongId: string): string => /^[GH]\d+/.exec(strongId)?.[0] ?? strongId;

/** Um sentido principal de um verbete, com os detalhes que o dicionário põe abaixo dele. */
export interface Sense {
  number: string;
  text: string;
  details: { label: string; text: string }[];
}

/** Lê os sentidos guardados um por linha: "1) ver", "1a) com os olhos". */
export function readSenses(source: string): Sense[] {
  const senses: Sense[] = [];
  for (const line of source.split("\n")) {
    const [, number, label, text] = /^(\d+)([a-z\d]*)\)\s*(.*)$/.exec(line) ?? [];
    if (!number || text === undefined) continue;
    const last = senses.at(-1);
    if (!label) senses.push({ number, text, details: [] });
    else if (last?.number === number) last.details.push({ label, text });
    else senses.push({ number, text: "", details: [{ label, text }] });
  }
  return senses;
}

/** "equivalente a 264", "com respeito às pessoas", "metáf.": só com os detalhes o sentido diz alguma coisa. */
export const needsDetails = ({ text, details }: Sense): boolean =>
  details.length > 0 && (/^(?:|\(.*\)|metáf\.?|propriamente|univ\.?|objetivamente|subjetivamente|coletivamente|individualmente|de \S+)$/i.test(text) || (text.length < 45 && /^(?:equivalente a|o mesmo que|com respeito|em referência|do ato de|dito d[aeo])/i.test(text)));
