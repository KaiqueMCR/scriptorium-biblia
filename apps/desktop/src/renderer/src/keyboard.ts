import type { KeyboardEvent } from "react";

export const MAC = navigator.userAgent.includes("Mac");

/** "Mod+Shift+E" como aparece no teclado da pessoa: ⌘⇧E ou Ctrl+Shift+E. */
export function keys(combination: string): string {
  if (!MAC) return combination.replace("Mod", "Ctrl");
  const symbols: Record<string, string> = { Mod: "⌘", Shift: "⇧", Alt: "⌥" };
  return combination.replace(/(Mod|Shift|Alt)\+/g, (_, key: string) => symbols[key]!);
}

/** Setas, Home e End levam o foco entre os botões [data-move] do grupo, ou entre os que selector escolher. */
export function moveFocus(event: KeyboardEvent<HTMLElement>, selector = "button[data-move]:not(:disabled)"): HTMLButtonElement | undefined {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return undefined;
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(selector)];
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return undefined;
  const target = {
    ArrowDown: index + 1,
    ArrowRight: index + 1,
    ArrowUp: index - 1,
    ArrowLeft: index - 1,
    Home: 0,
    End: buttons.length - 1,
  }[event.key];
  if (target === undefined) return undefined;
  event.preventDefault();
  const button = buttons[Math.min(Math.max(target, 0), buttons.length - 1)]!;
  button.focus();
  return button;
}
