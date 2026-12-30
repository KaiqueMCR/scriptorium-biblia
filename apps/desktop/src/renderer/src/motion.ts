const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Vira a página: o capítulo seguinte vem da direita, o anterior, da esquerda. */
export function turnPage(page: HTMLElement, forward: boolean): void {
  for (const running of page.getAnimations()) running.cancel();
  const from = calm() ? { opacity: 0.2 } : { opacity: 0.2, translate: `${forward ? 28 : -28}px 0` };
  page.animate([from, {}], { duration: 220, easing: EASE });
}

/** O marca-texto corre sobre um grifo que acabou de ser feito. */
export function sweep(mark: HTMLElement): void {
  if (calm()) return;
  const ink = { backgroundColor: "transparent", backgroundImage: "linear-gradient(var(--marker) 0 0)", backgroundRepeat: "no-repeat" };
  mark.animate([{ ...ink, backgroundSize: "0% 100%" }, { ...ink, backgroundSize: "100% 100%" }], { duration: 300, easing: "ease-out" });
}

/** O topo do material mudou de altura: a faixa vai até o lugar novo, e o texto aparece ou some sob ela, sem se mover. */
export function slideHead(text: HTMLElement, by: number): void {
  if (calm() || by === 0) return;
  const timing = { duration: 180, easing: EASE };
  text.parentElement!.querySelector(".sync")!.animate([{ translate: `0 ${-by}px` }, {}], timing);
  if (by < 0) text.animate([{ clipPath: `inset(${-by}px 0 0)` }, { clipPath: "inset(0)" }], timing);
  text.parentElement!.querySelector(".reading-bar")!.animate([{ opacity: 0.2 }, {}], timing);
}
