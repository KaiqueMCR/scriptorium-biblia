import type { PanelLayout } from "./panel.ts";

/** Onde a pessoa parou. */
export interface Session {
  book: number;
  chapter: number;
  /** Versículo selecionado (BBCCCVVV). */
  verse: number | null;
  /** Primeiro versículo visível na tela. */
  top: number | null;
  /** Chaves das Bíblias abertas, na ordem das colunas. */
  columns: string[];
  study: boolean;
  /** O que o painel de estudo mostra. */
  view: StudyView;
  /** O material aberto no estudo, pela chave; null se a pessoa não escolheu nenhum. */
  material: string | null;
  /** Tamanho que a pessoa deu a cada painel; null é o padrão. */
  panel: Record<PanelLayout, number | null>;
}

export type StudyView = "comments" | "note";
const VIEWS: readonly StudyView[] = ["comments", "note"];

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

/** Cor da capa: painel de estudo e detalhes da página. */
export const COLORS = ["green", "wine", "blue", "ochre", "graphite"] as const;
export type Color = (typeof COLORS)[number];

export interface Appearance {
  theme: Theme;
  color: Color;
  zoom: number;
  /** Letra da leitura e dos materiais, em relação ao tamanho normal de cada uma. */
  bibleSize: number;
  commentSize: number;
  /** Letra do modo Pregar. */
  preachSize: number;
  /** O asterisco onde a tradução tem uma nota. */
  noteSigns: boolean;
}

export const ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;
export const TEXT_STEPS = [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2] as const;

export function parseTheme(value: unknown): Theme {
  return THEMES.find((theme) => theme === value) ?? "system";
}

export function parseColor(value: unknown): Color {
  return COLORS.find((color) => color === value) ?? "green";
}

export function parseZoom(value: unknown): number {
  return ZOOM_STEPS.find((step) => step === value) ?? 1;
}

export function parseTextSize(value: unknown): number {
  return TEXT_STEPS.find((step) => step === value) ?? 1;
}

const next = (steps: readonly number[]) => (current: number, direction: number): number => {
  if (direction === 0) return 1;
  return steps[Math.min(Math.max(steps.indexOf(current) + Math.sign(direction), 0), steps.length - 1)]!;
};
export const nextZoom = next(ZOOM_STEPS);
export const nextTextSize = next(TEXT_STEPS);

const isAddress = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

function panelSize(panel: unknown, layout: PanelLayout): number | null {
  const size = typeof panel === "object" && panel !== null ? (panel as Record<string, unknown>)[layout] : null;
  return isAddress(size) ? size : null;
}

/** Quem tinha aberta a antiga aba Original cai em Materiais: as palavras agora ficam embaixo da Bíblia. */
export const parseView = (value: unknown): StudyView => VIEWS.find((name) => name === value) ?? "comments";

/** Vem do banco ou da interface: qualquer formato estranho vira null, nunca erro ao abrir. */
export function parseSession(value: unknown): Session | null {
  if (typeof value !== "object" || value === null) return null;
  const { book, chapter, verse, top, columns, study, view, material, panel } = value as Record<string, unknown>;
  if (!isAddress(book) || !isAddress(chapter)) return null;
  return {
    book,
    chapter,
    verse: isAddress(verse) ? verse : null,
    top: isAddress(top) ? top : null,
    columns: Array.isArray(columns) ? columns.filter((key) => typeof key === "string") : [],
    study: study !== false,
    view: parseView(view),
    material: typeof material === "string" ? material : null,
    panel: { side: panelSize(panel, "side"), below: panelSize(panel, "below"), word: panelSize(panel, "word") },
  };
}
