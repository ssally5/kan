-- Run the SELECT statements on your ORIGINAL Supabase database.
-- Export complete results to corresponding CSV files, with headers.
-- Prefer psql \copy for reliable exports when the dashboard limits rows.

-- dictionary_entries.csv
SELECT id,simplified,traditional,pinyin,pinyin_numbered,definitions,hsk_level,created_at
FROM public.dictionary_entries ORDER BY id;

-- hsk_vocabulary.csv
SELECT simplified,hsk_level,frequency,pinyin_variants
FROM public.hsk_vocabulary ORDER BY simplified;

-- Compare source counts with the destination counts after import.
SELECT 'dictionary_entries' AS table_name,count(*) FROM public.dictionary_entries
UNION ALL SELECT 'hsk_vocabulary',count(*) FROM public.hsk_vocabulary
UNION ALL SELECT 'kan_profiles',count(*) FROM public.kan_profiles;

-- OPTIONAL: Existing username/password accounts only.
-- Extremely sensitive: keep accounts.csv LOCAL, never upload/share/commit.
-- Requires an authorized database owner; do not run unless you need old logins.
-- Existing sessions are deliberately not migrated.
SELECT p.user_id,p.username,p.recovery_email,p.recovery_email_verified,
       p.created_at,p.updated_at,u.encrypted_password AS password_hash
FROM public.kan_profiles p JOIN auth.users u ON u.id=p.user_id
WHERE u.encrypted_password IS NOT NULL AND u.encrypted_password <> '';

-- If checking for unsupported/passwordless accounts:
SELECT count(*) AS profiles_without_password_hash
FROM public.kan_profiles p LEFT JOIN auth.users u ON u.id=p.user_id
WHERE u.id IS NULL OR u.encrypted_password IS NULL OR u.encrypted_password='';
