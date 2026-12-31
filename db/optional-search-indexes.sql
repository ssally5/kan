-- Optional for a full CC-CEDICT database. Neon supports pg_trgm.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS dictionary_english_trgm_idx ON dictionary_entries USING gin(english_key gin_trgm_ops);
