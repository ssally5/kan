BEGIN;

CREATE TABLE IF NOT EXISTS kan_word_annotations (
  user_id UUID NOT NULL REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  entry_id BIGINT NOT NULL REFERENCES dictionary_entries(id) ON DELETE CASCADE,
  custom_definition TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, entry_id),
  CHECK (custom_definition IS NULL OR char_length(custom_definition) <= 2000),
  CHECK (notes IS NULL OR char_length(notes) <= 10000),
  CHECK (custom_definition IS NOT NULL OR notes IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS kan_search_history (
  history_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  query TEXT NOT NULL CHECK (char_length(query) BETWEEN 1 AND 200),
  search_mode TEXT NOT NULL CHECK (search_mode IN ('Auto','Pinyin','English','Chinese','Scan')),
  entry_id BIGINT REFERENCES dictionary_entries(id) ON DELETE CASCADE,
  searched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kan_search_history_recent_idx
  ON kan_search_history(user_id, searched_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS kan_search_history_equivalent_idx
  ON kan_search_history(user_id, lower(btrim(query)), search_mode, COALESCE(entry_id, 0));

COMMIT;
