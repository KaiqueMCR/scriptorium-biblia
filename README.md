# Scriptorium — Software Livre de Estudo Bíblico e Teológico

Aplicativo gratuito de leitura e estudo bíblico, em português, que funciona sem internet.

A Bíblia fica de um lado e, do outro, o comentário que você já tem, acompanhando o versículo.

**[Baixar para Windows ou Mac](https://github.com/KaiqueMCR/scriptorium-biblia/releases/latest)** · [Relatar um problema](https://github.com/KaiqueMCR/scriptorium-biblia/issues) · [Colaborar](CONTRIBUTING.md)

> O projeto ainda está em teste. Guarde uma cópia de segurança em **Configurações** antes de atualizar.

## Sobre o Scriptorium

O Scriptorium nasceu do desejo de tornar o estudo das Escrituras mais acessível, organizado e aprofundado, reunindo em um único ambiente a leitura bíblica, a consulta a materiais teológicos e o registro de estudos pessoais.

A proposta é ser simples para quem está começando a estudar a Bíblia, e também atender estudantes de Teologia, professores, pregadores, pesquisadores e quem deseja conhecer melhor as Escrituras.

O nome remete aos espaços historicamente dedicados à cópia, à preservação e ao estudo de manuscritos. O aplicativo busca trazer esse cuidado com o texto para o ambiente digital.

A ideia e o primeiro Scriptorium são de [KSZ-Dell](https://github.com/KSZ-Dell), que continua no projeto com código, textos, testes e decisões. Esta nova versão foi construída com [Kaique Reis](https://github.com/KaiqueMCR), a partir daquele app.

Este é um projeto em evolução, aberto à participação da comunidade. Você não precisa saber programar para usar o aplicativo ou colaborar.

## Baixar e instalar

### Windows

Precisa de Windows 10 ou 11, de 64 bits.

1. Abra a [página de downloads](https://github.com/KaiqueMCR/scriptorium-biblia/releases/latest).
2. Em **Assets**, baixe o arquivo que termina em `-instalador.exe`. Não baixe "Source code": ele traz o código, não o programa.
3. Abra o arquivo. O Windows deve avisar "O Windows protegeu o computador", porque o instalador ainda não tem assinatura digital. Se você o baixou desta página, clique em **Mais informações** e em **Executar assim mesmo**.
4. O app instala sem pedir senha de administrador e abre sozinho.

### Mac

Precisa do macOS 13 ou mais novo.

1. Abra a [página de downloads](https://github.com/KaiqueMCR/scriptorium-biblia/releases/latest).
2. Em **Assets**, baixe o arquivo do seu Mac: `-mac-arm64.dmg` se ele tem chip da Apple (M1 ou mais novo), `-mac-x64.dmg` se tem processador Intel. O menu da maçã › **Sobre Este Mac** mostra qual é.
3. Abra o arquivo e arraste o Scriptorium para **Applications**.
4. Abra o app. O macOS deve bloquear a primeira vez, porque não o reconhece como de um desenvolvedor registrado na Apple. Se você o baixou desta página, vá em **Ajustes do Sistema** › **Privacidade e Segurança** e clique em **Abrir Mesmo Assim**.

Desinstalar não apaga suas notas. Ainda não há instalador para Linux, nem versão para celular.

## O que ele faz

- **Leitura:** livros, capítulos e versículos, com traduções lado a lado.
- **Comentários:** o material inteiro ao lado da Bíblia, acompanhando o que você lê.
- **Palavras originais:** na Almeida que vem com o app, pare o mouse numa palavra pontilhada para ver o grego ou o hebraico e o número Strong. Clique para ver onde mais ela aparece. O significado vem do dicionário que você adicionar.
- **Passagens relacionadas**, busca em tudo e endereços como `Rm 8:28`.
- **Suas anotações:** notas, grifos, marcações e estudos guardados.
- **Sermões:** escreva com o estudo ao lado, cite versículos com `/`, exporte para Word ou PDF e use o modo **Pregar**, com letra grande e relógio.

### Como começar

1. Abra o app e siga a primeira abertura. A Almeida 1911 já vem instalada.
2. Aperte `Ctrl + F` e digite `Romanos 8:28`.
3. Clique no versículo para abrir o estudo.
4. Na **Biblioteca**, adicione seus comentários ou baixe outra Bíblia gratuita.
5. Escreva uma nota ou grife um trecho.

**Internet:** só é usada para baixar as Bíblias gratuitas e o texto grego, quando você pede. Suas notas e seus livros ficam no seu computador e não são sincronizados com outros aparelhos.

<details>
<summary>Atalhos do teclado</summary>

| Tecla | O que faz |
|---|---|
| `Cmd/Ctrl + G` | Escolher livro, capítulo e versículo |
| `Alt + ←` e `Alt + →` | Capítulo anterior e próximo |
| `↑` e `↓` num versículo | Mudar de versículo |
| `Enter` num versículo | Abrir o estudo |
| `←` e `→` numa palavra grega | Mudar de palavra |
| Setas na divisa do estudo | Ajustar o tamanho; `Enter` volta ao padrão |
| `Cmd/Ctrl + F` | Buscar em tudo, ou ir a um endereço como `Rm 8:28` |
| `Cmd/Ctrl + D` | Marcar ou desmarcar o versículo escolhido |
| `Cmd/Ctrl + E` | Escrever a nota do versículo escolhido |
| `Cmd/Ctrl + Shift + E` | Ver todas as suas anotações |
| `Cmd/Ctrl + Shift + D` | Grifar: setas escolhem a palavra, `Shift` aumenta o trecho |
| `Cmd/Ctrl + O` | Importar materiais |
| `Cmd/Ctrl + ,` | Configurações |
| `Esc` | Fechar a Biblioteca, as anotações, as configurações ou o estudo |
| `Cmd/Ctrl` com `+`, `-` ou `0` | Aumentar, diminuir, voltar ao normal |

</details>

## Trazer Bíblias e comentários

Cada pessoa organiza a própria biblioteca. Arraste os arquivos para a janela ou abra a **Biblioteca**.

**Se puder escolher, use EPUB ou Word. A leitura de PDF funciona, mas não é perfeita.**

| Formato | Materiais | Bíblias | O que esperar |
|---|---|---|---|
| EPUB, Word (`.docx`), HTML | Sim | Sim | Os melhores para livros: o arquivo diz o que é título, parágrafo e nota |
| Markdown | Sim | Sim | O melhor para o que você mesmo escreve |
| USFM | Não | Sim | O melhor para Bíblias |
| TXT | Sim | Sim | Bom quando os títulos trazem o capítulo ou o versículo |
| PDF | Sim, com falhas | Não | Veja abaixo |

Um PDF guarda onde cada letra fica na página, e não o que é parágrafo ou título. O app precisa deduzir, e às vezes erra:

- parágrafos partidos ou juntos, sobretudo em páginas com colunas, quadros ou notas de rodapé;
- trechos sem versículo, ou ligados ao versículo errado;
- capítulos ou introduções que não aparecem no Sumário.

O texto sem versículo não se perde: continua no material, na ordem do arquivo. O que saiu errado, em qualquer formato, dá para arrumar em “Corrigir a leitura”, no menu “…” de cada material da Biblioteca ou do estudo; em PDF, com a página original ao lado. PDF escaneado, em que as páginas são imagens, não é lido, e PDF com senha precisa de uma cópia sem ela. Um dicionário Strong em PDF é aceito quando os verbetes são numerados.

Depois de importar, confira o título, os capítulos e as referências: nem todo arquivo permite um reconhecimento perfeito.

Importe somente materiais que você tenha autorização para usar. Conseguir importar um arquivo não dá permissão para reproduzi-lo ou distribuí-lo.

<details>
<summary>Escrever seus próprios materiais em Markdown ou TXT</summary>

Em Markdown, cada parte fica ligada ao trecho do título acima dela:

```markdown
---
título: Notas de Romanos
autor: Fulano
---

## Capítulo 8

Vale para o capítulo inteiro.

### 8:28-30

Vale para esses versículos. Aqui, "v. 31" vira um link.
```

- O livro pode vir no título, no nome do arquivo (`Romanos.md`) ou no campo `livro:`.
- Um negrito no começo do parágrafo, como `**v. 28**`, também abre um trecho.
- Em `.txt`, linhas soltas como "CAPÍTULO 8" ou "Versículos 1–9" servem de título.
- Importar o mesmo arquivo de novo substitui a versão anterior.

</details>

## Atualizações e cópia de segurança

1. Em **Configurações**, clique em **Guardar uma cópia** e salve o arquivo fora do computador.
2. Leia as novidades na [página de downloads](https://github.com/KaiqueMCR/scriptorium-biblia/releases).
3. Instale a versão nova por cima da antiga. Notas, grifos, sermões e materiais continuam.

O app não avisa sozinho quando sai uma versão nova: em **Configurações**, clique em **Ver se há versão nova** para abrir a página de downloads. Depois de atualizar, não dá para voltar a uma versão anterior.

## Erros, dúvidas e sugestões

Use a página de [Issues](https://github.com/KaiqueMCR/scriptorium-biblia/issues): entre na sua conta do GitHub e clique em **New issue**. Não é preciso linguagem técnica. Conte, se puder:

- a versão do Scriptorium e do Windows;
- o que você estava fazendo, passo a passo;
- o que deveria acontecer e o que aconteceu;
- a mensagem de erro e uma imagem da tela;
- numa importação, o formato, o nome do livro e o versículo.

Não publique dados pessoais, anotações privadas nem livros protegidos por direitos autorais.

## Colaborar

Você pode ajudar mesmo sem saber programar:

- testar o aplicativo e relatar erros de leitura, busca ou importação;
- sugerir melhorias de uso e acessibilidade;
- revisar os números Strong da Almeida e a documentação.

Para mexer no código, veja [CONTRIBUTING.md](CONTRIBUTING.md).

## Licença e créditos

Copyright 2026 Kaique Reis e colaboradores.

O código é livre, sob a [GPL-3.0](LICENSE) ou posterior: você pode usar, estudar, modificar e redistribuir. Quem distribuir uma versão modificada precisa abrir o código dela, sob a mesma licença. O programa vem sem garantia.

A licença do código não cobre os textos:

- As Bíblias e o grego baixados pelo app mantêm as próprias licenças, listadas em `packages/importer/src/catalog.ts` e em Configurações.
- As passagens relacionadas são do [OpenBible.info](https://www.openbible.info/labs/cross-references/), CC BY 4.0.
- A Almeida 1911 que vem com o app tem o texto em domínio público, com a grafia atualizada por [bibliaalmeida.com](https://bibliaalmeida.com). É uma versão experimental: os números Strong foram postos por programa, com ajuda de IA, a partir dos dados do [STEPBible.org](https://www.STEPBible.org), CC BY 4.0, e podem ter erros, porque ainda não passaram por revisão humana.
- A palavra em grego ou hebraico de cada número Strong vem dos dados do [STEPBible.org](https://www.STEPBible.org), CC BY 4.0.
- Os livros que você importa continuam sendo de quem os publicou. O app os guarda só no seu computador.

As licenças das bibliotecas usadas vão junto com o instalador, em `LICENCAS-de-terceiros.txt`; no Mac, o arquivo fica dentro do app, em `Contents/Resources`.

Os comentários e materiais expressam as perspectivas de seus autores, não necessariamente as de quem mantém o projeto. Confira as fontes e exerça discernimento na interpretação das Escrituras.

## Agradecimentos

Este projeto é dedicado a todos os que desejam dedicar tempo à leitura, à meditação e ao estudo das Escrituras Sagradas.

Um agradecimento especial a [KSZ-Dell](https://github.com/KSZ-Dell), que começou tudo.

Agradecemos a cada pessoa que usar, testar, divulgar ou contribuir. Uma sugestão, uma correção de código ou o relato de uma experiência: sua participação é bem-vinda.

Que o Scriptorium possa servir como instrumento de auxílio àqueles que desejam conhecer cada vez mais a Palavra de Deus.

> "Examinai as Escrituras" (João 5:39)
