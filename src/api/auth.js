// Pure Web Crypto API (HMAC-SHA256 JWT + PBKDF2 Password Hashing)

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url) {
  let b64 = (b64url || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function encodeJsonBase64Url(obj) {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}

function decodeJsonBase64Url(b64url) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(b64url)));
}

export function getJwtSecret(env) {
  const secret=typeof env?.JWT_SECRET==='string'?env.JWT_SECRET.trim():'';
  // Public source must never supply an install-wide signing secret. An
  // unconfigured deployment still serves public lesson/guest routes, but
  // cannot issue or accept account/teacher authorization tokens.
  return secret.length>=16?secret:null;
}

async function getCryptoKey(secret) {
  return await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let mismatch = a.length === b.length ? 0 : 1;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

// ---------------------------------------------------------------------------
// PBKDF2 SALTED PASSWORD HASHING (WITH LEGACY SHA-256 UPGRADE SUPPORT)
// ---------------------------------------------------------------------------
export async function hashPasswordPBKDF2(password, existingSaltHex = null) {
  const saltBytes = existingSaltHex
    ? Uint8Array.from(existingSaltHex.match(/.{1,2}/g).map(b => parseInt(b, 16)))
    : crypto.getRandomValues(new Uint8Array(16));

  const saltHex = Array.from(saltBytes).map(b => b.toString(16).padStart(2, '0')).join('');

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );

  const hashHex = Array.from(new Uint8Array(derivedBits))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  return `pbkdf2_v1$${saltHex}$${hashHex}`;
}

async function legacySha256Hash(password, salt = 'lesson-engine-salt-2026') {
  const data = new TextEncoder().encode(password + salt);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyPasswordWithUpgrade(password, storedHash) {
  if (!password || !storedHash) return { valid: false, upgradedHash: null };

  if (storedHash.startsWith('pbkdf2_v1$')) {
    const [, saltHex] = storedHash.split('$');
    const candidate = await hashPasswordPBKDF2(password, saltHex);
    return { valid: timingSafeEqual(candidate, storedHash), upgradedHash: null };
  }

  // Backward compatibility for existing accounts hashed with legacy SHA-256
  const legacyCandidate = await legacySha256Hash(password);
  if (timingSafeEqual(legacyCandidate, storedHash)) {
    const upgradedHash = await hashPasswordPBKDF2(password);
    return { valid: true, upgradedHash };
  }

  return { valid: false, upgradedHash: null };
}

// ---------------------------------------------------------------------------
// JWT SIGNING & VERIFICATION
// ---------------------------------------------------------------------------
export async function signJWT(payload, secret, expiresInSeconds = 86400 * 14) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds
  };

  const encodedHeader = encodeJsonBase64Url(header);
  const encodedPayload = encodeJsonBase64Url(fullPayload);
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const key = await getCryptoKey(secret);
  const signatureBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(dataToSign));
  const encodedSignature = bytesToBase64Url(new Uint8Array(signatureBuffer));

  return `${dataToSign}.${encodedSignature}`;
}

export async function verifyJWT(token, secret) {
  if (!token || typeof token !== 'string') return { valid: false, error: 'Token missing' };
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, error: 'Invalid token structure' };

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  try {
    const key = await getCryptoKey(secret);
    const signatureBytes = base64UrlToBytes(encodedSignature);
    const isValid = await crypto.subtle.verify(
      'HMAC',
      key,
      signatureBytes,
      new TextEncoder().encode(dataToSign)
    );

    if (!isValid) return { valid: false, error: 'Invalid signature' };

    const payload = decodeJsonBase64Url(encodedPayload);
    const now = Math.floor(Date.now() / 1000);

    if (payload.exp && payload.exp < now) {
      return { valid: false, error: 'Token expired' };
    }

    return { valid: true, payload };
  } catch (err) {
    return { valid: false, error: err.message || 'Verification failed' };
  }
}

export function getBearerToken(request) {
  const authHeader = request.headers.get('Authorization') || '';
  return authHeader.replace(/^Bearer\s+/i, '').trim();
}

// Domain-separate managed-student sessions from legacy account JWTs. A
// rollback to an older Worker must fail closed instead of accepting a
// previously revoked managed session without the new database checks.
export async function getManagedStudentJwtSecret(env){
  const secret=getJwtSecret(env);
  if(!secret)return null;
  const key=await getCryptoKey(secret);
  const bytes=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('lesson-engine/managed-student-session/v1'));
  return bytesToBase64Url(new Uint8Array(bytes));
}

// A Telegram-origin browser handoff has a separate signing domain so a
// rollback to V2 cannot accidentally accept it without link-revocation checks.
export async function getTelegramBrowserJwtSecret(env){
  const secret=getJwtSecret(env);if(!secret)return null;
  const key=await getCryptoKey(secret);
  const bytes=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('lesson-engine/telegram-browser-session/v1'));
  return bytesToBase64Url(new Uint8Array(bytes));
}
// Trusted server context only: this fixed predicate can protect a write in
// the same D1 statement/transaction if unlink or reissue races the request.
export function telegramAccessGuard(user){
  if(!user?.telegramOrigin)return null;
  return {sql:`EXISTS(SELECT 1 FROM telegram_links tl JOIN managed_students tm ON tm.id=tl.student_id AND tm.teacher_id=tl.teacher_id AND tm.session_version=tl.student_version
    WHERE tl.id=? AND tl.student_id=? AND tl.student_version=? AND tm.archived_at IS NULL)`,
    params:[user.telegramLinkId,user.id,user.sessionVersion]};
}

export async function getAuthenticatedUser(request, env) {
  const token = getBearerToken(request);
  const secret=getJwtSecret(env);
  if (!token||!secret) return null;
  const legacy = await verifyJWT(token, secret);
  if(legacy.valid){
    const user=legacy.payload;
    return user?.managedStudent||user?.telegramOrigin||user?.telegramLinkId||String(user?.id||'').startsWith('usr_managed_')?null:user;
  }
  const managedSecret=await getManagedStudentJwtSecret(env);
  let result=await verifyJWT(token,managedSecret),telegramOrigin=false;
  if(!result.valid){
    if(env.TELEGRAM_ENABLED!=='true')return null;
    result=await verifyJWT(token,await getTelegramBrowserJwtSecret(env));
    telegramOrigin=result.valid;
  }
  if(!result.valid)return null;
  const user=result.payload;
  if(user?.role!=='student'||user.managedStudent!==true||!String(user?.id||'').startsWith('usr_managed_')||
     !Number.isSafeInteger(user.sessionVersion)||!Number.isSafeInteger(user.exp)||!env.DB)return null;
  if(telegramOrigin){
    if(user.telegramOrigin!==true||typeof user.telegramLinkId!=='string'||!/^tgl_[a-f0-9-]{36}$/.test(user.telegramLinkId))return null;
    const r=await env.DB.prepare(`SELECT m.id,m.name,m.session_version FROM managed_students m JOIN telegram_links l
      ON l.student_id=m.id AND l.teacher_id=m.teacher_id AND l.student_version=m.session_version
      WHERE m.id=? AND m.session_version=? AND m.archived_at IS NULL AND l.id=?`).bind(user.id,user.sessionVersion,user.telegramLinkId).first();
    if(!r)return null;
    return {id:r.id,name:r.name,role:'student',isMaster:false,managedStudent:true,sessionVersion:user.sessionVersion,telegramOrigin:true,telegramLinkId:user.telegramLinkId};
  }
  if(user.telegramOrigin||user.telegramLinkId)return null;
  const r=await env.DB.prepare('SELECT id,name,session_version FROM managed_students WHERE id=? AND archived_at IS NULL').bind(user.id).first();
  if(!r||Number(r.session_version)!==user.sessionVersion)return null;
  return {id:r.id,name:r.name,role:'student',isMaster:false,managedStudent:true,sessionVersion:user.sessionVersion};
}

export async function authenticateTeacher(env, passwordInput) {
  const secret=getJwtSecret(env);
  if(!secret)return {success:false,error:'Вход преподавателя не настроен на сервере.',code:'auth_unavailable'};
  const cleanInput = typeof passwordInput==='string'?passwordInput.trim():'';
  const expectedPass = typeof env.TEACHER_PASSWORD==='string'?env.TEACHER_PASSWORD.trim():'';

  if (!expectedPass) {
    return { success: false, error: 'TEACHER_PASSWORD is not configured on the server' };
  }

  if (timingSafeEqual(cleanInput, expectedPass)) {
    const masterUser = {
      id: 'master_owner',
      role: 'admin',
      isMaster: true,
      name: 'Владелец (Master)'
    };
    const token = await signJWT(masterUser, secret);
    return { success: true, token, user: masterUser };
  }

  return { success: false, error: 'Invalid credentials' };
}

export async function isRequestAuthorized(request, env) {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return false;
  return user.role === 'teacher' || user.role === 'admin' || Boolean(user.isMaster);
}

// Per-isolate edge rate limiter
const rateLimitMap = new Map();

export function checkRateLimit(ipAddress, limit = 25, windowMs = 60000) {
  const now = Date.now();
  const clientKey = ipAddress || 'anonymous_client';
  const record = rateLimitMap.get(clientKey) || { count: 0, resetTime: now + windowMs };

  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count++;
  }

  rateLimitMap.set(clientKey, record);

  if (rateLimitMap.size > 500) {
    for (const [k, v] of rateLimitMap.entries()) {
      if (now > v.resetTime) rateLimitMap.delete(k);
    }
  }

  return {
    allowed: record.count <= limit,
    remaining: Math.max(0, limit - record.count),
    resetInSeconds: Math.ceil((record.resetTime - now) / 1000)
  };
}
