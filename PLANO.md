# Scriptorium: plano

App de estudo bíblico **offline** em que a pessoa junta a própria biblioteca e tudo se conecta pelo versículo.
É uma reescrita do Scriptorium original, que serve como especificação e fonte de casos de teste, não como base de código.

**Regra do projeto:** primeiro o núcleo fluido, depois as outras funções.

## 1. Núcleo

1. **Ler:** abrir qualquer capítulo e trocar de livro sem espera perceptível.
2. **Comparar:** 2 ou mais traduções lado a lado, sincronizadas por versículo.
3. **Estudar o original:** tocar no versículo, ver o hebraico/grego e abrir o Strong.
4. **Importar e conectar:** trazer um comentário e vê-lo no versículo certo.
5. **Buscar e anotar:** busca em tudo, notas e marcações simples.

### Metas de fluidez

Medidas com uma biblioteca do tamanho da original (cerca de 75 mil páginas em 12 comentários).

| Ação | Meta |
|---|---|
| Trocar de capítulo | até 100 ms |
| Mostrar resultados da busca | até 200 ms |
| Rolar com 3 painéis | 60 fps |
| Importar arquivo grande | a interface continua respondendo |

## 2. Stack

- **Desktop:** Electron + Vite + React + TypeScript
- **Banco:** SQLite com `better-sqlite3`, WAL e FTS5
- **Importação:** processo separado (`utilityProcess`)
- **Testes:** Vitest
- **Repositório:** pnpm workspaces

```text
apps/desktop/        interface, IPC e processo de importação
packages/core/       cânon, coordenadas e parser de referências (TS puro)
packages/db/         migrations e queries
packages/importer/   arquivo -> blocos
```

`apps/mobile` (Expo) entra depois do núcleo. Até lá, `core` não pode depender de Electron nem de Node.

## 3. Regras que não mudam

1. **Todo endereço bíblico é `BBCCCVVV`.** Romanos 8:28 = `45008028`. Capítulo 0 é a introdução do livro; versículo 0 é o título (ex.: Salmos).
2. **Dois bancos.** `library.db` guarda o conteúdo importado e pode ser regenerado. `user.db` guarda o que a pessoa criou e nunca é apagado por uma importação.
3. **Dados do usuário não apontam para IDs de blocos.** Eles guardam versículo ou trecho citado com contexto, para serem reencontrados após uma reimportação.
4. **Texto em NFC.** A busca usa uma coluna separada, sem acentos e sinais vocálicos. As posições dos links sempre se referem ao texto original.
5. **Strong segue o formato do STEPBible:** letra + 4 ou 5 dígitos + letra opcional de sentido (`G0026`, `G3754G`).
6. **Toda mudança de banco é uma migration.** Toda conexão liga `PRAGMA foreign_keys=ON`.

## 4. Banco

Este é o schema inicial. A partir daqui, a fonte da verdade são as migrations em `packages/db/src/`.

### `library.db`

```sql
CREATE TABLE resources (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('bible','commentary','book','lexicon','original')),
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL,
  license TEXT NOT NULL DEFAULT '',
  hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (hash, kind)
);

CREATE TABLE verses (
  id INTEGER PRIMARY KEY,
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  bcv INTEGER NOT NULL,
  text TEXT NOT NULL,
  text_fold TEXT NOT NULL,
  UNIQUE (resource_id, bcv)
);

-- Só exceções. Um versículo pode ter vários destinos (unidos ou divididos).
CREATE TABLE verse_map (
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  source_bcv INTEGER NOT NULL,
  canonical_bcv INTEGER NOT NULL,
  PRIMARY KEY (resource_id, source_bcv, canonical_bcv)
);

-- Hebraico/grego. "part" separa prefixos e sufixos da mesma palavra.
CREATE TABLE tokens (
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  bcv INTEGER NOT NULL,
  position INTEGER NOT NULL,
  part INTEGER NOT NULL DEFAULT 0,
  word TEXT NOT NULL,
  lemma TEXT NOT NULL DEFAULT '',
  strong_id TEXT,
  morph TEXT NOT NULL DEFAULT '',
  translit TEXT NOT NULL DEFAULT '',
  gloss TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (resource_id, bcv, position, part)
);
CREATE INDEX idx_tokens_strong ON tokens(strong_id);

CREATE TABLE lexicon (
  strong_id TEXT NOT NULL,
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  lemma TEXT NOT NULL DEFAULT '',
  translit TEXT NOT NULL DEFAULT '',
  short_def TEXT NOT NULL DEFAULT '',
  full_def TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (strong_id, resource_id)
);

CREATE TABLE blocks (
  id INTEGER PRIMARY KEY,
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL,
  page INTEGER,
  kind TEXT NOT NULL CHECK (kind IN ('heading','paragraph','quote','list-item')),
  level INTEGER,
  text TEXT NOT NULL,
  text_fold TEXT NOT NULL,
  UNIQUE (resource_id, sort_order)
);

-- Gerados pelo parser. Podem ser apagados e refeitos.
CREATE TABLE links (
  id INTEGER PRIMARY KEY,
  block_id INTEGER NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('anchor','mention')),
  ref_start INTEGER NOT NULL,
  ref_end INTEGER NOT NULL,
  start_offset INTEGER,
  end_offset INTEGER,
  confidence REAL NOT NULL DEFAULT 1.0,
  CHECK (ref_end >= ref_start)
);
CREATE INDEX idx_links_ref ON links(kind, ref_start, ref_end);
CREATE INDEX idx_links_block ON links(block_id);

CREATE TABLE jobs (
  id INTEGER PRIMARY KEY,
  file_path TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','done','failed','cancelled')),
  progress REAL NOT NULL DEFAULT 0,
  error TEXT,
  updated_at INTEGER NOT NULL
);

CREATE VIRTUAL TABLE verses_fts USING fts5(text_fold, content='verses', content_rowid='id');
CREATE TRIGGER verses_ai AFTER INSERT ON verses BEGIN
  INSERT INTO verses_fts(rowid, text_fold) VALUES (new.id, new.text_fold);
END;
CREATE TRIGGER verses_ad AFTER DELETE ON verses BEGIN
  INSERT INTO verses_fts(verses_fts, rowid, text_fold) VALUES ('delete', old.id, old.text_fold);
END;
CREATE TRIGGER verses_au AFTER UPDATE ON verses BEGIN
  INSERT INTO verses_fts(verses_fts, rowid, text_fold) VALUES ('delete', old.id, old.text_fold);
  INSERT INTO verses_fts(rowid, text_fold) VALUES (new.id, new.text_fold);
END;

CREATE VIRTUAL TABLE blocks_fts USING fts5(text_fold, content='blocks', content_rowid='id');
CREATE TRIGGER blocks_ai AFTER INSERT ON blocks BEGIN
  INSERT INTO blocks_fts(rowid, text_fold) VALUES (new.id, new.text_fold);
END;
CREATE TRIGGER blocks_ad AFTER DELETE ON blocks BEGIN
  INSERT INTO blocks_fts(blocks_fts, rowid, text_fold) VALUES ('delete', old.id, old.text_fold);
END;
CREATE TRIGGER blocks_au AFTER UPDATE ON blocks BEGIN
  INSERT INTO blocks_fts(blocks_fts, rowid, text_fold) VALUES ('delete', old.id, old.text_fold);
  INSERT INTO blocks_fts(rowid, text_fold) VALUES (new.id, new.text_fold);
END;
```

### `user.db`

```sql
-- "target" é um versículo (ref_*) ou um trecho de obra (resource_hash + quote).
CREATE TABLE annotations (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('note','highlight','bookmark')),
  ref_start INTEGER,
  ref_end INTEGER,
  resource_hash TEXT,
  quote TEXT,
  quote_before TEXT,
  quote_after TEXT,
  body TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (ref_start IS NOT NULL OR (resource_hash IS NOT NULL AND quote IS NOT NULL))
);
CREATE INDEX idx_annotations_ref ON annotations(ref_start, ref_end);
CREATE INDEX idx_annotations_resource ON annotations(resource_hash);

-- Correções manuais, reaplicadas por cima dos links gerados.
CREATE TABLE link_overrides (
  id TEXT PRIMARY KEY,
  resource_hash TEXT NOT NULL,
  quote TEXT NOT NULL,
  quote_before TEXT NOT NULL DEFAULT '',
  quote_after TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL CHECK (action IN ('set','remove')),
  ref_start INTEGER,
  ref_end INTEGER,
  updated_at INTEGER NOT NULL,
  CHECK (action = 'remove' OR (ref_start IS NOT NULL AND ref_end IS NOT NULL))
);
CREATE INDEX idx_overrides_resource ON link_overrides(resource_hash);
```

A cópia de segurança é um JSON com as linhas de `annotations` e de `sermons` e um número de formato: 2 quando há sermões, para uma versão que não os conhece recusar a cópia em vez de perdê-los. O sermão é guardado como o documento do editor (ProseMirror, MIT), em JSON; um que não possa ser lido inteiro não abre, para não ser gravado pela metade. Uma cópia danificada é recusada inteira.

## 5. Importação

```text
arquivo -> hash -> blocos -> parser de referências -> links -> correções manuais -> tela
```

- **Âncora:** o bloco comenta aquele versículo. Vem do título e vale para os parágrafos seguintes.
- **Menção:** o texto só cita o versículo. Vira link clicável, nunca muda a âncora atual e aparece no estudo do versículo citado, separada dos comentários.
- **Faixas de versículos nos comentários:** uma linha só com o endereço ("Versículos 1 a 9") abre o trecho, e o título marcado logo embaixo dá nome a ele, sem encerrá-lo. Dentro da faixa, um parágrafo que cita um versículo não abre nem fecha trecho. Um arquivo com mais de 500 letras por "versículo", em média, é comentário e vai para Materiais.
- **Bíblia da pessoa:** USFM (`.usfm`, `.sfm` ou `.zip`), EPUB, DOCX, HTML, Markdown ou TXT. É lida, conferida e só depois gravada; o que é gravado precisa ter o mesmo hash do que foi conferido. A chave começa com `biblia:` e se mantém ao trocar o arquivo ou o nome, para os grifos continuarem valendo. Versículos unidos (`1-2`) são gravados uma vez e respondem por todos, pelo `verse_map`. Repetições (`repeats.ts`): texto igual vira um; entre textos diferentes, fica o do capítulo que está no lugar certo do arquivo e continua a contagem. Só é recusado um arquivo com repetições demais, sinal de duas Bíblias juntas.
- **EPUB, DOCX e HTML:** os três viram HTML (o DOCX pela `mammoth`) e passam por um leitor só. Num material, os blocos seguem o mesmo caminho do Markdown. Numa Bíblia, os versículos são as marcas que mais aparecem e contam de um em um, qualquer que seja a classe usada pela editora; sem marcas, vale um versículo por linha. Títulos e notas ficam fora do texto, e a conferência diz quantos. Texto com DRM é recusado; só fontes cifradas, não.
- **Livro sem estrutura bíblica:** entra se citar ao menos um versículo, e aparece pelas citações.
- **Relativa:** `v. 31` usa o livro e o capítulo da âncora atual.
- **Jó e João:** resolver `Jó` e `Jo` antes de remover os acentos.
- **Validação:** descartar capítulos e versículos que não existem.
- **Na dúvida, não marcar:** link errado é pior que link ausente. "Os 12" e "Rm 8:28; 9" ficam sem link.
- **Subtítulo sem referência** continua no trecho do título acima dele. Depois do primeiro versículo, texto sem título fica sem vínculo, e a pessoa é avisada de quantos parágrafos são.
- **Processo:** `import-process.ts` roda à parte e grava tudo ou nada. Informa o progresso e pode ser cancelado.
- **Obras desligadas:** a escolha fica em `user.db`, pela chave da obra, e sobrevive à reimportação. Conjuntos salvos de obras ficam para quando a biblioteca crescer.
- **Títulos:** `parseHeading` só recebe linhas que o importador já sabe serem títulos.

O parser está em `packages/core/src/references.ts`; os casos aceitos e recusados, em `references.test.ts`. Reparo de números quebrados por OCR ("1 5:1 7") fica para quando houver OCR.

**PDF** (`packages/importer/src/pdf.ts`): a pdf.js dá a posição e o tamanho das letras; daí saem parágrafos, títulos, citações recuadas, colunas e notas. Cabeçalhos, números de página e sumários ficam de fora. PDF escaneado, com senha ou com texto embaralhado é recusado com o motivo. Bíblia em PDF ainda é recusada.

**Versículos por capítulo** (`packages/core/src/verse-counts.ts`): 31.102, conferidos com uma Bíblia real. Citação de versículo que não existe não vira vínculo, e a conferência avisa do capítulo que termina antes da hora.

**Bíblia em TXT:** aceita um versículo por linha, linhas quebradas e o capítulo corrido, com ou sem o número 1. Uma Bíblia real convertida em TXT volta inteira nas duas primeiras formas. No capítulo corrido, 27 de 31.104 versículos faltam (a conferência avisa) e cerca de 10 saem com o limite errado, em listas de números como Números 31. Livros de outros cânones são pulados e listados.

**Página que abre com o endereço** (`packages/importer/src/commentary.ts`), em EPUB: “Mateus 1:1–17” e, ao lado, um título sem endereço valem como um título só. “Introdução a Mateus” age igual. A página fica nesse trecho até outro título do mesmo nível, e um subtítulo que cita outro lugar não a desvia. Se outra seção da página diz o próprio endereço, vale a divisão de sempre.

**Notas versículo a versículo** (`packages/importer/src/verse-notes.ts`): quando pelo menos um quinto dos parágrafos começa por “1.3-6” ou “8:28”, a ordem dos endereços decide o lugar de cada um. Um livro novo começa quando alguém o anuncia, o anterior acabou e a contagem volta ao capítulo 1. Uma linha que só cita outro trecho não tem continuação e fica com a nota de cima. Quadros e bibliografias valem para o capítulo. Se menos de 80% das notas encaixam, vale o leitor comum.

**Gravações** usam `transaction(…).immediate()`: a importação, a releitura e a instalação da Almeida podem coincidir, e uma transação que começa lendo falharia na hora em vez de esperar.

**Títulos sem marca** (`packages/importer/src/titles.ts`), em EPUB, DOCX e HTML: uma linha que só dá o endereço, ou que o traz no começo ou no fim, abre o trecho quando o livro já é conhecido ou quando outra linha próxima segue a ordem do mesmo livro. Epígrafes, índices e nomes soltos ficam de fora. Na dúvida, a linha encerra o trecho anterior sem abrir outro. Medido no comentário real sem nenhuma marca de título: com o endereço no começo, 85% dos parágrafos ficam no mesmo trecho do original, 10% sem vínculo, 5% num trecho vizinho ou mais estreito e 0,4% num trecho sem relação. Com o endereço só no fim, entre parênteses, são 78% e 17% sem vínculo.

**Idioma do material:** as palavras do texto decidem; o que o arquivo declara só vale na dúvida.

**Materiais com o mesmo nome:** se nome do arquivo, título e autor coincidem, o app compara as frases. Com 30% ou mais em comum, é uma versão nova e toma o lugar da anterior; com menos, os dois ficam, e o segundo ganha "(2)".

**Problemas conhecidos dos importadores**, ainda sem correção:

- Bíblia em espanhol não é lida, e um material em espanhol só tem reconhecidos os nomes de livros iguais aos do português ou do inglês.
- TXT é lido como Markdown: "<logos>" some do texto.
- DOCX: uma lista que começa em outro número sai contada do 1.
- PDF: página girada parece escaneada; texto fora de ordem no arquivo sai fora de ordem; negrito desenhado duas vezes sai duplicado; palavra partida que só aparece uma vez mantém o hífen; título partido entre páginas pode perder o endereço; a abertura depende de a pdf.js não reconhecer o Node dentro do Electron.
- USFM: marcadores fora do padrão, como os próprios de uma editora (`\zalgo`), recusam a Bíblia inteira.
- As medidas do PDF e a lista de livros que geram dúvida (`OTHER_BOOK`) foram ajustadas com um arquivo só.

- Notas reunidas no fim do livro, com chamadas como "[a]", saem do texto pela sequência dos rótulos. Sem o endereço ("1:26") e com só uma ou duas notas no livro, não há como ter certeza: ficam no versículo.

**Bibliotecas ou código próprio** (comparado em 26/12/2026):

- **USFM: `usfm3`.** Leu as cinco Bíblias do catálogo com o mesmo texto do leitor anterior e entende o padrão inteiro. O app só decide o que é texto bíblico. É WebAssembly, e por isso também é dependência do `desktop`.
- **Referências: código próprio.** A `bible-passage-reference-parser` acertou 15 de 31 frases de teste e lê "Os 12 discípulos" como Oseias 12. No comentário real ela encontrou listas com pontos soltos ("Mt 6:20. ; 19:21") que o app perdia; com a correção, são 3.258 citações a mais e nenhuma perdida.
- **PDF, DOCX e HTML:** continuam `pdfjs-dist`, `mammoth` e `htmlparser2`. `unpdf` e `pdf-parse` usam a mesma pdf.js; o pandoc tem 62 MB, é GPL e não lê PDF.

**Citação sem livro:** "v. 9" vale para o trecho comentado só até o parágrafo citar outro lugar ou outro livro pelo nome. Dali em diante, fica sem vínculo.

Ordem dos formatos: Markdown/TXT, EPUB, DOCX/HTML, PDF com texto, OCR.

## 6. O que ainda não existe

O núcleo está pronto. A ordem do que vem depois se decide nas [Issues](https://github.com/KaiqueMCR/scriptorium-biblia/issues).

- Revisão humana dos números Strong da Almeida
- App para celular e instalador para Linux
- OCR, para PDF escaneado
- Planos de leitura
- Cadernos com etiquetas
- Perícopes
- Referências cruzadas pessoais

## 7. Conteúdo

| Uso | Obra | Licença | Situação |
|---|---|---|---|
| Português | Almeida 1911 com números Strong | Domínio público; números a partir do STEPBible, CC BY 4.0 | Vem no app, experimental |
| Português | Bíblia Livre | CC BY 3.0 Brasil | No catálogo |
| Português | Nova Bíblia Viva | CC BY-SA 4.0 | No catálogo |
| Português | Bíblia Portuguesa Mundial | Domínio público | No catálogo; ainda em revisão pelos autores |
| Inglês | World English Bible | Domínio público | No catálogo |
| Inglês | King James Version | Domínio público (restrições no Reino Unido) | No catálogo |
| Grego | Textus Receptus, extraído do TAGNT (STEPBible) | CC BY 4.0 | No catálogo, NT completo |
| Léxico grego | TBESG (STEPBible), em inglês | CC BY 4.0 | Completo |
| Hebraico | TAHOT (STEPBible) | CC BY 4.0 | Usado para numerar a Almeida; o texto não está no app |

- O grego é o Textus Receptus porque é a base da Bíblia Livre.
- As marcações Strong da WEB são imprecisas e não são usadas.
- Os arquivos do STEPBible não entram no git: o projeto pede para não republicar cópias.
- Os textos do catálogo vêm direto de quem os publica, só quando a pessoa pede. A Almeida é a exceção: vem no app.

Comentários e traduções protegidos ficam fora do repositório e do instalador.
