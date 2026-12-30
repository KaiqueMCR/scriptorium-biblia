/** Cores do marca-texto. O nome acompanha a cor em todo lugar, para ninguém depender só dela. */
export const HIGHLIGHT_COLORS = { yellow: "Amarelo", green: "Verde", blue: "Azul", pink: "Rosa" } as const;
export type HighlightColor = keyof typeof HIGHLIGHT_COLORS;

export const isHighlightColor = (value: string): value is HighlightColor => Object.hasOwn(HIGHLIGHT_COLORS, value);
