import { refreshCover } from "./Cover.tsx";
import type { BibleCheck, DictionaryCheck, ImportSummary } from "@scriptorium/importer";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Commentary, ImportKind, ImportOutcome, ImportProgress } from "../../shared/api.ts";

export interface Notice {
  /** A seção em que a mensagem aparece. */
  kind: ImportKind;
  text: string;
  /** O material que entrou, para a pessoa conferir. */
  added?: Added;
  /** O arquivo que falhou e por quê: com vários, cada um ganha a sua linha. */
  failure?: { file: string; reason: string };
  failed: boolean;
  /** Entrou um dicionário: a tela confere se falta o texto grego. */
  dictionary?: true;
}

export interface Added {
  id: number;
  file: string;
  /** O que o app achou no arquivo. */
  passages?: string;
  citations?: string;
  /** Há parágrafos que não aparecem no estudo. */
  unlinked: boolean;
}

/** Só a pessoa sabe se o arquivo é uma Bíblia, um dicionário ou um material. */
export interface Question {
  file: string;
  /** O código do arquivo, que o app já leu. */
  source: string;
  looksLike: ImportKind | "dictionary";
}

/** Uma Bíblia ou um dicionário, já lido, à espera da conferência da pessoa. */
export type Review = { file: string; ref: string } & ({ check: BibleCheck; dictionary?: undefined } | { check?: undefined; dictionary: DictionaryCheck });

export interface Library {
  /** Uma lista nova a cada mudança: serve de sinal para ler os comentários outra vez. */
  commentaries: Commentary[];
  /** A aba à vista na Biblioteca. */
  section: ImportKind;
  setSection(section: ImportKind): void;
  /** Presente enquanto há uma importação; kind diz em que seção. */
  progress: (ImportProgress & { kind: ImportKind }) | undefined;
  /** Uma importação começou, mesmo que a pessoa ainda esteja escolhendo os arquivos. */
  importing: boolean;
  /** Gravando o que está em conferência, que continua na tela. */
  saving: boolean;
  /** Sobre que metade da janela estão os arquivos arrastados; "elsewhere" até as metades aparecerem. */
  dragging: ImportKind | "elsewhere" | undefined;
  /** Resultado da última ação, uma linha por arquivo. */
  notices: Notice[];
  /** O que entrou desde que a Biblioteca foi aberta: o id do material ou o nome da Bíblia. */
  fresh: ReadonlySet<number | string>;
  dismiss(): void;
  /** Quantos arquivos dá para tentar de novo, e como. */
  retry: { count: number; run(): void } | undefined;
  /** Ao sair da Biblioteca, só as falhas continuam à espera de quem as leia. */
  leave(): void;
  questions: Question[];
  review: Review | undefined;
  add(kind: ImportKind): void;
  /** Sem kind, a pessoa desistiu do arquivo. */
  answer(question: Question, kind?: ImportKind): void;
  confirm(title: string, language: string): void;
  discard(): void;
  cancel(): void;
  remove(id: number): void;
  rename(id: number, title: string, author: string): Promise<void>;
  /** Null volta à capa do arquivo. */
  setCover(id: number, image: Uint8Array | null): Promise<void>;
  show(ids: number[], visible: boolean): void;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

const describeImport = ({ title, author, unlinked, replaced, sameName }: ImportSummary) =>
  [
    `“${title}” ${replaced ? "atualizado" : "adicionado"}.`,
    !author && "Está sem autor.",
    sameName && "Já havia outro material com este nome, e os dois foram mantidos.",
    unlinked > 0 && `${count(unlinked, "parágrafo ficou", "parágrafos ficaram")} sem versículo.`,
  ].filter(Boolean).join(" ");

const toNotice = (outcome: ImportOutcome, works: readonly Commentary[]): Notice[] => {
  if ("ref" in outcome) return [];
  if ("message" in outcome) return [{ kind: "material", text: `“${outcome.file}”: ${outcome.message}`, failure: { file: outcome.file, reason: outcome.message }, failed: true }];
  const { file, summary } = outcome;
  const id = works.find(({ key }) => key === summary.key)?.id;
  const { passages, citations, unlinked } = summary;
  const added = id !== undefined && {
    id,
    file,
    ...(passages > 0 && { passages: count(passages, "trecho bíblico comentado", "trechos bíblicos comentados") }),
    ...(citations > 0 && { citations: count(citations, "citação de versículo", "citações de versículos") }),
    unlinked: unlinked > 0,
  };
  return [{ kind: "material", text: describeImport(summary), failed: false, ...(added && { added }) }];
};

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
const areaOf = (event: DragEvent) => (event.target instanceof Element ? event.target.closest<HTMLElement>("[data-drop]")?.dataset["drop"] : undefined) as ImportKind | undefined;
const BIBLE_ONLY = /\.(?:u?sfm|zip)$/i;

/**
 * openLibrary: a importação veio do menu ou de um arquivo solto na janela, e a pessoa precisa acompanhá-la.
 * Se responde false, não é hora de importar.
 * onAdded: uma Bíblia ou um dicionário entrou na biblioteca.
 * only: na primeira abertura, só interessam Bíblias.
 */
export function useLibrary(initial: Commentary[], openLibrary: () => boolean | void, onAdded: (dictionary: boolean) => Promise<void>, only?: ImportKind): Library {
  const [commentaries, setCommentaries] = useState(initial);
  const [section, setSection] = useState<ImportKind>(initial.length > 0 ? "material" : "bible");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<Library["progress"]>();
  const [dragging, setDragging] = useState<Library["dragging"]>();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [retry, setRetry] = useState<{ ref: string; count: number }>();
  const [fresh, setFresh] = useState<Library["fresh"]>(new Set());
  const [questions, setQuestions] = useState<Question[]>([]);
  const [review, setReview] = useState<Review>();
  /** A seção que está trabalhando agora. */
  const busy = useRef<ImportKind>(undefined);
  const known = useRef(initial);
  known.current = commentaries;
  // As notas de uma Bíblia entram e saem com ela, e a biblioteca é lida de novo.
  useEffect(() => setCommentaries(initial), [initial]);
  const leave = useCallback(() => {
    setNotices((items) => items.filter(({ failed }) => failed));
    setFresh(new Set());
  }, []);

  // O app releu uma obra em segundo plano: a tela passa a mostrar a leitura nova.
  const refresh = useRef(onAdded);
  refresh.current = onAdded;
  useEffect(() => window.scriptorium.onReread((list) => {
    setCommentaries(list);
    void refresh.current(false);
  }), []);

  /** Uma tarefa por vez, com a mesma limpeza no fim. */
  const [saving, setSaving] = useState(false);
  const run = useCallback(async (kind: ImportKind, task: () => Promise<Notice[]>) => {
    if (busy.current) return;
    busy.current = kind;
    setSection(kind);
    setImporting(true);
    setNotices([]);
    setRetry(undefined);
    try {
      setNotices(await task());
    } catch {
      setNotices([{ kind, text: "Não foi possível importar. Sua biblioteca continua como estava.", failed: true }]);
    } finally {
      busy.current = undefined;
      setImporting(false);
      setSaving(false);
      setProgress(undefined);
    }
  }, []);

  const start = useCallback((kind: ImportKind, source?: File[] | string) => {
    if (kind === "material") {
      return run(kind, async () => {
        const { outcomes, cancelled, commentaries, retry } = await window.scriptorium.importCommentaries(source);
        setRetry(retry);
        const before = new Set(known.current.map(({ id }) => id));
        const replaced = new Set(outcomes.flatMap((outcome) => ("summary" in outcome && outcome.summary.replaced ? [outcome.summary.title] : [])));
        setFresh((items) => new Set([...items, ...commentaries.filter(({ id, title }) => !before.has(id) && !replaced.has(title)).map(({ id }) => id)]));
        setCommentaries(commentaries);
        setQuestions((items) => [...items, ...outcomes.flatMap((outcome): Question[] => ("ref" in outcome ? [{ file: outcome.file, source: outcome.ref, looksLike: outcome.looksLike }] : []))]);
        return [
          ...outcomes.flatMap((outcome) => toNotice(outcome, commentaries)),
          ...(cancelled ? [{ kind, text: "Importação cancelada. O arquivo que estava no meio não foi importado.", failed: false }] : []),
        ];
      });
    }
    return run(kind, async () => {
      const result = await window.scriptorium.reviewBible(source);
      if (!result) return [];
      if ("message" in result) return [{ kind, text: `“${result.file}”: ${result.message}`, failed: true }];
      const { file, ref, check, dictionary } = result;
      if (dictionary) setReview({ file, ref, dictionary });
      else if (check) setReview({ file, ref, check });
      else setQuestions((items) => [...items, { file, source: ref, looksLike: "material" }]);
      return [];
    });
  }, [run]);

  const change = useCallback((action: Promise<Commentary[]>, done: string, failure: string) => {
    return action.then(
      (list) => {
        setCommentaries(list);
        if (done) setNotices([{ kind: "material", text: done, failed: false }]);
      },
      () => setNotices([{ kind: "material", text: failure, failed: true }]),
    );
  }, []);

  useEffect(() => window.scriptorium.onImportProgress((next) => busy.current && setProgress({ ...next, kind: busy.current })), []);
  useEffect(
    () =>
      window.scriptorium.onImport((kind) => {
        if (document.querySelector("dialog[open]")) return;
        if ((!only || kind === only) && openLibrary() !== false) void start(kind);
      }),
    [start, openLibrary, only],
  );

  // Cada metade da janela diz o que o arquivo é; os formatos que só existem para Bíblias não deixam dúvida.
  useEffect(() => {
    let left: ReturnType<typeof setTimeout>;
    // Uma imagem, com o formulário da capa aberto, é para ela.
    const forCover = (event: DragEvent) => document.querySelector(".cover-field") !== null && [...event.dataTransfer!.items].every(({ type }) => type.startsWith("image/"));
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (forCover(event)) return;
      event.dataTransfer!.dropEffect = busy.current ? "none" : "copy";
      setDragging(busy.current ? undefined : (areaOf(event) ?? "elsewhere"));
      // "dragleave" dispara a cada elemento atravessado; a falta de "dragover" é mais confiável.
      clearTimeout(left);
      left = setTimeout(() => setDragging(undefined), 200);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (forCover(event)) return;
      clearTimeout(left);
      setDragging(undefined);
      const files = [...event.dataTransfer!.files];
      if (files.length === 0 || busy.current) return;
      if (openLibrary() === false) return;
      void start(only ?? (files.every(({ name }) => BIBLE_ONLY.test(name)) ? "bible" : (areaOf(event) ?? "material")), files);
    };
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      clearTimeout(left);
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, [start, openLibrary, only]);

  return {
    commentaries,
    section,
    setSection,
    progress,
    importing,
    saving,
    dragging,
    notices,
    fresh,
    dismiss: () => {
      setNotices([]);
      setRetry(undefined);
    },
    retry: retry && { count: retry.count, run: () => void start("material", retry.ref) },
    leave,
    questions,
    review,
    add: (kind) => void start(kind),
    answer: (question, kind) => {
      if (busy.current) return;
      setQuestions((items) => items.filter((item) => item !== question));
      if (kind) void start(kind, question.source);
    },
    confirm: (title, language) =>
      void run("bible", async () => {
        setSaving(true);
        const { ref, check, dictionary } = review!;
        const added = await window.scriptorium.addBible(ref, { title, language, hash: (check ?? dictionary).hash });
        // Cancelada ou com falha, a conferência continua na tela.
        if (!added) return [];
        if ("message" in added) return [{ kind: "bible", text: added.message, failed: true }];
        setReview(undefined);
        await onAdded(dictionary !== undefined);
        if (!added.replaced) setFresh((items) => new Set([...items, added.title]));
        if (dictionary) return [{ kind: "bible", text: `“${added.title}” ${added.replaced ? "atualizado" : "adicionado"}. Os significados aparecem no estudo, na aba Original.`, failed: false, dictionary: true }];
        return [{ kind: "bible", text: `“${added.title}” ${added.replaced ? "atualizada" : "adicionada"}. Escolha-a no nome da tradução, acima do texto.${added.notes ? ` ${count(added.notes, "nota dela ficou", "notas dela ficaram")} em Materiais.` : ""}`, failed: false }];
      }),
    discard: () => {
      setReview(undefined);
      setNotices([]);
    },
    cancel: () => void window.scriptorium.cancelImport(),
    remove: (id) =>
      void window.scriptorium.removeCommentary(id).then(
        (list) => {
          setCommentaries(list);
          // O resto da importação continua à espera de conferência.
          setNotices((items) => [
            ...items.filter(({ added, failure }) => failure ?? (added && added.id !== id)),
            { kind: "material", text: "Material removido. O arquivo original continua no seu computador.", failed: false },
          ]);
        },
        () => setNotices([{ kind: "material", text: "Não foi possível remover o material. Tente de novo.", failed: true }]),
      ),
    rename: async (id, title, author) => {
      await change(window.scriptorium.renameCommentary(id, title, author), "", "Não foi possível guardar o título e o autor. Tente de novo.");
      // Sozinho, o aviso já cumpriu o papel; com outros, a linha fica, com o nome novo.
      setNotices((items) => (items.length > 1 ? items : items.filter(({ added }) => added?.id !== id)));
    },
    setCover: async (id, image) => {
      await change(window.scriptorium.setCover(id, image), "", "Não foi possível guardar a capa. Tente de novo.");
      refreshCover(id);
    },
    show: (ids, visible) => void change(window.scriptorium.showCommentaries(ids, visible), "", "Não foi possível guardar a escolha. Tente de novo."),
  };
}
