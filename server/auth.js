import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';

const scryptAsync = promisify(scrypt);
const SCRYPT_OPTS = { N: 32768, r: 8, p: 1, maxmem: 64*1024*1024 };
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const COOKIE = 'kan_session';
export const IDLE_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export const ABSOLUTE_SESSION_MS = 90 * 24 * 60 * 60 * 1000;
const error = (status, message) => Object.assign(new Error(message), {status});
export const cookieOptions = () => ({ httpOnly:true, sameSite:'lax', secure:process.env.NODE_ENV === 'production' || !!process.env.VERCEL, path:'/' });

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64, SCRYPT_OPTS);
  return 'scrypt$'+salt+'$'+derived.toString('hex');
}
export async function verifyPassword(password, hash) {
  // Supabase uses bcrypt; keep existing password hashes usable on import.
  if (/^\$2[aby]\$\d\d\$/.test(hash)) return bcrypt.compare(password, hash.replace(/^\$2y\$/, '$2b$'));
  const [algorithm, salt, hex] = hash.split('$');
  if (algorithm !== 'scrypt' || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(hex)) return false;
  const actual = await scryptAsync(password, salt, 64, SCRYPT_OPTS);
  return timingSafeEqual(actual, Buffer.from(hex, 'hex'));
}
const dummyHash = 'scrypt$' + '0'.repeat(32) + '$' + '0'.repeat(128);

export function validateCredentials(body, signup) {
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const password = body?.password;
  const recoveryEmail = typeof body?.recoveryEmail === 'string' ? body.recoveryEmail.trim() : '';
  if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) throw error(400, 'Username must be 3–30 letters, numbers or underscores.');
  if (typeof password !== 'string' || password.length < (signup ? 8 : 1) || password.length > 128) throw error(400, 'Enter a valid password (8–128 characters for new accounts).');
  if (signup && recoveryEmail && (recoveryEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail))) throw error(400, 'Enter a valid recovery email or leave it blank.');
  return {username, password, recoveryEmail};
}

// Shared Postgres-backed throttling, rather than per-serverless-instance memory.
export async function throttle(db, key, max) {
  const result = await db.query(`INSERT INTO kan_auth_limits(key,window_start,attempts)
    VALUES ($1,now(),1)
    ON CONFLICT(key) DO UPDATE SET
      attempts=CASE WHEN kan_auth_limits.window_start < now()-interval '15 minutes' THEN 1 ELSE least(kan_auth_limits.attempts+1,1000000) END,
      window_start=CASE WHEN kan_auth_limits.window_start < now()-interval '15 minutes' THEN now() ELSE kan_auth_limits.window_start END
    RETURNING attempts`, [sha256(key)]);
  if (result.rows[0].attempts > max) throw error(429, 'Too many attempts. Try again in 15 minutes.');
}

export async function signup(db, {username,password,recoveryEmail}) {
  const hash = await hashPassword(password);
  const userId = randomUUID();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO kan_profiles(user_id,username,recovery_email,recovery_email_verified) VALUES ($1,$2,$3,false)', [userId,username,recoveryEmail || null]);
    await client.query('INSERT INTO kan_accounts(user_id,password_hash) VALUES ($1,$2)', [userId,hash]);
    const token = randomBytes(32).toString('base64url');
    const {rows:sessionRows}=await client.query(`INSERT INTO kan_sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+($3::double precision*interval '1 millisecond')) RETURNING expires_at`,
      [sha256(token),userId,IDLE_SESSION_MS]);
    const expiry=sessionRows[0].expires_at;
    await client.query('COMMIT');
    return {token,expiry,session:{username,recoveryEmail:recoveryEmail || null,recoveryEmailVerified:false}};
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') throw error(409, 'That username is unavailable.');
    throw err;
  } finally { client.release(); }
}

export async function login(db, {username,password}) {
  const {rows} = await db.query(`SELECT p.user_id,p.username,p.recovery_email,p.recovery_email_verified,a.password_hash
    FROM kan_profiles p JOIN kan_accounts a USING(user_id)
    WHERE lower(p.username)=lower($1)`, [username]);
  const user = rows[0];
  const valid = await verifyPassword(password, user?.password_hash || dummyHash);
  if (!user || !valid) throw error(401, 'Incorrect username or password.');
  const token = randomBytes(32).toString('base64url');
  const {rows:sessionRows}=await db.query(`INSERT INTO kan_sessions(token_hash,user_id,expires_at)
    VALUES($1,$2,now()+($3::double precision*interval '1 millisecond')) RETURNING expires_at`,
    [sha256(token),user.user_id,IDLE_SESSION_MS]);
  const expiry=sessionRows[0].expires_at;
  return {token, expiry, session:{
    username:user.username,
    recoveryEmail:user.recovery_email,
    recoveryEmailVerified:user.recovery_email_verified
  }};
}

export async function session(db, token) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const {rows} = await db.query(`UPDATE kan_sessions s
    SET expires_at=LEAST(
      s.created_at+($3::double precision*interval '1 millisecond'),
      GREATEST(s.expires_at,now()+($2::double precision*interval '1 millisecond'))
    )
    FROM kan_profiles p JOIN kan_accounts a USING(user_id)
    WHERE s.token_hash=$1 AND p.user_id=s.user_id
      AND s.expires_at>now()
      AND s.created_at+($3::double precision*interval '1 millisecond')>now()
    RETURNING p.user_id,p.username,p.recovery_email,p.recovery_email_verified,s.expires_at`,
    [sha256(token),IDLE_SESSION_MS,ABSOLUTE_SESSION_MS]);
  if (!rows[0]) return null;
  return {
    userId:rows[0].user_id,
    username:rows[0].username,
    recoveryEmail:rows[0].recovery_email,
    recoveryEmailVerified:rows[0].recovery_email_verified,
    expiresAt:rows[0].expires_at
  };
}
export async function logout(db, token) {
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) await db.query('DELETE FROM kan_sessions WHERE token_hash=$1', [sha256(token)]);
}

export async function requireSession(db, token) {
  const account = await session(db,token);
  if (!account) throw error(401,'Your session has expired. Please sign in again.');
  return account;
}

export async function updateProfile(db, account, {username,recoveryEmail}) {
  const nextUsername = typeof username === 'string' ? username.trim() : '';
  if (!/^[A-Za-z0-9_]{3,30}$/.test(nextUsername)) throw error(400,'Username must be 3–30 letters, numbers or underscores.');
  const email = typeof recoveryEmail === 'string' ? recoveryEmail.trim() : '';
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw error(400,'Enter a valid recovery email or leave it blank.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const {rows} = await client.query('SELECT recovery_email FROM kan_profiles WHERE user_id=$1 FOR UPDATE',[account.userId]);
    if (!rows.length) throw error(401,'Your session has expired. Please sign in again.');
    const oldEmail = rows[0].recovery_email;
    const emailChanged = (oldEmail || '') !== email;
    await client.query(`UPDATE kan_profiles
      SET username=$2,recovery_email=$3,recovery_email_verified=CASE WHEN $4 THEN false ELSE recovery_email_verified END,updated_at=now()
      WHERE user_id=$1`,[account.userId,nextUsername,email || null,emailChanged]);
    await client.query('COMMIT');
    return {username:nextUsername,recoveryEmail:email || null,recoveryEmailVerified:emailChanged ? false : account.recoveryEmailVerified};
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') throw error(409,'That username is unavailable.');
    throw err;
  } finally { client.release(); }
}

export async function changePassword(db, account, currentPassword, newPassword, currentToken) {
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) throw error(400,'Enter a valid password (8–128 characters for new accounts).');
  if (typeof currentPassword !== 'string' || !currentPassword.length || currentPassword.length > 128) throw error(401,'Incorrect current password.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const {rows} = await client.query('SELECT password_hash FROM kan_accounts WHERE user_id=$1 FOR UPDATE',[account.userId]);
    if (!rows.length || !await verifyPassword(currentPassword,rows[0].password_hash)) throw error(401,'Incorrect current password.');
    await client.query('UPDATE kan_accounts SET password_hash=$2 WHERE user_id=$1',[account.userId,await hashPassword(newPassword)]);
    if (currentToken && /^[A-Za-z0-9_-]{43}$/.test(currentToken)) {
      await client.query('DELETE FROM kan_sessions WHERE user_id=$1 AND token_hash<>$2',[account.userId,sha256(currentToken)]);
    } else {
      await client.query('DELETE FROM kan_sessions WHERE user_id=$1',[account.userId]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
}

export async function deleteAccount(db, account, password) {
  if (typeof password !== 'string' || !password.length || password.length > 128) throw error(401,'Incorrect current password.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const {rows} = await client.query('SELECT password_hash FROM kan_accounts WHERE user_id=$1 FOR UPDATE',[account.userId]);
    if (!rows.length || !await verifyPassword(password,rows[0].password_hash)) throw error(401,'Incorrect current password.');
    await client.query('DELETE FROM kan_sessions WHERE user_id=$1',[account.userId]);
    await client.query('DELETE FROM kan_accounts WHERE user_id=$1',[account.userId]);
    await client.query('DELETE FROM kan_profiles WHERE user_id=$1',[account.userId]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
}
