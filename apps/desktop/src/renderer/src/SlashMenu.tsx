import { decodeBcv, foldText, formatReference } from "@scriptorium/core";
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Bible, StudyText } from "../../shared/api.ts";
import type { Citation, OriginalWord } from "./draft.ts";
import { Icon } from "./icons.tsx";
import { behindOf, originalOf } from "./original.ts";
import { toRows } from "./rows.ts";
import type { Target } from "./slash.ts";

export interface SlashKeys {
  /** Se a tecla era para o menu. */
  press(key: string): boolean;
}

interface Item {
  key: string;
  icon: "library" | "original";
  title: string;
  /** Em que língua está o título. */
  language?: string;
  text: string;
  /** O texto que vai entrar, inteiro. */
  full?: boolean;
  pick(): void;
}

interface Props {
  ref: Ref<SlashKeys>;
  target: Target;
  /** A que está em leitura vem primeiro. */
  bibles: Bible[];
  /** Se o Novo Testamento em grego está instalado. */
  greek: boolean;
  /** Se alguma Bíblia traz números Strong: ela serve aos dois Testamentos. */
  numbered: boolean;
  /** Embaixo do "/", dentro do texto. */
  left: number;
  top: number;
  onPick(source: Citation | OriginalWord): void;
  /** Escreve o resto do pedido no lugar da pessoa. */
  onType(text: string): void;
  /** O id da opção marcada, para o campo dizer aos leitores de tela. */
  onActive(id: string | undefined): void;
}

const optionId = (index: number) => `slash-${index}`;

/** O que "/" oferece, enquanto a pessoa escreve. O foco continua no texto. */
export function SlashMenu({ ref, target, bibles, greek, numbered, left, top, onPick, onType, onActive }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const bcv = target.kind === "words" ? target.bcv : target.kind === "passage" ? target.passage.refStart : target.kind === "start" ? target.verses[0] : undefined;
  const words = target.kind === "words";
  const chapter = bcv === undefined ? undefined : Math.floor(bcv / 1000);
  const [verses, setVerses] = useState<{ chapter: number; rows: ReturnType<typeof toRows> }>();
  const [study, setStudy] = useState<{ bcv: number; texts: StudyText[] }>();
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState(0);
  /** Enter antes de o texto chegar: vale quando chegar. */
  const waiting = useRef(false);
  const ids = useMemo(() => bibles.map(({ id }) => id), [bibles]);

  useEffect(() => {
    if (bcv === undefined) return;
    let current = true;
    setFailed(false);
    const fail = () => current && setFailed(true);
    if (words) {
      window.scriptorium.getStudy(bcv, bibles[0]?.id ?? 0).then((texts) => {
        // O texto grego traz a forma exata de cada palavra; sem ele, valem as da Bíblia com números.
        const originals = texts.filter(({ numberedId }) => numberedId === undefined);
        if (current) setStudy({ bcv, texts: originals.length > 0 ? originals : texts });
      }, fail);
    }
    else {
      const { book, chapter: number } = decodeBcv(bcv);
      window.scriptorium.getChapter(ids, book, number).then((found) => current && setVerses({ chapter: chapter!, rows: toRows(found, ids) }), fail);
    }
    return () => {
      current = false;
    };
  }, [words ? bcv : chapter, words, ids]);

  const rows = verses?.chapter === chapter ? verses?.rows : undefined;
  const loading = bcv !== undefined && !failed && (words ? study?.bcv !== bcv : !rows);
  const items = ((): Item[] => {
    if (loading || failed) return [];
    const cite = (bible: Bible, column: number, refStart: number, refEnd: number, title: string, full: boolean): Item[] => {
      const found = rows!.filter((row) => row.bcv >= refStart && row.bcv <= refEnd && row.cells[column]?.text);
      if (found.length === 0) return [];
      // A tradução pode não ter todos: a fonte diz só o que entrou.
      const citation: Citation = { kind: "bible", text: found.map(({ cells }) => cells[column]!.text).join(" "), work: bible.key, title: bible.title, author: "", refStart: found[0]!.bcv, refEnd: found.at(-1)!.bcv };
      return [{ key: `${bible.key}-${refStart}`, icon: "library", title, text: citation.text, full, pick: () => onPick(citation) }];
    };
    if (target.kind === "start") return target.verses.flatMap((verse) => cite(bibles[0]!, 0, verse, verse, formatReference({ refStart: verse, refEnd: verse }), false));
    if (target.kind === "passage") {
      const { refStart, refEnd } = target.passage;
      const found = bibles.flatMap((bible, column) => cite(bible, column, refStart, refEnd, bible.title, column === 0));
      const language = decodeBcv(refStart).book < 40 ? "hebraico" : "grego";
      if (refStart === refEnd && (numbered || (greek && language === "grego"))) found.push({ key: "original", icon: "original", title: `Uma palavra em ${language}`, text: "Escolher entre as palavras deste versículo", pick: () => onType(` ${language}`) });
      return found;
    }
    if (target.kind !== "words") return [];
    const filter = foldText(target.filter.trim());
    return study!.texts.flatMap(({ language: textLanguage, numberedId, words }) =>
      words.flatMap((word, index): Item[] => {
        const entry = word.entries[0];
        const found = entry && (numberedId === undefined ? originalOf(word, target.bcv, textLanguage) : behindOf(entry, target.bcv));
        if (!found) return [];
        const { language } = found;
        // Numa Bíblia com números, a palavra em português é a que a pessoa procura.
        const translated = numberedId === undefined ? "" : word.word;
        const meaning = entry.translation?.senses[0]?.text || entry.definition;
        if (filter && ![found.text, found.translit, entry.lemma, meaning, translated].some((text) => foldText(text).includes(filter))) return [];
        return [{ key: `${language}-${index}`, icon: "original", title: found.text, language, text: [translated, found.translit, meaning].filter(Boolean).join(" · "), pick: () => onPick(found) }];
      }),
    );
  })();

  const at = Math.min(chosen, Math.max(0, items.length - 1));
  // Outro pedido começa pelo primeiro.
  const request = JSON.stringify(target);
  useLayoutEffect(() => {
    setChosen(0);
    waiting.current = false;
  }, [request]);
  useEffect(() => {
    if (loading || !waiting.current) return;
    waiting.current = false;
    items[0]?.pick();
  }, [loading]);
  useLayoutEffect(() => {
    root.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at, request, loading]);
  const active = items.length > 0 ? optionId(at) : undefined;
  useEffect(() => onActive(active), [active]);
  useEffect(() => () => onActive(undefined), []);
  // Perto do fim da janela, a página sobe para o menu caber.
  useLayoutEffect(() => {
    root.current?.scrollIntoView({ block: "nearest" });
  }, [top, items.length]);

  useImperativeHandle(ref, () => ({
    press: (key) => {
      if (key === "Enter" || key === "Tab") {
        if (loading) return (waiting.current = true);
        items[at]?.pick();
        return items.length > 0;
      }
      if ((key !== "ArrowDown" && key !== "ArrowUp") || items.length === 0) return false;
      setChosen((at + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
      return true;
    },
  }));

  const heading = target.kind === "start" ? (target.verses.length > 0 ? "Da passagem do sermão" : "") : target.kind === "hint" ? "" : target.kind === "words" ? `Palavras de ${formatReference({ refStart: target.bcv, refEnd: target.bcv })}` : formatReference(target.passage);
  const nothing = target.kind === "words" ? (target.filter ? "Nenhuma palavra assim neste versículo." : "Este versículo não tem palavras ligadas ao original.") : "Nenhuma das suas Bíblias tem esta passagem.";
  return (
    <div ref={root} className="slash-menu" style={{ left, top }} onMouseDown={(event) => event.preventDefault()}>
      {heading && <p className="slash-head">{heading}</p>}
      {items.length > 0 && (
        <ul role="listbox" id="slash-menu" aria-label="Citar">
          {items.map((item, index) => (
            <li key={item.key} id={optionId(index)} role="option" aria-selected={index === at} data-full={item.full} onMouseMove={() => index !== at && setChosen(index)} onClick={item.pick}>
              <Icon name={item.icon} />
              <span>
                <b lang={item.language}>{item.title}</b>
                <span>{item.text}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div role="status">
        {target.kind === "hint" && <p>{target.text}</p>}
        {failed && <p>Não foi possível ler a passagem. Tente de novo.</p>}
        {!loading && !failed && items.length === 0 && (target.kind === "words" || target.kind === "passage") && <p>{nothing}</p>}
        {target.kind === "start" && <p>{target.verses.length > 0 ? "Ou continue: 28, para outro versículo deste capítulo; jo 3:16-17, para qualquer passagem." : "Escreva a passagem, como em jo 3:16-17."}</p>}
      </div>
    </div>
  );
}
