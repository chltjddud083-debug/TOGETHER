import assert from 'node:assert';
import { kstParts, pickTargets, pickTestTargets, normalizePrefs, buildMessage, isInvalidTokenError, fcmErrorCode, tokenEntriesOf, testExclusions } from '../tools/send-push.mjs';

const users = {
  a: { name: '가', fcmTokens: { t1: { token: 'tok-a' } } }, // 기본값 수 19:00
  b: { name: '나', notifPrefs: { enabled: false }, fcmTokens: { t1: { token: 'tok-b' } } },
  c: { name: '다', notifPrefs: { wed: { on: false, time: '19:00' } }, fcmTokens: { t1: { token: 'tok-c' } } },
  d: { name: '라' }, // 토큰 없음
  e: { name: '마', deletedAt: 1, fcmTokens: { t1: { token: 'tok-e' } } },
  f: { name: '바', notifPrefs: { wed: { on: true, time: '18:50' } }, fcmTokens: { t1: { token: 'tok-f' } } },
};
// 2026-12-23(수) 19:05 KST = 10:05 UTC
const wed1905 = new Date('2026-12-23T10:05:00Z');
assert.deepEqual(kstParts(wed1905), { date: '2026-12-23', dow: 3, minutes: 19 * 60 + 5 });
let t = pickTargets(users, wed1905, new Set());
assert.deepEqual(t.map((x) => x.key).sort(), ['a']); // f는 18:50+14분 창 지남
assert.equal(t[0].label, '수요말씀');
assert.equal(t[0].sentKey, 'a_2026-12-23_wed');
// 이미 보낸 기록 있으면 제외
t = pickTargets(users, wed1905, new Set(['a_2026-12-23_wed']));
assert.equal(t.length, 0);
// 시각 전이면 없음, 토요일 기본 18:30
assert.equal(pickTargets(users, new Date('2026-12-23T09:45:00Z'), new Set()).length, 0);
t = pickTargets(users, new Date('2026-12-26T09:32:00Z'), new Set()); // 토 18:32 KST
assert.deepEqual(t.map((x) => x.key).sort(), ['a', 'c', 'f']);
assert.equal(t[0].label, '청년회교제');
// 테스트 대상: 켜짐+토큰만
assert.deepEqual(pickTestTargets(users).map((x) => x.key).sort(), ['a', 'c', 'f']);
// 잘못된 시간은 기본값으로
assert.equal(normalizePrefs({ wed: { time: '99:99' } }).wed.time, '19:00');
// 최고 우선순위 메시지 (지연 방지)
const msg = buildMessage('tok', '제목', '본문').message;
assert.equal(msg.android.priority, 'high');
assert.equal(msg.apns.headers['apns-priority'], '10');
assert.equal(msg.webpush.headers.Urgency, 'high');
assert.equal(msg.data.title, '제목');
// 죽은 토큰 판정·오류 코드
assert.equal(isInvalidTokenError(404, '{"error":{"status":"UNREGISTERED"}}'), true);
assert.equal(isInvalidTokenError(400, '{"error":{"status":"INVALID_ARGUMENT"}}'), false);
assert.equal(fcmErrorCode('{"error":{"status":"UNREGISTERED"}}'), 'UNREGISTERED');
// 토큰 중복 제거 + 옛 문자열 기록
assert.deepEqual(tokenEntriesOf({ fcmTokens: { a: { token: 'x' }, b: { token: 'x' }, c: 'y' } }).map((t) => t.token), ['x', 'y']);
// 테스트 제외 이유 집계: b 알림 끔, d 토큰 없음, e 삭제
assert.deepEqual(testExclusions(users), { deleted: 1, disabled: 1, noToken: 1 });
console.log('push tests ok');
