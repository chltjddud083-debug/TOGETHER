/* 동행부 출석체크 폰 푸시 발송 (GitHub Actions에서 5분마다 실행)
   - 서비스 계정 키는 환경변수 FIREBASE_SERVICE_ACCOUNT(JSON 문자열)로만 받는다.
   - together_users의 notifPrefs(수/토/일 요일·시간, KST)와 fcmTokens를 보고
     설정 시각이 지난 뒤 WINDOW_MIN 분 안에 한 번만 보낸다.
   - 중복 발송 방지 기록: together_push_sent/<userKey>_<날짜>_<요일키>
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
/* 지금(KST) 보낼 대상 [{key,name,dayKey,label,tokens[]}] — sentKeys에 이미 있으면 제외 */
export function pickTargets(users, now = new Date(), sentKeys = new Set()) {
  const kst = kstParts(now);
  const out = [];
  for (const [key, u] of Object.entries(users || {})) {
    if (!u || u.deletedAt) continue;
    const prefs = normalizePrefs(u.notifPrefs);
    if (!prefs.enabled) continue;
    const tokens = Object.values(u.fcmTokens || {}).map((t) => t && t.token).filter(Boolean);
    if (!tokens.length) continue;
    for (const dayKey of ['wed', 'sat', 'sun']) {
      const d = prefs[dayKey];
      if (!d.on || d.dow !== kst.dow) continue;
      const at = hmToMin(d.time);
      if (kst.minutes < at || kst.minutes > at + WINDOW_MIN) continue;
      const sentKey = key + '_' + kst.date + '_' + dayKey;
      if (sentKeys.has(sentKey)) continue;
      out.push({ key, name: u.name || '', dayKey, label: d.label, time: d.time, date: kst.date, sentKey, tokens });
    }
  }
  return out;
}
export function pickTestTargets(users) {
  const out = [];
  for (const [key, u] of Object.entries(users || {})) {
    if (!u || u.deletedAt) continue;
    if (!normalizePrefs(u.notifPrefs).enabled) continue;
    const tokens = Object.values(u.fcmTokens || {}).map((t) => t && t.token).filter(Boolean);
    if (tokens.length) out.push({ key, name: u.name || '', tokens });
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
async function sendOne(tok, token, title, body) {
  const res = await fetch('https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        data: { title, body, kind: 'attendance', tab: 'meeting', url: './index.html?tab=meeting' },
        webpush: { headers: { Urgency: 'high' } },
      },
    }),
  });
  return res.ok;
}

async function main() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) { console.log('FIREBASE_SERVICE_ACCOUNT 시크릿이 없어 발송을 건너뜁니다.'); return; }
  const tok = await accessToken(parseServiceAccount(raw));
  const users = await dbReq('together_users', tok, 'GET');
  if (process.argv.includes('--test')) {
    const targets = pickTestTargets(users);
    let sent = 0, failed = 0;
    for (const t of targets) {
      for (const token of t.tokens) {
        try {
          if (await sendOne(tok, token, '🔔 동행부 알림 테스트', '폰 알림이 켜져 있어요. 설정하신 요일·시간에 출석체크 알림이 와요.')) sent++;
          else failed++;
        } catch (e) { failed++; }
      }
    }
    console.log('테스트 발송 대상', targets.length, '명 성공', sent, '실패', failed);
    return;
  }
  const sent = await dbReq('together_push_sent', tok, 'GET');
  const sentKeys = new Set(Object.keys(sent || {}));
  const targets = pickTargets(users, new Date(), sentKeys);
  if (!targets.length) { console.log('지금 보낼 출석체크 알림 없음'); return; }
  for (const t of targets) {
    let ok = 0, failed = 0;
    for (const token of t.tokens) {
      try {
        if (await sendOne(tok, token, '✅ 출석체크 알림', '오늘 ' + t.label + ' 출석체크 시간이에요. 앱에서 확인해 주세요.')) ok++;
        else failed++;
      } catch (e) { failed++; }
    }
    console.log(t.date, t.label, t.time, t.name, '성공', ok, '실패', failed);
    /* 전부 실패하면 기록을 남기지 않아 다음 실행(5분 뒤, 창 안이면) 재시도한다 */
    if (ok > 0) await dbReq('together_push_sent/' + t.sentKey, tok, 'PUT', { at: Date.now(), label: t.label });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
