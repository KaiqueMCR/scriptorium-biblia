import { foldText, formatReference, getBook, readSenses } from "@scriptorium/core";
import type { WorkSample } from "@scriptorium/db";
import type { BibleCheck, DictionaryCheck } from "@scriptorium/importer";
import { useEffect, useRef, useState } from "react";
import type { CatalogWork, Commentary, ImportKind, OwnBible, OwnDictionary, WorkBook } from "../../shared/api.ts";
import { Confirm } from "./Confirm.tsx";
import { Cover } from "./Cover.tsx";
import { Icon } from "./icons.tsx";
import { formatSize, type Installer } from "./installer.ts";
import { keys, moveFocus } from "./keyboard.ts";
import type { Added, Library, Notice, Question, Review } from "./library.ts";
import { Empty, Screen } from "./Screen.tsx";

interface Props {
  library: Library;
  catalog: CatalogWork[];
  ownBibles: OwnBible[];
  dictionary: OwnDictionary | null;
  /** Quantas Bíblias há ao todo: a última não pode ser removida. */
  /** Se alguma Bíblia traz números Strong. */
  numbered: boolean;
  bibleCount: number;
  installer: Installer;
  onRemove(key: string): Promise<void>;
  /** Abre um material para ler. */
  onRead(id: number): void;
  /** Abre a correção do texto de um material. */
  onCorrect(id: number): void;
  /** Pela chave da Bíblia. */
  onCorrectBible(key: string): void;
}

const SECTIONS: [ImportKind, string][] = [["material", "Materiais"], ["bible", "Bíblias e originais"]];
export const FORMATS: Record<ImportKind, string> = {
  material: "PDF, EPUB, Word (.docx), HTML, Markdown (.md) ou TXT",
  bible: "EPUB, Word (.docx), HTML, Markdown (.md), TXT ou USFM",
};

export function LibraryScreen({ library, onRead, onCorrect, ...texts }: Props) {
  const { commentaries, questions, review, section, leave } = library;
  const panel = useRef<HTMLDivElement>(null);
  const focus = () => panel.current?.focus({ preventScroll: true });
  const counts = { material: commentaries.length, bible: texts.ownBibles.length + (texts.dictionary ? 1 : 0) + texts.catalog.filter(({ status }) => status !== "available").length };
  useEffect(() => leave, [leave]);
  // O botão de cancelar some com a importação; quem usa o teclado continua daqui.
  const { importing } = library;
  useEffect(() => {
    if (!importing && document.activeElement === document.body) focus();
  }, [importing]);

  return (
    <Screen title="Biblioteca">
      {/* Uma de cada vez, e nunca durante uma conferência. */}
      {questions[0] && !review && !importing && <Ask key={questions.length} question={questions[0]} onAnswer={(kind) => {
          library.answer(questions[0]!, kind);
          if (!kind) focus();
        }} />}
      <div className="tabs" role="tablist" aria-label="Seções da Biblioteca" onKeyDown={(event) => moveFocus(event)?.click()}>
        {SECTIONS.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            role="tab"
            data-move
            id={`library-tab-${kind}`}
            aria-selected={section === kind}
            aria-controls="library-panel"
            tabIndex={section === kind ? 0 : -1}
            onClick={() => library.setSection(kind)}
          >
            {label} <span>{counts[kind]}</span>
          </button>
        ))}
      </div>
      <div id="library-panel" ref={panel} role="tabpanel" aria-labelledby={`library-tab-${section}`} tabIndex={-1}>
        {section === "material" ? <Materials library={library} onRead={onRead} onCorrect={onCorrect} onRemoved={focus} /> : <Texts library={library} {...texts} onRemoved={focus} />}
      </div>
    </Screen>
  );
}

/** Aparece só enquanto há arquivos sendo arrastados: cada metade da janela diz o que eles são. */
export function DropZones({ over }: { over: NonNullable<Library["dragging"]> }) {
  return (
    <div className="drop-zones">
      {([["material", "Material", ""], ["bible", "Bíblia ou dicionário", ". Dicionário Strong em PDF"]] as const).map(([kind, label, more]) => (
        <div key={kind} data-drop={kind} data-over={over === kind}>
          <p>
            <b>{label}</b>
            {FORMATS[kind]}{more}
          </p>
        </div>
      ))}
    </div>
  );
}

function AddButton({ library, kind, children }: { library: Library; kind: ImportKind; children: string }) {
  return (
    <button type="button" className="outlined add-files" title={kind === "material" ? `Adicionar materiais (${keys("Mod+O")})` : undefined} aria-disabled={library.importing} onClick={() => library.add(kind)}>
      <Icon name="plus" />
      {children}
    </button>
  );
}

/** Com poucos materiais, procurar seria mais um campo sem uso. */
const MANY = 6;

function Materials({ library, onRead, onCorrect, onRemoved }: { library: Library; onRead(id: number): void; onCorrect(id: number): void; onRemoved(): void }) {
  const { commentaries, fresh, importing } = library;
  const [find, setFind] = useState("");
  const [editing, setEditing] = useState<number>();
  // O que acabou de entrar não pode ficar escondido por uma procura antiga.
  useEffect(() => setFind(""), [importing]);
  const words = foldText(find).split(/\s+/).filter(Boolean);
  const shown = commentaries.filter(({ id, title, author }) => {
    const name = foldText(`${title} ${author}`);
    return id === editing || words.every((word) => name.includes(word));
  });
  const visible = commentaries.filter((work) => work.visible).length;
  const ids = commentaries.map(({ id }) => id);
  const focusMenu = (id: number) => requestAnimationFrame(() => {
    const button = document.querySelector<HTMLElement>(`[popovertarget="work-menu-${id}"]`);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "nearest" });
  });
  /** Depois de conferir: volta ao aviso, se ele continua ali, ou à linha do material. */
  const focusWork = (id: number) => requestAnimationFrame(() => {
    const button = document.querySelector<HTMLElement>(`[data-check="${id}"]`);
    if (button) button.focus();
    else focusMenu(id);
  });
  return (
    <>
      <div className="works-head">
        {(commentaries.length >= MANY || find) && (
          <label className="search-field find">
            <Icon name="search" />
            <input
              type="search"
              value={find}
              aria-label="Procurar por título ou autor"
              placeholder="Título ou autor"
              spellCheck={false}
              onChange={(event) => setFind(event.target.value)}
              onKeyDown={(event) => {
                // Com texto, o Esc só limpa o campo; vazio, fecha a Biblioteca.
                if (event.key === "Escape" && find) event.stopPropagation();
              }}
            />
          </label>
        )}
        {commentaries.length > 0 && <p role={words.length > 0 ? "status" : undefined}>{words.length > 0 ? `${number(shown.length)} de ${number(commentaries.length)} materiais` : `${visible} de ${commentaries.length} no estudo`}</p>}
        {commentaries.length > 1 && words.length === 0 && (
          <button type="button" className="link" onClick={() => library.show(ids, visible < ids.length)}>
            {visible < ids.length ? "Marcar todos" : "Desmarcar todos"}
          </button>
        )}
        {commentaries.length > 0 && <AddButton library={library} kind="material">Adicionar materiais</AddButton>}
      </div>
      <Status library={library} kind="material" onDone={focusWork} onCorrect={onCorrect} onRemoved={onRemoved} />
      {commentaries.length === 0 ? (
        !importing && (
          <Empty icon="library" title="Traga os seus comentários e estudos" action={<AddButton library={library} kind="material">Adicionar materiais</AddButton>}>
            Eles aparecem ao lado de cada versículo de que falam. Escolha ou arraste arquivos em {FORMATS.material}. O PDF é o que mais falha na leitura: se puder escolher, use EPUB ou Word.
          </Empty>
        )
      ) : shown.length === 0 ? (
        <p className="hint">Nenhum título ou autor com “{find.trim()}”.</p>
      ) : (
        <ul className="works" aria-label="Materiais que aparecem no estudo">
          {shown.map((work) =>
            work.id === editing ? (
              <EditWork
                key={work.id}
                work={work}
                onSave={async (title, author, cover) => {
                  if (cover !== undefined) await library.setCover(work.id, cover);
                  await library.rename(work.id, title, author);
                  setEditing(undefined);
                  focusMenu(work.id);
                }}
                onCancel={() => {
                  setEditing(undefined);
                  focusMenu(work.id);
                }}
              />
            ) : (
              <WorkRow
                key={work.id}
                work={work}
                fresh={fresh.has(work.id)}
                onShow={(visible) => library.show([work.id], visible)}
                onRead={() => onRead(work.id)}
                onCorrect={() => onCorrect(work.id)}
                onEdit={() => setEditing(work.id)}
                onKeep={() => focusMenu(work.id)}
                onRemove={() => {
                  library.remove(work.id);
                  onRemoved();
                }}
              />
            ),
          )}
        </ul>
      )}
    </>
  );
}

interface WorkRowProps {
  work: Commentary;
  fresh: boolean;
  onShow(visible: boolean): void;
  onRead(): void;
  onCorrect(): void;
  onEdit(): void;
  onKeep(): void;
  onRemove(): void;
}

/** O que se faz sempre fica à vista; corrigir e remover, no menu. */
function WorkRow({ work: { id, title, author, visible, ofBible }, fresh, onShow, onRead, onCorrect, onEdit, onKeep, onRemove }: WorkRowProps) {
  const [removing, setRemoving] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const choose = (action: () => void) => () => {
    menu.current?.hidePopover();
    action();
  };
  return (
    <li>
      <label>
        <input type="checkbox" checked={visible} onChange={(event) => onShow(event.target.checked)} />
        <span>
          <b>{title}</b>
          {fresh && <New />}
          <small>{ofBible ? "Vem com a Bíblia" : author || "Sem autor"}</small>
        </span>
      </label>
      {removing ? (
        <Confirm
          onConfirm={onRemove}
          onKeep={() => {
            setRemoving(false);
            onKeep();
          }}
        />
      ) : (
        <>
          <button type="button" className="outlined read" aria-label={`Ler ${title}`} onClick={onRead}>
            Ler
          </button>
          <button type="button" className="quiet work-more" popoverTarget={`work-menu-${id}`} aria-label={`Mais opções de ${title}`} title="Mais opções">
            <Icon name="more" />
          </button>
          <div
            ref={menu}
            popover="auto"
            id={`work-menu-${id}`}
            className="popover work-menu"
            onKeyDown={(event) => moveFocus(event)}
            onToggle={(event) => event.newState === "open" && menu.current?.querySelector("button")?.focus()}
          >
            <button type="button" data-move onClick={choose(onEdit)}>
              <Icon name="note" />
              Mudar título, autor e capa
            </button>
            {!ofBible && (
              <>
                <button type="button" data-move className="correct-text" onClick={choose(onCorrect)}>
                  <Icon name="study" />
                  Corrigir a leitura
                </button>
                <hr />
                <button type="button" data-move onClick={choose(() => setRemoving(true))}>
                  <Icon name="trash" />
                  Remover da biblioteca
                </button>
              </>
            )}
          </div>
        </>
      )}
    </li>
  );
}

function EditWork({ work, onSave, onCancel }: { work: Commentary; onSave(title: string, author: string, cover?: Uint8Array | null): void; onCancel(): void }) {
  const [cover, setCover] = useState<NewCover>();
  const [title, setTitle] = useState(work.title);
  const [author, setAuthor] = useState(work.author);
  return (
    <li>
      <form
        className="edit-work"
        aria-label={`Mudar ${work.title}`}
        onSubmit={(event) => {
          event.preventDefault();
          if (title.trim()) onSave(title, author, cover && (cover.own ? cover.bytes : null));
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.stopPropagation();
          onCancel();
        }}
      >
        <CoverField work={work} title={title} cover={cover} onCover={setCover} />
        <WorkFields title={title} author={author} onTitle={setTitle} onAuthor={setAuthor} />
        <div className="confirm">
          <button type="submit" className="outlined">Salvar</button>
          <button type="button" className="outlined plain" onClick={onCancel}>Cancelar</button>
        </div>
      </form>
    </li>
  );
}

/** A capa escolhida, ainda por salvar. */
type NewCover = { shown: string | null } & ({ own: true; bytes: Uint8Array } | { own: false });

/** Bem mais do que uma tela de alta definição mostra. */
const COVER_HEIGHT = 600;

/** Qualquer imagem que o Chromium abre vira um JPEG pequeno. */
async function readCover(file: File): Promise<NewCover> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.height = Math.min(COVER_HEIGHT, image.height);
  canvas.width = Math.max(1, Math.round((image.width * canvas.height) / image.height));
  const context = canvas.getContext("2d")!;
  // O JPEG não tem transparência.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const shown = canvas.toDataURL("image/jpeg", 0.9);
  return { own: true, shown, bytes: Uint8Array.from(atob(shown.slice(shown.indexOf(",") + 1)), (letter) => letter.charCodeAt(0)) };
}

function CoverField({ work, title, cover, onCover }: { work: Commentary; title: string; cover: NewCover | undefined; onCover(cover: NewCover): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [failed, setFailed] = useState(false);
  const read = (file: File | undefined) => {
    if (!file) return;
    setFailed(false);
    readCover(file).then(onCover, () => setFailed(true));
  };
  return (
    <div
      className="cover-field"
      role="group"
      aria-label="Capa"
      data-over={over || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        read(event.dataTransfer.files[0]);
      }}
    >
      <Cover id={work.id} title={title} {...(cover && { shown: cover.shown })} />
      <div>
        <b>Capa</b>
        <div>
          <button type="button" className="outlined" onClick={() => input.current!.click()}>Escolher imagem</button>
          {(cover ? cover.own : work.ownCover) && (
            <button type="button" className="link" onClick={() => void window.scriptorium.getCover(work.id, true).then((shown) => onCover({ own: false, shown }), () => setFailed(true))}>
              Voltar à capa original
            </button>
          )}
        </div>
        {failed ? <small role="alert">Não foi possível abrir esta imagem. Tente uma em JPG, PNG ou WebP.</small> : <small>Ou arraste uma imagem para cá.</small>}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => {
          read(event.target.files?.[0]);
          event.target.value = "";
        }} />
      </div>
    </div>
  );
}

function WorkFields({ title, author, onTitle, onAuthor }: { title: string; author: string; onTitle(title: string): void; onAuthor(author: string): void }) {
  return (
    <div className="fields">
      <label>
        Título
        <input type="text" required maxLength={200} autoFocus value={title} onChange={(event) => onTitle(event.target.value)} />
      </label>
      <label>
        Autor
        <input type="text" maxLength={200} value={author} placeholder="Sem autor" onChange={(event) => onAuthor(event.target.value)} />
      </label>
    </div>
  );
}

const New = () => <span className="new">Novo</span>;

/** Pede uma confirmação, no próprio lugar. */
function Remove({ title, onRemove }: { title: string; onRemove(): void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="outlined plain remove" aria-label={`Remover ${title}`} onClick={() => setAsking(true)}>
        Remover
      </button>
    );
  }
  return (
    <Confirm
      onConfirm={() => {
        setAsking(false);
        onRemove();
      }}
      onKeep={() => setAsking(false)}
    />
  );
}

/** O andamento da importação e, no mesmo lugar, o resultado dela. */
function Status({ library, kind, onDone, onCorrect, onRemoved }: { library: Library; kind: ImportKind; onDone?(id: number): void; onCorrect?(id: number): void; onRemoved?(): void }) {
  const { progress, importing, commentaries } = library;
  const [checking, setChecking] = useState<number>();
  useEffect(() => setChecking(undefined), [importing]);
  const notices = library.notices.filter((notice) => notice.kind === kind);
  const added = notices.find(({ added }) => added && added.id === checking)?.added;
  const work = commentaries.find(({ id }) => id === added?.id);
  const close = (id: number) => {
    setChecking(undefined);
    onDone?.(id);
  };
  return (
    <>
      {progress && !library.saving && <Progress progress={progress} onCancel={library.cancel} />}
      <div role="status">
        {!library.importing && notices.length > 0 && <Notices notices={notices} works={commentaries} retry={kind === "material" ? library.retry : undefined} checking={checking} onCheck={(id) => setChecking(id === checking ? undefined : id)} onClose={library.dismiss} />}
      </div>
      {!importing && work && added && (
        <CheckWork
          key={work.id}
          work={work}
          added={added}
          onSave={async (title, author) => {
            // Sem mudança, conferir não é o mesmo que corrigir: o nome continua a vir do arquivo.
            if (title.trim() !== work.title || author.trim() !== work.author) await library.rename(work.id, title, author);
            close(work.id);
          }}
          onCorrect={() => onCorrect?.(work.id)}
          onRemove={() => {
            setChecking(undefined);
            library.remove(work.id);
            onRemoved?.();
          }}
          onClose={() => close(work.id)}
        />
      )}
    </>
  );
}

export function Progress({ progress: { kind, file, index, total, fraction }, onCancel }: { progress: NonNullable<Library["progress"]>; onCancel(): void }) {
  const percent = Math.round(((index - 1 + fraction) / total) * 100);
  return (
    <div className="strip">
      <p>
        <b>{kind === "bible" ? "Lendo" : "Importando"} {file}</b>
        <small>{total > 1 ? `Arquivo ${index} de ${total} · ${percent}%` : kind === "bible" ? "Alguns segundos" : `${percent}%`}</small>
      </p>
      <button type="button" className="link" onClick={onCancel}>Cancelar</button>
      <progress value={kind === "bible" ? undefined : percent} max={100} aria-label="Andamento da importação" />
    </div>
  );
}

/** Quantos materiais o aviso lista antes de pedir um clique. */
const LISTED = 6;

function Notices({ notices, works, retry, checking, onCheck, onClose }: { notices: Notice[]; works: Commentary[]; retry: Library["retry"]; checking: number | undefined; onCheck(id: number): void; onClose(): void }) {
  const [all, setAll] = useState(false);
  // O nome vem da biblioteca, para acompanhar as correções. Sem autor vem primeiro: é o que mais pede conferência.
  const imported = notices
    .flatMap(({ added }) => works.filter(({ id }) => id === added?.id))
    .sort((a, b) => Number(a.author !== "") - Number(b.author !== ""));
  const failures = notices.flatMap(({ failure }) => failure ?? []);
  // Vários arquivos viram uma conta só; as falhas nunca ficam escondidas.
  const total = imported.length + failures.length;
  const several = total > 1;
  const lines = several ? notices.filter(({ added, failure }) => !added && !failure) : notices;
  // Um PDF guarda letras em posições, e não parágrafos: a leitura é um palpite, e a pessoa precisa saber.
  const pdf = notices.some(({ added }) => added && /\.pdf$/i.test(added.file) && works.some(({ id }) => id === added.id));
  const listed = all || imported.length <= LISTED + 1 ? imported : imported.slice(0, LISTED);
  const check = ({ id, title }: Commentary) => (
    <button type="button" className="link" data-check={id} aria-expanded={checking === id} aria-label={several ? `Conferir ${title}` : undefined} onClick={() => onCheck(id)}>
      Conferir
    </button>
  );
  return (
    <div className="strip" data-several={several}>
      <div>
        {several && imported.length > 0 && (
          <p><b>{failures.length > 0 ? `${number(imported.length)} de ${number(total)} materiais ${imported.length === 1 ? "adicionado" : "adicionados"}` : `${number(total)} materiais adicionados`}</b></p>
        )}
        {/* Depois de sair da Biblioteca restam só as falhas, sem a conta do todo. */}
        {several && imported.length === 0 && <p><b>{number(failures.length)} arquivos não entraram</b></p>}
        {lines.length > 0 && (
          <ul className="notices">
            {lines.map(({ text, failed }) => <li key={text} data-failed={failed}>{text}</li>)}
          </ul>
        )}
        {pdf && <p className="hint">Em PDF, a leitura pode ter falhas: parágrafos partidos ou ligados ao versículo errado. Se tiver o mesmo livro em EPUB ou Word, prefira.</p>}
      </div>
      {!several && imported[0] && check(imported[0])}
      {retry && failures.length > 0 && (
        <button type="button" className="link" onClick={retry.run}>
          {retry.count === 1 ? "Tentar de novo" : `Tentar os ${number(retry.count)} de novo`}
        </button>
      )}
      <button type="button" className="link" onClick={onClose}>Fechar</button>
      {several && imported.length > 0 && (
        <ul className="notices added">
          {listed.map((work) => (
            <li key={work.id}>
              <span><b>{work.title}</b> · {work.author || "sem autor"}</span>
              {check(work)}
            </li>
          ))}
          {listed.length < imported.length && (
            <li><button type="button" className="link" onClick={() => setAll(true)}>Ver os outros {number(imported.length - listed.length)}</button></li>
          )}
        </ul>
      )}
      {several && failures.length > 0 && (
        <div className="failures">
          {imported.length > 0 && <p>{failures.length === 1 ? "1 não entrou:" : `${number(failures.length)} não entraram:`}</p>}
          <ul className="notices">
            {failures.map(({ file, reason }, i) => <li key={i}><b>{file}</b><br />{reason}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

/** "em Romanos 8", "entre Romanos 1 e 16", "em Romanos e Gálatas", "em 27 livros, de Mateus a Apocalipse". */
function coverage(books: readonly WorkBook[]): string {
  const names = books.map(({ book }) => getBook(book).name);
  if (books.length > 3) return `em ${number(books.length)} livros, de ${names[0]} a ${names.at(-1)}`;
  if (books.length !== 1) return names.length > 0 ? `em ${new Intl.ListFormat("pt-BR").format(names)}` : "";
  const chapters = books[0]!.chapters.filter((chapter) => chapter > 0);
  if (chapters.length === 0) return `na introdução de ${names[0]}`;
  return chapters.length === 1 ? `em ${names[0]} ${chapters[0]}` : `entre ${names[0]} ${chapters[0]} e ${chapters.at(-1)}`;
}

/** O que entrou, com um pedaço do texto: o nome se corrige ali mesmo, e o que saiu errado se remove. */
function CheckWork({ work, added, onSave, onCorrect, onRemove, onClose }: { work: Commentary; added: Added; onSave(title: string, author: string): Promise<void>; onCorrect(): void; onRemove(): void; onClose(): void }) {
  const [title, setTitle] = useState(work.title);
  const [author, setAuthor] = useState(work.author);
  const [found, setFound] = useState<{ sample: WorkSample | undefined; books: WorkBook[] }>();
  const [removing, setRemoving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    let current = true;
    Promise.all([window.scriptorium.getWorkSample(work.id), window.scriptorium.getWorkContents(work.id)]).then(
      ([sample, books]) => current && setFound({ sample, books }),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [work.id]);
  useEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
  }, [found]);
  const where = found && added.passages ? coverage(found.books) : "";
  const sample = found?.sample;
  return (
    <form
      ref={form}
      className="review check-work"
      aria-label={`Conferir ${work.title}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim()) void onSave(title, author);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.stopPropagation();
        onClose();
      }}
    >
      <p className="hint">Arquivo: {added.file}</p>
      <WorkFields title={title} author={author} onTitle={setTitle} onAuthor={setAuthor} />
      <p>
        {added.passages && <><b>{added.passages}</b>{where && `, ${where}`}</>}
        {added.passages && added.citations && (where ? ", e " : " e ")}
        {added.citations && (added.passages ? added.citations : <b>{added.citations}</b>)}.
        {added.unlinked && " O que ficou sem versículo continua no material, na ordem do arquivo."}
      </p>
      {sample && (
        <blockquote>
          “{sample.text}” <cite>{sample.cites && "cita "}{formatReference(sample)}</cite>
        </blockquote>
      )}
      {removing ? (
        <Confirm onConfirm={onRemove} onKeep={() => setRemoving(false)} />
      ) : (
        <div className="confirm">
          <button type="submit" className="outlined">Salvar</button>
          {/* O nome escrito vai junto: abrir a correção não é desistir dele. */}
          <button type="button" className="outlined correct-text" onClick={() => void (title.trim() ? onSave(title, author) : Promise.resolve()).then(onCorrect)}>Corrigir a leitura</button>
          <button type="button" className="outlined plain" onClick={() => setRemoving(true)}>Remover da biblioteca</button>
        </div>
      )}
    </form>
  );
}

function Ask({ question: { file, looksLike }, onAnswer }: { question: Question; onAnswer(kind?: ImportKind): void }) {
  const answers: [ImportKind, string][] =
    looksLike === "dictionary" ? [["bible", "Adicionar como dicionário"], ["material", "Adicionar como material"]]
    : looksLike === "bible" ? [["bible", "Adicionar como Bíblia"], ["material", "Manter como material"]] : [["material", "Adicionar como material"]];
  return (
    <section className="ask" aria-labelledby="ask-title">
      <h3 id="ask-title">
        {looksLike === "dictionary" ? `“${file}” parece um dicionário Strong` : looksLike === "bible" ? `“${file}” parece uma Bíblia` : `“${file}” não parece uma Bíblia`}
      </h3>
      <p>
        {looksLike === "dictionary"
          ? "Como dicionário, ele explica as palavras embaixo da Bíblia. Como material, quase nada dele apareceria no estudo."
          : looksLike === "material"
          ? "Se for um comentário, um estudo ou um livro, ele pode entrar em Materiais."
          : "Uma Bíblia vira uma coluna de leitura. Um material aparece no estudo, ligado aos versículos."}
      </p>
      <div className="confirm">
        {answers.map(([kind, label], i) => (
          <button key={kind} type="button" className="outlined" autoFocus={i === 0} onClick={() => onAnswer(kind)}>
            {label}
          </button>
        ))}
        <button type="button" className="outlined plain" onClick={() => onAnswer()}>
          Não adicionar
        </button>
      </div>
    </section>
  );
}

const LANGUAGES: Record<string, string> = { pt: "Português", en: "Inglês", es: "Espanhol", grc: "Grego", und: "Outro idioma" };
const number = (value: number) => value.toLocaleString("pt-BR");

/** O que o app leu, antes de gravar: falhas ficam à vista, e a pessoa decide. */
interface ReviewProps<T> {
  check: T;
  library: Library;
  onDone(): void;
}

export function ReviewFile({ review: { check, dictionary }, ownBibles, ...rest }: { review: Review; ownBibles: OwnBible[] } & Omit<ReviewProps<never>, "check">) {
  return dictionary ? <ReviewDictionary check={dictionary} {...rest} /> : <ReviewBible check={check} ownBibles={ownBibles} {...rest} />;
}

/** Enquanto grava, os botões ficam no lugar e o andamento aparece ao lado: nada sai da tela. */
function ReviewActions({ label, library, onDone }: { label: string; library: Library; onDone(): void }) {
  return (
    <div className="confirm">
      <button type="submit" className="outlined" aria-disabled={library.saving}>{library.saving ? "Adicionando…" : label}</button>
      <button type="button" className="outlined plain" onClick={() => {
        if (library.saving) return library.cancel();
        library.discard();
        onDone();
      }}>Cancelar</button>
      {library.saving && <progress aria-label="Andamento da importação" />}
    </div>
  );
}

function ReviewDictionary({ check: { title: suggested, greek, hebrew, covered, sample, replaces }, library, onDone }: ReviewProps<DictionaryCheck>) {
  const [title, setTitle] = useState(suggested);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const words = [greek > 0 && `${number(greek)} palavras gregas`, hebrew > 0 && `${number(hebrew)} hebraicas`].filter(Boolean).join(" e ");
  return (
    <form
      className="review"
      aria-labelledby="review-title"
      onSubmit={(event) => {
        event.preventDefault();
        if (!library.saving) library.confirm(title, "pt");
      }}
    >
      <h3 id="review-title" ref={heading} tabIndex={-1}>Confira antes de adicionar</h3>
      <p><b>Dicionário Strong em português</b>: {words}.</p>
      <blockquote lang="pt">
        <b lang={sample.strongId.startsWith("G") ? "grc" : "hbo"}>{sample.word}</b> {readSenses(sample.senses).map(({ number, text }) => `${number} ${text}`).join("; ")} <cite>{sample.strongId}</cite>
      </blockquote>
      <p>
        {covered === null
          ? "Os significados aparecem embaixo da Bíblia quando o Novo Testamento grego estiver na sua biblioteca."
          : `Explica ${(Math.floor(covered * 1000) / 10).toLocaleString("pt-BR")}% das palavras do seu Novo Testamento grego.`}
      </p>
      {hebrew > 0 && <p className="hint">As palavras hebraicas ficam guardadas, mas ainda não aparecem: falta o texto hebraico.</p>}
      <div className="fields">
        <label>
          Nome
          <input type="text" required maxLength={80} readOnly={library.saving} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
      </div>
      {replaces !== null && <p>Ele toma o lugar de “{replaces}”, que já está na biblioteca.</p>}
      <ReviewActions label={replaces === null ? "Adicionar dicionário" : "Substituir dicionário"} library={library} onDone={onDone} />
    </form>
  );
}

/** Um trecho que caiba em duas linhas. */
const short = (text: string) => (text.length > 140 ? `${text.slice(0, text.lastIndexOf(" ", 140))}…` : text);

function ReviewBible({ check, ownBibles, library, onDone }: ReviewProps<BibleCheck> & { ownBibles: OwnBible[] }) {
  const [title, setTitle] = useState(check.title);
  const [language, setLanguage] = useState(check.language);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const same = ownBibles.find((bible) => foldText(bible.title) === foldText(title.trim()));
  const { missing, missingTotal, suspect, doubts, details } = check;
  const clean = !suspect && !doubts && missingTotal === 0 && check.warnings.length === 0;

  return (
    <form
      className="review"
      aria-labelledby="review-title"
      onSubmit={(event) => {
        event.preventDefault();
        if (!library.saving) library.confirm(title, language);
      }}
    >
      <h3 id="review-title" ref={heading} tabIndex={-1}>{clean ? "Tudo certo com esta Bíblia" : "Confira antes de adicionar"}</h3>
      {doubts && (
        <div className="strip suspect doubts">
          <p><b>{doubts.total === 1 ? "1 versículo aparece" : `${number(doubts.total)} versículos aparecem`} duas vezes no arquivo, com textos diferentes</b></p>
          <p><b>{doubts.label}</b> fica assim: “{short(doubts.kept)}”</p>
          <p>O outro texto vira uma nota no versículo: “{short(doubts.other)}”</p>
          {doubts.others.length > 0 && <p>Também: {doubts.others.join(", ")}{doubts.total > doubts.others.length + 1 && " e outros"}.</p>}
          <p>Se o certo for o outro, dá para trocar depois, em “Corrigir”.</p>
        </div>
      )}
      {suspect && (
        <div className="strip suspect">
          <p><b>{suspect.total === 1 ? "1 versículo parece" : `${number(suspect.total)} versículos parecem`} trazer texto a mais, como notas ou títulos</b></p>
          <p><b>{suspect.label}</b> {suspect.ending ? "termina assim" : "traz isto"}: “{suspect.text}”</p>
          {suspect.others.length > 0 && <p>Também: {suspect.others.join(", ")}{suspect.total > suspect.others.length + 1 && " e outros"}.</p>}
          <p>Se adicionar assim, esse texto aparece como se fosse da Bíblia.</p>
        </div>
      )}
      <p>
        <b>{check.coverage}</b>: {number(check.chapters)} {check.chapters === 1 ? "capítulo" : "capítulos"} e {number(check.verses)} {check.verses === 1 ? "versículo" : "versículos"}{missingTotal === 0 && ", sem faltar nenhum"}.
      </p>
      <blockquote lang={language}>
        {check.sample.text} <cite>{check.sample.label}</cite>
      </blockquote>
      {check.warnings.map((text) => <p key={text}>{text}</p>)}
      {missingTotal > 0 && (
        <details>
          <summary>
            <Icon name="down" />
            {missingTotal === 1 ? "Falta 1 trecho" : `Faltam ${number(missingTotal)} trechos`}
          </summary>
          <p>
            {missing.join("; ")}
            {missingTotal > missing.length && ` e mais ${number(missingTotal - missing.length)}`}.
          </p>
          <p className="hint">Algumas traduções omitem versículos de propósito, como Mateus 17:21. Muitas faltas indicam um arquivo incompleto.</p>
        </details>
      )}
      {details.length > 0 && (
        <details>
          <summary>
            <Icon name="down" />
            O que vem junto com o texto
          </summary>
          {details.map((text) => <p key={text}>{text}</p>)}
        </details>
      )}
      <div className="fields">
        <label>
          Nome
          <input type="text" required maxLength={80} readOnly={library.saving} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          Idioma
          <span className="select">
            <select disabled={library.saving} value={language} onChange={(event) => setLanguage(event.target.value)}>
              {["pt", "en", "es", "und"].map((code) => <option key={code} value={code}>{LANGUAGES[code]}</option>)}
            </select>
            <Icon name="down" />
          </span>
        </label>
      </div>
      {same && <p>Ela toma o lugar de “{same.title}”, que já está na biblioteca. Suas anotações ficam.</p>}
      <ReviewActions label={same ? "Substituir Bíblia" : "Adicionar Bíblia"} library={library} onDone={onDone} />
    </form>
  );
}

/** O que se diz de uma Bíblia da pessoa, aqui e na primeira abertura. */
export const describeOwn = ({ language, books }: OwnBible) =>
  `${LANGUAGES[language] ?? language} · ${books === 66 ? "Bíblia completa" : books === 1 ? "1 livro" : `${books} livros`} · arquivo seu`;

/** Bíblias e originais: os da pessoa, o que já está aqui e o que dá para baixar. */
function Texts({ library, catalog, ownBibles, dictionary, numbered, bibleCount, installer, onRemove, onCorrectBible, onRemoved }: Omit<Props, "onRead" | "onCorrect"> & { onRemoved(): void }) {
  const [failed, setFailed] = useState(false);
  const remove = (key: string) => {
    setFailed(false);
    onRemove(key).catch(() => setFailed(true));
    onRemoved();
  };
  // Uma obra incompleta já está aqui, mesmo que ainda dê para completá-la. A que a pessoa mandou baixar também: é lá que se vê o andamento.
  const mine = ({ key, status }: CatalogWork) => status !== "available" || installer.queue.includes(key) || installer.failures[key] !== undefined;
  const here = catalog.filter(mine);
  const available = catalog.filter((work) => !mine(work));
  /** O texto grego, enquanto ninguém o pediu. */
  const greek = available.find(({ kind }) => kind === "original");
  // Sem nenhuma Bíblia não há o que ler: a última fica.
  const row = (work: CatalogWork) => (
    <CatalogRow key={work.key} work={work} installer={installer} removable={work.kind !== "bible" || bibleCount > 1} onRemove={() => remove(work.key)} onCorrect={onCorrectBible} onInstall={onRemoved} />
  );
  return (
    <div className="texts">
      {library.review && (library.saving || library.progress?.kind !== "bible") && (
        <ReviewFile key={library.review.ref} review={library.review} ownBibles={ownBibles} library={library} onDone={onRemoved} />
      )}
      <div className="works-head">
        <h3 id="texts-here">Na sua biblioteca</h3>
        {!library.review && <AddButton library={library} kind="bible">Adicionar Bíblia ou dicionário</AddButton>}
      </div>
      <Status library={library} kind="bible" />
      {greek && !numbered && library.notices.some(({ dictionary }) => dictionary) && (
        <div className="strip">
          <p>Falta o texto grego, que liga cada palavra da Bíblia ao dicionário. Sem ele, os significados não aparecem.</p>
          <button type="button" className="outlined" onClick={() => installer.install([greek.key])}>
            <Icon name="download" />
            Baixar o texto grego · {formatSize(greek.bytes)}
          </button>
        </div>
      )}
      {failed && <p role="alert">Não foi possível remover. Tente de novo.</p>}
      {(ownBibles.length + here.length > 0 || dictionary) && (
        <ul className="catalog own" aria-labelledby="texts-here">
            {ownBibles.map((bible) => {
              const { key, title } = bible;
              return <li key={key}>
                <div className="text">
                  <b>{title}</b>
                  {library.fresh.has(title) && <New />}
                  <small>{describeOwn(bible)}</small>
                </div>
                <CorrectBibleButton id={key} title={title} onCorrect={onCorrectBible} />
                {bibleCount > 1 && <Remove title={title} onRemove={() => remove(key)} />}
              </li>;
            })}
            {here.map(row)}
            {dictionary && (
              <li>
                <div className="text">
                  <b>{dictionary.title}</b>
                  {library.fresh.has(dictionary.title) && <New />}
                  <small>Dicionário das palavras originais, em português · arquivo seu</small>
                </div>
                <Remove title={dictionary.title} onRemove={() => remove(dictionary.key)} />
              </li>
            )}
        </ul>
      )}
      {available.length > 0 && (
        <details className="free">
          <summary>
            <Icon name="down" />
            Textos gratuitos ({available.length})
          </summary>
          <p className="hint">Baixados direto de quem os publica. Depois, funcionam sem internet.</p>
          <ul className="catalog" aria-label="Textos gratuitos">{available.map(row)}</ul>
        </details>
      )}
    </div>
  );
}

/** Um texto do catálogo, na biblioteca ou ainda por baixar. */
function CorrectBibleButton({ id, title, onCorrect }: { id: string; title: string; onCorrect(key: string): void }) {
  return <button type="button" className="outlined plain correct-bible-button" data-bible={id} aria-label={`Corrigir o texto de ${title}`} onClick={() => onCorrect(id)}>Corrigir</button>;
}

function CatalogRow({ work, installer, removable, onRemove, onCorrect, onInstall }: { work: CatalogWork; installer: Installer; removable: boolean; onRemove(): void; onCorrect(key: string): void; /** A linha muda de lista: o foco precisa de outro lugar. */ onInstall(): void }) {
  const { key, title, status, language, license, bytes, about, bundled } = work;
  const verb = status === "partial" ? "Completar" : bundled ? "Adicionar" : "Baixar";
  const position = installer.queue.indexOf(key);
  const percent = Math.round(installer.fraction * 100);
  const failure = installer.failures[key];
  return (
    <li>
      <div className="text">
        <b>{title}</b>
        <small>{about}</small>
        <small>{LANGUAGES[language]} · {license}{status === "partial" && " · só alguns livros instalados"}</small>
        {position >= 0 && <progress value={position === 0 ? percent : 0} max={100} aria-label={`${bundled ? "Preparando" : "Baixando"} ${title}`} />}
        {position < 0 && failure && <p role="alert">{failure}</p>}
      </div>
      {position >= 0 ? (
        <button type="button" className="outlined plain" aria-label={`Cancelar ${title}`} onClick={() => installer.cancel(key)}>
          Cancelar
        </button>
      ) : status === "installed" ? (
        <>
          {work.kind === "bible" && <CorrectBibleButton id={key} title={title} onCorrect={onCorrect} />}
          {removable && <Remove title={title} onRemove={onRemove} />}
        </>
      ) : (
        <button type="button" className="outlined get" aria-label={bundled ? `${verb} ${title}` : `${verb} ${title}, ${formatSize(bytes)}`} onClick={() => {
          installer.install([key]);
          onInstall();
        }}>
          {verb}{!bundled && ` · ${formatSize(bytes)}`}
        </button>
      )}
    </li>
  );
}
