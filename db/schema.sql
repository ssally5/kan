-- New standalone Postgres schema. No Supabase Auth dependency.
BEGIN;

CREATE OR REPLACE FUNCTION kan_pinyin_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT regexp_replace(
    translate(replace(lower(normalize(value, NFC)), 'u:', 'v'),
      'āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹḿ',
      'aaaaeeeeiiiioooouuuuvvvvvnnnm'),
    '[[:space:]1-5''’·-]+', '', 'g')
$$;

CREATE OR REPLACE FUNCTION kan_english_key(value text[]) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT lower(array_to_string(value, ' '))
$$;

CREATE TABLE IF NOT EXISTS dictionary_entries (
  id bigint PRIMARY KEY,
  simplified text NOT NULL,
  traditional text NOT NULL,
  pinyin text NOT NULL,
  pinyin_numbered text NOT NULL,
  definitions text[] NOT NULL,
  hsk_level integer,
  created_at timestamptz DEFAULT now(),
  pinyin_key text GENERATED ALWAYS AS (kan_pinyin_key(pinyin)) STORED,
  numbered_key text GENERATED ALWAYS AS (kan_pinyin_key(pinyin_numbered)) STORED,
  english_key text GENERATED ALWAYS AS (kan_english_key(definitions)) STORED
);
CREATE INDEX IF NOT EXISTS dictionary_simplified_idx ON dictionary_entries(simplified text_pattern_ops);
CREATE INDEX IF NOT EXISTS dictionary_traditional_idx ON dictionary_entries(traditional text_pattern_ops);
CREATE INDEX IF NOT EXISTS dictionary_pinyin_idx ON dictionary_entries(pinyin_key text_pattern_ops);
CREATE INDEX IF NOT EXISTS dictionary_numbered_idx ON dictionary_entries(numbered_key text_pattern_ops);

CREATE TABLE IF NOT EXISTS hsk_vocabulary (
  simplified text PRIMARY KEY,
  hsk_level integer NOT NULL,
  frequency integer,
  pinyin_variants text
);

CREATE TABLE IF NOT EXISTS kan_profiles (
  user_id uuid PRIMARY KEY,
  username text NOT NULL CHECK (username ~ '^[A-Za-z0-9_]{3,30}$'),
  recovery_email text,
  recovery_email_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kan_profiles_username_unique ON kan_profiles(lower(username));

CREATE TABLE IF NOT EXISTS kan_accounts (
  user_id uuid PRIMARY KEY REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  password_hash text NOT NULL
);

CREATE TABLE IF NOT EXISTS kan_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES kan_accounts(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS kan_sessions_expiry_idx ON kan_sessions(expires_at);
CREATE INDEX IF NOT EXISTS kan_sessions_user_idx ON kan_sessions(user_id);

CREATE TABLE IF NOT EXISTS kan_auth_limits (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL
);

CREATE TABLE IF NOT EXISTS kan_saved_words (
  user_id UUID NOT NULL REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  entry_id BIGINT NOT NULL REFERENCES dictionary_entries(id),
  saved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,entry_id)
);

CREATE TABLE IF NOT EXISTS kan_folders (
  user_id UUID NOT NULL REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  folder_id UUID NOT NULL DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,folder_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS kan_folder_names ON kan_folders(user_id,lower(name));

CREATE TABLE IF NOT EXISTS kan_folder_words (
  user_id UUID NOT NULL,
  folder_id UUID NOT NULL,
  entry_id BIGINT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,folder_id,entry_id),
  FOREIGN KEY(user_id,folder_id) REFERENCES kan_folders(user_id,folder_id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,entry_id) REFERENCES kan_saved_words(user_id,entry_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS kan_folder_by_word ON kan_folder_words(user_id,entry_id);

CREATE TABLE IF NOT EXISTS kan_quiz_drafts (
  user_id UUID PRIMARY KEY REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  quiz_id UUID NOT NULL DEFAULT gen_random_uuid(),
  state JSONB NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  version BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kan_review_progress (
  user_id UUID NOT NULL REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  word_id INTEGER NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  due TIMESTAMPTZ,
  completed BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY(user_id,word_id)
);

-- Persistent spaced review tables. Existing Neon installations may already
-- have these tables; these definitions only create missing objects.
CREATE TABLE IF NOT EXISTS kan_review_settings (
  user_id UUID PRIMARY KEY REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'days' CHECK (mode IN ('days','sessions')),
  intervals INTEGER[] NOT NULL DEFAULT ARRAY[1,2,3,5,7,10],
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  completed_sessions INTEGER NOT NULL DEFAULT 0 CHECK (completed_sessions >= 0),
  pass_remaining JSONB,
  version BIGINT NOT NULL DEFAULT 0,
  CHECK (cardinality(intervals)=6 AND 0 < ALL(intervals)),
  CHECK (pass_remaining IS NULL OR jsonb_typeof(pass_remaining)='array')
);
CREATE TABLE IF NOT EXISTS kan_review_cards (
  user_id UUID NOT NULL,
  entry_id BIGINT NOT NULL,
  level SMALLINT NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 6),
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_grade TEXT CHECK (last_grade IS NULL OR last_grade IN ('wrong','right','easy')),
  last_graded_at TIMESTAMPTZ,
  last_session INTEGER,
  due_date DATE,
  due_session INTEGER,
  completed_at TIMESTAMPTZ,
  version BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id,entry_id),
  FOREIGN KEY(user_id,entry_id) REFERENCES kan_saved_words(user_id,entry_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS kan_due_days ON kan_review_cards(user_id,due_date) WHERE completed_at IS NULL;
CREATE INDEX IF NOT EXISTS kan_due_sessions ON kan_review_cards(user_id,due_session) WHERE completed_at IS NULL;

CREATE TABLE IF NOT EXISTS kan_history (
  user_id UUID NOT NULL REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  id BIGINT NOT NULL,
  word_id INTEGER NOT NULL,
  origin TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,id)
);

CREATE TABLE IF NOT EXISTS kan_preferences (
  user_id UUID PRIMARY KEY REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  traditional BOOLEAN NOT NULL DEFAULT false,
  schedule TEXT NOT NULL DEFAULT 'days',
  intervals INTEGER[] NOT NULL DEFAULT ARRAY[1,2,3,5,7,10]
);

CREATE TABLE IF NOT EXISTS kan_user_preferences (
  user_id UUID PRIMARY KEY REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  character_script TEXT NOT NULL DEFAULT 'simplified'
    CHECK (character_script IN ('simplified','traditional')),
  default_quiz_layout SMALLINT NOT NULL DEFAULT 0
    CHECK (default_quiz_layout BETWEEN 0 AND 5),
  default_review_layout SMALLINT NOT NULL DEFAULT 0
    CHECK (default_review_layout BETWEEN 0 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kan_word_annotations (
  user_id UUID NOT NULL REFERENCES kan_profiles(user_id) ON DELETE CASCADE,
  entry_id BIGINT NOT NULL REFERENCES dictionary_entries(id) ON DELETE CASCADE,
  custom_definition TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,entry_id),
  CHECK (custom_definition IS NULL OR char_length(custom_definition)<=2000),
  CHECK (notes IS NULL OR char_length(notes)<=10000),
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
CREATE INDEX IF NOT EXISTS kan_search_history_recent_idx ON kan_search_history(user_id,searched_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS kan_search_history_equivalent_idx
  ON kan_search_history(user_id,lower(btrim(query)),search_mode,COALESCE(entry_id,0));
COMMIT;
