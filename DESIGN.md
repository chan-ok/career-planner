---
version: alpha
name: Career Planner
description: 개인의 지원 현황과 다음 일정을 빠르게 확인하고, 작업 맥락을 유지하며 기록을 편집하는 한국어 워크스페이스.
colors:
  primary: "#0066cc"
  canvas: "#f5f5f7"
  paper: "#ffffff"
  ink: "#1d1d1f"
  muted: "#626267"
  selected: "#e8f2fc"
  nav: "#000000"
  dark-paper: "#272729"
  dark-selected: "#24374d"
  dark-accent: "#80bcff"
typography:
  heading:
    fontFamily: "SF Pro Display, system-ui, sans-serif"
    fontSize: 21px
    fontWeight: 650
    lineHeight: 1.28
    letterSpacing: "-0.03em"
  body:
    fontFamily: "SF Pro Text, system-ui, Apple SD Gothic Neo, Noto Sans KR, sans-serif"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.018em"
  caption:
    fontFamily: "SF Pro Text, system-ui, sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
rounded:
  small: 8px
  field: 10px
  control: 0.6875rem
  card: 1.125rem
spacing:
  xs: 0.5rem
  sm: 0.75rem
  md: 1.0625rem
  lg: 1.5rem
  xl: 2rem
components:
  workspace:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
  sidebar:
    backgroundColor: "{colors.nav}"
    textColor: "{colors.paper}"
  primary-button:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
  select:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
  select-active:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.primary}"
  select-active-dark:
    backgroundColor: "{colors.dark-selected}"
    textColor: "{colors.dark-accent}"
  drawer:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    width: 560px
  drawer-dark:
    backgroundColor: "{colors.dark-paper}"
    textColor: "{colors.paper}"
  caption:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.muted}"
    typography: "{typography.caption}"
---

## Overview

캐리어 플래너는 기록을 자주 열고 고치는 작업 공간이다. 홈에서는 상태와 날짜를, 편집 중에는 작성 중인 내용을 먼저 보여 준다. 같은 동작은 화면이 바뀌어도 같은 모양과 이름을 쓴다. 실제 테마 값은 `src/shared/styles/design-tokens.css`, 레이아웃은 `src/style.css`와 `src/widgets/workspace-sidebar/ui/workspace-shell.css`를 기준으로 한다.

브랜드 아이콘은 **23J · 긴 물살**이다. 흰색 C 선체와 시안색 P 돛, 선체 아래의 긴 물살을 한 세트로 유지한다. 브라우저 탭, 사이드바, 모바일 헤더와 메뉴는 모두 `public/mark.svg`를 사용한다. 테마에 따라 재색상하거나 비율을 변경하지 않는다.

## Colors

- 배경은 `--canvas`, 카드와 입력은 `--paper`, 본문은 `--ink`, 보조 설명은 `--muted`를 쓴다. 사이드바는 밝은 테마에서도 검은색을 유지한다.
- 기본 동작은 `--primary`와 `--on-primary`, 선택은 `--surface-selected`와 `--accent-ink`로 표현한다. 초점은 `--focus` 2px 외곽선으로 선택 상태와 구분한다.
- 내정과 정상 상태는 `--green`, 공고 마감은 `--amber`, 오류와 삭제는 `--red`를 사용한다. 색만으로 의미를 전달하지 않는다. 시스템·라이트·다크 테마 모두 같은 의미를 유지한다.

## Typography

제목은 `--font-display`, 본문과 입력은 `--font-body`, 설정 키는 `--font-mono`를 사용한다. 헤더는 제목과 주요 동작만 한 줄에 둔다. 제목은 21px, 작은 화면에서는 19px이다. 본문은 15px, 편집 필드 이름은 14px, 보조문은 13px이다. 650px 이하 편집 필드는 16px로 확대한다. 긴 파일명은 줄바꿈하고 날짜와 수치는 고정 폭 숫자로 정렬한다.

## Layout

본문 최대 너비는 90rem이다. 1024px 이상은 접을 수 있는 사이드바, 834~1023px은 아이콘 레일, 그 아래는 상단 메뉴를 쓴다. 캘린더와 날짜 상세는 1150px 이하에서 세로로 쌓는다. 작은 화면에서 칸반만 가로 스크롤하고 페이지 자체는 넘치지 않게 한다.

## Elevation & Depth

일반 카드는 1px `--line`으로 구분한다. 그림자는 떠 있는 선택 목록에만 얕게 적용한다. 모달 배경은 `--scrim`, 편집 패널 안에서는 머리글과 저장 영역을 스크롤과 분리한다. 동작 줄이기 설정에서는 패널 진입 애니메이션을 사용하지 않는다.

## Shapes

카드와 대화상자는 `--radius-card`, 버튼은 `--radius-control`, 입력과 Select는 10px, 선택 항목은 `--radius-small`로 통일한다. 우측 패널은 화면과 맞닿는 오른쪽 모서리를 둥글게 만들지 않는다.

## Components

- **계정 메뉴** — 사이드바 맨 아래에 계정 정보(로컬 실행에서는 로컬 사용자와 세션 유형, Cloudflare 배포에서는 내 계정과 Access 이메일)를 표시한다. 아이콘만 표시되는 경우에도 접근성 이름을 유지한다. 팝오버에서 화면 모드를 고르고, 구분선 아래에 로컬 세션 종료 또는 Access 로그아웃(`/cdn-cgi/access/logout`)을 둔다.
- **로그인과 도움말** — 로컬 실행의 첫 화면에는 보트 심볼과 로컬 세션 안내를 표시한다. Cloudflare 배포에서는 Access 인증을 확인해 바로 진입하고, 세션이 만료되었거나 허용되지 않은 계정일 때만 같은 카드 레이아웃으로 재로그인·오류를 안내한다. 헤더 오른쪽 도움말은 현재 메뉴 설명부터 열고, 닫으면 원래 버튼으로 포커스를 돌린다. 모바일은 아이콘과 접근성 이름을 유지한다.
- **Google 캘린더** — 홈과 지원 관리에는 연결 상태와 `지금 동기화`만 둔다. 자동 동기화 스위치, 읽을 캘린더 선택, 연결 관리와 연결 가이드는 설정에 둔다. Google에서 읽어 온 항목은 별도 표시하고 편집 버튼을 붙이지 않는다.
- **외부 AI 도구 연결** — 설정에만 둔다. 도구가 읽을 수 있는 정보와 할 수 없는 일을 연결 전에 알린다. 연결 목록에는 이름, 연결 시각, 마지막 사용 시각과 해제를 표시한다. 토큰이 들어간 안내는 만든 직후 한 번만 보여 주고, 도구마다 그대로 붙여 넣을 수 있는 명령이나 설정으로 적는다(배포 환경에서는 Cloudflare Access 서비스 토큰 헤더를 함께 조합한다). 다른 앱에 붙여 넣을 값은 `src/shared/ui/CopyField.tsx`를 쓴다.

- **Select** — `src/shared/ui/Select.tsx`를 쓴다. 입력과 같은 글꼴·배경·테두리·여백을 쓰고, 오른쪽에는 아래 화살표를 둔다. 기본 최소 높이 44px, 칸반 압축형 36px. 선택값은 체크, 탐색 중인 항목은 색으로 구분한다. 모달 내부 목록은 해당 대화상자에 렌더링하고 Escape는 목록부터 닫는다. 레이블과 폼 제출 값을 유지한다.
- **Drawer** — 자기분석과 지원 관리의 추가·수정은 `src/shared/ui/Drawer.tsx`로 오른쪽에서 연다. 너비는 최대 560px, 작은 화면에서는 전체 너비, 높이는 100dvh다. 제목과 닫기를 상단에, 취소·저장을 하단 오른쪽에 둔다. 삭제는 저장에서 분리한다.
- **홈과 달력** — `src/today.css`를 기준으로 왼쪽은 선택일의 일정과 결과 대기, 오른쪽은 지원 현황과 작은 달력·다가오는 일정으로 구성한다. 좁은 화면에서는 이 순서대로 쌓는다. 홈 상단에 추가 버튼을 중복하지 않고 일정 카드의 `+`로 등록한다. 작은 달력은 선택일을 원으로, 지원 관리 달력은 안쪽 테두리로 표시한다.
- **지원 관리** — 상위 메뉴는 지원 현황과 기업·공고로 나눈다. 칸반과 캘린더는 지원 현황의 표시 방식이다. 검토중 → 전형 진행 → 내정 → 종료 순서로, 칸반과 편집, 필터, 서버가 `src/stages.js`의 선택지를 공유한다. 전형 진행 아래 서류 선고중·역량 평가·캐주얼·1~5차·최종을 같은 폭의 가로 열로 나란히 배치하고, 열 안의 카드는 세로로 쌓는다. 차수를 알 수 없는 면접 공고가 있을 때만 회차 미정 열을 덧붙인다. 회차 미정에는 제안할 차수가 없으므로 새 공고를 추가하거나 카드를 옮길 수 없다. 열 계산과 열별 제안값은 `src/stages.js`에 둔다. 좁은 화면에서도 보드 안에서 가로로 스크롤하며, 평가 과정과 면접 차수·상태는 글자 배지로 표시한다. 종료(사퇴·탈락)는 기본적으로 감추고 빈 열도 숨긴다. 두 스위치는 각각 독립적으로 동작한다. 드래그 외에 키보드로도 단계를 바꿀 수 있어야 한다. 준비 체크리스트는 저장한 공고의 편집 패널에서 지원 단계 바로 아래에 접어 두고, 현재 단계의 완료 수를 함께 보여 준다. 항목과 단계별 구성은 `src/checklist.js`에 둔다.
- **모의 면접** — 등록 여부 확인 중, 미등록 안내, 등록 후 조작 메뉴, 확인 실패와 재시도를 구분한다. 키 값은 표시하거나 입력받지 않는다. 키가 없을 때는 안내 이미지와 기존 기록만 제공한다. 면접관의 음성을 끝까지 듣고 마이크로만 답하며, 질문과 전사본은 회고에서만 표시한다. 대기실 및 진행 화면은 면접관 3명과 지원자 1명을 2×2로 배치하고, 질문·답변 중인 칸에 테두리와 글자로 차례를 표시한다. 공고 분석은 공고 선택, 실행, 결과 순서로 한 카드에 담는다. 공고에 적힌 내용과 추정은 글자 배지로 구분하고, 근거가 없는 항목은 비워 두지 않고 이유를 적는다.
- **자료와 자기분석** — 기업 연결 없이 독립적인 기록으로 취급한다. 자료는 원본과 PDF 다운로드를 구분하고, 변환 시 사라지는 정보는 실행 전에 안내한다.

## Do's and Don'ts

- 실데이터 대신 가상 기록으로 빈 상태, 오류, 긴 제목, 모바일, 다크 모드, 키보드 전환을 확인한다.
- 화면마다 다른 선택 메뉴나 새 색상 상수를 추가하지 않는다. 모달과 드로어 안에서 탭 이동 및 Escape를 확인한다.
- 토큰 변경 시 이 문서와 테마 CSS를 함께 갱신한다. `npx @google/design.md lint DESIGN.md`로 검사한다. 디자인 도구에 가져올 때만 `npx @google/design.md export --format dtcg DESIGN.md`로 토큰을 내보낸다.