# 동행부 — 광양교회 청년회

> 주와 함께 가는 길, 함께 지어져 가는 동행부 · 엡 2:22

모바일 우선 PWA 웹앱. **https://chltjddud083-debug.github.io/TOGETHER/** (GitHub Pages, `main` `/`)

## 기능

- **계정**: 아이디+비밀번호(솔트+SHA-256) 로그인·회원가입. 첫 가입자 자동 **오너**, 이후 가입자는 승인 후 이용, 오너/관리자가 역할(`owner`/`admin`/`officer`/`member`)·비밀번호 초기화·삭제.
- **홈**: 오늘 날짜·표어 + 심플 5카드 — ① 부서원 연간 출석통계(전체 / 수(수요말씀) / 토(청년회교제) / 일(주일말씀) 미니 필터) ② 내 미션 진행률(오늘 미션 / 이번 주 미션 분리, 4개 미션 항목 → 홈 화면 위에 해당 미션 팝업 시트만 열림 · 뒤로가기/닫기 시 홈 유지) ③ 연간 누적 벌금(내 벌금 · 전체 벌금) ④ 교제록 바로가기(부서·임원·심방) ⑤ 회계 현재 잔액. 각 카드 클릭 시 해당 탭으로 이동하며 맥체인 카드는 홈에서 제거.
- **교제록**: 부서 교제록 / 임원 교제록 / 심방 교제록 3개 서브탭 — 작성·수정·삭제·검색·날짜 필터. 임원 교제록은 승인된 임원 계정, 부서·심방 교제록은 출석부 부서원 현황이 터치 칩으로 연동되어 탭 한 번으로 다중 선택(전체 선택/해제 + 직접 입력 보조).
- **미션**: 4가지 임원 미션(① 성경읽기 맥체인 1독 ② 기도 10분 타이머 ③ 조각말씀 나누기 ④ 감사일기) + 주기(매일/주 1회=월~일)·벌금(기본 1,000원)·시작 기준일 설정. **`미션 설정` 탭은 오너·관리자만** 열 수 있고(임원·부서원에게는 숨김, 직접 호출 시 내 미션으로 되돌림). 내부 편집 권한: 미션 규칙은 **오너 전용**(관리자는 읽기 전용), **미션 참여자 지정**은 오너·관리자(`together_mission_config/participants`; 미설정 시 승인된 오너·관리자·임원이 기본 참여자, 부서원도 지정 가능). 내 미션은 진행률(오늘 미션 / 이번 주 미션 분리) → ①~④ 요약 카드 순서(맥체인·기도·조각말씀·감사일기). **전체 현황·벌금은 일별+주별 미션 합산 주 단위(월~일) 정산**: 기간 선택은 `주차 정산`(기본, ◀ 이전 주 · 드롭다운 · 다음 주 ▶) / `연별`(`◀ 2026년 ▶`, 선택 연도 1/1~12/31 주차·기록만 합산) 2가지이며 주차 선택 바로 아래 맨 위에 총 정산금(주간 총 정산금 / 연간 총 정산금) 카드를 크게 표시. **내 미션 맨 위에는 연간 벌금 요약 카드**(전체 누적 벌금 · 내 벌금 · 정산 완료 · 미정산분 + `＋ 정산 입력` 팝업: 금액·날짜 → 0ms 낙관적 저장)가 있고, 본인 정산 기록은 `together_mission_config/fineSettlements/<year>/<userKey>/<entryId> = { amount, date, createdAt }`에 계정별로 저장(전체 현황·벌금의 참여자 카드·정산표에도 본인 정산 완료 합계/미정산분 표시, 회계와는 별개). 중복 전체 참가자 현황표는 삭제. 전체 현황·벌금 화면의 주차별 `입금 완료/미납` 토글 버튼은 없애고 본인 정산 입력으로 일원화했으며, 총 정산금 카드와 참여자 행·카드에는 **본인 정산 완료 / 미정산분** 요약만 표시합니다(`finePaid` 기존 데이터·함수는 보존). 성경읽기 팝업은 풀 구절 한 줄 표기 + `✓ 전체 체크`/`↺ 전체 해제`, 기도 완료 기록은 각 항목 `취소`로 되돌릴 수 있음(본인 또는 오너). 조각말씀 링크를 넣으면 YouTube oEmbed → noembed → HTML 메타 폴백 순으로 제목(`linkTitle`)을 자동 조회·저장하고 모아보기·최근 수행 요약에 `🔗 제목`으로 표시하며, 모아보기는 작성자(이름) 필터 + 단어 검색(본문·링크 제목·URL)을 리스트 영역만 부분 갱신으로 처리.
- **기도 10분 완료 알람**: 완료 시 강한 진동 패턴 반복(2.5초 간격, 최대 ~18초)·5음 알람 멜로디 반복(최대 5회)·`🙏 기도 10분 완료!` 모달(`알림 끄기`)·브라우저 알림(Notification, 허용 시)이 울립니다. 타이머 시작 시 AudioContext를 unlock하고 알림 권한(미결정)을 요청합니다.
- **출석부**: 부서원 관리(전화·문자 바로 연결, 직장인/비직장인 신분 배지·전환일 이력 `duesTypeHistory`), 출석체크에서 **이름을 탭하면 참고사항(메모) 팝업**(`together_members/<memberId>/note`; 오너·관리자·임원은 작성·저장·지우기 0ms 낙관적, 부서원 열람 전용, 메모 있는 부서원은 이름 옆 📝). 출석체크 순서·명칭은 **수(수요말씀) → 토(청년회교제) → 일(주일말씀)**, 월·분기·반기·연별 종합·개인별 통계와 분기별 개근상 — 서브탭은 `출석체크` / `출석 통계 · 개근상` 2개. 지각·결석으로 체크하면 사유 입력칸이 나타나 blur/Enter/저장으로 자동 저장되고(`_reasons`), 통계의 부서원 상세 이력에 날짜·모임·상태·사유가 표시됩니다. **출석일 제외**: 오너·관리자·임원이 출석체크에서 `🚫 출석일 제외` → 사유(빠른 칩: 동계 수련회·추석 연휴·교회 행사 + 직접 입력)를 저장하면 `together_attendance/_excluded/<date>_<session>`에 기록되고, 그 날짜·모임은 출석률·개근상·통계 분모에서 제외됩니다(출석체크 상단 배너에 사유 표시, 개인 연간·월별 달력에 회색 `제외` 표시·탭 시 사유 확인 및 제외 해제). **출석 통계 엑셀(.xls) 추출·미리보기**: 출석 통계 상단에서 시작일~종료일(기본 올해 1/1 ~ 현재 체크된 마지막 날짜)·모임(전체/수/토/일)을 정해 `📊 미리보기` → 앱 안 모달(`#attExportPreview`)에서 엑셀과 동일한 표 확인 + `📥 엑셀(.xls) 다운로드`(파일명 `동행부_출석통계_<start>_<end>.xls`, UTF-8 BOM·A4 가로·FitWidth 1). 표는 `이름 | 출석/전체 | 출석률 | MM/DD(요) 날짜…` 구조로 출석·지각 = `O`, 결석 = `X`, 미체크 = `-`, 제외일 = `제외`(+하단 제외일·사유 목록), 장기결석자는 별도 배지 행으로 표시하며, 개인별 출석 상세 팝업에도 같은 형식의 표(현재 필터·연도 연동)가 들어갑니다.
- **회계**: 상단 서브탭 **`수입·지출 장부` | `회비 납입 현황`**. `회비 납입 현황`은 부서원별 1~12월 납입 체크 표(보기 전용, 오너·관리자·임원이 `✏️ 수정` → `입금 반영 월` 선택 후 `저장`)로, 체크한 달이 `<이름> <범위> 회비 납입`(예: `최성영b 1-4월 회비 납입`) 수입으로 자동 생성·갱신(`source: 'dues'`, `[자동·회비]` 배지, 앱 장부 목록에서만 표시)되고 모두 해제하면 자동 삭제됩니다. PDF·엑셀(XLS) 출력에서는 `[자동·회비]` 배지·자동연동 문구를 넣지 않고 실제 적힌 내역명·메모만 출력하며, 회비 납입 현황 표의 신분 배지는 `직`(파랑)/`비`(보라)로 축약 표시하고(title·aria-label에 직장인/비직장인 유지) 장기결석자는 이 표에서 숨깁니다(해제하면 다시 자동 표시, 과거 납입·자동 수입 데이터는 보존). 단가(`duesConfig`, 기본 직장인 10,000원·비직장인 5,000원)와 부서원별 직장인/비직장인 전환일 이력(`duesTypeHistory`)에 따라 달별 단가가 적용됩니다. 회비 납입 현황은 `together_accounting/duesPaid/<year>/<memberId>/<month>`에 저장합니다. 달별(`YYYY-MM`) 수입·지출 2단 장부(왼쪽 수입 / 오른쪽 지출)는 **기본 보기 전용**이며 오너·관리자·임원이 `✏️ 수정`을 눌러 편집 모드(`✅ 완료(보기 모드)`, `+ 수입 추가`/`+ 지출 추가`, 각 줄 ✏️·🗑)로 전환해야 추가·수정·삭제할 수 있습니다(부서원은 열람 전용). 하단 정산 요약(당월 수입·지출·수지, 전월 이월 잔액, 누적 수입·지출, 현재 잔액), `◀ 이전 달 / YYYY년 M월 / 다음 달 ▶`, `📄 PDF 뽑기`(인쇄 → PDF 저장, **A4 가로(`landscape`)** 2단 장부+요약표 전용 인쇄 스타일, 날짜 열은 좁게 MM/DD·내역 열 넓게).
- **관리**: 내 정보(이름·비밀번호 변경), 회원 승인·역할·비밀번호 초기화·삭제, JSON 백업·복원, `together_*` 보안 규칙 안내 — **`보안 규칙` 서브탭은 오너·관리자만**(로그인 화면의 Firebase 안내 영역은 삭제).
- **새로고침·동기화**: `localStorage` 캐시로 즉시 화면을 표시하고 서버 데이터는 조용히 갱신합니다(로딩 오버레이·"불러오는 중" 문구 없음). 마지막으로 보던 메인 탭·서브탭을 `tg_last_route`에 저장해 새로고침 후에도 그대로 복원(권한 없는 화면은 기본 화면으로 폴백).
- **터치 UX**: 버튼 터치 시 가벼운 햅틱(`TG.haptic`: tap 10ms, toggle/check 14ms, success · warn 패턴), 큰 탭 안 좌우 스와이프로 세부 탭 이전/다음 이동(팝업·입력칸·가로 스크롤 표·`.seg` 영역에서는 무시).
- **빠른 이동**: 우하단 플로팅 버튼 세로 스택 — 🏠 홈 위에 작은 원형 `↑`(맨 위)·`↓`(맨 아래) 부드러운 스크롤 버튼(로그인 화면·모달·시트·인쇄에서는 숨김).
- **아이콘**: 파란 악수 아이콘(`icon-192.png`·`icon-512.png`)을 파비콘·apple-touch-icon·상단 로고·로그인 로고·manifest에 적용.

## 데이터 (Firebase Realtime Database, 경로 분리)

`https://churchschool-7aad6-default-rtdb.firebaseio.com` 의 **`together_*` 경로만** 사용합니다(`church_*`는 읽지도 쓰지도 않음).

| 경로 | 내용 |
|---|---|
| `together_users` | 회원 계정 (아이디, 이름, salt, hash, 역할, 승인 상태) |
| `together_members` | 부서원 명단 (+ `note`: 출석체크 이름 탭 참고사항) |
| `together_fellowship` | 교제록 통합 (`type`: `officer` / `visit` / `dept`) |
| `together_mission_config` | 미션 주기·벌금·기본 링크·시작 기준일 + `participants`(미션 참여자 맵 `{ <userKey>: true\|false }`) + `finePaid/<weekKey>/<userKey>`(벌금 입금 완료) + `fineSettlements/<year>/<userKey>/<entryId>: { amount, date, createdAt }`(본인 정산 기록) |
| `together_mission_piece` | 조각말씀 묵상글 (`link`, `linkTitle` 자동 제목 포함) |
| `together_mission_mcheyne` | `<userKey>/<YYYY-MM-DD>/<0..3>: true` |
| `together_mission_thanks` | 감사일기 |
| `together_mission_prayer` | `<userKey>/<YYYY-MM-DD>/<pushKey>: {sec, completedAt}` |
| `together_attendance` | `<YYYY-MM-DD>/<sat\|sun\|wed>/<memberId>: true\|'late'\|'absent'`, 지각·결석 사유는 같은 세션의 `_reasons/<memberId>: '사유'` · 출석일 제외는 `_excluded/<YYYY-MM-DD>_<session>: { excluded:true, reason, date, session, at, by }` |
| `together_accounting` | 회계 장부 `{ id, type: 'income'\|'expense', date: 'YYYY-MM-DD', title, amount, memo, authorKey, authorName, createdAt, updatedAt }` + `duesConfig`(회비 단가) + `duesPaid/<year>/<memberId>/<month>`(회비 납입) · 자동 회비 수입은 `source: 'dues'`, `duesRef: { year, memberId, paidYm }` |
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
