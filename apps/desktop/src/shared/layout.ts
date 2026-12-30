/** Medidas que a janela (processo principal) e a tela precisam ter iguais. */

/** Altura do header. */
export const BAR_HEIGHT = 56;
/** Até aqui, o estudo abre no lugar do texto. */
export const COVER_QUERY = "(max-width: 640px), (max-height: 560px)";

/** Altura dos botões da janela no macOS 26. Não cresce com o zoom. */
const BUTTONS = 14;

/** Onde ficam os botões do macOS: no começo do header. O espaço deles é o padding de .topbar[data-mac]. */
export const buttonsPosition = (zoom: number): { x: number; y: number } => ({ x: 16, y: Math.round((BAR_HEIGHT * zoom - BUTTONS) / 2) });
