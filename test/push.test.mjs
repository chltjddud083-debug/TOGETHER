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

// 오후 9시 미션 알림: 매일 미션 미완료 참여자에게만, 완료/주간/비참여자 제외
import { pickMissionTargets, incompleteDailyMissions } from '../tools/send-push.mjs';
const missionUsers = {
  a: { name: '가', role: 'officer', fcmTokens: { t1: { token: 'tok-a' } } },
  b: { name: '나', role: 'officer', fcmTokens: { t1: { token: 'tok-b' } } },
  c: { name: '다', role: 'member', fcmTokens: { t1: { token: 'tok-c' } } },
  d: { name: '라', role: 'officer', notifPrefs: { enabled: false }, fcmTokens: { t1: { token: 'tok-d' } } },
};
const missionData = {
  together_mission_config: { startDate: '2026-12-01' },
  together_mission_piece: { p1: { userKey: 'a', date: '2026-12-24' }, p2: { userKey: 'b', date: '2026-12-24' } },
  together_mission_thanks: {},
  together_mission_mcheyne: { b: { '2026-12-24': { 0: true, 1: true, 2: true, 3: true } } },
  together_mission_prayer: { b: { '2026-12-24': { x: { sec: 600 } } } },
};
// a는 조각말씀만 완료 -> 성경읽기·기도 남음 (감사일기는 주 1회라 제외), b 전부 완료
assert.deepEqual(incompleteDailyMissions('a', missionData, '2026-12-24').map((m) => m.name), ['성경읽기', '기도 10분']);
assert.deepEqual(incompleteDailyMissions('b', missionData, '2026-12-24'), []);
// 2026-12-24 21:00 KST = 12:00 UTC
let mt = pickMissionTargets(missionUsers, missionData, new Date('2026-12-24T12:00:00Z'), new Set());
assert.deepEqual(mt.map((x) => x.key), ['a']);
assert.equal(mt[0].sentKey, 'a_2026-12-24_mission');
// 20:59에는 안 보내고, 이미 보냈으면 제외, 예약이 밀려 23:30이어도 보낸다
assert.equal(pickMissionTargets(missionUsers, missionData, new Date('2026-12-24T11:59:00Z'), new Set()).length, 0);
assert.equal(pickMissionTargets(missionUsers, missionData, new Date('2026-12-24T12:00:00Z'), new Set(['a_2026-12-24_mission'])).length, 0);
assert.equal(pickMissionTargets(missionUsers, missionData, new Date('2026-12-24T14:30:00Z'), new Set()).length, 1);
// 참여자 명단이 지정되면 그 명단만, 감사일기를 매일로 바꾸면 미완료에 포함
const cfg2 = { together_mission_config: { startDate: '2026-12-01', participants: { c: true }, thanks: { freq: 'daily' } },
  together_mission_piece: {}, together_mission_thanks: {}, together_mission_mcheyne: {}, together_mission_prayer: {} };
mt = pickMissionTargets(missionUsers, cfg2, new Date('2026-12-24T12:00:00Z'), new Set());
assert.deepEqual(mt.map((x) => x.key), ['c']);
assert.deepEqual(mt[0].missing, ['성경읽기', '기도 10분', '조각말씀', '감사일기']);
// 미션 메시지 딥링크
const mmsg = buildMessage('tok', '제목', '본문', { kind: 'mission', tab: 'mission', url: './index.html?tab=mission' }).message;
assert.equal(mmsg.data.kind, 'mission');
assert.equal(mmsg.data.tab, 'mission');
// 1225-101: 1독 기간 설정 폐지 — 맥체인은 mcheynePeriod 와 무관하게 매년 1월 1일~12월 31일 반복(2/29만 제외)
const cfgPer = { together_mission_config: { startDate: '2026-12-01', mcheynePeriod: { start: '2026-01-01', end: '2026-12-31' } },
  together_mission_piece: {}, together_mission_thanks: {}, together_mission_mcheyne: {}, together_mission_prayer: {} };
assert.deepEqual(incompleteDailyMissions('a', cfgPer, '2027-01-01').map((m) => m.name), ['성경읽기', '기도 10분', '조각말씀']);
assert.deepEqual(incompleteDailyMissions('a', cfgPer, '2028-01-01').map((m) => m.name), ['성경읽기', '기도 10분', '조각말씀']);
assert.deepEqual(incompleteDailyMissions('a', cfgPer, '2028-02-29').map((m) => m.name), ['기도 10분', '조각말씀']);
console.log('mission push tests ok');
