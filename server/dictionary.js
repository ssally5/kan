export function pinyinKey(value) {
  return value.normalize('NFC').toLowerCase().replace(/u:/g, 'v')
    .replace(/[āáǎà]/g, 'a').replace(/[ēéěè]/g, 'e')
    .replace(/[īíǐì]/g, 'i').replace(/[ōóǒò]/g, 'o')
    .replace(/[ūúǔù]/g, 'u').replace(/[ǖǘǚǜü]/g, 'v')
    .replace(/[ńňǹ]/g, 'n').replace(/ḿ/g, 'm')
    .replace(/[\s1-5'’·-]+/g, '');
}
const escapeLike = value => value.replace(/[\\%_]/g, m => '\\' + m);
const fields = 'd.id, d.simplified, d.traditional, d.pinyin, d.pinyin_numbered, d.definitions, COALESCE(d.hsk_level,h.hsk_level) AS hsk_level';

const variantDemotion = `CASE WHEN EXISTS (
  SELECT 1 FROM unnest(COALESCE(d.definitions, ARRAY[]::text[])) definition
  WHERE lower(btrim(definition)) LIKE 'variant of%'
    OR lower(btrim(definition)) LIKE 'old variant of%'
    OR lower(btrim(definition)) LIKE 'archaic variant of%'
    OR lower(btrim(definition)) LIKE 'unofficial variant of%'
    OR lower(btrim(definition)) LIKE 'dialect variant of%'
    OR lower(btrim(definition)) LIKE 'rare variant of%'
    OR lower(btrim(definition)) LIKE 'surname%'
    OR lower(btrim(definition)) LIKE 'abbr. for%'
    OR lower(btrim(definition)) LIKE 'archaic form of%'
) THEN 1 ELSE 0 END`;

const commonFrequency = `CASE
  WHEN h.frequency BETWEEN 1 AND 999999 THEN h.frequency
  ELSE NULL
END`;

const hskLevel = 'COALESCE(d.hsk_level,h.hsk_level)';

const pronunciationMatch = `CASE WHEN h.pinyin_variants IS NOT NULL
  AND kan_pinyin_key(split_part(h.pinyin_variants,' | ',1)) IN (d.pinyin_key,d.numbered_key)
  THEN 0 ELSE 1 END`;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function rankingExpression(categoryExpression, useCharacterCount = false) {
  const characterCount = useCharacterCount
    ? 'COALESCE(ec.common_char_count,0) DESC'
    : '1';
  return `${variantDemotion},
    ${commonFrequency} ASC NULLS LAST,
    ${hskLevel} ASC NULLS LAST,
    ${useCharacterCount ? characterCount + ',' : ''}
    ${pronunciationMatch},
    char_length(d.simplified) ASC,
    d.id ASC`;
}

function resultWithCte(useCharacterCount) {
  if (!useCharacterCount) return '';
  return `WITH char_common AS (
      SELECT character, count(DISTINCT v.simplified) AS common_count
      FROM hsk_vocabulary v
      CROSS JOIN LATERAL unnest(string_to_array(v.simplified,NULL)) AS characters(character)
      GROUP BY character
    ),
    entry_common AS (
      SELECT d2.id,
        COALESCE(sum(cc.common_count),0) AS common_char_count
      FROM dictionary_entries d2
      LEFT JOIN LATERAL unnest(string_to_array(d2.simplified,NULL)) AS characters(character) ON true
      LEFT JOIN char_common cc ON cc.character=characters.character
      GROUP BY d2.id
    ) `;
}

function fromClause(useCharacterCount) {
  return `FROM dictionary_entries d
    LEFT JOIN hsk_vocabulary h ON h.simplified=d.simplified
    ${useCharacterCount ? 'LEFT JOIN entry_common ec ON ec.id=d.id' : ''}`;
}

export async function searchDictionary(db, term, mode = 'Auto', max = 30) {
  const text = term.trim().normalize('NFC');
  if (!text) return [];
  const limit = Math.max(1, Math.min(30, max));
  const key = pinyinKey(text);
  const chinese = /\p{Script=Han}/u.test(text);
  let result;
  if (mode === 'Auto' && chinese) {
    const prefix = escapeLike(text) + '%';
    result = await db.query(`SELECT ${fields}
      ${fromClause(false)}
      WHERE d.simplified LIKE $2 OR d.traditional LIKE $2
      ORDER BY CASE WHEN d.simplified=$1 OR d.traditional=$1 THEN 0 ELSE 1 END,
        ${rankingExpression(null,false)}
      LIMIT $3`, [text, prefix, limit]);
    if (!result.rows.length && [...text].length > 1) {
      const chars = [...text];
      const fragments = new Map();
      for (let i = 0; i < chars.length; i++) {
        for (let j = Math.min(12, chars.length - i); j >= 1; j--) {
          const fragment = chars.slice(i, i + j).join('');
          if (/^\p{Script=Han}+$/u.test(fragment) && !fragments.has(fragment)) fragments.set(fragment, i);
        }
      }
      if (fragments.size) result = await db.query(`SELECT ${fields}
        ${fromClause(false)}
        WHERE d.simplified=ANY($1::text[]) OR d.traditional=ANY($1::text[])
        ORDER BY char_length(d.simplified) DESC,
          ${rankingExpression(null,false)}
        LIMIT $2`, [[...fragments.keys()], limit]);
    }
  } else if (mode === 'Pinyin') {
    const py = escapeLike(key);
    result = await db.query(`${resultWithCte(true)}
      SELECT ${fields}
      ${fromClause(true)}
      WHERE d.pinyin_key LIKE $2 OR d.numbered_key LIKE $2
      ORDER BY CASE
        WHEN d.pinyin_key=$1 OR d.numbered_key=$1 THEN 0
        ELSE 1 END,
        ${rankingExpression(null,true)}
      LIMIT $3`, [key, py+'%', limit]);
  } else if (mode === 'English') {
    const english = escapeLike(text.toLowerCase());
    const regex = escapeRegex(text.toLowerCase());
    result = await db.query(`${resultWithCte(true)}
      SELECT ${fields}
      ${fromClause(true)}
      WHERE EXISTS (
        SELECT 1 FROM unnest(d.definitions) definition
        WHERE lower(definition) LIKE $1
      )
      OR lower(d.english_key) LIKE $1
      ORDER BY CASE
        WHEN EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(btrim(definition))=$2
        ) THEN 0
        WHEN EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(btrim(definition)) LIKE $3
        ) THEN 1
        WHEN EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(btrim(definition)) LIKE $4
        ) THEN 2
        WHEN EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(definition) ~ $5
        ) THEN 3
        ELSE 4 END,
        ${rankingExpression(null,true)}
      LIMIT $6`,
      ['%' + english + '%', text.toLowerCase(), english+'%', 'to '+english+'%',
       '(^|[^[:alnum:]_])'+regex+'([^[:alnum:]_]|$)', limit]);
  } else if (mode === 'Auto') {
    const english = escapeLike(text.toLowerCase());
    const py = escapeLike(key);
    const regex = escapeRegex(text.toLowerCase());
    result = await db.query(`${resultWithCte(true)}
      SELECT ${fields}
      ${fromClause(true)}
      WHERE ($1 <> '' AND (d.pinyin_key LIKE $2 OR d.numbered_key LIKE $2))
        OR EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(definition) LIKE $3
        )
      ORDER BY CASE
        WHEN d.pinyin_key=$1 OR d.numbered_key=$1 THEN 0
        WHEN EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(btrim(definition))=$4
        ) THEN 1
        WHEN EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(btrim(definition)) LIKE $5
        ) THEN 2
        WHEN EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(btrim(definition)) LIKE $6
        ) THEN 3
        WHEN d.pinyin_key LIKE $2 OR d.numbered_key LIKE $2 THEN 4
        WHEN EXISTS (
          SELECT 1 FROM unnest(d.definitions) definition
          WHERE lower(definition) ~ $7
        ) THEN 5
        ELSE 6 END,
        ${rankingExpression(null,true)}
      LIMIT $8`,
      [key, py+'%', '%'+english+'%', text.toLowerCase(),
       english+'%', 'to '+english+'%',
       '(^|[^[:alnum:]_])'+regex+'([^[:alnum:]_]|$)', limit]);
  } else {
    result = {rows:[]};
  }
  return result.rows.map(r => ({ ...r, id: String(r.id) }));
}
