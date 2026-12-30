/** Tamanhos dos painéis, em px da tela. Os mesmos limites estão em .work-area, no styles.css. */
export const PANEL = {
  /** Ao lado do texto: a largura muda. */
  side: { min: 320, rest: 440 },
  /** Embaixo do texto: a altura muda. */
  below: { min: 200, rest: 180 },
  /** O da palavra, embaixo da Bíblia: a altura muda. */
  word: { min: 150, rest: 240 },
} as const;

export type PanelLayout = keyof typeof PANEL;

/** rest é o mínimo que sobra para o texto bíblico. */
export function panelLimits(layout: PanelLayout, space: number): { min: number; max: number } {
  const { min, rest } = PANEL[layout];
  return { min, max: Math.max(min, Math.round(space - rest)) };
}

export function clampPanel(layout: PanelLayout, space: number, size: number): number {
  const { min, max } = panelLimits(layout, space);
  return Math.min(Math.max(Math.round(size), min), max);
}
