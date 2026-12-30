import { encodeBcv } from "@scriptorium/core";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { CatalogWork, OwnBible, Startup } from "../../shared/api.ts";
import { type Appearance, COLORS, type Session, ZOOM_STEPS } from "../../shared/session.ts";
import { flushSync } from "react-dom";
import { Icon, Mark } from "./icons.tsx";
import { formatSize, type Installer } from "./installer.ts";
import { MAC } from "./keyboard.ts";
import { type Library, useLibrary } from "./library.ts";
import { describeOwn, FORMATS, Progress, ReviewFile } from "./LibraryScreen.tsx";
import { COLOR_LABELS, Stepper } from "./Settings.tsx";

type Step = "welcome" | "use" | "source" | "own" | "texts" | "download";

interface Use {
  key: string;
  title: string;
  about: string;
  /** As Bíblias que a pessoa pode baixar, já marcadas. Só o ponto de partida: nada fica trancado, e tudo isto se muda depois. */
  works: string[];
  start: Pick<Session, "study" | "view">;
}

const USES: readonly [Use, ...Use[]] = [
  {
    key: "read",
    title: "Ler a Bíblia todos os dias",
    about: "Só o texto na tela, sem nada disputando atenção.",
    works: ["blivre"],
    start: { study: false, view: "comments" },
  },
  {
    key: "study",
    title: "Estudar por conta própria",
    about: "O texto, o significado de cada palavra e os seus materiais ao lado.",
    works: ["blivre"],
    start: { study: true, view: "comments" },
  },
  {
    key: "teach",
    title: "Preparar aulas e mensagens",
    about: "Duas traduções para comparar, com os seus materiais ao lado.",
    works: ["blivre", "nbv"],
    start: { study: true, view: "comments" },
  },
];

/** João 1: um começo conhecido. */
const START = { book: 43, chapter: 1 };
const LANGUAGES: Record<string, string> = { pt: "Em português", en: "Em inglês" };

interface Props {
  startup: Startup;
  appearance: Appearance;
  onAppearance(appearance: Appearance): void;
  installer: Installer;
  /** Lê a biblioteca de novo, depois de adicionar ou tirar uma Bíblia. */
  onRefresh(): Promise<void>;
  /** Abre a leitura; o que ainda estiver baixando continua. */
  onFinish(session: Session): Promise<void>;
}

/** Primeira abertura: a capa fechada, que vai se abrindo até sair e deixar a página. */
export function Onboarding({ startup, appearance, onAppearance, installer, onRefresh, onFinish }: Props) {
  const { ownBibles } = startup;
  // O texto grego fica para depois, na Biblioteca: a que vem com o app já liga as palavras ao original.
  const catalog = startup.catalog.filter(({ kind }) => kind === "bible");
  const almeida = catalog.find(({ bundled }) => bundled);
  const [{ step, from }, setSteps] = useState<{ step: Step; from?: Step }>({ step: "welcome" });
  const setStep = (next: Step) => setSteps({ step: next, from: step });
  const [use, setUse] = useState<Use>(USES[1]!);
  const [chosen, setChosen] = useState<readonly string[]>(USES[1]!.works);
  /** As outras obras do catálogo, além da sugestão. */
  const [more, setMore] = useState(false);
  const [opening, setOpening] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  // Quem usa leitor de tela ou teclado acompanha a troca de passo pelo título.
  useEffect(() => {
    if (!first.current) heading.current?.focus();
    first.current = false;
  }, [step]);

  const works = catalog.filter(({ key }) => chosen.includes(key));
  const pending = works.filter(({ status }) => status !== "installed");
  const hasBible = ownBibles.length > 0 || works.length > 0;
  const bibles = works.filter(({ status }) => status === "installed");
  const failed = pending.filter(({ key }) => installer.failures[key]);

  const library = useLibrary(
    startup.commentaries,
    // Com o download em andamento, a escolha já foi feita.
    useCallback(() => {
      if (step === "download") return false;
      setSteps((now) => (now.step === "own" ? now : { step: "own", from: now.step }));
      return true;
    }, [step]),
    onRefresh,
    "bible",
  );
  const busyWithOwn = library.importing || library.review !== undefined;
  const removeOwn = async (key: string) => {
    await window.scriptorium.removeWork(key);
    await onRefresh();
  };
  // Quem veio pelo próprio arquivo não escolheu a sugestão, que ficou marcada no outro caminho.
  const chosenBibles = works.filter(({ status }) => step === "download" || status === "installed");
  // A da pessoa primeiro, se estiver completa. A que ainda está baixando entra na segunda coluna quando chegar.
  const columns = [
    ...ownBibles.filter(({ books }) => books === 66),
    ...chosenBibles.filter(({ status }) => status === "installed"),
    ...ownBibles.filter(({ books }) => books < 66),
    ...chosenBibles.filter(({ status }) => status !== "installed"),
  ].map(({ key }) => key);
  /** João 1, ou o começo da Bíblia que vai abrir. */
  const start = ownBibles.find(({ key }) => key === columns[0])?.start ?? START;

  const choose = (next: Use) => {
    setUse(next);
    setChosen(next.works);
  };
  const toggle = (key: string) => setChosen(chosen.includes(key) ? chosen.filter((item) => item !== key) : [...chosen, key]);
  const submit = (action: () => void) => (event: FormEvent) => {
    event.preventDefault();
    action();
  };
  const download = () => {
    if (!hasBible) return;
    installer.install(pending.map(({ key }) => key));
    setStep("download");
  };
  const finish = async () => {
    setOpening(true);
    // A capa termina de sair por cima antes de a leitura entrar.
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) await new Promise((resolve) => setTimeout(resolve, 420));
    const verse = encodeBcv(start.book, start.chapter, 1);
    await onFinish({
      ...start,
      verse: use.start.study ? verse : null,
      top: null,
      columns: columns.slice(0, use.key === "teach" ? 2 : 1),
      ...use.start,
      material: null, panel: { side: null, below: null, word: null },
    });
  };

  const back = (target: Step) => (
    <button type="button" className="step-back" onClick={() => setStep(target)}>
      <Icon name="left" />
      Voltar
    </button>
  );
  const cover = (title: string, text: ReactNode, target?: Step) => (
    <div className="ob-cover" data-mac={MAC}>
      <Mark />
      <div className="ob-title">
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        <p>{text}</p>
      </div>
      {target && back(target)}
    </div>
  );

  if (step === "welcome") {
    return (
      <div className="onboarding" data-step="welcome">
        <div className="ob-cover" role="main" data-mac={MAC}>
          <Mark />
          <div className="ob-title">
            <h1 ref={heading} tabIndex={-1}>A Bíblia aberta, e tudo o que você tem sobre ela ao lado.</h1>
            <p>Traduções, as palavras originais e os seus próprios estudos, juntos no mesmo versículo. Tudo guardado no seu computador, sem conta e sem anúncios.</p>
            <button type="button" className="ob-main" onClick={() => setStep("use")}>
              Começar
            </button>
          </div>
          <div className="ob-look">
            <fieldset>
              <legend>Cor da capa</legend>
              <div className="ob-colors">
                {COLORS.map((color) => (
                  <label key={color} data-color={color} title={COLOR_LABELS[color]}>
                    <input
                      type="radio"
                      name="cover"
                      aria-label={COLOR_LABELS[color]}
                      checked={appearance.color === color}
                      onChange={() => void window.scriptorium.setColor(color).then(onAppearance)}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Tamanho de tudo</legend>
              <Stepper value={appearance.zoom} steps={ZOOM_STEPS} onStep={(direction) => window.scriptorium.stepZoom(direction).then(onAppearance)} />
            </fieldset>
          </div>
        </div>
      </div>
    );
  }

  if (step === "use") {
    return (
      <div className="onboarding" data-step="use" data-from={from}>
        {cover("Como você pretende usar?", "A resposta define só como a tela começa. Nada fica de fora, e dá para mudar tudo depois.", "welcome")}
        <main className="ob-page" key="use">
          <form onSubmit={submit(() => setStep("source"))}>
            <fieldset className="ob-uses">
              <legend className="sr-only">Como você pretende usar?</legend>
              {USES.map((item) => (
                <label key={item.key}>
                  <input type="radio" name="use" checked={use === item} onChange={() => choose(item)} />
                  <Sketch use={item.key} />
                  <span>
                    <b>{item.title}</b>
                    <span>{item.about}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="ob-actions">
              <button type="submit" className="ob-main">Continuar</button>
            </div>
          </form>
        </main>
      </div>
    );
  }

  if (step === "source") {
    return (
      <div className="onboarding" data-step="source" data-from={from}>
        {cover("Com qual Bíblia você quer começar?", "Escolha um caminho. Os outros continuam disponíveis depois, na Biblioteca.", "use")}
        <main className="ob-page" key="source">
          <div className="ob-ways">
            {almeida && (
              <button type="button" onClick={() => {
                setChosen([almeida.key]);
                if (almeida.status !== "installed") installer.install([almeida.key]);
                setStep("download");
              }}>
                <Icon name="library" />
                <span>
                  <b>Começar com a {almeida.title}</b>
                  <span>Já vem com o app. Clique numa palavra para ver o original, em grego ou hebraico. Essa ligação é experimental: foi feita com ajuda de IA e pode ter erros.</span>
                </span>
                <Icon name="right" />
              </button>
            )}
            {([
              ["texts", "download", "Baixar outra Bíblia gratuita", "Traduções de uso livre. Precisa de internet só agora."],
              ["own", "file", "Usar um arquivo meu", `Uma Bíblia que já está no seu computador, em ${FORMATS.bible}. Funciona sem internet.`],
            ] as const).map(([target, icon, title, about]) => (
              <button key={target} type="button" onClick={() => {
                if (target === "texts" && almeida && chosen.includes(almeida.key)) setChosen(use.works);
                setStep(target);
              }}>
                <Icon name={icon} />
                <span>
                  <b>{title}</b>
                  <span>{about}</span>
                </span>
                <Icon name="right" />
              </button>
            ))}
          </div>
        </main>
      </div>
    );
  }

  if (step === "own") {
    return (
      <div className="onboarding" data-step="own" data-from={from} data-opening={opening}>
        {cover("Usar um arquivo meu", "O app lê o arquivo, mostra o que encontrou e só então guarda.", "source")}
        <main className="ob-page" key="own">
          <Own library={library} bibles={ownBibles} onRemove={removeOwn} />
          {/* Fora da conferência, que é um formulário também. */}
          {ownBibles.length > 0 && (
            <form onSubmit={submit(() => {
              if (!busyWithOwn) void finish();
            })}>
              <p className="hint">Comentários, sermões e estudos entram depois, pela Biblioteca.</p>
              <div className="ob-actions">
                <button type="submit" className="ob-main" aria-disabled={busyWithOwn}>Começar a ler</button>
                <p role="status">{busyWithOwn ? "Antes, termine de adicionar a outra Bíblia." : ""}</p>
              </div>
            </form>
          )}
        </main>
      </div>
    );
  }

  if (step === "texts") {
    const size = pending.reduce((sum, { bytes }) => sum + bytes, 0);
    // Só a sugestão e o que a pessoa marcou; o resto do catálogo fica a um clique.
    const offered = catalog.filter(({ bundled }) => !bundled);
    const shown = offered.filter(({ key }) => more || use.works.includes(key) || chosen.includes(key));
    const others = offered.length - shown.length;
    const groups = Map.groupBy(shown, ({ language }) => LANGUAGES[language] ?? language);
    return (
      <div className="onboarding" data-step="texts" data-from={from} data-opening={opening}>
        {cover("Baixar outra Bíblia gratuita", "Uma sugestão já vem marcada. É só baixar, ou trocar pelo que preferir.", "source")}
        <main className="ob-page" key="texts">
          <form onSubmit={submit(download)}>
            {[...groups].map(([name, items]) => (
              <fieldset key={name} className="ob-works">
                <legend>{name}</legend>
                {items.map((work) => <Work key={work.key} work={work} checked={chosen.includes(work.key)} onToggle={() => toggle(work.key)} />)}
              </fieldset>
            ))}
            {others > 0 && (
              <p className="ob-more">
                <button type="button" className="link" onClick={(event) => {
                  // O botão some: quem usa o teclado continua na primeira que apareceu.
                  const form = event.currentTarget.form!;
                  const before = new Set(form.querySelectorAll("input"));
                  flushSync(() => setMore(true));
                  [...form.querySelectorAll("input")].find((input) => !before.has(input))?.focus({ preventScroll: true });
                }}>
                  Ver outros textos ({others})
                </button>
              </p>
            )}
            <div className="ob-actions">
              <button type="submit" className="ob-main" aria-disabled={!hasBible}>{pending.length > 0 ? "Baixar" : "Continuar"}</button>
              <p role="status">
                {!hasBible ? "Escolha pelo menos uma Bíblia." : pending.length > 0 ? `${formatSize(size)} no total` : "Nada para baixar."}
              </p>
            </div>
          </form>
        </main>
      </div>
    );
  }

  const busy = works.some(({ key }) => installer.queue.includes(key));
  const bundled = works.length > 0 && works.every(({ bundled }) => bundled);
  const ready = bibles.length > 0 || ownBibles.length > 0;
  return (
    <div className="onboarding" data-step="download" data-opening={opening}>
      {cover(
        ready ? "Pronto. Boa leitura." : failed.length > 0 && !busy ? (bundled ? "Não deu para preparar" : "Não deu para baixar") : "Preparando sua Bíblia",
        ready
          ? busy
            ? "O que falta continua baixando enquanto você lê."
            : bundled ? "Ela funciona sem internet. As palavras pontilhadas abrem o original." : "O que você baixou funciona sem internet."
          : failed.length > 0 && !busy
            ? bundled ? "Tente de novo, ou volte e escolha outro caminho." : "Nada foi perdido. Suas escolhas continuam marcadas."
            : bundled ? "Só um instante: ela já vem com o app." : "Só desta vez precisa de internet. Depois, tudo funciona sem ela.",
        busy || ready ? undefined : bundled ? "source" : "texts",
      )}
      <main className="ob-page" key="download">
        <ul className="ob-downloads" aria-label="Andamento">
          {works.map((work) => (
            <Download key={work.key} work={work} installer={installer} />
          ))}
        </ul>
        {ready && <FirstVerse startup={startup} work={ownBibles.find(({ books }) => books === 66) ?? bibles.find(({ key }) => chosen.includes(key)) ?? bibles[0] ?? ownBibles[0]!} />}
        <div className="ob-actions">
          {ready && (
            <button type="button" className="ob-main" autoFocus onClick={() => void finish()}>
              {start.book === START.book ? "Abrir em João 1" : "Começar a ler"}
            </button>
          )}
          {!busy && failed.length > 0 && (
            <button type="button" className={ready ? "outlined plain" : "ob-main"} onClick={download}>
              Tentar de novo
            </button>
          )}
          {busy && !ready && (
            <button
              type="button"
              className="outlined plain"
              onClick={() => {
                for (const { key } of [...works].reverse()) if (installer.queue.includes(key)) installer.cancel(key);
                setStep(bundled ? "source" : "texts");
              }}
            >
              Cancelar
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

/** Quem já tem uma Bíblia começa por ela, com a mesma conferência da Biblioteca. */
function Own({ library, bibles, onRemove }: { library: Library; bibles: OwnBible[]; onRemove(key: string): Promise<void> }) {
  const { review, progress, importing } = library;
  const [failed, setFailed] = useState(false);
  const section = useRef<HTMLElement>(null);
  const focus = () => section.current?.focus({ preventScroll: true });
  // Com a Bíblia no lugar, o próximo passo é ler.
  const count = useRef(bibles.length);
  useEffect(() => {
    if (bibles.length > count.current) document.querySelector<HTMLElement>(".ob-actions .ob-main")?.focus();
    count.current = bibles.length;
  }, [bibles.length]);
  const question = library.questions[0];
  const problems = question
    ? [`“${question.file}” não parece uma Bíblia. Se for um comentário ou um livro, adicione-o depois, pela Biblioteca.`]
    : library.notices.flatMap(({ failed, text }) => (failed ? [text] : []));
  const add = () => {
    for (const item of library.questions) library.answer(item);
    library.add("bible");
  };
  return (
    <section ref={section} className="ob-own" data-empty={bibles.length === 0} aria-label="Sua Bíblia" tabIndex={-1}>
      {bibles.map((bible) => (
        <div key={bible.key} className="strip">
          <p>
            <b>{bible.title}</b>
            <small>{describeOwn(bible)}</small>
          </p>
          <button type="button" className="outlined plain" aria-label={`Tirar ${bible.title}`} aria-disabled={importing} onClick={() => {
            if (importing) return;
            setFailed(false);
            onRemove(bible.key).then(focus, () => setFailed(true));
          }}>
            Tirar
          </button>
        </div>
      ))}
      {review && (library.saving || !importing) ? (
        <ReviewFile key={review.ref} review={review} ownBibles={bibles} library={library} onDone={focus} />
      ) : progress ? (
        <Progress progress={progress} onCancel={library.cancel} />
      ) : (
        <div className={bibles.length > 0 ? "ob-another" : "strip"}>
          {bibles.length === 0 && (
            <p>
              <b>Escolha o arquivo da sua Bíblia</b>
              <small>{FORMATS.bible}</small>
            </p>
          )}
          <button type="button" className={bibles.length > 0 ? "link" : "outlined"} aria-disabled={importing} onClick={add}>
            {bibles.length > 0 ? "Adicionar outra do computador" : "Escolher arquivo"}
          </button>
        </div>
      )}
      <div role="alert">
        {failed && <p>Não foi possível tirar a Bíblia. Tente de novo.</p>}
        {!importing && problems.map((text) => <p key={text}>{text}</p>)}
      </div>
    </section>
  );
}

function Work({ work, checked, onToggle }: { work: CatalogWork; checked: boolean; onToggle(): void }) {
  return (
    <label>
      <input type="checkbox" checked={checked} onChange={onToggle} />
      <span>
        <span className="ob-work-head">
          <b>{work.title}</b>
          <small>{formatSize(work.bytes)} · {work.license}</small>
        </span>
        <span>{work.about}</span>
        {work.sample && <q lang={work.language}>{work.sample}</q>}
      </span>
    </label>
  );
}

function Download({ work, installer }: { work: CatalogWork; installer: Installer }) {
  const { key, title, status } = work;
  const position = installer.queue.indexOf(key);
  const percent = Math.round(installer.fraction * 100);
  const failure = installer.failures[key];
  return (
    <li data-state={status === "installed" ? "done" : position === 0 ? "running" : "waiting"}>
      <b>{title}</b>
      <span>{status === "installed" ? "Pronta para ler" : position === 0 ? (percent < 85 ? `${percent}%` : "Preparando o texto…") : failure ? (work.bundled ? "Não deu certo" : "Não baixou") : position > 0 ? "Na fila" : ""}</span>
      {status !== "installed" && position >= 0 && <progress value={position === 0 ? percent : 0} max={100} aria-label={`${work.bundled ? "Preparando" : "Baixando"} ${title}`} />}
      {failure && position < 0 && <p role="alert">{failure}</p>}
    </li>
  );
}

/** A prova de que chegou: a primeira frase do texto que vai abrir. */
function FirstVerse({ startup, work }: { startup: Startup; work: Pick<CatalogWork, "key" | "title" | "language"> }) {
  const [text, setText] = useState("");
  const bible = startup.bibles.find(({ key }) => key === work.key);
  const id = bible?.id;
  useEffect(() => {
    if (id === undefined) return;
    const { book, chapter } = START;
    window.scriptorium.getChapter([id], book, chapter).then((verses) => setText(verses.find(({ bcv }) => bcv === encodeBcv(book, chapter, 1))?.text ?? ""), () => {});
  }, [id]);
  if (!text) return null;
  return (
    <figure className="first-verse">
      <blockquote lang={work.language}>{text}</blockquote>
      <figcaption>João 1:1, {work.title}</figcaption>
    </figure>
  );
}

/** Miniatura de como a tela começa em cada uso. */
function Sketch({ use }: { use: string }) {
  const lines = (x: number, width: number) =>
    [12, 19, 26, 33, 40, 47].map((y, i) => <path key={y} d={`M${x} ${y}h${i === 3 ? width * 0.6 : width}`} />);
  return (
    <svg className="sketch" viewBox="0 0 96 60" aria-hidden="true">
      <path className="sketch-page" d="M0 0h96v60H0z" />
      {use !== "read" && <path className="sketch-cover" d="M64 0h32v60H64z" />}
      <g className="sketch-text">
        {use === "read" && lines(22, 52)}
        {use === "study" && lines(12, 40)}
        {use === "teach" && [lines(8, 21), lines(35, 21)]}
      </g>
      {use !== "read" && <path className="sketch-word" d="M70 15h17" />}
      {use !== "read" && <path className="sketch-soft" d="M70 26h20M70 33h20M70 40h13" />}
    </svg>
  );
}
