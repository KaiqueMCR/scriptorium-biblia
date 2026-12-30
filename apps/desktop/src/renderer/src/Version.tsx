import { useEffect, useState } from "react";
import { DOWNLOADS } from "../../shared/api.ts";

/** A versão em uso e o caminho para a mais nova. O app não procura sozinho: não acessa a internet sem a pessoa pedir. */
export function Version() {
  const [version, setVersion] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => void window.scriptorium.getVersion().then(setVersion, () => {}), []);
  const open = () => {
    setFailed(false);
    window.scriptorium.openDownloads().catch(() => setFailed(true));
  };
  return (
    <section className="setting version" aria-labelledby="settings-version">
      <h3 id="settings-version">Versão</h3>
      {version && <p>Você usa o Scriptorium {version}.</p>}
      <p className="hint">O app não se atualiza sozinho. A página de downloads, no navegador, mostra a versão mais nova e o que mudou.</p>
      <div className="confirm">
        <button type="button" className="outlined" onClick={open}>Ver se há versão nova</button>
      </div>
      <div role="status">{failed && <p className="strip" data-failed={true}>Não consegui abrir o navegador. O endereço é {DOWNLOADS}</p>}</div>
    </section>
  );
}
