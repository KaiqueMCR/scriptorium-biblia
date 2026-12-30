import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport, type PDFDocumentProxy, Util, VerbosityLevel } from "pdfjs-dist";
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons.tsx";
import { type Box, findOnPage, type PageItem } from "./passage-on-page.ts";

/** Pede ao processo principal só os pedaços do arquivo que a página usa. */
class Original extends PDFDataRangeTransport {
  constructor(readonly id: number, size: number, readonly onFail: () => void) {
    super(size, null);
  }
  override requestDataRange(from: number, to: number): void {
    window.scriptorium.readOriginal(this.id, from, to).then((bytes) => this.onDataRange(from, bytes), this.onFail);
  }
}

interface Props {
  id: number;
  /** A partir de 1; null se não se sabe. */
  page: number | null;
  onPage(page: number): void;
  /** O parágrafo a contornar. */
  passage: string;
}

/** Uma página do PDF, desenhada na largura que houver. */
export function PdfPage({ id, page, onPage, passage }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<PDFDocumentProxy>();
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);
  const [drawn, setDrawn] = useState<{ page: number; items: PageItem[]; width: number; height: number }>();

  useEffect(() => {
    let current = true;
    const fail = () => current && setFailed(true);
    GlobalWorkerOptions.workerPort ??= new PdfWorker();
    const opening = window.scriptorium.getOriginalSize(id).then((size) => {
      if (size === null) throw new Error("O original não está guardado.");
      if (!current) return undefined;
      return getDocument({ range: new Original(id, size, fail), disableAutoFetch: true, disableStream: true, verbosity: VerbosityLevel.ERRORS });
    });
    opening.then((task) => task?.promise).then((file) => current && setFile(file), fail);
    return () => {
      current = false;
      void opening.then((task) => task?.destroy()).catch(() => {});
    };
  }, [id]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const number = file ? Math.min(Math.max(1, page ?? 1), file.numPages) : undefined;
  useEffect(() => {
    if (!file || number === undefined || width === 0) return;
    let current = true, cancel = () => {};
    void (async () => {
      const page = await file.getPage(number);
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const canvas = document.createElement("canvas");
      const sharp = Math.min(devicePixelRatio, 2.5);
      canvas.width = Math.round(viewport.width * sharp);
      canvas.height = Math.round(viewport.height * sharp);
      const drawing = page.render({ canvas, viewport, transform: [sharp, 0, 0, sharp, 0, 0] });
      cancel = () => drawing.cancel();
      const [{ items }] = await Promise.all([page.getTextContent(), drawing.promise]);
      if (!current) return;
      // A página anterior só sai quando a nova está pronta.
      sheet.current!.querySelector("canvas")?.remove();
      sheet.current!.prepend(canvas);
      setDrawn({
        page: number, width: viewport.width, height: viewport.height,
        items: items.flatMap((item) => {
          if (!("str" in item) || !item.str.trim()) return [];
          const [a, b, , , x, y] = Util.transform(viewport.transform, item.transform) as [number, number, number, number, number, number];
          const size = item.height * viewport.scale || Math.hypot(a, b);
          return [{ text: item.str, left: x, right: x + item.width * viewport.scale, top: y - size, bottom: y + size * 0.25 }];
        }),
      });
      setFailed(false);
    })().catch((error: unknown) => {
      if (current && (error as Error).name !== "RenderingCancelledException") setFailed(true);
    });
    return () => {
      current = false;
      cancel();
    };
  }, [file, number, width]);

  const boxes: Box[] = drawn && drawn.page === number ? findOnPage(drawn.items, passage) : [];
  const [first] = boxes;
  useEffect(() => {
    const view = box.current!.parentElement!;
    if (!first) return;
    // O trecho aparece inteiro, se couber, com um pouco do que vem antes.
    const top = first.top + sheet.current!.offsetTop - view.offsetTop;
    if (top - 60 < view.scrollTop || first.bottom + 60 > view.scrollTop + view.clientHeight) view.scrollTo({ top: Math.max(0, top - view.clientHeight * 0.3) });
  }, [first?.top, drawn]);

  const step = (by: number) => {
    onPage(number! + by);
    box.current!.parentElement!.scrollTo({ top: 0 });
  };
  const total = file?.numPages.toLocaleString("pt-BR");
  return (
    <>
      <header>
        <h3>Arquivo original</h3>
        {number !== undefined && (
          <div className="pages">
            <button type="button" className="quiet" aria-label="Página anterior" title="Página anterior" aria-disabled={number === 1} onClick={() => number > 1 && step(-1)}>
              <Icon name="left" />
            </button>
            <span role="status">Página {number.toLocaleString("pt-BR")} de {total}</span>
            <button type="button" className="quiet" aria-label="Próxima página" title="Próxima página" aria-disabled={number === file!.numPages} onClick={() => number < file!.numPages && step(1)}>
              <Icon name="right" />
            </button>
          </div>
        )}
      </header>
      <div className="pdf" tabIndex={0} role="region" aria-label="Página do arquivo original">
        <div ref={box}>
          {failed && <p role="alert">Não foi possível mostrar esta página. A correção continua funcionando sem ela.</p>}
          <div ref={sheet} className="sheet" data-page={drawn?.page} hidden={!drawn}>
            {boxes.map(({ left, top, right, bottom }, i) => (
              <div key={i} className="here" style={{ left: `${(left / drawn!.width) * 100}%`, top: `${(top / drawn!.height) * 100}%`, width: `${((right - left) / drawn!.width) * 100}%`, height: `${((bottom - top) / drawn!.height) * 100}%` }} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
