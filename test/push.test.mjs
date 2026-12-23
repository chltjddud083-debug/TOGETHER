import assert from 'node:assert';
import { kstParts, pickTargets, pickTestTargets, normalizePrefs } from '../tools/send-push.mjs';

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
console.log('push tests ok');
