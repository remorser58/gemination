[English](README.en.md) | [日本語](docs/i18n/README.ja.md) | **한국어** | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md)

# Gemination 제미네이션

Gemination은 Gemini와 내 컴퓨터를 연결합니다. Gemini 웹이나 코딩 도구에서 허용한 폴더의 파일을 읽고 고칠 수 있습니다. 반대로 터미널이나 앱에서 Gemini에 질문하려면 로컬 모델 API를 실행하세요. Windows, macOS, Linux에서 동작합니다.

<p align="center"><img src="gemini.webp" alt="Gemini" width="320"></p>

| 하고 싶은 일 | 시작할 곳 | 연결에 필요한 것 |
| --- | --- | --- |
| 화면에서 폴더와 권한을 관리하고 작업을 이어 가기 | [Studio 열기](#studio) | Bun |
| Codex, Claude Code, Gemini CLI, Cursor 등에서 PC 도구 쓰기 | [로컬 MCP 연결](#local-mcp) | 로컬 앱과 stdio |
| Gemini 웹 채팅에서 PC 파일 다루기 | [웹 커넥터 연결](#web-connector) | 맞춤 커넥터를 지원하는 계정과 HTTPS 주소 |
| 내 앱이나 터미널에서 Gemini 웹에 질문하기 | [모델 API 실행](#provider) | 게이트웨이와 로컬 API 키 |
| Google 관리형 에이전트에 작업을 맡기고 결과 조회하기 | [Gemini Agent 사용](#managed-agents) | Google API 키와 실행 권한 |

<a id="studio"></a>

## 설치하고 Studio 열기

[Git](https://git-scm.com/downloads)과 [Bun](https://bun.sh) 1.4 이상을 설치하세요. Windows에서는 PowerShell이나 명령 프롬프트에서 실행할 수 있습니다. 아래 명령은 저장소를 내려받고 의존성을 설치합니다. 이후 명령도 이 저장소 폴더에서 실행하세요.

```sh
git clone https://github.com/remorser58/gemination.git
cd gemination
bun install --frozen-lockfile
bun run gui
```

이미 저장소를 받았다면 운영체제에 맞는 실행 파일을 사용할 수 있습니다.

| 운영체제 | Studio | 터널과 폴더 선택 메뉴 |
| --- | --- | --- |
| Windows | `Start-Gemination-UI.bat` | `Start-Gemination.bat` |
| macOS | `Start-Gemination-UI.command` | `Start-Gemination.command` |
| Linux | `./start-ui.sh` | `./start.sh` |

Studio에서 **작업할 프로젝트 폴더만** 선택하세요. 처음에는 쓰기와 셸을 모두 끄고 파일 목록부터 확인하세요. 쓰기와 셸 권한은 서로 독립적입니다. 셸을 허용하면 명령이 파일을 변경하거나 작업 폴더 밖에 접근할 수 있습니다.

Studio는 이 컴퓨터에서만 열립니다. 실행 화면에 표시된 주소를 사용하세요. 연결 상태, 승인 요청, 파일 변경 기록과 최근 도구 호출을 확인할 수 있습니다. 마지막 작업 폴더와 Gemini 채팅 주소는 설정 프로필별로 저장됩니다. 잘못 연결했다면 Studio에서 토큰을 모두 폐기하고 터널을 끄세요.

<a id="local-mcp"></a>

## 로컬 앱에 PC 도구 연결

MCP는 앱이 Gemination에 파일 읽기와 같은 작업을 요청하는 규약입니다. 같은 컴퓨터의 앱은 표준 입출력인 `stdio`로 연결합니다. 외부 주소와 Google 웹 커넥터가 필요 없습니다.

1. `bun run setup`에서 작업 폴더와 권한을 정합니다. 이미 설정했다면 `bun run config get`으로 확인하세요.
2. 아래 예시는 Codex를 연결합니다. `codex` 자리에 사용하는 앱 이름을 넣으세요.

```sh
bun run connect status
bun run connect codex
```

3. 앱을 재시작하거나 MCP 설정을 다시 불러옵니다. 채팅에서 “Gemination의 `local_info`로 허용된 폴더와 권한을 확인하고 첫 폴더의 파일 목록을 보여 줘”라고 요청하세요. 실제로 선택한 경로와 권한이 나오면 연결된 것입니다.

| 앱 | `connect`에 넣을 이름 |
| --- | --- |
| Gemini CLI, Claude Code, Codex, OpenCode | `gemini-cli`, `claude`, `codex`, `opencode` |
| Google Antigravity, Oh My Pi | `agy`, `omp` |
| Claude Desktop, Cursor | `claude-desktop`, `cursor` |

다른 앱에서는 `bun run connect snippet`이 출력한 JSON을 MCP 설정에 넣으세요. 연결을 지우려면 `bun run connect remove codex`처럼 앱 이름을 지정합니다. 저장소를 옮겼다면 같은 앱에 `connect`를 다시 실행해 경로를 갱신하세요.

직접 프로세스를 시작하는 MCP 클라이언트는 다음 명령을 쓸 수 있습니다. `.`은 명령을 실행하는 폴더입니다. 앱이 다른 폴더에서 시작하면 프로젝트의 절대 경로를 지정하세요. 터미널에서 실행하면 JSON-RPC 입력을 기다립니다.

```sh
bun run src/cli.ts stdio --root . --read-only --no-shell
```

### PC 도구와 권한

일반 연결에서 `tools/list`로 현재 도구 목록을 조회할 수 있습니다. 실제로 가능한 작업은 `local_info`에 표시되는 권한과 폴더에 따라 달라집니다.

| 작업 | 도구 |
| --- | --- |
| 허용 폴더와 기능 확인 | `local_info` |
| 목록, 텍스트, 이미지, 검색, Git 상태와 변경 확인 | `list_directory`, `read_file`, `read_image`, `search_files`, `git_inspect` |
| 파일 작성, 부분 수정, 되돌리기, 휴지통 이동, 이름이나 위치 변경 | `write_file`, `edit_file`, `undo_file`, `trash_file`, `move_file` |
| Gemini 대화에서 생성한 이미지를 쓰기 가능한 폴더에 저장 | `fetch_chat_images` |
| 명령 실행과 백그라운드 프로세스 관리 | `run_command`, `start_process`, `poll_process`, `wait_process`, `stop_process`, `list_processes` |
| 계정 상태, 사용 가능 시점, 작업 인계 | `accounts_status`, `accounts_wait_ready`, `work_context` |

긴 작업은 `start_process`가 반환한 ID로 `wait_process`를 호출하세요. `fetch_chat_images`에는 해당 대화에 접근할 수 있는 Aside 또는 로컬 Chromium 디버깅 연결이 필요합니다.

신뢰하는 로컬 앱에서 여러 도구를 코드로 묶으려면 `stdio --code-mode`를 사용합니다. 이때 앱에는 `search_tools`와 `execute_code`가 보입니다. 쓰기와 셸이 허용된 작업 폴더가 필요합니다. 외부 HTTP 연결에서는 사용할 수 없습니다.

<a id="web-connector"></a>

## Gemini 웹에서 PC 도구 연결

[Gemini 웹](https://gemini.google.com/)에서 맞춤 커넥터를 추가할 수 있는지 먼저 확인하세요. 계정, 지역, 언어, 조직 정책에 따라 메뉴가 보이지 않을 수 있습니다. 이 경우 [로컬 앱 연결](#local-mcp)로 같은 PC 도구를 쓸 수 있습니다.

1. `bun run up`에서 터널을 선택합니다. 처음 연결할 때는 승인할 폴더와 권한도 확인하세요.
2. Gemini의 **맞춤설정 → 커넥터 → 맞춤 추가**에서 Studio나 터미널에 표시된 `https://…/mcp` 주소를 입력합니다. 동적 클라이언트 등록을 지원하면 Client ID와 Client Secret을 비워 둡니다.
3. OAuth 승인 페이지에서 요청한 클라이언트와 주소를 확인합니다. 내 컴퓨터에 표시된 승인 코드를 **승인 페이지에만** 입력합니다. 코드나 API 키를 채팅에 붙여 넣지 마세요.
4. 채팅에서 `local_info`를 호출하고 Studio의 최근 호출 기록을 확인합니다. 도구를 쓰는 동안 서버와 터널이 실행 중이어야 합니다.

| 연결 방식 | 실행 명령 | 주소와 운영 조건 |
| --- | --- | --- |
| Tailscale Funnel | `bun run start:tailscale` | Tailscale 로그인과 Funnel 권한이 필요합니다. 같은 장비의 HTTPS 주소를 다시 쓸 수 있습니다. |
| Cloudflare Quick Tunnel | `bun run start:quick` | `cloudflared`가 임시 주소를 만듭니다. 주소가 바뀌면 커넥터도 갱신하세요. |
| 직접 관리하는 HTTPS | `bun run src/cli.ts serve --tunnel none --public-url https://mcp.example.org` | 예시 주소를 본인 도메인으로 바꾸고 HTTPS 프록시를 MCP 서버에 연결하세요. |
| 로컬에서만 HTTP 사용 | `bun run serve:local` | 외부 터널을 열지 않습니다. |

외부 프록시는 MCP와 OAuth가 있는 서버로만 연결하세요. 기본 MCP 포트는 `3847`, Studio 포트는 `3848`입니다. 사용 중인 포트가 있으면 실행 로그의 주소를 확인하세요. **Studio는 외부에 공개하지 마세요.**

<a id="provider"></a>

## Gemini 웹을 모델 API로 사용

앱이 Gemination에 질문을 보내고 답을 받는 방식입니다. `bun run connect codex`는 Codex에 PC 도구를 등록합니다. `bun run provider connect codex --write`는 Codex가 사용할 모델 서버를 등록합니다. 필요한 쪽만 설정하세요.

<a id="aside-없이-chromeedgebravechromium으로-실행"></a>

### Aside 없이 Chrome·Edge·Brave·Chromium으로 실행

브라우저 게이트웨이를 빌드하려면 [Go](https://go.dev/dl/) 1.23 이상이 필요합니다. 첫 실행과 게이트웨이 소스 업데이트 후에 빌드하세요. `--profile`이나 `--config-dir`을 쓴다면 빌드, 로그인, 실행에 같은 값을 지정합니다.

```sh
bun run provider build-browser
bun run provider login --browser chrome
```

전용 창에서 사용할 Google 계정 하나에 직접 로그인한 뒤 **전용 브라우저를 완전히 종료**하세요. Edge, Brave, Chromium을 쓰려면 두 번째 명령과 서버 실행 명령에서 `chrome`을 각각 `edge`, `brave`, `chromium` 중 하나로 바꿉니다.

서버용 터미널에서 `GEMINATION_GOOGLE_ACCOUNT`에 로그인한 이메일을 지정하세요. `GEMINATION_PROVIDER_API_KEY`에는 직접 만든 임의의 긴 로컬 키를 넣습니다. 아래 명령은 키를 화면에 표시하거나 명령 기록에 남기지 않고 입력받습니다.

**Windows PowerShell**

```powershell
$env:GEMINATION_GOOGLE_ACCOUNT = Read-Host 'Google 계정 이메일'
$env:GEMINATION_PROVIDER_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host '로컬 API 키' -AsSecureString)).Password
bun run provider serve --browser chrome
```

**macOS와 Linux의 Bash**

```bash
read -r -p 'Google 계정 이메일: ' GEMINATION_GOOGLE_ACCOUNT
read -r -s -p '로컬 API 키: ' GEMINATION_PROVIDER_API_KEY
printf '\n'
export GEMINATION_GOOGLE_ACCOUNT GEMINATION_PROVIDER_API_KEY
bun run provider serve --browser chrome
```

두 번째 터미널에 **같은 로컬 키**를 설정한 뒤 `bun run status --json`을 실행하세요. 계정 이메일은 서버에만 필요합니다. 모델과 기능이 표시되면 [CLI로 질문](#cli)할 수 있습니다.

- 실행 파일을 자동으로 찾지 못하면 `--browser-bin` 또는 `GEMINATION_CHROME_BIN`으로 지정하세요. 전용 폴더는 `--browser-profile-dir` 또는 `GEMINATION_BROWSER_PROFILE_DIR`로 지정합니다. 명령행 옵션이 환경 변수보다 우선합니다.
- 로그인 데이터는 MCP에 허용한 폴더 밖에 두세요. 평소 사용하는 브라우저 프로필을 지정하거나 쿠키를 복사하지 마세요. Windows에서는 기존 빈 폴더도 거부할 수 있습니다. 새 경로를 지정하면 Gemination이 전용 권한으로 만듭니다.
- `--headless`는 로그인 후 `provider serve`에서만 사용하세요. 추가 인증이 필요하면 서버를 멈추고 같은 설정으로 `provider login`을 다시 실행합니다. [브라우저별 제약과 복구 방법](docs/release-notes-chromium.md)을 참고하세요.

### 다른 연결 방식 선택

| 방식 | 설정과 실행 |
| --- | --- |
| 로그인된 Aside | 브라우저 게이트웨이를 빌드합니다. `GEMINATION_ASIDE_PROFILE`에 프로필 ID를, `GEMINATION_GOOGLE_ACCOUNT`에 해당 이메일을 지정합니다. `--browser`와 `GEMINATION_BROWSER`를 비우고 `bun run provider serve`를 실행하세요. 실행 파일은 `GEMINATION_ASIDE_BIN`으로 지정할 수 있습니다. |
| ego lite | macOS와 Windows에서 `--browser ego-lite`와 전용 프로필 경로를 사용합니다. |
| ABKit | `--browser abkit`을 사용합니다. `--browser-bin`은 ABHost, `--browser-profile-dir`은 ABKit 데이터 폴더입니다. 프로필은 `GEMINATION_ABKIT_PROFILE`로 지정합니다. |
| 기본 외부 게이트웨이 | 브라우저, Aside, 계정 바인딩을 설정하지 않고 로컬 API 키만 지정해 `bun run provider serve`를 실행합니다. 운영체제와 CPU에 맞는 `gemini-web2api-go` 실행 파일을 내려받아 검증합니다. 관리 화면을 쓸 때는 `GEMINATION_PROVIDER_ADMIN_TOKEN`에 별도 값을 지정하세요. |

<a id="cli"></a>

### 터미널에서 질문하고 대화 이어 가기

서버가 켜진 상태에서 클라이언트용 터미널을 사용합니다. 아래는 브라우저 게이트웨이 예시입니다. 연결 확인 후 실제 질문을 보내면 계정의 사용량이 차감될 수 있습니다.

```sh
bun run status --json
bun run ask "이 문장을 영어로 번역해 줘. 회의는 내일 오전입니다."
bun run ask -s project-notes "다음 회의의 안건은 배포 일정이야."
bun run ask -s project-notes "아까 말한 안건으로 회의 제목을 지어 줘."
bun run repl
```

`-f`는 UTF-8 파일 내용을 질문에 첨부하고 `-o`는 답변을 파일로 저장합니다. 전송 전에 파일에 비밀 정보가 없는지 확인하세요. `-m`으로 고를 모델 ID는 `status --json`에서 확인합니다. 대화형 모드에서는 `/model`, `/account`, `/session`, `/status`, `/new`, `/exit`를 사용할 수 있습니다.

어느 폴더에서나 쓰려면 `bun run install-cli --json`을 실행하고 출력된 설치 폴더를 `PATH`에 추가하세요. Windows에는 `gemi.cmd`와 `gemination.cmd`가 설치됩니다. 이후 `gemi status --json`과 `gemi ask`를 쓸 수 있습니다. 제거할 때는 `bun run install-cli --uninstall`을 실행합니다. [CLI 옵션과 종료 코드](skills/gemination-cli/SKILL.md)에 자동화 예시가 있습니다.

Windows의 `.cmd` 명령에 `%TEMP%` 같은 문구를 인수로 넘기면 `cmd.exe`가 실제 환경 변수 값으로 바꿀 수 있습니다. 문구를 그대로 보내려면 저장소 폴더에서 PowerShell로 `bun .\src\cli.ts ask '%TEMP%의 의미는?'`을 실행하세요. 여러 줄이나 특수문자가 섞인 질문은 UTF-8 표준 입력으로 `bun .\src\cli.ts ask -`에 전달하세요.

### API와 코딩 도구 연결

브라우저 게이트웨이의 기본 주소는 `http://127.0.0.1:8083/v1`입니다. `--port`로 변경할 수 있습니다. 클라이언트에서는 `--base-url` 또는 `GEMINATION_PROVIDER_BASE_URL`로 주소를 지정합니다.

| 목적 | 경로 또는 명령 |
| --- | --- |
| 지원 기능과 모델 확인 | `GET /v1/capabilities`, `GET /v1/models` |
| OpenAI 호환 요청 | `POST /v1/chat/completions`, `POST /v1/responses` |
| Anthropic 호환 요청 | `POST /v1/messages`, `POST /v1/messages/count_tokens` |
| 관리형 세션에 새 메시지 추가 | `POST /v1/sessions/{session}/chat/completions` |
| 클라이언트 연결 방법 확인 | `bun run provider connect` |
| 격리된 설정으로 앱 실행 | `bun run provider launch codex` |
| Oh My Pi에 모델 등록 | `bun run provider omp` |
| 모델 호출을 MCP 도구로 제공 | `bun run provider mcp-stdio` |
| Claude Code와 Antigravity의 비동기 작업 연동 확인 | `bun run provider relay status` |

브라우저 게이트웨이의 OpenAI 호환 요청에는 `Authorization: Bearer` 뒤에 로컬 API 키를 보냅니다. 같은 작업을 재시도할 때는 `Idempotency-Key`와 요청 본문을 유지하세요. 전송 여부가 불분명하면 새 키로 다시 보내기 전에 기존 작업 상태를 확인합니다. 스트리밍, 함수 호출, 구조화된 출력, 응답 재사용과 제한은 [브라우저 API 명세](docs/provider-contract.md)를 참고하세요. 기본 외부 게이트웨이는 지원 범위가 다릅니다.

### 여러 계정과 로컬 기억

- **웹 프로필**은 `bun run profiles discover`로 찾고 `bun run profiles status --json`으로 상태를 봅니다. `profiles add`, `attach`, `open`으로 계정을 연결합니다. `work_context`에 진행 상황과 열어 둔 파일을 남기면 계정을 바꾼 뒤 작업을 이어 갈 수 있습니다. 계정 선택 코어를 직접 빌드하려면 Rust와 Cargo를 설치한 뒤 `bun run core:build`를 실행하세요.
- **API 계정 풀**은 [설정 예시](docs/provider-pool.example.json)를 복사해 계정별 브라우저, 전용 폴더, 프록시를 지정합니다. 단일 계정 환경 변수와 함께 쓰지 마세요. `provider validate --pool`로 설정을 확인하고 `provider login --pool`에 `--account`를 지정해 로그인한 뒤 `provider serve --pool`로 실행합니다. 세 명령 모두 `--pool` 뒤에 같은 파일 경로를 넣습니다. `bun run provider pool-status`에서 대기 사유를 확인하세요. [계정 풀 운영 안내](docs/provider-pool.md)
- **로컬 기억**은 관리형 세션의 기록을 로컬에 저장하고 관련 내용을 다시 찾습니다. 일반 Chat Completions에서는 호출자가 대화 이력을 보냅니다. 세션 ID는 인증 수단이 아닙니다. OMP의 저널 동기화, 기억 검색과 복구는 [로컬 기억과 세션 안내](docs/local-memory.md)에 설명되어 있습니다.

<a id="managed-agents"></a>

## Google 관리형 에이전트 사용

Google API를 사용하는 별도 기능입니다. `GEMINI_API_KEY`에는 Google 키를 넣습니다. 유료 실행은 비용을 확인한 후 `GEMINATION_AGENTS_ALLOW_PAID=1`로 허용하세요. 로컬 API 서버에는 Google 키와 다른 `GEMINATION_AGENTS_API_KEY`가 필요합니다.

서버의 기본 에이전트를 바꾸려면 `agents list`에서 ID를 확인한 뒤 **서버를 실행할 터미널에서** `GEMINATION_AGENT_ID`를 설정하세요. `agents serve`를 시작하기 전에 설정해야 합니다.

```sh
bun run src/cli.ts agents templates
bun run src/cli.ts agents list
bun run src/cli.ts agents serve
```

기본 주소는 `http://127.0.0.1:8084/v1`입니다. 두 번째 터미널에는 서버와 같은 `GEMINATION_AGENTS_API_KEY`를 설정하고 `bun run status --agent --json`으로 연결을 확인하세요.

- 서버 기본값을 쓰려면 `bun run ask --agent "질문"`을 실행하세요.
- 이번 요청에만 다른 에이전트를 쓰려면 `bun run ask --agent -m "gemini-agents:<agent-id>" "질문"`에서 `<agent-id>`를 실제 ID로 바꾸세요.

비동기 실행은 `agents run`이 반환한 ID를 보관하세요. `agents status`와 `agents cancel`에 같은 ID를 사용합니다. `--local-mcp`로 내 PC 도구를 제공하려면 외부에서 접근할 수 있는 HTTPS MCP 주소와 권한 설정이 필요합니다. [에이전트 실행과 Bot Hub 연결](docs/agent-track.md)에서 비용, 승인, 취소 조건을 확인하세요.

## 운영과 문제 해결

기본 설정 폴더는 사용자 홈 아래 `.config/gemination`입니다. `--profile`로 설정을 분리하거나 `--config-dir`로 저장 위치를 지정하세요. 두 옵션은 함께 쓸 수 없습니다. Windows에서는 개인 폴더의 접근 권한을 확인합니다. 다른 사용자에게 공개된 폴더나 연결 지점을 사용하면 시작이 거부될 수 있습니다.

| 증상 또는 작업 | 확인할 내용 |
| --- | --- |
| 실행 파일을 찾지 못함 | 새 터미널에서 `bun --version`, `bun run doctor`를 실행합니다. Git, 검색 도구, 터널, 포트와 폴더 상태를 확인합니다. |
| 앱에서 이전 폴더가 보임 | `bun run config get`과 `bun run connect status`를 확인하고 앱의 MCP 서버를 다시 시작합니다. |
| 파일 읽기만 허용 | `bun run config read-only on`과 `bun run config shell off`를 함께 적용합니다. 추가 참조 폴더는 `config add-readonly-root`로 등록합니다. |
| 웹 연결 승인 코드를 잃음 | `bun run credentials --rotate-pin`으로 새 코드를 발급합니다. 기존 OAuth 토큰을 모두 폐기하려면 `bun run revoke`를 실행합니다. |
| 모델 API에서 인증 거부 | 서버와 클라이언트의 키, 주소, 웹 또는 에이전트 선택을 맞춥니다. Google 로그인과 로컬 API 인증을 각각 확인합니다. |
| 로그인할 때 자동 시작 | `bun run service:install`로 등록하고 `bun run service:status`로 확인합니다. 중지하고 등록을 해제하려면 `bun run service:uninstall`을 실행합니다. |

자동 시작에는 macOS의 LaunchAgent, Linux의 `systemd --user`, Windows 시작프로그램 폴더의 `.vbs` 파일을 사용합니다. Windows에서는 Windows Script Host와 VBScript가 모두 켜져 있어야 합니다. 설치하면 서비스를 시작하거나 다시 시작합니다. 등록만 하려면 `--no-load`를 추가하세요. 서비스 설정 전에 사용할 터널과 허용 폴더를 확인하세요.

## 개발과 관련 프로젝트

[기여 안내](CONTRIBUTING.md)에는 운영체제별 테스트 조건과 빌드 명령이 있습니다. [내부 구조](docs/architecture.md), [Studio 설계](docs/design.md), [보안 문제 신고](SECURITY.md), [MIT 라이선스](LICENSE)도 참고하세요.

같은 자동화 시리즈의 [Duetomation](https://github.com/remorser58/Duetomation), [Musemation](https://github.com/remorser58/Musemation), [Dotomation](https://github.com/remorser58/Dotomation), [Keyrimation](https://github.com/remorser58/Keyrimation), [Birdomation](https://github.com/remorser58/Birdomation), [Picklimation](https://github.com/remorser58/Picklimation), [Modutomation](https://github.com/remorser58/Modutomation)도 함께 개발합니다.
