/** Nunca edite uma migration já publicada: acrescente outra ao fim da lista. */
export const LIBRARY_MIGRATIONS: readonly string[] = [
  /* 1: schema inicial */ `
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
`,
  /* 2: identidade e créditos das obras que acompanham o app */ `
ALTER TABLE resources ADD COLUMN key TEXT;
ALTER TABLE resources ADD COLUMN attribution TEXT NOT NULL DEFAULT '';
ALTER TABLE resources ADD COLUMN source_url TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX idx_resources_key ON resources(key);
CREATE INDEX idx_verse_map_canonical ON verse_map(canonical_bcv, resource_id);
`,
  /* 3: o arquivo de cada obra da pessoa, para ler de novo quando o leitor melhorar */ `
CREATE TABLE sources (
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  -- Uma Bíblia pode vir em vários arquivos.
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  PRIMARY KEY (resource_id, position)
) WITHOUT ROWID;
-- A versão do leitor que gravou a obra; 0 é de antes de os arquivos serem guardados.
ALTER TABLE resources ADD COLUMN reader INTEGER NOT NULL DEFAULT 0;
`,
  /* 4: os números Strong de uma Bíblia, um por palavra marcada */ `
CREATE TABLE verse_strong (
  verse_id INTEGER NOT NULL REFERENCES verses(id) ON DELETE CASCADE,
  start_offset INTEGER NOT NULL,
  end_offset INTEGER NOT NULL,
  strong_id TEXT NOT NULL,
  -- Uma palavra pode ter mais de um número.
  PRIMARY KEY (verse_id, start_offset, strong_id)
) WITHOUT ROWID;
CREATE INDEX idx_verse_strong_id ON verse_strong(strong_id);
`,
  /* 5: a capa que veio no arquivo de um material */ `
CREATE TABLE covers (
  resource_id INTEGER PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
  -- PNG ou JPEG.
  image BLOB NOT NULL
);
`,
  /* 6: de que ponto do texto uma Bíblia chama cada nota dela */ `
CREATE TABLE note_calls (
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  bcv INTEGER NOT NULL,
  -- Posição no texto do versículo.
  at INTEGER NOT NULL,
  -- O parágrafo (sort_order) no material das notas dessa Bíblia.
  block INTEGER NOT NULL,
  PRIMARY KEY (resource_id, bcv, at, block)
) WITHOUT ROWID;
`,
  /* 7: mudar um parágrafo de posição não refaz o índice da busca */ `
DROP TRIGGER blocks_au;
CREATE TRIGGER blocks_au AFTER UPDATE OF text_fold ON blocks BEGIN
  INSERT INTO blocks_fts(blocks_fts, rowid, text_fold) VALUES ('delete', old.id, old.text_fold);
  INSERT INTO blocks_fts(rowid, text_fold) VALUES (new.id, new.text_fold);
END;
`,
];
