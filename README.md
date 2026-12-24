# 캐리어 플래너

구직·이직 일정과 공고, 자기분석, 모의 면접을 한곳에서 관리하는 개인용 워크스페이스입니다. 본인 컴퓨터에서 바로 실행해 확인하거나, 본인 Cloudflare 계정(Workers · D1 · R2 · Cloudflare Access)에 단독 배포해 어디서든 사용할 수 있습니다. 기본 기능은 외부 API 키 없이 열립니다. 모의 면접은 키가 없어도 설명과 예시, 저장 기록을 볼 수 있으며 실제 면접에는 OpenAI 키와 마이크가, 공고 분석에는 OpenAI 키가 필요합니다.

## 시작

Node.js 24 이상과 npm을 사용합니다. 처음 설치할 때 프로젝트 폴더에서 `npm ci`를 실행하세요. 설치가 끝났다면 `npm start`로 화면을 빌드하고 로컬 DB를 초기화한 뒤 서버를 실행합니다. http://127.0.0.1:8791 에 접속하세요. 직접 실행한 터미널에서 Ctrl+C로 종료합니다. 다음 실행에도 같은 로컬 저장소를 사용합니다.

- **홈** — 달력에서 날짜를 선택하고 일정 카드의 `+`로 등록합니다. 면접·과제·공고 마감을 완료 처리하거나 다시 열 수 있습니다. 완료 체크는 지원 단계를 바꾸지 않습니다. 서류 심사 중이거나 면접 결과를 기다리는 공고는 결과 대기에서 확인합니다.
- **자기분석** — 경험·강점·자기소개 등을 주제별로 작성하고 검색합니다.
- **지원 관리** — 지원 현황에서 칸반과 캘린더를 전환합니다. 기업·공고에서는 기업명별로 공고를 모아 보여 줍니다. 칸반에서 끌어 놓거나 단계 메뉴로 이동합니다. 기업명을 변경할 때는 이름을 함께 바꿀 공고와 일정을 선택합니다. 선택하지 않은 기록의 원래 표기는 유지합니다. 같은 이름의 기업이나 직무를 자동으로 연결하지 않습니다.
- **모의 면접** — `/interviews`에서 면접 길이, 한국어·일본어와 지원 직무(기존 공고 중 선택)를 고릅니다. 길이는 5문항이나 30·60·90분입니다. 시간을 고르면 답변에 맞춰 경험, 직무 역량, 협업 순서로 질문이 이어지고 마지막 2~5분은 역질문입니다(최대 60문항). 프로젝트 루트의 `.dev.vars`에 서버 전용 `OPENAI_API_KEY`를 설정하고 `npm start`를 다시 실행하세요. 키를 Git에 추가하지 마세요. 등록 여부만 확인하고 유효성은 호출 시 확인합니다.

  면접은 음성 전용입니다. 질문을 끝까지 듣고 `답변 시작`을 눌러 말하세요. `답변 마치기`를 누르거나 2분이 지나면 답변이 자동 전송됩니다. 역질문도 음성으로 합니다. 키보드 답변, 전사본 수정, 대본 연습 없이 진행하며 음성이나 마이크 오류 시 재시도할 수 있습니다. 카메라는 선택 사항이고 영상은 기기에서만 표시합니다.

  AI 면접에 동의하면 선택한 직무와 해당 면접 문답·녹음이 OpenAI로 전송됩니다. `gpt-5.4-mini`가 질문·꼬리 질문과 피드백을, `gpt-audio-1.5`가 세 가지 합성 음성을, `gpt-transcribe`가 녹음 전사를 담당합니다. 호출 및 재요청에 API 요금이 발생하며 면접이 길수록 늘어납니다. 시간제 면접에서 다음 질문을 만들 때는 최근 답변 6개만 보내고, 마지막 피드백에는 전체 문답을 보냅니다.

  면접이 끝나면 답변별 녹음을 다시 듣고 `기록 저장`을 누를지 정합니다. 저장한 경우에만 질문·답변 전사본과 피드백이 D1에, `답변 녹음도 저장`을 켠 녹음이 R2에 남습니다. 저장 기록을 열면 질문마다 녹음을 재생할 수 있고, 기록을 삭제하면 녹음도 함께 삭제합니다.

  `공고 분석`에서는 저장한 공고를 자기분석과 비교해 기업이 기대하는 역량, 어필할 경험, 커리어 목표와 맞는 부분, 예상 질문과 역질문을 정리합니다. 확인창에서 동의할 때마다 `gpt-5.4-mini`를 한 번 호출하며 API 요금이 발생합니다. 공고의 직무·단계·자격 요건·메모, 연결된 기업의 이름·업종·메모와 자기분석만 보냅니다. 연락처, 연봉, 링크, 첨부 파일, 면접 기록은 보내지 않습니다. 결과는 공고마다 최근 것 하나를 D1에 저장하고, 공고를 삭제하면 함께 삭제합니다. 저장한 결과는 키가 없어도 볼 수 있습니다.
- **참고 자료** — 링크, 파일 또는 메모를 저장하세요. 파일이 없는 기존 자료에도 첨부할 수 있습니다. 자료 하나에 최대 32MB 파일 한 개를 보관하며, 다른 버전은 새 자료로 추가합니다. 이력서와 직무경력서는 저장한 항목을 열어 원본 또는 PDF를 받습니다. 브라우저가 원본을 읽어 변환하고 PDF 사본을 서버에 남기지 않습니다. 기존 PDF는 그대로 제공하며, JPG·PNG는 이미지로, UTF-8 TXT·MD와 DOCX는 본문 텍스트로 A4에 담습니다. DOCX의 사진·서식·머리말은 보존하지 않으므로 제출용 양식 그대로가 필요하면 PDF 원본을 등록하세요. 다른 형식은 원본만 제공합니다.

칸반의 전형 진행은 서류 심사 중, 역량 평가, 캐주얼, 1~5차, 최종 열로 나뉩니다. 차수를 알 수 없는 면접 공고는 회차 미정 열에 표시되고, 면접 열로 끌어 놓으면 그 차수가 선택된 편집 화면이 열립니다. 칸반은 기본적으로 빈 열과 종료를 감춥니다. `빈 열 숨기기`를 끄면 빈 하위 열에도 드래그할 수 있습니다. 종료로 이동할 때는 사퇴 또는 탈락을 선택합니다. 면접의 탈락 표시는 사용자가 직접 종료로 옮기기 전에는 현재 면접 단계에 남습니다.

- 면접 일정은 공고의 전형과 회차에서 추가합니다. 이미 연결된 회차에 미완료 일정이 있으면 해당 일정을 수정합니다. 공고 마감과 면접 날짜는 따로 보관합니다. 면접을 완료하면 결과 대기로 변경할지 선택할 수 있습니다.
- 공고를 종료하면 해당 마감은 할 일에서 빠집니다. 기존에 별도로 만든 일정은 유지합니다. 종료를 해제할 때는 종료 전 단계로 복구하거나 다른 단계를 선택합니다. 이전 기록이 없는 공고는 복구할 단계를 직접 고르세요.
- 저장한 공고를 열면 지원 단계 아래에 **준비 체크리스트**가 있습니다. 검토, 서류 심사, 역량 평가, 면접 차수, 결과 대기, 내정, 종료마다 항목이 다릅니다. 체크는 공고와 함께 저장하며, 단계를 바꿔도 이전 체크가 남습니다. 다른 탭에서 함께 체크한 내용은 항목별로 합칩니다.
- 내정을 받으면 회신 기한과 검토 중·승낙·거절 상태를 기록할 수 있습니다. 다른 공고는 각각 검토해야 종료됩니다.
- 작성 중 창을 닫으면 저장하거나 계속 작성할 수 있습니다. 새로고침 전에 면접 기록을 저장하세요. 다른 탭의 변경은 자동으로 불러옵니다. 동시에 편집한 내용은 서로 다른 항목이면 합치고, 같은 항목이면 사용할 값을 선택합니다. 삭제된 기록의 초안은 새 사본으로 저장할 수 있습니다.

디자인 기준과 공통 컴포넌트 사용법은 [DESIGN.md](DESIGN.md)를 참조하세요.

## 시작 화면과 설정

- **로컬 실행(`npm start`)** — 시작 화면에서 한국어 또는 일본어를 고르고 **이 기기의 플래너 열기**를 누르면 계정 인증 없이 로컬 세션이 시작됩니다. 사이드바 하단 계정 메뉴의 **세션 종료**를 누르면 같은 브라우저에서 열린 플래너 탭이 시작 화면으로 돌아갑니다.
- **Cloudflare 배포** — Cloudflare Access가 먼저 소유자 로그인을 확인한 뒤 플래너가 바로 열립니다. 사이드바 하단 계정 메뉴에는 로그인한 이메일이 표시되고, **로그아웃**을 누르면 `/cdn-cgi/access/logout`으로 이동해 Access 세션을 종료합니다. 로그아웃이나 세션 종료를 해도 저장한 기록, Google 연결, 외부 AI 도구 연결은 유지됩니다.

설정에서 언어, 화면 모드, 휴일, Google 캘린더 연결, 모의 면접 키 등록 방법, 외부 AI 도구 연결을 확인하세요. 화면 모드는 계정 메뉴에서도 바꿀 수 있습니다. 월간·주간 보기는 홈과 지원 관리가 공유합니다. 검색어는 주소에 포함하지 않고 탭에 임시 보관합니다. 위쪽 도움말에서 화면별 사용법을 찾을 수 있습니다.

## Google 캘린더 (선택)

1. Google Cloud 프로젝트에서 Calendar API를 켜고 OAuth 동의 화면과 테스트 사용자를 설정합니다. OAuth 클라이언트는 **웹 애플리케이션**으로 만듭니다. 승인된 리디렉션 URI는 설정 화면에서 복사합니다. 로컬은 `http://127.0.0.1:8791/api/google-calendar/callback`, Cloudflare 배포는 `https://<배포-도메인>/api/google-calendar/callback`입니다.
2. 로컬은 `.dev.vars`에 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`을 저장한 뒤 `npm start`로 재시작하고, Cloudflare 배포는 Worker Secret으로 같은 두 값을 등록합니다. 설정에서 Google 캘린더 연결을 누릅니다. 요구 범위는 `calendar.events.readonly`, `calendar.app.created`, `calendar.calendarlist.readonly`입니다.
3. 홈·지원 관리의 캘린더 또는 설정에서 **지금 동기화**를 누르고 전송 범위를 확인합니다. 상태는 플래너에 저장한 연결 기준이며 Google 권한이 만료되면 동기화 시 재연결을 안내합니다.
4. 매번 누르지 않으려면 설정에서 **5분마다 자동 동기화**를 켭니다. 처음에 전송 범위를 한 번 확인하고, 이후에는 확인 없이 반복합니다.

- **플래너에서 Google로** — 전체 기간 중 날짜가 있는 일정, 종료하지 않은 공고의 마감과 검토 중인 내정 회신 기한을 앱이 만드는 별도 `Career Planner` 캘린더에 반영합니다. 제목·기업명·날짜·시간을 전송합니다. 시간 미정은 종일, 지정한 시간은 브라우저 시간대 기준 한 시간입니다. 플래너에서 삭제하거나 날짜를 지우거나, 공고를 종료하면 다음 동기화 때 앱이 만든 해당 사본도 삭제합니다. 이 캘린더를 공유하거나 복사된 이벤트를 직접 수정하지 마세요. 플래너가 기준입니다. 표시된 건수는 마지막 전체 동기화 이후 플래너에서 바뀐 내용입니다. 일부만 전송되면 안내를 확인하고 다시 동기화하세요.
- **Google에서 플래너로** — 읽을 캘린더의 표시 월과 앞뒤 한 달을 읽습니다. 처음에는 기본 캘린더만 읽으며, 설정의 **캘린더 선택**에서 10개까지 고릅니다. 여러 캘린더에 있는 같은 회의는 한 번만 표시하고, 한 번에 일정 3,000건까지 가져옵니다. 설정에서는 선택한 날짜의 월이 기준입니다. 전송 전에 확인창에서 기간과 시간대를 검토하세요. 표시용 사본(제목·날짜·시간)은 마지막으로 성공한 범위로 교체합니다. 일부 캘린더를 읽지 못하면 이름을 알리고 이전에 가져온 일정을 남깁니다. Google 일정은 읽기 전용이며 플래너의 완료 건수와 지원 기록에 합치지 않습니다.
- **자동 동기화** — 서버가 실행되는 동안에만 5분마다 동기화합니다. 화면을 닫아도 이어집니다. 이번 달과 앞뒤 한 달을 읽으므로, 다른 달을 직접 동기화한 내용은 다음 자동 동기화 때 바뀝니다. 실패하면 이유를 표시하고 다음 차례에 다시 시도합니다. 다른 Google 계정을 연결했거나 Google에서 전용 캘린더를 삭제한 경우에는 멈추고, **지금 동기화**로 다시 확인하면 이어집니다. 로컬에서는 `npm start`로 실행한 서버가 5분마다 예약 작업을 호출하고, Cloudflare에 배포하면 `wrangler.jsonc`의 Cron Trigger가 같은 작업을 실행합니다.
- 연결 해제 시 플래너에 저장한 암호화된 갱신 토큰과 읽어 온 일정, 캘린더 선택을 삭제하고 자동 동기화를 끕니다. 기존 Google 일정과 전용 캘린더는 그대로 둡니다. 중복 생성을 막도록 전용 캘린더 매핑을 보존합니다. Google의 접근 권한 자체는 [Google 계정 연결 관리](https://myaccount.google.com/connections)에서 철회합니다.

## 외부 AI 도구 연결 (선택)

내 컴퓨터에서 실행하는 Claude Code나 Codex 같은 AI 도구로 플래너 기록을 찾아 읽고, 추가하고, 수정할 수 있습니다. [Model Context Protocol(MCP)](https://modelcontextprotocol.io/)의 Streamable HTTP 방식을 사용합니다. 로컬 실행에서는 플래너 서버가 켜져 있는 동안 작동하고, Cloudflare에 배포한 경우에는 서버를 따로 켜 두지 않아도 언제든 연결할 수 있습니다. 웹 브라우저에서 쓰는 ChatGPT와 Claude는 로컬 주소에 접속할 수 없고 Access 서비스 토큰 헤더를 붙이지 못하므로 연결할 수 없습니다.

1. 설정의 **외부 AI 도구 연결**에서 도구와 유효 기간(7·30·90일)을 고르고 **연결 만들기**를 누릅니다. 기본값은 30일간 읽기 전용입니다. 기록 추가·수정 권한과 연락처·연봉 항목 접근은 각각 따로 허용합니다.
   - Cloudflare 배포 환경에서는 Zero Trust 서비스 토큰(`CF-Access-Client-Id`, `CF-Access-Client-Secret`) 입력칸이 함께 나타납니다. 값을 넣으면 아래 복사 내용에 헤더가 함께 합쳐지며, 입력한 값은 브라우저에서만 조합되고 서버로 전송되지 않습니다.
2. 표시된 내용을 도구에 등록합니다. 토큰이 들어 있어 한 번만 표시합니다. 놓쳤다면 연결을 해제하고 다시 만드세요.
   - **Claude Code** — `claude mcp add` 명령을 터미널에서 실행하고 `claude mcp list`로 확인합니다. Claude 데스크톱 앱에서는 Code 탭이 같은 설정을 사용합니다.
   - **Codex** — `~/.codex/config.toml`에 설정을 붙여 넣고 Codex를 다시 시작한 뒤 `/mcp`로 확인합니다. ChatGPT 데스크톱 앱과 IDE 확장도 같은 파일을 사용합니다.
   - **다른 도구** — 표시된 `/mcp` 주소와 요청 헤더(`Authorization`, 배포 환경은 `CF-Access-Client-Id`·`CF-Access-Client-Secret` 포함)를 등록합니다. Streamable HTTP를 지원해야 합니다.
3. 도구를 새로 시작하고 “플래너에서 이번 주 일정을 알려 줘”처럼 요청합니다. 도구가 바꾼 내용은 플래너 탭으로 돌아오면 나타납니다.

- **할 수 있는 일** — 기록을 찾고 읽습니다. 쓰기를 허용하면 기록을 추가·수정하고 지원 단계와 준비 체크리스트도 바꿀 수 있습니다. 편집 화면과 같은 규칙으로 저장하며, 도구가 읽은 뒤 플래너에서 바뀐 기록은 덮어쓰지 않습니다.
- **할 수 없는 일** — 기록 삭제, 기업명 변경, 첨부 파일과 녹음 열기는 플래너에서 직접 합니다. 모의 면접 기록은 읽기만 합니다. Google에서 가져온 일정은 도구에 보이지 않습니다.
- **전송되는 정보** — 읽은 내용은 도구의 AI 서비스로 전송됩니다. 연락처·연봉 항목을 제외해도 메모와 면접 답변 등에 직접 적은 개인정보는 전달될 수 있습니다.
- **연결 관리** — 설정에서 마지막 사용 시각을 확인하고 연결을 해제합니다. 만료되거나 권한을 변경하려면 기존 연결을 해제하고 다시 만드세요. 0004 마이그레이션 적용 시 유효 기간이 없던 기존 토큰은 만료됩니다. D1에는 토큰의 SHA-256 해시만 저장합니다. 도구에 남은 설정은 `claude mcp remove career-planner`나 `codex mcp remove career-planner`로 지웁니다.

## 내 Cloudflare에 연결하기

각 사용자가 본인 Cloudflare 계정에 단독 배포하는 1인 소유자 구조입니다. [Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)가 앞단에서 로그인을 확인하고, Worker가 다시 한 번 `Cf-Access-Jwt-Assertion`의 RS256 서명·발급자·대상(AUD)·만료 시각·계정 이메일을 검증합니다. 배포 환경에서는 로컬 세션 발급 경로(`/api/session` POST·DELETE)와 인증 우회(Bypass) 경로를 열지 않습니다.

### 1. D1 데이터베이스와 R2 버킷 만들기

Cloudflare에 로그인한 뒤 저장소 두 개를 만듭니다.

```bash
npx wrangler login
npx wrangler d1 create career-planner
npx wrangler r2 bucket create career-planner-files
```

`d1 create` 출력에서 `database_id` 값을 확인합니다. Cloudflare 대시보드에서 R2가 처음이라면 먼저 활성화해야 합니다.

### 2. 배포 설정 파일 준비

예시 파일을 복사해 개인 배포 설정을 만듭니다. `wrangler.deploy.jsonc`는 `.gitignore`에 들어 있어 Git에 커밋되지 않습니다.

```bash
cp wrangler.deploy.example.jsonc wrangler.deploy.jsonc
```

`wrangler.deploy.jsonc`에서 다음 값을 본인 환경에 맞게 적습니다.

- `name` — 배포할 Worker 이름(예: `career-planner`). 기본 주소는 `https://<name>.<본인-서브도메인>.workers.dev`가 됩니다.
- `d1_databases[0].database_id` — 1단계에서 받은 D1 ID.
- `r2_buckets[0].bucket_name` — 1단계에서 만든 R2 버킷 이름.

`CF_ACCESS_TEAM_DOMAIN`과 `CF_ACCESS_AUD`를 모두 채우기 전에는 Worker가 모든 `/api/*`·`/mcp` 요청을 `403`으로 차단하므로, 주소를 먼저 확인하려고 한 번 배포해도 데이터가 열리지 않습니다.

### 3. Cloudflare Zero Trust에서 소유자 로그인 설정

1. [Cloudflare Zero Trust](https://one.dash.cloudflare.com/)에서 팀 도메인(`<팀-이름>.cloudflareaccess.com`)을 확인합니다. 로그인 수단은 기본 제공되는 [일회용 이메일 PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)이나 Google 로그인을 사용합니다.
2. **Access → Applications → Add an application → Self-hosted**를 선택합니다.
3. 애플리케이션 도메인에 `<name>.<본인-서브도메인>.workers.dev`(또는 연결한 커스텀 도메인)를 넣고 경로(Path)는 비워 사이트 전체를 보호합니다.
4. 정책(Policy)을 추가합니다.
   - **Action**: `Allow`
   - **Include**: `Emails` → 본인 이메일 주소만 입력
5. 애플리케이션을 저장한 뒤 Overview에서 **Application Audience (AUD) Tag**를 복사합니다.

### 4. Access 변수 등록과 배포

`wrangler.deploy.jsonc`의 `vars`를 채우고 배포합니다. 두 값은 비밀키가 아닙니다.

```jsonc
"vars": {
  "CF_ACCESS_TEAM_DOMAIN": "your-team.cloudflareaccess.com",
  "CF_ACCESS_AUD": "복사한-application-aud",
  "CF_ACCESS_EMAIL": "you@example.com"
}
```

- `CF_ACCESS_EMAIL`은 선택 사항입니다. 지정하면 Access 정책을 통과한 토큰이라도 해당 이메일(쉼표로 여러 개 가능)과 일치할 때만 Worker가 허용합니다.

```bash
npm run deploy
```

`npm run deploy`는 화면 빌드(`npm run build`), 원격 D1 마이그레이션(`npm run db:remote`), Worker 배포를 순서대로 실행합니다. 배포 주소에 접속해 Access 로그인을 마치면 시작 화면을 거치지 않고 플래너가 바로 열립니다. 사이드바 하단 계정 메뉴의 **로그아웃**은 Access 세션까지 함께 종료합니다.

### 5. 선택 기능 연결 (모의 면접 · Google 캘린더 · 외부 AI 도구)

비밀값은 설정 파일에 적지 않고 Worker Secret으로 등록합니다(Cloudflare 대시보드의 **Workers & Pages → 해당 Worker → Settings → Variables and Secrets**에서도 등록할 수 있습니다).

- **모의 면접 · 공고 분석 (OpenAI)**
  ```bash
  npx wrangler secret put OPENAI_API_KEY -c wrangler.deploy.jsonc
  ```
- **Google 캘린더 동기화**
  1. 배포된 플래너의 **설정 → Google 캘린더 연결 방법**에서 콜백 주소(`https://<배포-도메인>/api/google-calendar/callback`)를 복사해 Google Cloud OAuth 웹 클라이언트의 승인된 리디렉션 URI에 추가합니다.
  2. 두 Secret을 등록한 뒤 설정 화면에서 연결합니다. 배포 환경에서는 컴퓨터를 꺼 두어도 `wrangler.deploy.jsonc`의 Cron Trigger가 5분마다 자동 동기화를 실행합니다.
     ```bash
     npx wrangler secret put GOOGLE_CLIENT_ID -c wrangler.deploy.jsonc
     npx wrangler secret put GOOGLE_CLIENT_SECRET -c wrangler.deploy.jsonc
     ```
- **외부 AI 도구 연결 (`/mcp` 이중 인증)**
  외부 AI 도구는 브라우저로 로그인하지 않으므로 **Cloudflare Access 서비스 토큰**과 **플래너 연결 토큰**을 함께 확인합니다.
  1. Zero Trust의 **Access → Service Auth → Service Tokens**에서 새 서비스 토큰을 만들고, 한 번만 표시되는 `CF-Access-Client-Id`와 `CF-Access-Client-Secret`을 복사합니다.
  2. 3단계에서 만든 Access 애플리케이션에 정책을 하나 더 추가합니다.
     - **Action**: `Service Auth`
     - **Include**: `Service Token` → 방금 만든 토큰 선택
     - 같은 애플리케이션에 추가해도 Worker는 서비스 토큰으로 들어온 `/api/*` 요청(기록 삭제, 파일·녹음 열기, 토큰 발급 등)을 `403`으로 거부하고 `/mcp`만 허용합니다. `/mcp` 경로만 별도 Access 애플리케이션으로 분리했다면 그 애플리케이션의 AUD를 `vars.CF_ACCESS_MCP_AUD`에 추가하세요.
  3. 배포된 플래너의 **설정 → 외부 AI 도구 연결**에서 **연결 만들기**를 누르고, 서비스 토큰 ID·Secret을 입력칸에 넣은 뒤 생성된 Claude Code 명령 또는 Codex 설정을 복사해 등록합니다. 연결을 끊을 때는 플래너 설정에서 연결을 해제하거나 Zero Trust에서 서비스 토큰을 폐기하면 즉시 차단됩니다.

### 6. 기능 저장소와 개인 배포 저장소를 나누어 운영하기 (선택)

디자인과 기능 수정은 이 공개용 저장소에서 관리하고, 개인용 비공개 저장소에는 본인 연결 정보(`wrangler.jsonc`의 Worker 이름, 실제 `database_id`, R2 버킷 이름, `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`)만 두어 운영할 수 있습니다.

- 공개용 저장소의 새 버전을 가져온 뒤 개인용 저장소의 `main`에 푸시하면, Cloudflare **Workers Builds**가 빌드 명령(`npm run build`)과 배포 명령(`npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`)으로 스키마 반영과 배포를 자동 실행합니다.
- 빌드 API 토큰에는 해당 계정의 **D1 편집**과 **Workers 스크립트 편집** 권한만 부여합니다. OpenAI·Google 비밀키는 Git이 아니라 Worker Secret에 유지합니다.
- 하나의 배포를 여러 사람이 함께 쓰려면 D1·R2와 외부 계정 연결을 사용자별로 분리해야 하므로, 여러 사용자가 필요하면 각자 본인 Cloudflare 계정에 별도로 배포하세요.

## 데이터와 접근 범위

- **로컬 실행(`npm start`)** — 로컬 D1과 R2 데이터는 `.wrangler/state`에 저장합니다. 이 폴더를 지우면 저장 내용이 사라질 수 있습니다. 저장소를 공유할 때 작업 폴더 전체나 `.wrangler`, `.dev.vars`, `wrangler.deploy.jsonc`를 포함하지 마세요. 같은 컴퓨터의 사용자는 앱을 열어 로컬 세션을 만들 수 있으므로 다른 장치에 노출하거나 터널·포트 포워딩으로 공유하지 마세요.
- **Cloudflare 배포** — 기록과 첨부·녹음은 본인 Cloudflare 계정의 D1과 R2에 저장됩니다. 모든 브라우저 API는 Cloudflare Access 소유자 로그인을, `/mcp`는 Access 서비스 토큰과 플래너 연결 토큰을 모두 통과해야 열립니다.

## 검증

- `npm test`로 일정·검색·편집 규칙과 임시 Miniflare에서의 D1 저장, 충돌 처리, R2 첨부, 모의 Google 동기화, 외부 AI 도구의 요청을 검사합니다.
- `npm run build`로 TypeScript 검사와 Vite 빌드를 진행합니다. 의존성 라이선스는 `dist/third-party-licenses.md`에 생성됩니다.
- 빌드 후 `node tests/responsive.mjs`로 가상 기록을 사용해 한국어와 일본어 화면을 7가지 크기에서 검사합니다. 캡처와 검사 결과는 `.wrangler/responsive/`에 저장합니다.
- 빌드 후 `npm run e2e`로 두 탭의 갱신 및 저장 충돌, 한국어·일본어 화면과 모바일 너비, 모의 면접 등을 검사합니다. 테스트용 8792 포트가 비어 있어야 합니다. Chrome을 사용하며 자체 임시 저장소와 가상 마이크를 사용합니다.
- 빌드 후 `node tests/editor-browser.mjs`로 모의 API를 사용한 편집기 복구와 오류 처리 과정을 검사합니다.
- 빌드 후 `node tests/access-browser.mjs`로 Cloudflare Access 로그인 진입, 계정 메뉴, 외부 AI 도구 서비스 토큰 헤더 안내, 만료·권한 거부 화면을 검사합니다.

## 라이선스

Career Planner는 [MIT 라이선스](LICENSE)로 배포합니다. 빌드 결과에는 라이선스 전문이 `dist/LICENSE.txt`로 포함됩니다. 의존성과 폰트의 라이선스는 각각 `dist/third-party-licenses.md`와 `dist/fonts/*-LICENSE.txt`에서 확인할 수 있습니다.

## 커밋 및 빌드 보안

macOS와 Linux의 x64 또는 arm64 환경에서 Git, curl, tar, shasum을 준비하고 새로 복제한 저장소마다 다음 명령을 실행합니다.

```sh
sh scripts/secret-check.sh install
sh scripts/secret-check.sh scan
```

첫 명령은 버전과 SHA-256을 고정한 Gitleaks를 로컬 Git 훅 폴더에 설치합니다. 기존 사용자 훅이 있으면 설치를 중단합니다. 커밋 전에는 스테이징한 변경분을 검사하고, 두 번째 명령은 Git 인덱스에 들어 있는 파일 전체를 검사합니다. 검사 결과에서 비밀값은 가립니다. 실제 자격 증명이 커밋됐다면 먼저 폐기하고 새로 발급하세요.

의존성 설치 스크립트는 기본적으로 실행하지 않습니다. 잠금 파일 변경으로 설치 스크립트가 추가되면 패키지와 플랫폼별 동작을 검토하고 `package.json`의 `allowScripts`와 테스트를 함께 확인하세요. 배포 대상 플랫폼에 맞는 네이티브 바이너리를 받도록 선택 의존성을 포함해 `npm ci`를 실행하세요.

`main` 대상 PR과 `main` 푸시에서 GitHub Actions의 `Verify public planner`가 비밀정보 검사, 설치, 빌드, 단위 테스트, Access 화면 검사 및 브라우저 E2E를 실행합니다. 기여할 때는 별도 브랜치와 PR을 사용하세요.
