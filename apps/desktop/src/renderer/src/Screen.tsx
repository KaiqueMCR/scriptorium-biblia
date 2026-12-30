import { type ReactNode, useEffect, useRef } from "react";
import { Icon } from "./icons.tsx";

/** Cobre a leitura sem desmontá-la: ao voltar, pelo header, tudo está como antes. */
export function Screen({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <main className="screen" aria-labelledby="screen-title">
      <div className="screen-page">
        <h2 id="screen-title" ref={heading} tabIndex={-1}>{title}</h2>
        {children}
      </div>
    </main>
  );
}

/** Um lugar que ainda vai ser preenchido: diz o que vai morar aqui e por onde começar, sem parecer erro. */
export function Empty({ icon, title, children, action }: { icon: Parameters<typeof Icon>[0]["name"]; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
