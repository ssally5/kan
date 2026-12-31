const fields = {
  characterScript: {column:'character_script', valid:value=>['simplified','traditional'].includes(value)},
  defaultQuizLayout: {column:'default_quiz_layout', valid:value=>Number.isInteger(value) && value>=0 && value<=5},
  defaultReviewLayout: {column:'default_review_layout', valid:value=>Number.isInteger(value) && value>=0 && value<=5}
};
const columns = 'character_script AS "characterScript",default_quiz_layout AS "defaultQuizLayout",default_review_layout AS "defaultReviewLayout"';

export async function getPreferences(db,userId) {
  const {rows}=await db.query(`INSERT INTO kan_user_preferences(user_id) VALUES($1)
    ON CONFLICT(user_id) DO UPDATE SET user_id=EXCLUDED.user_id RETURNING ${columns}`,[userId]);
  return rows[0];
}

export async function updatePreferences(db,userId,updates) {
  if (!updates || typeof updates!=='object' || Array.isArray(updates) || !Object.keys(updates).length ||
      Object.entries(updates).some(([key,value])=>!Object.prototype.hasOwnProperty.call(fields,key) || !fields[key].valid(value))) {
    throw Object.assign(new Error('Invalid preferences.'),{status:400});
  }
  const entries=Object.entries(updates);
  const names=entries.map(([key])=>fields[key].column);
  const {rows}=await db.query(`INSERT INTO kan_user_preferences(user_id,${names.join(',')})
    VALUES($1,${names.map((_,i)=>'$'+(i+2)).join(',')})
    ON CONFLICT(user_id) DO UPDATE SET ${names.map(name=>`${name}=EXCLUDED.${name}`).join(',')},updated_at=now()
    RETURNING ${columns}`,[userId,...entries.map(([,value])=>value)]);
  return rows[0];
}
