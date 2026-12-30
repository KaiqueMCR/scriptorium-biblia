/** Nunca edite uma migration já publicada: acrescente outra ao fim da lista. */
export const USER_MIGRATIONS: readonly string[] = [
  /* 1: schema inicial */ `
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
`,
  /* 2: preferências e ponto de leitura */ `
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK (json_valid(value))
) WITHOUT ROWID;
`,
  /* 3: sermões */ `
CREATE TABLE sermons (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  ref_start INTEGER,
  ref_end INTEGER,
  -- O documento do editor.
  body TEXT NOT NULL CHECK (json_valid(body)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((ref_start IS NULL) = (ref_end IS NULL))
);
`,
  /* 4: o que a pessoa corrigiu na leitura dos materiais */ `
CREATE TABLE corrections (
  position INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  -- A chave do material.
  work TEXT NOT NULL,
  at INTEGER NOT NULL,
  -- O trecho não está mais no material.
  missed INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL CHECK (json_valid(body))
);
CREATE INDEX idx_corrections_work ON corrections(work);
`,
  /* 5: o que a pessoa corrigiu nas Bíblias, e as capas que ela escolheu */ `
CREATE TABLE verse_corrections (
  position INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  -- A chave da Bíblia.
  work TEXT NOT NULL,
  -- O texto dali é outro: a correção não tem efeito.
  missed INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL CHECK (json_valid(body))
);
CREATE INDEX idx_verse_corrections_work ON verse_corrections(work);
CREATE TABLE own_covers (
  -- A chave do material.
  work TEXT PRIMARY KEY,
  -- JPEG.
  image BLOB NOT NULL
);
`,
];
