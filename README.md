# Flow Story

Codex의 개발 작업이 끝나면 요청·응답과 화면 변화를 애니메이션으로 설명하는 로컬 플러그인입니다.

## 폴더와 실행

- `server/`를 IntelliJ에서 Gradle 프로젝트로 엽니다. Project SDK와 Gradle JVM을 모두 Java 21로 지정한 뒤 `FlowStoryApplication`을 실행합니다. 기본 작업 디렉터리는 `server/`입니다.
- 터미널에서는 `cd server` 후 `JAVA_HOME=$(/usr/libexec/java_home -v 21) ./gradlew bootRun`으로 실행합니다. 서버 주소는 http://127.0.0.1:8080 입니다.
- `client/`를 VS Code에서 열고 `npm ci` 후 `npm run dev`로 실행합니다. 화면 주소는 http://127.0.0.1:5173 입니다.
- `plugin/`은 Codex의 작업 시작·종료를 감지하고 Spring에 설명 생성을 요청합니다.

현재 Node 20에 맞춰 Vite 6.4.6을 고정했습니다. 기존 Codex CLI 로그인으로 설명을 생성합니다. IntelliJ에서 node/codex를 찾지 못하면 PATH에 설치 경로를 추가하거나 `FLOW_STORY_NODE`, `CODEX_BIN`을 실행 환경변수로 지정하세요.

## 플러그인 설치

프로젝트 루트에서 `codex plugin marketplace add .`와 `codex plugin add flow-story@flow-story-desktop`을 실행합니다. 새 Codex 세션에서 `/hooks` 또는 설정의 Hooks를 열어 start/stop 스크립트를 검토하고 신뢰하세요. 이미 설치한 이전 실험 플러그인은 이 프로젝트에서 비활성화해 중복 실행을 피합니다.

Spring과 Vue를 실행한 상태에서 Codex에 실제 개발 작업을 맡기면 작업 종료 후 설명이 생성됩니다. 브라우저는 세션당 처음 한 번 열리고, 이후에는 같은 화면의 상태와 이야기가 갱신됩니다. 플러그인은 변경된 소스 최대 8개, 파일당 12,000자까지 전송합니다. 작업 종료를 감지하며 기능 전체의 검증 완료 여부를 판정하지는 않습니다.

## API

- `GET /api/health` 서버 상태
- `POST /api/tasks` 작업 접수, HTTP 202 및 id/state/message/updatedAt 반환
- `GET /api/tasks/{id}` 생성 상태 조회
- `GET /api/tasks/latest` 가장 최근 작업 상태, 대기 중에는 IDLE 반환
- `GET /api/stories/latest` 마지막으로 생성한 이야기, 없으면 HTTP 404

작업 요청은 requestId, root, prompt, changed 배열과 sourceContents 객체를 담습니다. 같은 requestId의 재전송은 기존 작업을 반환합니다. 생성 상태는 QUEUED → ANALYZING → READY 또는 FAILED로 바뀝니다. 생성 결과는 title, summary, scenes 배열과 evidence를 담습니다. scene에는 title, work, experience, kind, from, to, payload, explanation이 있습니다.

## 저장과 검증

DB 없이 작업 상태는 메모리, 마지막 이야기는 `server/data/story.json`에 저장합니다. 서버를 재시작해도 완성된 이야기는 다시 조회할 수 있습니다. 대기 작업과 실행 중인 작업 상태는 재시작하면 초기화됩니다. 실행 기록을 계측하지 않은 설명에는 ‘코드 기준’을 표시합니다.

서버 검증은 `JAVA_HOME=$(/usr/libexec/java_home -v 21) ./gradlew test`, 프론트 빌드 검증은 `npm run build`로 실행합니다. 기본 서버는 로컬 루프백으로 제한되어 있습니다. 공개 서비스 인증과 사용자별 데이터 관리가 필요한 단계에서는 별도 설계가 필요합니다.

브랜치는 `dev`, 원격은 https://github.com/soeunverse/codex-hackathon.git 입니다. 기존 공개 체험판은 https://flow-story-suwon.boxycello8.chatgpt.site 에 있습니다. 이번 client 변경은 로컬 개발용이며 해당 체험판은 이전 현장 결과를 재생합니다.
