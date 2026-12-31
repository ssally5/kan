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

DO $$
BEGIN
  IF to_regclass('kan_preferences') IS NOT NULL THEN
    EXECUTE 'INSERT INTO kan_user_preferences(user_id,character_script)
      SELECT user_id,CASE WHEN traditional THEN ''traditional'' ELSE ''simplified'' END
      FROM kan_preferences ON CONFLICT(user_id) DO NOTHING';
  END IF;
END $$;
