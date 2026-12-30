# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

App de desktop (Electron) para macOS e Windows. O celular vem depois do núcleo.

## Users

Três perfis com o mesmo peso:

- **Prepara ensino:** pastor, professor ou líder que abre várias obras para montar sermão, aula ou estudo, em sessões longas. O sermão se escreve no próprio app, com a passagem, o original e os materiais ao lado, e cada citação leva a fonte.
- **Estudo pessoal:** compara traduções e consulta o original quando tem dúvida.
- **Leitura diária:** lê principalmente o texto bíblico, em sessões curtas, e às vezes abre um comentário.

O estudo acadêmico, com trabalho direto em grego e hebraico, não é o foco.

Na primeira abertura, o app pergunta como a pessoa pretende usá-lo e ajusta a interface à resposta.

## Product Purpose

Ler e estudar a Bíblia offline, com a própria biblioteca conectada ao texto. Dá certo quando a pessoa abre um versículo e encontra ali as traduções, o original e o que seus livros dizem sobre ele, sem procurar em cada obra.

## Positioning

A pessoa traz os livros que já possui, e o app liga cada trecho ao versículo que ele comenta. Tudo acontece no computador dela, sem conta e sem nuvem.

## Operating Context

- Sessões longas de preparação, com várias obras abertas, e sessões curtas de leitura.
- Uso de dia e à noite.
- Arquivos próprios em Markdown, EPUB, DOCX, HTML e PDF, tanto materiais quanto Bíblias. Hoje: todos para materiais, e também TXT; para Bíblias, todos menos PDF, e também TXT e USFM.
- Reescrita do primeiro Scriptorium, criado por [KSZ-Dell](https://github.com/KSZ-Dell). Não há obrigação de manter a aparência ou a organização dele.

## Capabilities and Constraints

- Núcleo: ler, comparar traduções, estudar o original com Strong, importar e conectar, buscar e anotar. Ver `PLANO.md`.
- Funciona sem internet, exceto para baixar textos do catálogo. Fontes e recursos visuais acompanham o app.
- Interface em português do Brasil. O app não traz um dicionário em português; quem tem um dicionário Strong em PDF pode trazer o seu.
- Na Almeida 1911, o Strong parte da palavra em português. Os números foram postos por programa e revistos em parte com IA: a versão é experimental.
- Trocar de capítulo em até 100 ms; buscar em até 200 ms; rolar 3 painéis a 60 fps.
- Distribuição pública e gratuita: fontes, licenças e créditos precisam estar visíveis no app.
- Obras protegidas não acompanham o instalador.
- Perfis da primeira abertura, só como ponto de partida: ler todos os dias (uma tradução, estudo fechado), estudar (uma tradução e o estudo aberto) e preparar aulas (duas traduções e o estudo aberto). O perfil não é guardado.

## Brand Commitments

- Nome: Scriptorium.

## Evidence on Hand

- A Almeida 1911 com números Strong vem no app, com o Antigo e o Novo Testamento. O catálogo tem mais cinco Bíblias completas de uso livre (três em português, duas em inglês) e o Novo Testamento grego (Textus Receptus) com o léxico Strong em inglês.
- Não há depoimentos, números de uso nem comentário importado de exemplo. Não inventar.

## Product Principles

1. **O texto bíblico vem primeiro.** Ferramentas aparecem quando chamadas e não competem com a leitura.
2. **Tudo parte do versículo.** Traduções, original, comentários e notas se encontram no mesmo endereço.
3. **O perfil escolhe o ponto de partida, não o limite.** Nenhuma função fica trancada por causa da resposta inicial, que pode ser trocada a qualquer momento.
4. **O que a pessoa escreveu é intocável.** Importar ou atualizar nunca apaga notas nem correções.
5. **Sempre dizer de onde vem.** Cada texto mostra sua obra, e o que foi deduzido pelo app se distingue do que está na fonte.

## Accessibility & Inclusion

Obrigatório desde a primeira versão:

- **Baixa visão:** texto muito ampliável sem perder funções e contraste alto.
- **Só teclado:** navegar, comparar, buscar, abrir o original e anotar sem mouse, com foco sempre visível.
- **Tema claro e escuro** completos.
