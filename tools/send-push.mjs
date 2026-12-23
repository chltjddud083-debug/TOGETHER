/* 동행부 출석체크 폰 푸시 발송 (GitHub Actions에서 5분마다 실행)
   - 서비스 계정 키는 환경변수 FIREBASE_SERVICE_ACCOUNT(JSON 문자열)로만 받는다.
   - together_users의 notifPrefs(수/토/일 요일·시간, KST)와 fcmTokens를 보고
     설정 시각이 지난 뒤 WINDOW_MIN 분 안에 한 번만 보낸다.
   - 중복 발송 방지 기록: together_push_sent/<userKey>_<날짜>_<요일키>
   - 매일 오후 9시(KST) 이후 오늘의 매일 미션이 남은 참여자에게도 한 번 보낸다
     (GitHub 예약이 밀리면 자정 전까지 첫 실행에서 보내고, 완료했으면 보내지 않는다).
   - --test: 시각과 상관없이 알림 켠 토큰 보유 전원에게 테스트 발송 */
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const DB = 'https://churchschool-7aad6-default-rtdb.firebaseio.com';
export const PROJECT = 'churchschool-7aad6';
export const WINDOW_MIN = 14; // 5분 간격 실행 + GitHub 지연 감안
export const DEFAULTS = {
  enabled: true,
  wed: { on: true, time: '19:00', label: '수요말씀', dow: 3 },
  sat: { on: true, time: '18:30', label: '청년회교제', dow: 6 },
  sun: { on: true, time: '10:30', label: '주일말씀', dow: 0 },
};

export function pad(n) { return (n < 10 ? '0' : '') + n; }
/* now(Date) → KST { date:'YYYY-MM-DD', dow:0-6, minutes: 자정부터 분 } */
export function kstParts(now = new Date()) {
  const k = new Date(now.getTime() + 9 * 3600 * 1000);
  return {
    date: k.getUTCFullYear() + '-' + pad(k.getUTCMonth() + 1) + '-' + pad(k.getUTCDate()),
    dow: k.getUTCDay(),
    minutes: k.getUTCHours() * 60 + k.getUTCMinutes(),
  };
}
export function hmToMin(t) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(t || ''));
  return m ? (+m[1]) * 60 + (+m[2]) : null;
}
export function normalizePrefs(p) {
  const src = (p && typeof p === 'object') ? p : {};
  const out = { enabled: src.enabled === undefined ? DEFAULTS.enabled : !!src.enabled };
  for (const k of ['wed', 'sat', 'sun']) {
    const s = (src[k] && typeof src[k] === 'object') ? src[k] : {};
    out[k] = {
      on: s.on === undefined ? DEFAULTS[k].on : !!s.on,
      time: hmToMin(s.time) != null ? String(s.time) : DEFAULTS[k].time,
      label: DEFAULTS[k].label,
      dow: DEFAULTS[k].dow,
    };
  }
  return out;
}
/* 토큰 목록 [{key,token}] — 같은 토큰 중복 제거, 문자열로 저장된 옛 기록도 받는다 */
export function tokenEntriesOf(u) {
  const seen = new Set(); const out = [];
  for (const [key, t] of Object.entries((u && u.fcmTokens) || {})) {
    const token = typeof t === 'string' ? t : (t && t.token);
    if (!token || seen.has(token)) continue;
    seen.add(token); out.push({ key, token });
  }
  return out;
}
/* 지금(KST) 보낼 대상 [{key,name,dayKey,label,tokens[]}] — sentKeys에 이미 있으면 제외 */
export function pickTargets(users, now = new Date(), sentKeys = new Set()) {
  const kst = kstParts(now);
  const out = [];
  for (const [key, u] of Object.entries(users || {})) {
    if (!u || u.deletedAt) continue;
    const prefs = normalizePrefs(u.notifPrefs);
    if (!prefs.enabled) continue;
    const tokenEntries = tokenEntriesOf(u);
    const tokens = tokenEntries.map((t) => t.token);
    if (!tokens.length) continue;
    for (const dayKey of ['wed', 'sat', 'sun']) {
      const d = prefs[dayKey];
      if (!d.on || d.dow !== kst.dow) continue;
      const at = hmToMin(d.time);
      if (kst.minutes < at || kst.minutes > at + WINDOW_MIN) continue;
      const sentKey = key + '_' + kst.date + '_' + dayKey;
      if (sentKeys.has(sentKey)) continue;
      out.push({ key, name: u.name || '', dayKey, label: d.label, time: d.time, date: kst.date, sentKey, tokens, tokenEntries });
    }
  }
  return out;
}
/* ---------------- 오늘의 미션 오후 9시 알림 ----------------
   앱 missions.js의 판정을 그대로 옮겼다: 매일 미션만 보고(주 1회 미션은 매일
   재촉하지 않는다), 참여자·빈도·시작일은 together_mission_config를 따른다. */
export const MISSION_DEFS = [
  { k: 'mcheyne', name: '성경읽기' },
  { k: 'prayer', name: '기도 10분' },
  { k: 'piece', name: '조각말씀' },
  { k: 'thanks', name: '감사일기' },
];
export const MISSION_AT_MIN = 21 * 60;
function isYmd(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }
function ymdToUtc(v) { const a = String(v).split('-').map(Number); return Date.UTC(a[0], a[1] - 1, a[2]); }
function slotDone(v) {
  if (v && typeof v === 'object') return v.done === undefined ? true : !!v.done;
  return !!v && v !== false;
}
export function missionFreq(config, k) {
  const r = (config && config[k]) || {};
  if (r.freq === 'weekly' || r.freq === 'daily') return r.freq;
  return k === 'thanks' ? 'weekly' : 'daily';
}
export function isMissionParticipant(userKey, user, config) {
  if (!user || user.deletedAt) return false;
  if (user.status === 'pending' || user.status === 'rejected') return false;
  if (config && config.participants && typeof config.participants === 'object') {
    return config.participants[userKey] === true;
  }
  return user.role === 'owner' || user.role === 'admin' || user.role === 'officer';
}
function mcheyneApplicable(config, date) {
  const raw = config && config.mcheynePeriod;
  if (raw && typeof raw === 'object' && (isYmd(raw.start) || isYmd(raw.end))) {
    const start = isYmd(raw.start) ? raw.start : new Date(ymdToUtc(raw.end) - 364 * 86400000).toISOString().slice(0, 10);
    const i = Math.round((ymdToUtc(date) - ymdToUtc(start)) / 86400000);
    return i >= 0 && i < 365;
  }
  return !date.endsWith('-02-29'); // 앱 맥체인 표는 365일이라 2/29 본문이 없다
}
export function missionDoneOn(kind, userKey, data, date) {
  const d = data || {};
  if (kind === 'piece' || kind === 'thanks') {
    const col = kind === 'piece' ? d.together_mission_piece : d.together_mission_thanks;
    return Object.values(col || {}).some((e) => e && e.userKey === userKey && e.date === date);
  }
  if (kind === 'mcheyne') {
    const day = (((d.together_mission_mcheyne || {})[userKey] || {})[date]) || {};
    return [0, 1, 2, 3].every((i) => slotDone(day[i]));
  }
  if (kind === 'prayer') {
    const day = (((d.together_mission_prayer || {})[userKey] || {})[date]) || {};
    return Object.values(day).some(Boolean);
  }
  return true;
}
export function incompleteDailyMissions(userKey, data, date) {
  const config = (data && data.together_mission_config) || {};
  if (isYmd(config.startDate) && date < config.startDate) return [];
  return MISSION_DEFS.filter((def) => {
    if (missionFreq(config, def.k) !== 'daily') return false;
    if (def.k === 'mcheyne' && !mcheyneApplicable(config, date)) return false;
    return !missionDoneOn(def.k, userKey, data, date);
  });
}
/* 오후 9시~자정 사이, 오늘 매일 미션이 남은 참여자 [{key,name,missing[],tokens[],sentKey}] */
export function pickMissionTargets(users, data, now = new Date(), sentKeys = new Set()) {
  const kst = kstParts(now);
  if (kst.minutes < MISSION_AT_MIN) return [];
  const config = (data && data.together_mission_config) || {};
  const out = [];
  for (const [key, u] of Object.entries(users || {})) {
    if (!isMissionParticipant(key, u, config)) continue;
    if (!normalizePrefs(u.notifPrefs).enabled) continue;
    const tokenEntries = tokenEntriesOf(u);
    if (!tokenEntries.length) continue;
    const sentKey = key + '_' + kst.date + '_mission';
    if (sentKeys.has(sentKey)) continue;
    const missing = incompleteDailyMissions(key, data, kst.date);
    if (!missing.length) continue;
    out.push({ key, name: u.name || '', date: kst.date, missing: missing.map((m) => m.name),
      sentKey, tokens: tokenEntries.map((t) => t.token), tokenEntries });
  }
  return out;
}

export function pickTestTargets(users) {
  const out = [];
  for (const [key, u] of Object.entries(users || {})) {
    if (!u || u.deletedAt) continue;
    if (!normalizePrefs(u.notifPrefs).enabled) continue;
    const tokenEntries = tokenEntriesOf(u);
    if (tokenEntries.length) out.push({ key, name: u.name || '', tokens: tokenEntries.map((t) => t.token), tokenEntries });
  }
  return out;
}

/* 테스트 대상에서 빠진 이유 집계 (로그용, 이름·토큰은 남기지 않는다) */
export function testExclusions(users) {
  const out = { deleted: 0, disabled: 0, noToken: 0 };
  for (const u of Object.values(users || {})) {
    if (!u || u.deletedAt) { out.deleted++; continue; }
    if (!normalizePrefs(u.notifPrefs).enabled) { out.disabled++; continue; }
    if (!tokenEntriesOf(u).length) out.noToken++;
  }
  return out;
}

/* 시크릿에 붙여넣을 때 private_key 안 줄바꿈이 실제 줄바꿈(제어문자)으로
   들어가 JSON 파싱이 깨질 수 있어, 문자열 안 제어문자를 이스케이프해 다시 파싱한다 */
export function parseServiceAccount(raw) {
  let sa;
  try { sa = JSON.parse(raw); } catch (e) {
    let out = '', inStr = false, esc = false;
    for (const ch of String(raw)) {
      if (inStr && !esc && ch < ' ') {
        out += ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch === '\t' ? '\\t'
          : '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0');
        continue;
      }
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\' && inStr) esc = true;
      else if (ch === '"') inStr = !inStr;
    }
    sa = JSON.parse(out);
  }
  if (sa && typeof sa.private_key === 'string') sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  return sa;
}

async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  });
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig }),
  });
  if (!res.ok) throw new Error('OAuth 실패 ' + res.status);
  return (await res.json()).access_token;
}
async function dbReq(path, tok, method, body) {
  const res = await fetch(DB + '/' + path + '.json', {
    method,
    headers: { Authorization: 'Bearer ' + tok, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error('DB ' + method + ' 실패 ' + path + ' ' + res.status);
  return res.json();
}
/* 지연 없이 닿게 모든 플랫폼 최고 우선순위로 보낸다 (교회학교와 같은 방식) */
export function buildMessage(token, title, body, opts = {}) {
  const tab = opts.tab || 'meeting';
  return { message: {
    token,
    data: { title, body, kind: opts.kind || 'attendance', tab, url: opts.url || ('./index.html?tab=' + tab) },
    android: { priority: 'high', ttl: '86400s' },
    apns: { headers: { 'apns-priority': '10', 'apns-push-type': 'alert' } },
    webpush: { headers: { Urgency: 'high', TTL: '86400' } },
  } };
}
/* 죽은 토큰 판정: FCM이 등록 해제로 알려준 경우만 지운다 */
export function isInvalidTokenError(status, text) {
  const t = String(text || '');
  return status === 404 || /UNREGISTERED|registration-token-not-registered|invalid-registration-token/i.test(t);
}
export function fcmErrorCode(text) {
  const m = /"status"\s*:\s*"([A-Z_]+)"/.exec(String(text || ''));
  return m ? m[1] : '';
}
async function sendOne(tok, token, title, body, opts) {
  const res = await fetch('https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify(buildMessage(token, title, body, opts)),
  });
  if (res.ok) return { ok: true, status: res.status };
  const text = await res.text().catch(() => '');
  return { ok: false, status: res.status, code: fcmErrorCode(text), invalid: isInvalidTokenError(res.status, text) };
}
/* 대상 한 명에게 동시 발송. 죽은 토큰은 DB에서 지워 다음 발송을 막지 않게 한다 */
async function sendToTarget(tok, t, title, body, opts) {
  const entries = t.tokenEntries && t.tokenEntries.length ? t.tokenEntries : (t.tokens || []).map((token) => ({ key: '', token }));
  const results = await Promise.all(entries.map(async (e) => {
    try { return { entry: e, ...(await sendOne(tok, e.token, title, body, opts)) }; }
    catch (err) { return { entry: e, ok: false, status: 0, code: 'NETWORK' }; }
  }));
  let sent = 0, failed = 0;
  for (const r of results) {
    if (r.ok) { sent++; continue; }
    failed++;
    console.log('발송 실패', t.name || t.key, '상태', r.status, r.code || '');
    if (r.invalid && r.entry.key) {
      try {
        await dbReq('together_users/' + encodeURIComponent(t.key) + '/fcmTokens/' + encodeURIComponent(r.entry.key), tok, 'DELETE');
        console.log('죽은 토큰 삭제', t.name || t.key);
      } catch (e) { console.log('죽은 토큰 삭제 실패', t.name || t.key, e.message); }
    }
  }
  return { sent, failed };
}

async function main() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) { console.log('FIREBASE_SERVICE_ACCOUNT 시크릿이 없어 발송을 건너뜁니다.'); return; }
  const tok = await accessToken(parseServiceAccount(raw));
  const users = await dbReq('together_users', tok, 'GET');
  if (process.argv.includes('--test')) {
    const targets = pickTestTargets(users);
    const ex = testExclusions(users);
    console.log('테스트 제외: 알림 끔', ex.disabled, '명 · 토큰 없음', ex.noToken, '명 · 삭제 계정', ex.deleted, '명');
    let sent = 0, failed = 0;
    for (const t of targets) {
      const r = await sendToTarget(tok, t, '🔔 동행부 알림 테스트', '폰 알림이 켜져 있어요. 설정하신 요일·시간에 출석체크 알림이 와요.');
      sent += r.sent; failed += r.failed;
      console.log('테스트 대상', t.name || t.key, '토큰', t.tokens.length, '개 성공', r.sent, '실패', r.failed);
    }
    console.log('테스트 발송 대상', targets.length, '명 성공', sent, '실패', failed);
    /* 대상이 없거나 전부 실패했는데 워크플로가 성공으로 끝나면 안 온 이유를 알 수 없다 */
    if (!targets.length) throw new Error('테스트 대상 0명: 알림 켜고 토큰 등록한 회원이 없습니다.');
    if (!sent) throw new Error('테스트 발송 전부 실패: 위 발송 실패 로그를 확인하세요.');
    return;
  }
  const sent = await dbReq('together_push_sent', tok, 'GET');
  const sentKeys = new Set(Object.keys(sent || {}));
  const now = new Date();
  const targets = pickTargets(users, now, sentKeys);
  if (!targets.length) console.log('지금 보낼 출석체크 알림 없음');
  for (const t of targets) {
    const r = await sendToTarget(tok, t, '✅ 출석체크 알림', '오늘 ' + t.label + ' 출석체크 시간이에요. 앱에서 확인해 주세요.');
    const ok = r.sent, failed = r.failed;
    console.log(t.date, t.label, t.time, t.name, '성공', ok, '실패', failed);
    /* 전부 실패하면 기록을 남기지 않아 다음 실행(5분 뒤, 창 안이면) 재시도한다 */
    if (ok > 0) await dbReq('together_push_sent/' + t.sentKey, tok, 'PUT', { at: Date.now(), label: t.label });
  }
  /* 오후 9시 미션 알림: 그때까지 완료 못 한 매일 미션이 남은 참여자에게만 */
  if (kstParts(now).minutes >= MISSION_AT_MIN) {
    const paths = ['together_mission_config', 'together_mission_piece', 'together_mission_thanks',
      'together_mission_mcheyne', 'together_mission_prayer'];
    const vals = await Promise.all(paths.map((path) => dbReq(path, tok, 'GET')));
    const data = {};
    paths.forEach((path, i) => { data[path] = vals[i] || {}; });
    const missionTargets = pickMissionTargets(users, data, now, sentKeys);
    if (!missionTargets.length) console.log('지금 보낼 미션 알림 없음');
    for (const t of missionTargets) {
      const body = '오늘 미션이 아직 남아 있어요: ' + t.missing.join(', ') + '. 자정 전에 완료해 주세요.';
      const r = await sendToTarget(tok, t, '🎯 오늘의 미션 알림', body,
        { kind: 'mission', tab: 'mission', url: './index.html?tab=mission' });
      console.log(t.date, '미션', t.name, '남은 미션', t.missing.join(','), '성공', r.sent, '실패', r.failed);
      /* 전부 실패하면 기록을 남기지 않아 자정 전 다음 실행에서 재시도한다 */
      if (r.sent > 0) await dbReq('together_push_sent/' + t.sentKey, tok, 'PUT', { at: Date.now(), label: 'mission', missing: t.missing });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
