const PATHS = {
  left: "m12.5 4-6 6 6 6",
  right: "m7.5 4 6 6-6 6",
  down: "m5 7.5 5 5 5-5",
  plus: "M10 4v12M4 10h12",
  minus: "M4 10h12",
  close: "m5 5 10 10M15 5 5 15",
  // Página com painel à direita.
  study: "M3 4h14v12H3zM12 4v12",
  // Seta que chega.
  download: "M10 3v10M5.500 9l4.500 4.500L14.500 9M4 17h12",
  // Folha com a ponta dobrada.
  file: "M5 2.500h7l3.500 3.500v11.500H5zM12 2.500V6h3.500",
  // Livros na estante.
  library: "M3 4h3.5v13H3zM6.5 4H10v13H6.5zM11.6 4.9l3.2-.9 2.9 12.1-3.2.9z",
  // Livro aberto.
  book: "M10 5.500C8 4 5.500 3.500 3 3.500v11.500c2.500 0 5 .5 7 2 2-1.500 4.500-2 7-2V3.500c-2.500 0-5 .5-7 2zM10 5.500V17",
  search: "M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13 13l4 4",
  // Elos: um lado acompanha o outro.
  link: "M8.500 11.500a3 3 0 0 0 4.200 0l2.600-2.600a3 3 0 0 0-4.200-4.200l-1 1M11.500 8.500a3 3 0 0 0-4.200 0l-2.600 2.600a3 3 0 0 0 4.200 4.200l1-1",
  // Fita de marcar página.
  ribbon: "M6 3h8v14l-4-3.5L6 17z",
  // Seta que volta.
  back: "M7.500 4.500 4 8l3.500 3.500M4 8h8a4 4 0 0 1 0 8H8",
  // Lista com marcadores.
  list: "M7.500 5.500H17M7.500 10H17M7.500 14.500H17M3.500 5.500h.01M3.500 10h.01M3.500 14.500h.01",
  // Ômega: o texto original.
  original: "M4 16.500h4v-2.300a5.700 5.700 0 1 1 4 0v2.300h4",
  // Começar.
  export: "M10 12.500V3.500M6.500 7 10 3.500 13.500 7M4 11.500v5h12v-5",
  play: "M6.500 4v12l9-6z",
  // Reticências.
  more: "M4.500 10h.01M10 10h.01M15.500 10h.01",
  // Lápis.
  note: "m4 16 .8-3.6L13.2 4 16 6.800 7.600 15.200z",
  // Lixeira.
  trash: "M3.500 5.500h13M8 5.500V3.500h4v2M5 5.500l.8 11h8.400l.8-11M8.500 8.500v5M11.500 8.500v5",
  // Controles deslizantes.
  settings: "M3 6h7M14 6h3M3 14h3M10 14h7M12 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 12a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Símbolo do app: a fita de marcar dobrada em S. O mesmo desenho está em resources/icon.svg. */
export function Mark() {
  return (
    <svg className="mark" viewBox="11 8 42 48" role="img" aria-label="Scriptorium">
      <path className="ends" d="M52 9 45 16.5 52 24H12V9zM12 55 19 47.5 12 40H52V55z" />
      <path className="fold" d="M12 9V25L52 55V39z" />
    </svg>
  );
}
