# Colaborar com o Scriptorium

Toda ajuda é bem-vinda. Para uma mudança grande ou um recurso novo, abra uma [Issue](https://github.com/KaiqueMCR/scriptorium-biblia/issues) primeiro: evita trabalho repetido ou fora da direção do projeto.

O app usa Electron, React e TypeScript, com SQLite, pnpm e Vitest.

| Pasta | O que tem |
|---|---|
| `apps/desktop` | O app: janela, telas e testes de ponta a ponta |
| `packages/core` | Referências bíblicas |
| `packages/importer` | Leitura de Bíblias, comentários e dicionários |
| `packages/db` | Biblioteca, notas e busca |

O produto está descrito em [PRODUCT.md](PRODUCT.md), o visual em [DESIGN.md](DESIGN.md) e o plano em [PLANO.md](PLANO.md).

## Preparar

Requer o Node indicado em `.nvmrc` e o pnpm.

1. Faça um fork e clone o seu, trocando `SEU-USUARIO`:

   ```bash
   git clone https://github.com/SEU-USUARIO/scriptorium.git
   ```

2. Na pasta do projeto, instale as dependências:

   ```bash
   pnpm install --frozen-lockfile
   ```

3. Abra o app com dados temporários, sem mexer nos seus:

   ```bash
   pnpm dev:clean
   ```

## Comandos

| Comando | O que faz |
|---|---|
| `pnpm dev` | Abre o app em desenvolvimento |
| `pnpm dev:clean` | Abre o app como na primeira vez, com os bancos vazios, e apaga esses dados ao sair |
| `pnpm dev:debug` | Abre o app aceitando conexão do Playwright CLI na porta 9222 |
| `pnpm pw attach --cdp=http://127.0.0.1:9222` | Conecta o Playwright CLI ao app aberto |
| `pnpm dist:win` | Gera o instalador de Windows em `apps/desktop/dist` |
| `pnpm dist:mac` | Gera o `.dmg` deste Mac em `apps/desktop/dist` |
| `pnpm test` | Roda os testes |
| `pnpm typecheck` | Confere os tipos |
| `pnpm build` | Compila o app |
| `pnpm smoke` | Compila, abre o app com dados temporários e confere a tela |
| `pnpm usability` | Clica pelo app em ordem variada, em cinco tamanhos, e confere se a tela continua coerente |

Os dados ficam na pasta `scriptorium-v2` do sistema. Use `SCRIPTORIUM_DATA_DIR` para apontar outra.

As Bíblias que o app baixa estão em `packages/importer/src/catalog.ts`.

## Enviar uma mudança

1. Crie uma branch a partir da `main` atualizada:

   ```bash
   git switch -c fix/descricao-da-correcao
   ```

2. Faça uma mudança por vez, sem alterações que não tenham a ver com ela.
3. Confira antes de enviar:

   ```bash
   pnpm typecheck && pnpm test && pnpm smoke
   ```

4. Abra um pull request para a `main`. Diga qual era o problema, como resolveu, o que testou e o que não conseguiu testar.

## Cuidados

- **Dados de quem usa vêm primeiro:** notas, grifos e sermões não podem se perder numa atualização.
- **Erro que dá para reproduzir** ganha um teste, que falha antes da correção e passa depois.
- **Regras de importação são gerais:** nada feito para um arquivo específico.
- **Só textos inventados ou livres nos testes.** Livros, comentários, dicionários e Bíblias protegidos não entram no repositório.
- **Textos novos no app** precisam de origem, autoria e licença. Uma obra em domínio público pode ter tradução ou edição ainda protegida.
- **Não envie** senhas, chaves, arquivos pessoais nem instaladores gerados.

## Conferir no Windows e no Mac

O teste monta o instalador num Windows do GitHub, instala, percorre o app, desinstala e guarda o instalador e as imagens. Só roda quando pedido:

```bash
gh workflow run windows.yml
```

O do Mac faz o mesmo com o `.dmg`, num Mac com chip da Apple e num Intel, sem desinstalar:

```bash
gh workflow run mac.yml
```

## Licença

Ao contribuir, você concorda em publicar sua contribuição sob a [GPL-3.0](LICENSE) ou posterior.
