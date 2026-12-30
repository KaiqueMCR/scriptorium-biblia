import type { AnnotationCount } from "@scriptorium/db";
import { useEffect, useRef, useState } from "react";
import type { BackupReview, Restored } from "../../shared/api.ts";

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
const list = new Intl.ListFormat("pt-BR");
const describe = ({ notes, highlights, bookmarks, sermons, studies, paragraphs = 0, corrections = 0, covers = 0 }: AnnotationCount) =>
  list.format([plural(notes, "nota", "notas"), plural(highlights, "grifo", "grifos"), plural(bookmarks, "fita", "fitas"), ...(corrections > 0 ? [plural(corrections, "correção de leitura", "correções de leitura")] : []), ...(covers > 0 ? [plural(covers, "capa escolhida", "capas escolhidas")] : []), ...(paragraphs > 0 ? [plural(paragraphs, "parágrafo marcado", "parágrafos marcados")] : []), ...(sermons > 0 ? [plural(sermons, "sermão", "sermões")] : []), ...(studies > 0 ? [plural(studies, "estudo guardado", "estudos guardados")] : [])]);
const day = (at: number) => new Date(at).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });

function when(at: number): string {
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${date.toLocaleDateString("pt-BR", { day: "numeric", month: "long", ...(!sameYear && { year: "numeric" }) })}, às ${time}`;
}

/** Guardar e restaurar o que a pessoa escreveu, grifou e marcou. */
export function Backup({ onRestored }: { onRestored(restored: Restored): void }) {
  const [last, setLast] = useState<number | null>();
  const [review, setReview] = useState<Exclude<BackupReview, { message: string }>>();
  const [notice, setNotice] = useState<{ text: string; failed: boolean }>();
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  useEffect(() => void window.scriptorium.getLastBackup().then(setLast, () => {}), []);
  useEffect(() => question.current?.focus(), [review]);

  const run = async (failure: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      await task();
    } catch {
      setNotice({ text: failure, failed: true });
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run("Não foi possível guardar a cópia. Tente de novo.", async () => {
      const saved = await window.scriptorium.saveBackup();
      if (!saved) return;
      if ("message" in saved) return setNotice({ text: saved.message, failed: true });
      setLast(saved.at);
      setNotice({ text: `Cópia guardada, com ${describe(saved.count)}.`, failed: false });
    });
  const open = () =>
    run("Não foi possível abrir a cópia. Tente de novo.", async () => {
      const result = await window.scriptorium.reviewBackup();
      if (!result) return;
      if ("message" in result) setNotice({ text: result.message, failed: true });
      else setReview(result);
    });
  /** Os botões da pergunta somem: quem usa o teclado continua do título. */
  const close = () => {
    setReview(undefined);
    title.current?.focus();
  };
  const restore = () =>
    run("Não foi possível restaurar a cópia. Suas anotações continuam como estavam.", async () => {
      const restored = await window.scriptorium.restoreBackup();
      onRestored(restored);
      close();
      const away = restored.away > 0 && ` ${restored.away === 1 ? "1 grifo é de uma Bíblia que não está" : `${restored.away.toLocaleString("pt-BR")} grifos são de Bíblias que não estão`} na sua biblioteca e só ${restored.away === 1 ? "aparece" : "aparecem"} no texto quando você a adicionar com o mesmo nome.`;
      setNotice({ text: `Cópia restaurada.${away || ""}`, failed: false });
    });

  return (
    <section className="setting backup" aria-labelledby="settings-backup">
      <h3 id="settings-backup" ref={title} tabIndex={-1}>Cópia de segurança</h3>
      {review ? (
        <div className="review" role="group" aria-labelledby="restore-title">
          <h3 id="restore-title" ref={question} tabIndex={-1}>Restaurar a cópia de {day(review.at)}?</h3>
          <p>
            <b>Na cópia:</b> {describe(review.copy)}.<br />
            <b>Aqui, hoje:</b> {describe(review.here)}.
          </p>
          <p>A cópia se junta ao que já está aqui, e nada é apagado. Se um versículo tiver duas notas diferentes, as duas ficam, uma abaixo da outra; um sermão mudado depois da cópia fica nas duas versões.</p>
          <div className="confirm">
            <button type="button" className="outlined" aria-disabled={busy} onClick={() => void restore()}>Juntar às minhas anotações</button>
            <button type="button" className="outlined plain" onClick={() => !busy && close()}>Cancelar</button>
          </div>
        </div>
      ) : (
        <>
          <p className="hint">Suas notas, grifos, fitas e sermões ficam só neste computador. Guarde uma cópia em outro lugar, como um pen drive.</p>
          <div className="confirm">
            <button type="button" className="outlined" aria-disabled={busy} onClick={() => void save()}>Guardar uma cópia</button>
            <button type="button" className="outlined plain" aria-disabled={busy} onClick={() => void open()}>Restaurar uma cópia</button>
          </div>
          {last !== undefined && <p className="source">{last === null ? "Você ainda não guardou nenhuma cópia." : `Última cópia: ${when(last)}.`}</p>}
        </>
      )}
      <div role="status">{notice && <p className="strip" data-failed={notice.failed}>{notice.text}</p>}</div>
    </section>
  );
}
