# 동행부 — 광양교회 청년회

> 주와 함께 가는 길, 함께 지어져 가는 동행부 · 엡 2:22

모바일 우선 PWA 웹앱. **https://chltjddud083-debug.github.io/TOGETHER/** (GitHub Pages, `main` `/`)

## 기능

- **계정**: 아이디+비밀번호(솔트+SHA-256) 로그인·회원가입. 첫 가입자 자동 **오너**, 이후 가입자는 승인 후 이용, 오너/관리자가 역할(`owner`/`admin`/`officer`/`member`)·비밀번호 초기화·삭제.
- **홈**: 오늘 날짜·표어 + 심플 5카드 — **맨 위 슬림 바 `📅 다가오는 일정 (2주)`**(`#homeUpcomingEvents`, 기본 접힘 1줄: 건수+가장 가까운 일정 미리보기+`▾` → 탭하면 펼쳐져 오늘~오늘+14일과 겹치는 일정 최대 3건을 색 점·날짜(`MM/DD(요)`/`~MM/DD`)·제목·`오늘`/`진행 중`/`D-n`으로, 3건 초과는 `+N건 더 보기 →`, 항목 탭 시 `교제록 › 일정`으로 이동해 해당 일정 카드 펼침·강조, `일정 →`도 함께. 0건이면 `· 없음` 한 줄) ① 부서원 연간 출석통계(전체 / 수(수요말씀) / 토(청년회교제) / 일(주일말씀) 미니 필터) ② 내 미션 진행률(오늘 미션 / 이번 주 미션 분리, 4개 미션 항목 → 홈 화면 위에 해당 미션 팝업 시트만 열림 · 뒤로가기/닫기 시 홈 유지) ③ 연간 누적 벌금(내 벌금 · 전체 벌금) ④ 교제록 바로가기(부서·임원·심방) ⑤ 회계 현재 잔액. 각 카드 클릭 시 해당 탭으로 이동하며 맥체인 카드는 홈에서 제거.
- **교제록**: **`일정` | `부서 교제록` | `임원 교제록` | `심방 교제록` 4개 서브탭**(기본 진입 = `일정`, 좌우 스와이프·새로고침 복원). **일정**(`together_events`, 오너·관리자·임원만 추가·수정·삭제·복사·체크리스트·종류 설정, 부서원은 열람 전용): 제목·일정 종류·시작/종료일(여러 날)·시간·장소·내용·준비 체크리스트(`[{ text, done }]`) — 목록은 진행 중/예정 우선 정렬, 지난 일정(`end < today`)은 `지난 일정` 배지로 아래에. 검색 · 종류별 필터 칩(색 점) · `📆 달력` 보기(월별 ◀▶, 여러 날 일정이 각 날짜 칩으로 연속 표시, 날짜 칸/칩 탭 → `#evDaySheet` 팝업에서 그날 일정 전체·내용·`카드로 이동` 스크롤, 뒤로가기 시 팝업만 닫힘). **일정 종류(`together_events/_types`)**: 기본 `교회`(파랑)·`청년회`(초록)·`동행부`(보라), `⚙️ 종류 설정` 모달(`#evTypesModal`)에서 이름·색상(프리셋 8색) 변경·추가·삭제(삭제한 종류를 쓰던 일정은 `미분류`로 안전 표시). **구역 · 구역모임 · 일정카드 공유(1225-79)**: 부서원 `district`(구역) 필드 — 부서원 관리 목록 구역 배지·구역 필터(전체 / 구역별 인원), 부서원 정보 창 구역 표시 + 그 구역의 다가오는 구역모임 일정(오늘 이후 우선·최근 지난 일정 포함, 탭하면 교제록 › 일정 탭의 해당 카드로 바로 이동)·수정 폼 구역 입력(datalist 9개 구역). 일정 폼에 구역 선택 칸(`#evDistrict`) — 구역을 고르거나 제목에 `N구역` 패턴이 들어오면 구역 칸·`교회` 태그를 자동 지정(직접 바꾸면 유지). **구역모임 필터**: 활성 부서원의 구역 집합을 동적으로 계산해 우리 부서원이 속한 구역의 구역모임만 달력·목록·날짜 팝업·홈 다가오는 일정에 표시(부서원이 0명인 구역은 숨김 · 일반 일정은 절대 숨기지 않음). 구역모임 일정은 `district` 필드 또는 제목·메모의 `N구역` 패턴으로 감지해 표시·필터 레벨에서 `교회` 태그로 일관 표시(기존 DB 레코드는 수정하지 않음). 구역모임 일정카드 상세(펼침)에 `🏘️ 32구역 구역모임 · 동행부 4명` + 부서원 이름 칩(탭 → 부서원 정보) · **`📤 공유`** 버튼(`navigator.share` 시스템 공유 시트 → 취소/미지원 시 클립보드 복사 + 토스트, `https://chltjddud083-debug.github.io/TOGETHER/?event=<id>` 딥링크 → 로그인·데이터 로드 후 교제록 › 일정 탭에서 해당 카드 자동 펼침, 없는/숨김 일정은 안내 토스트 후 쿼리 정리 · **공유 링크 → 설치 앱 직행(1225-81)**: 모든 공유 링크는 `C.link`(공유·딥링크 공통 규칙, `https://chltjddud083-debug.github.io/TOGETHER/?event=<id>`)에서 만들어지고, 카카오톡·라인·네이버·인스타그램·페이스북·밴드·다음·웹뷰 등 인앱 브라우저에서 열면 Android는 현재 쿼리를 보존하고 해시(`#…`)는 intent 규격의 `#Intent;`와 충돌하므로 쿼리(`h=…`)로 옮긴 `intent://<host><path><query>#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=<원래 주소>;end`(`package` 미지정 — Android OS가 설치된 WebAPK를 먼저 매칭하고, 없거나 막히면 `S.browser_fallback_url`·상단 `#tgInappBar`의 `📲 앱으로 열기` 앵커로 폴백. 카톡은 안 되면 `카톡 밖으로 열기`)로 **자동 이동을 한 번 시도**합니다. iOS는 `intent://` 미지원이라 가벼운 안내만 하고, 설치된 앱(standalone)·일반 Chrome·`?nointent=1`·`?inapp=off`에서는 배너·자동 이동이 없습니다. 변경 이력에 `구역` 필드 포함. **하단 탭 이름·일정카드 액션 정리(1225-80)**: 하단 고정 탭 `교제록` → **`일정·교제`**(390/360px 한 줄), 펼친 일정카드 하단 액션 버튼(`📤 공유 · 📖 교제록 · 🔗 선택 · ✏️ 수정 · 📄 복사 · 🗑`)은 작성자 줄 아래 한 줄에 꽉 차게 컴팩트 정렬. 그 외 교제록 서브탭은 작성·수정·삭제·검색·날짜 필터 — 임원 교제록은 승인된 임원 계정, 부서·심방 교제록은 출석부 부서원 현황이 터치 칩으로 연동되어 탭 한 번으로 다중 선택(전체 선택/해제 + 직접 입력 보조). **교제록 포스터(`fellowship-poster.js`, 1225-48)**: 부서·임원·심방 교제록 카드와 작성/수정 폼의 `🖼 포스터` 버튼 → 모임 정보(모임 이름·날짜·교제 유형 전체교제/부서별교제·부서 이름·강사·말씀 주제)·디자인 4종(클립보드/미니멀/파스텔/모던다크)·색상 6종+직접 고르기·참석자 형제/자매 명단(`together_members` b/s 자동 분류·이름 자동완성·총 인원)·단체사진 최대 4장(긴 변 1400px JPEG, 기기에서만 쓰고 DB 미저장)·사진 설명·교제 내용(`body` 와 공유)·기도 부탁 행 추가/삭제 실시간 미리보기, `html2canvas@1.4.1` 동적 로드로 고해상도 PNG 저장/공유. 저장은 편집 권한(임원 또는 본인 글)일 때만 — 새 필드 `org`·`meetType`·`deptName`·`speaker`·`topic`·`design`·`theme`·`names`·`names2`·`cap`·`pray` 를 `together_fellowship` 에 저장하며 예전 교제록과 100% 호환.
- **미션**: 4가지 임원 미션(① 성경읽기 맥체인 1독 ② 기도 10분 타이머 ③ 조각말씀 나누기 ④ 감사일기) + 주기(매일/주 1회=월~일)·벌금(기본 1,000원)·시작 기준일 설정. **`미션 설정` 탭은 오너·관리자만** 열 수 있고(임원·부서원에게는 숨김, 직접 호출 시 내 미션으로 되돌림). 내부 편집 권한: 미션 규칙은 **오너 전용**(관리자는 읽기 전용), **미션 참여자 지정**은 오너·관리자(`together_mission_config/participants`; 미설정 시 승인된 오너·관리자·임원이 기본 참여자, 부서원도 지정 가능). 내 미션은 진행률(오늘 미션 / 이번 주 미션 분리) → ①~④ 요약 카드 순서(맥체인·기도·조각말씀·감사일기). **전체 현황·벌금은 일별+주별 미션 합산 주 단위(월~일) 정산**: 기간 선택은 `주차 정산`(기본, ◀ 이전 주 · 드롭다운 · 다음 주 ▶) / `연별`(`◀ 2026년 ▶`, 선택 연도 1/1~12/31 주차·기록만 합산) 2가지이며 주차 선택 바로 아래 맨 위에 총 정산금(주간 총 정산금 / 연간 총 정산금) 카드를 크게 표시. **내 미션 맨 위에는 연간 벌금 요약 카드**(전체 누적 벌금 · 내 벌금 · 정산 완료 · 미정산분 + `＋ 정산 입력` 팝업: 금액·날짜 → 0ms 낙관적 저장)가 있고, 본인 정산 기록은 `together_mission_config/fineSettlements/<year>/<userKey>/<entryId> = { amount, date, createdAt }`에 계정별로 저장(전체 현황·벌금의 참여자 카드·정산표에도 본인 정산 완료 합계/미정산분 표시, 회계와는 별개). 중복 전체 참가자 현황표는 삭제. 전체 현황·벌금 화면의 주차별 `입금 완료/미납` 토글 버튼은 없애고 본인 정산 입력으로 일원화했으며, 총 정산금 카드와 참여자 행·카드에는 **본인 정산 완료 / 미정산분** 요약만 표시합니다(`finePaid` 기존 데이터·함수는 보존). 성경읽기 팝업은 풀 구절 한 줄 표기 + `✓ 전체 체크`/`↺ 전체 해제`, 성경읽기 팝업 상단의 **「오늘의 성경」**(광양교회 성경읽기 · 신약 하루 1장 218일, 2026-12-28~2027-08-02) 카드의 📖 말씀 버튼으로 연 개역한글 뷰어에서도 맥체인과 동일하게 하단 `✓ 이 구절 읽음 체크`/`읽음 완료 ✓` 버튼으로 해당 날짜 `_todayBible` 을 토글합니다(1225-78 · 뷰어를 닫지 않고 유지, 장을 이동해도 원래 날짜 기준, 지각·미래 날짜 잠금 동일, 전체성경 보기는 체크 숨김 유지). 기도 완료 기록은 각 항목 `취소`로 되돌릴 수 있음(본인 또는 오너). 조각말씀 링크를 넣으면 YouTube oEmbed → noembed → HTML 메타 폴백 순으로 제목(`linkTitle`)을 자동 조회·저장하고 모아보기·최근 수행 요약에 `🔗 제목`으로 표시하며, 모아보기는 작성자(이름) 필터 + 단어 검색(본문·링크 제목·URL)을 리스트 영역만 부분 갱신으로 처리.
- **기도 10분 완료 알람**: 완료 시 강한 진동 패턴 반복(2.5초 간격, 최대 ~18초)·5음 알람 멜로디 반복(최대 5회)·`🙏 기도 10분 완료!` 모달(`알림 끄기`)·브라우저 알림(Notification, 허용 시)이 울립니다. 타이머 시작 시 AudioContext를 unlock하고 알림 권한(미결정)을 요청합니다.
- **출석부**: 부서원 관리(전화·문자 바로 연결, 청년/대학생 신분 배지(1225-77 표시명 변경, 내부값 `worker`/`nonworker` 유지)·전환일 이력 `duesTypeHistory`, 1225-79 구역 `district` 배지·구역 필터·수정 폼 구역 입력·출석체크 이름 옆 구역 배지), 출석체크에서 **이름을 탭하면 참고사항(메모) 팝업**(`together_members/<memberId>/note`; 오너·관리자·임원은 작성·저장·지우기 0ms 낙관적, 부서원 열람 전용, 메모 있는 부서원은 이름 옆 📝). 출석체크 순서·명칭은 **수(수요말씀) → 토(청년회교제) → 일(주일말씀)**, 월·분기·반기·연별 종합·개인별 통계와 분기별 개근상 — 서브탭은 `출석체크` / `출석 통계 · 개근상` 2개. 출석체크 날짜 줄에는 **`◀` · 날짜 · 요일 `(수)/(토)/(일)` · `▶`**가 있고, `◀`/`▶`는 직전/다음 **수·토·일** 날짜로 바로 이동하며 모임 버튼도 함께 자동 전환됩니다. 날짜를 직접 바꾸면 수·토·일이면 모임 버튼이 자동 일치하고 다른 요일이면 기존 모임을 유지하며, 모임 버튼(수요말씀/청년회교제/주일말씀)을 누르면 그 날짜가 속한 주(월~일)의 해당 요일 날짜로 이동합니다. `🚫 출석일 제외` 버튼은 수·토·일 모임 버튼 줄 바로 위(날짜 줄 오른쪽)에 있습니다. 지각·결석으로 체크하면 사유 입력칸이 나타나 blur/Enter/저장으로 자동 저장되고(`_reasons`), 통계의 부서원 상세 이력에 날짜·모임·상태·사유가 표시됩니다. **출석일 제외**: 오너·관리자·임원이 출석체크에서 `🚫 출석일 제외` → 사유(빠른 칩: 동계 수련회·추석 연휴·교회 행사 + 직접 입력)를 저장하면 `together_attendance/_excluded/<date>_<session>`에 기록되고, 그 날짜·모임은 출석률·개근상·통계 분모에서 제외됩니다(출석체크 상단 배너에 사유 표시, 개인 연간·월별 달력에 회색 `제외` 표시·탭 시 사유 확인 및 제외 해제). **출석 통계 엑셀(.xls) 추출·미리보기**: 출석 통계 상단에서 시작일~종료일(기본 올해 1/1 ~ 현재 체크된 마지막 날짜)·모임(전체/수/토/일)을 정해 `📊 미리보기` → 앱 안 모달(`#attExportPreview`)에서 엑셀과 동일한 표 확인 + `📥 엑셀(.xls) 다운로드`(파일명 `동행부_출석통계_<start>_<end>.xls`, UTF-8 BOM·A4 가로·FitWidth 1). 표는 `이름 | 출석/전체 | 출석률 | MM/DD(요) 날짜…` 구조로 출석·지각 = `O`, 결석 = `X`, 미체크 = `-`, 제외일 = `제외`(+하단 제외일·사유 목록), 장기결석자는 별도 배지 행으로 표시하며, 개인별 출석 상세 팝업에도 같은 형식의 표(현재 필터·연도 연동)가 들어갑니다.
- **회계**: 상단 서브탭 **`수입·지출 장부` | `회비 납입 현황`**. `회비 납입 현황`은 부서원별 1~12월 납입 체크 표(보기 전용, 이름 열을 최소 폭(약 82~112px)으로 줄여 한 화면에 월 칸이 최대한 보이게 하고, 오너·관리자·임원이 `✏️ 수정` → `입금 반영 월` 선택 후 `저장`)로, 체크한 달이 `<이름> <범위> 회비 납입`(예: `최성영b 1-4월 회비 납입`) 수입으로 자동 생성·갱신(`source: 'dues'`, `[자동·회비]` 배지, 앱 장부 목록에서만 표시)되고 모두 해제하면 자동 삭제됩니다. PDF·엑셀(XLS) 출력에서는 `[자동·회비]` 배지·자동연동 문구를 넣지 않고 실제 적힌 내역명·메모만 출력하며, 회비 납입 현황 표의 신분 배지는 `청`(파랑)/`대`(보라)로 축약 표시하고(title·aria-label에 청년/대학생 유지) 장기결석자는 이 표에서 숨깁니다(해제하면 다시 자동 표시, 과거 납입·자동 수입 데이터는 보존). 단가(`duesConfig`, 기본 청년 10,000원·대학생 5,000원)와 부서원별 청년/대학생 전환일 이력(`duesTypeHistory`)에 따라 달별 단가가 적용됩니다. 회비 납입 현황은 `together_accounting/duesPaid/<year>/<memberId>/<month>`에 저장합니다. 달별(`YYYY-MM`) 수입·지출 2단 장부(왼쪽 수입 / 오른쪽 지출)는 **기본 보기 전용**이며 오너·관리자·임원이 `✏️ 수정`을 눌러 편집 모드(`✅ 완료(보기 모드)`, `+ 수입 추가`/`+ 지출 추가`, 각 줄 ✏️·🗑)로 전환해야 추가·수정·삭제할 수 있습니다(부서원은 열람 전용). 하단 정산 요약(당월 수입·지출·수지, 전월 이월 잔액, 누적 수입·지출, 현재 잔액), `◀ 이전 달 / YYYY년 M월 / 다음 달 ▶`, `📄 PDF 뽑기`(인쇄 → PDF 저장, **A4 가로(`landscape`)** 2단 장부+요약표 전용 인쇄 스타일, 날짜 열은 좁게 MM/DD·내역 열 넓게).
- **관리**: 내 정보(이름·비밀번호 변경), 회원 승인·역할·비밀번호 초기화·삭제, JSON 백업·복원, `together_*` 보안 규칙 안내 — **`보안 규칙` 서브탭은 오너·관리자만**(로그인 화면의 Firebase 안내 영역은 삭제).
- **새로고침·동기화**: `localStorage` 캐시로 즉시 화면을 표시하고 서버 데이터는 조용히 갱신합니다(로딩 오버레이·"불러오는 중" 문구 없음). 마지막으로 보던 메인 탭·서브탭을 `tg_last_route`에 저장해 새로고침 후에도 그대로 복원(권한 없는 화면은 기본 화면으로 폴백). **콜드 스타트·하단 탭(1225-80)**: 앱을 완전히 껐다 새로 켜면(`sessionStorage` 세션 표시 `tg_session_alive` 없음) 저장된 경로를 복원하지 않고 메인 탭 **`홈`**과 모든 탭의 **첫 번째 서브탭**(미션 `내 미션` · 일정·교제 `일정` · 출석부 `출석체크` · 회계 `수입·지출 장부` · 관리 `내 정보`)으로 시작합니다. 같은 탭 새로고침만 마지막 화면을 복원합니다. 하단 고정 탭 아이콘을 누르면 다른 탭에서 오든 같은 탭을 다시 누르든 그 탭의 첫 서브탭으로 이동하고 열린 모달·시트를 닫은 뒤 상단으로 부드럽게 스크롤합니다(딥링크 `?tab=…&subtab=…`·`?event=…` 예외).
- **터치 UX**: 버튼 터치 시 가벼운 햅틱(`TG.haptic`: tap 10ms, toggle/check 14ms, success · warn 패턴), 큰 탭 안 좌우 스와이프로 세부 탭 이전/다음 이동(팝업·입력칸·가로 스크롤 표·`.seg` 영역에서는 무시).
- **빠른 이동**: 우하단 플로팅 버튼이 하단 탭바 위 **가로 한 줄** — `↑`(맨 위)·`↓`(맨 아래) 작은 원형 버튼 옆에 큰 🏠 홈 버튼(로그인 화면·모달·시트·인쇄에서는 숨김). 카드·목록 끝 내용을 가리지 않도록 하단 여백을 확보합니다.
- **모바일 컴팩트·반응형**: 360/390px는 여백·패딩·버튼 높이를 슬림하게 줄여 한 화면에 더 많이 보이게 하고(터치 영역 32~38px 유지, 글씨 크기 유지), **태블릿(768px~)·PC(1200px~)**은 본문 최대 폭 980/1180px · 하단 탭바 중앙 정렬 · 홈 2/3열 그리드 · 미션 요약 카드 2×2/4열 · 일정·교제록 카드 `minmax(320px)` 자동 그리드 · 출석체크 멤버 2열 · 회비 납입 현황 표는 가로 스크롤 없이 1~12월 전체 표시 · 모달/시트는 중앙 다이얼로그(max-width 600~680px)로 펼쳐집니다(인쇄 스타일은 그대로).
- **아이콘**: 파란 악수 아이콘(`icon-192.png`·`icon-512.png`)을 파비콘·apple-touch-icon·상단 로고·로그인 로고·manifest에 적용.

## 데이터 (Firebase Realtime Database, 경로 분리)

`https://churchschool-7aad6-default-rtdb.firebaseio.com` 의 **`together_*` 경로만** 사용합니다(`church_*`는 읽지도 쓰지도 않음).

| 경로 | 내용 |
|---|---|
| `together_users` | 회원 계정 (아이디, 이름, salt, hash, 역할, 승인 상태) |
| `together_members` | 부서원 명단 (+ `note`: 출석체크 이름 탭 참고사항) |
| `together_fellowship` | 교제록 통합 (`type`: `officer` / `visit` / `dept`) |
| `together_events` | 일정 — `together_events/<eventId>`: `{ title, typeId, start, end, time, place, note, checklist:[{ text, done }], author, authorKey, createdAt, updatedAt, updatedBy }` · `together_events/_types`: 종류 목록 `[{ id, name, color, bg }]` (기본 교회·청년회·동행부, `_types` 키는 일정으로 순회하지 않음) |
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
  "together_events": { ".read": true, ".write": true },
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

**공유 링크 직행(1225-81)**: `manifest.webmanifest`에 `id`·`start_url`·`scope: "./"`·`display: "standalone"`·`launch_handler: { client_mode: ["navigate-existing", "auto"] }`·`handle_links: "preferred"`를 두어 설치된 WebAPK가 같은 범위의 링크를 자기 창에서 이어 열도록 했고, 인앱 브라우저(카톡·카카오스토리·네이버·다음·인스타그램·페이스북·밴드·라인·텔레그램·틱톡·스냅챗·왓츠앱·X·링크드인·핀터레스트·Android 웹뷰)에서는 `C.link.intentUrl()`의 `intent://`(`package` 미지정으로 Android OS가 설치된 WebAPK 우선 매칭, 해시는 쿼리 `h=…`로 변환하고 원래 주소는 `S.browser_fallback_url`에 보존)로 자동 이동을 한 번 시도합니다. 같은 링크·같은 세션에서 자동 이동은 한 번만(`tg_inapp_auto` 2분 가드)이며, `?nointent=1`·`?inapp=off`로 끌 수 있고 standalone·일반 브라우저·iframe에서는 배너·자동 이동이 없습니다. Android OS·카톡 정책상 인앱 웹뷰가 외부 앱 호출을 막는 경우에는 배너의 `앱으로 열기`/`카톡 밖으로 열기` 버튼이 필요합니다.

## 맥체인 성경읽기표

`mcheyne-data.js` — Robert Murray M'Cheyne *Daily Bread Calendar* (1842), 365일 × 4본문(가정 OT+NT, 개인 OT+NT).
공식 PDF(https://www.mcheyne.info/calendar.pdf)에서 추출하고 dailybiblejournal.com·mcheyneplan.com과 대조 검증했습니다(66권 모든 장 커버리지 확인).

## 개발·검증

```
node test/unit.js          # jsdom 단위 테스트
node test/browser.js       # headless Chrome 실화면 플로우 + 스크린샷(test/shots/) — 390×844 · 360×640 · 768×1024 · 1280×800
node test/browser_poster.js # 교제록 포스터 E2E(390×844·360×640·1280×900 → test/shots/poster_*.png)
```

빌드 도구 없는 순수 HTML+CSS+Vanilla JS. 캐시는 `index.html`의 `?v=MMDD-NN`과 `sw.js`의 `CACHE` 이름으로 끊습니다.
