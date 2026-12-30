import { type Appearance, type Color, COLORS, type Theme, TEXT_STEPS, THEMES, ZOOM_STEPS } from "../../shared/session.ts";
import type { Credit, Restored } from "../../shared/api.ts";
import { Backup } from "./Backup.tsx";
import { Icon } from "./icons.tsx";
import { keys } from "./keyboard.ts";
import { Screen } from "./Screen.tsx";
import { Version } from "./Version.tsx";

const THEME_LABELS: Record<Theme, string> = { system: "Como no sistema", light: "Claro", dark: "Escuro" };
export const COLOR_LABELS: Record<Color, string> = { green: "Verde", wine: "Vinho", blue: "Azul", ochre: "Ocre", graphite: "Grafite" };

const OURS: Credit[] = [
  { title: "Scriptorium", license: "GPL-3.0 ou posterior", attribution: "Copyright 2026 Kaique Reis e colaboradores. Programa livre: você pode usar, estudar, modificar e redistribuir, com o código aberto. Vem sem garantia. A licença inteira e as das bibliotecas usadas estão na pasta em que o app foi instalado." },
  { title: "Passagens relacionadas", license: "CC BY 4.0", attribution: "Referências cruzadas do OpenBible.info (https://www.openbible.info/labs/cross-references/), reunidas por versículo; ficaram de fora as que receberam mais votos contrários." },
  { title: "Palavras em grego e hebraico", license: "CC BY 4.0", attribution: "A palavra original de cada número Strong vem dos dados do STEPBible.org, reunidos na Tyndale House, Cambridge (https://www.STEPBible.org)." },
  { title: "Piazzolla", license: "Fonte, SIL Open Font License 1.1", attribution: "Copyright 2018 The Piazzolla Project Authors (https://github.com/huertatipografica/piazzolla)" },
  { title: "Commissioner", license: "Fonte, SIL Open Font License 1.1", attribution: "Copyright 2019 The Commissioner Project Authors (https://github.com/kosbarts/Commissioner)" },
];

/** Os mesmos do README. O que cada botão faz também aparece ao passar o mouse. */
const SHORTCUTS: readonly [action: string, ...combinations: string[]][] = [
  ["Escolher livro, capítulo e versículo", "Mod+G"],
  ["Buscar ou ir a um endereço", "Mod+F"],
  ["Capítulo anterior e próximo", "Alt+←", "Alt+→"],
  ["Versículo anterior e próximo", "↑", "↓"],
  ["Estudar o versículo", "Enter"],
  ["Marcar o versículo", "Mod+D"],
  ["Escrever a nota do versículo", "Mod+E"],
  ["Grifar", "Mod+Shift+D"],
  ["Ver todas as anotações", "Mod+Shift+E"],
  ["Marcar o parágrafo do material", "M"],
  ["Adicionar materiais", "Mod+O"],
  ["Abrir as configurações", "Mod+,"],
  ["Aumentar e diminuir tudo", "Mod++", "Mod+-"],
  ["Fechar o estudo ou voltar ao texto", "Esc"],
];

interface Props {
  appearance: Appearance;
  onAppearance(appearance: Appearance): void;
  credits: Credit[];
  onRestored(restored: Restored): void;
}

/** Cada assunto novo é outra <section>. */
export function Settings({ appearance, onAppearance, credits, onRestored }: Props) {
  return (
    <Screen title="Configurações">
      <section className="setting" aria-labelledby="settings-appearance">
        <h3 id="settings-appearance">Aparência</h3>
        <fieldset>
          <legend>Tema</legend>
          <div className="choices">
            {THEMES.map((theme) => (
              <label key={theme}>
                <input
                  type="radio"
                  name="theme"
                  checked={appearance.theme === theme}
                  onChange={() => void window.scriptorium.setTheme(theme).then(onAppearance)}
                />
                {THEME_LABELS[theme]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Cor</legend>
          <div className="choices">
            {COLORS.map((color) => (
              <label key={color} className="cover">
                <span className="swatch" data-color={color} />
                <span>
                  <input
                    type="radio"
                    name="color"
                    checked={appearance.color === color}
                    onChange={() => void window.scriptorium.setColor(color).then(onAppearance)}
                  />
                  {COLOR_LABELS[color]}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Tamanho de tudo</legend>
          <Stepper value={appearance.zoom} steps={ZOOM_STEPS} onStep={(direction) => window.scriptorium.stepZoom(direction).then(onAppearance)} />
        </fieldset>
        <fieldset className="sizes">
          <legend>Tamanho da letra</legend>
          <div>
            <span>Bíblia</span>
            <Stepper of="a letra da Bíblia" base={20} value={appearance.bibleSize} steps={TEXT_STEPS} onStep={(direction) => window.scriptorium.stepText("bibleSize", direction).then(onAppearance)} />
          </div>
          <blockquote className="bible-sample">No princípio, Deus criou os céus e a terra.</blockquote>
          <div>
            <span>Comentários</span>
            <Stepper of="a letra dos comentários" base={18.5} value={appearance.commentSize} steps={TEXT_STEPS} onStep={(direction) => window.scriptorium.stepText("commentSize", direction).then(onAppearance)} />
          </div>
          <blockquote className="comment">Vale para o painel de estudo e para a página do capítulo.</blockquote>
        </fieldset>
      </section>
      <section className="setting" aria-labelledby="settings-notes">
        <h3 id="settings-notes">Notas da tradução</h3>
        <fieldset>
          <legend>Na leitura</legend>
          <div className="choices">
            <label>
              <input type="checkbox" checked={appearance.noteSigns} onChange={({ target }) => void window.scriptorium.setNoteSigns(target.checked).then(onAppearance)} />
              Mostrar um asterisco onde a tradução tem uma nota
            </label>
          </div>
        </fieldset>
      </section>
      <Backup onRestored={onRestored} />
      <Version />
      <section className="setting" aria-labelledby="settings-keys">
        <h3 id="settings-keys">Atalhos do teclado</h3>
        <dl className="shortcuts">
          {SHORTCUTS.map(([action, ...combinations]) => (
            <div key={action}>
              <dt>{action}</dt>
              <dd>{combinations.map((combination) => <kbd key={combination}>{keys(combination)}</kbd>)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="setting" aria-labelledby="settings-credits">
        <h3 id="settings-credits">Textos e licenças</h3>
        <dl className="credits">
          {[...credits, ...OURS].map(({ title, license, attribution }) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{license}</dd>
              <dd>{attribution}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Screen>
  );
}

interface StepperProps {
  /** O que muda, para quem usa leitor de tela: "a letra da Bíblia". */
  of?: string;
  value: number;
  steps: readonly number[];
  /** Letra: mostra o tamanho a partir deste, em vez da porcentagem. */
  base?: number;
  onStep(direction: 1 | -1): Promise<void>;
}

export function Stepper({ of = "", value, steps, base, onStep }: StepperProps) {
  const button = (direction: 1 | -1, label: string, limit: number | undefined) => (
    // Continua focável no limite: um botão que some do foco desorienta quem usa só o teclado.
    <button type="button" className="outlined" aria-label={`${label} ${of}`.trim()} aria-disabled={value === limit} onClick={() => void onStep(direction)}>
      <Icon name={direction > 0 ? "plus" : "minus"} />
    </button>
  );
  return (
    <div className="zoom">
      {button(-1, "Diminuir", steps[0])}
      <output>{base ? Math.round(value * base) : `${Math.round(value * 100)}%`}</output>
      {button(1, "Aumentar", steps.at(-1))}
    </div>
  );
}
