# 동행부 — 광양교회 청년회

> 주와 함께 가는 길, 함께 지어져 가는 동행부 · 엡 2:22

모바일 우선 PWA 웹앱. **https://chltjddud083-debug.github.io/TOGETHER/** (GitHub Pages, `main` `/`)

## 기능

- **계정**: 아이디+비밀번호(솔트+SHA-256) 로그인·회원가입. 첫 가입자 자동 **오너**, 이후 가입자는 승인 후 이용, 오너/관리자가 역할(`owner`/`admin`/`officer`/`member`)·비밀번호 초기화·삭제.
- **홈**: 오늘 날짜·표어, 오늘의 맥체인 4본문 빠른 체크, 내 미션 진행률(오늘 미션 / 이번 주 미션 분리), 기도 타이머 바로가기, 지난주 정산·이번 주(진행 중) 벌금 요약, 최근 교제록 3건.
- **교제록**: 부서 교제록 / 임원 교제록 / 심방 교제록 3개 서브탭 — 작성·수정·삭제·검색·날짜 필터.
- **미션**: 4가지 임원 미션(① 성경읽기 맥체인 1독 ② 기도 10분 타이머 ③ 조각말씀 나누기 ④ 감사일기) + 주기(매일/주 1회=월~일)·벌금(기본 1,000원)·시작 기준일 설정. **`미션 설정` 탭은 오너·관리자만** 열 수 있고(임원·부서원에게는 숨김, 직접 호출 시 내 미션으로 되돌림). 내부 편집 권한: 미션 규칙은 **오너 전용**(관리자는 읽기 전용), **미션 참여자 지정**은 오너·관리자(`together_mission_config/participants`; 미설정 시 승인된 오너·관리자·임원이 기본 참여자, 부서원도 지정 가능). 내 미션은 진행률(오늘 미션 / 이번 주 미션 분리) → 전체 참가자 현황 → ①~④ 순서. **전체 현황·벌금은 일별+주별 미션 합산 주 단위(월~일) 정산**: 이번 주(진행 중) / 지난주 / 주차 선택(◀▶·드롭다운) / 전체 누적, 주간 정산표(일별 실패·주별 실패·주간 합계·전체 합계)와 누적 주차별 정산 내역.
- **기도 10분 완료 알람**: 완료 시 강한 진동 패턴 반복(2.5초 간격, 최대 ~18초)·5음 알람 멜로디 반복(최대 5회)·`🙏 기도 10분 완료!` 모달(`알림 끄기`)·브라우저 알림(Notification, 허용 시)이 울립니다. 타이머 시작 시 AudioContext를 unlock하고 알림 권한(미결정)을 요청합니다.
- **출석부**: 부서원 관리, 토요일(부서모임)/주일/수요일 출석체크, 월·분기·반기·연별 종합·개인별 통계와 분기별 개근상 — 서브탭은 `출석체크` / `출석 통계 · 개근상` 2개.
- **회계**: 달별(`YYYY-MM`) 수입·지출 2단 장부(왼쪽 수입 / 오른쪽 지출), 하단 정산 요약(당월 수입·지출·수지, 전월 이월 잔액, 누적 수입·지출, 현재 잔액), `◀ 이전 달 / YYYY년 M월 / 다음 달 ▶`, `📄 PDF 뽑기`(인쇄 → PDF 저장, A4 세로 2단 장부+요약표 전용 인쇄 스타일). **열람은 전원, 작성·수정·삭제는 오너·관리자·임원(`isOfficer`)만** — 부서원은 열람 전용.
- **관리**: 내 정보(이름·비밀번호 변경), 회원 승인·역할·비밀번호 초기화·삭제, JSON 백업·복원, `together_*` 보안 규칙 안내 — **`보안 규칙` 서브탭은 오너·관리자만**(로그인 화면의 보안 규칙 안내는 첫 오너가 생기기 전에만 표시).
- **새로고침·동기화**: `localStorage` 캐시로 즉시 화면을 표시하고 서버 데이터는 조용히 갱신합니다(로딩 오버레이·"불러오는 중" 문구 없음).

## 데이터 (Firebase Realtime Database, 경로 분리)

`https://churchschool-7aad6-default-rtdb.firebaseio.com` 의 **`together_*` 경로만** 사용합니다(`church_*`는 읽지도 쓰지도 않음).

| 경로 | 내용 |
|---|---|
| `together_users` | 회원 계정 (아이디, 이름, salt, hash, 역할, 승인 상태) |
| `together_members` | 부서원 명단 |
| `together_fellowship` | 교제록 통합 (`type`: `officer` / `visit` / `dept`) |
| `together_mission_config` | 미션 주기·벌금·기본 링크·시작 기준일 + `participants`(미션 참여자 맵 `{ <userKey>: true\|false }`) |
| `together_mission_piece` | 조각말씀 묵상글 |
| `together_mission_mcheyne` | `<userKey>/<YYYY-MM-DD>/<0..3>: true` |
| `together_mission_thanks` | 감사일기 |
| `together_mission_prayer` | `<userKey>/<YYYY-MM-DD>/<pushKey>: {sec, completedAt}` |
| `together_attendance` | `<YYYY-MM-DD>/<sat\|sun\|wed>/<memberId>: true\|'late'\|'absent'` |
| `together_accounting` | 회계 장부 `{ id, type: 'income'\|'expense', date: 'YYYY-MM-DD', title, amount, memo, authorKey, authorName, createdAt, updatedAt }` |
| `together_meta` | 앱 설정·연결 테스트 |

### Firebase 보안 규칙 (`together_*` 추가)

Firebase 콘솔 → Realtime Database → **규칙**에서 기존 `rules { ... }` 안에 그대로 추가합니다. 기존 `church_*` 규칙은 건드리지 않습니다.

```json
  "together_users": { ".read": true, ".write": true },
  "together_members": { ".read": true, ".write": true },
  "together_fellowship": { ".read": true, ".write": true },
  "together_mission_config": { ".read": true, ".write": true },
  "together_mission_piece": { ".read": true, ".write": true },
  "together_mission_mcheyne": { ".read": true, ".write": true },
  "together_mission_thanks": { ".read": true, ".write": true },
  "together_mission_prayer": { ".read": true, ".write": true },
  "together_attendance": { ".read": true, ".write": true },
  "together_accounting": { ".read": true, ".write": true },
  "together_meta": { ".read": true, ".write": true }
```

## 앱 설치 (PWA)

`beforeinstallprompt`를 `TG.install`에서 캡처해 상단 헤더 오른쪽의 **작은 📲 아이콘(`#installBtnTop`)**으로 한 번에 설치합니다(로그인 화면에는 작은 텍스트 링크). 프롬프트가 없는 환경(iOS Safari·삼성 인터넷·카카오톡 인앱)에서는 브라우저별 설치 안내 모달을 띄웁니다. **설치된 앱(standalone·`navigator.standalone`·`appinstalled` 후)에서는 헤더·로그인·모든 설치 버튼을 완전히 숨깁니다(`display:none`).** 일반 브라우저에서만 보입니다.

## 맥체인 성경읽기표

`mcheyne-data.js` — Robert Murray M'Cheyne *Daily Bread Calendar* (1842), 365일 × 4본문(가정 OT+NT, 개인 OT+NT).
공식 PDF(https://www.mcheyne.info/calendar.pdf)에서 추출하고 dailybiblejournal.com·mcheyneplan.com과 대조 검증했습니다(66권 모든 장 커버리지 확인).

## 개발·검증

```
node test/unit.js          # jsdom 단위 테스트
node test/browser.js       # headless Chrome 390×844 실화면 플로우 + 스크린샷(test/shots/)
```

빌드 도구 없는 순수 HTML+CSS+Vanilla JS. 캐시는 `index.html`의 `?v=MMDD-NN`과 `sw.js`의 `CACHE` 이름으로 끊습니다.
