# Flow Story

Codex 개발 작업을 감지하고, 코드의 요청·응답과 사용자 화면 변화를 한 화면의 움직이는 데이터 흐름도로 설명하는 로컬 플러그인입니다.

## 폴더와 실행

- `server/`를 IntelliJ에서 Gradle 프로젝트로 엽니다. Project SDK와 Gradle JVM을 모두 Java 21로 지정한 뒤 `FlowStoryApplication`을 실행합니다. 기본 작업 디렉터리는 `server/`입니다.
- 터미널에서는 `cd server` 후 `JAVA_HOME=$(/usr/libexec/java_home -v 21) ./gradlew bootRun`으로 실행합니다. 서버 주소는 http://127.0.0.1:8080 입니다.
- `client/`를 VS Code에서 열고 `npm ci` 후 `npm run dev`로 실행합니다. 화면 주소는 http://127.0.0.1:5173 입니다.
- `plugin/`은 Codex 작업 시작, 도구 실행 후 변경, 작업 종료를 감지합니다. 첫 파일 변경 때 중간 설명을 요청하고 종료 때 최종 설명을 요청합니다.

현재 Node 20에 맞춰 Vite 6.4.6을 고정했습니다. 기존 Codex CLI 로그인으로 설명을 생성합니다. IntelliJ에서 node/codex를 찾지 못하면 PATH에 설치 경로를 추가하거나 `FLOW_STORY_NODE`, `CODEX_BIN`을 실행 환경변수로 지정하세요.

## 플러그인 설치

프로젝트 루트에서 `codex plugin marketplace add .`와 `codex plugin add flow-story@flow-story-desktop`을 실행합니다. 새 Codex 세션에서 `/hooks` 또는 설정의 Hooks를 열어 start/post/stop 스크립트를 검토하고 신뢰하세요. 플러그인을 업데이트하면 재검토가 필요합니다. 이미 설치한 이전 실험 플러그인은 이 프로젝트에서 비활성화해 중복 실행을 피합니다.

Spring과 Vue를 실행한 상태에서 이 프로젝트를 작업 폴더로 열고 Codex에 개발을 맡기면, 파일 변경 시 브라우저가 열리고 변경 상태가 약 1초 간격으로 갱신됩니다. 첫 변경 뒤 중간 흐름도를 만들고, 작업 종료 뒤 최종 흐름도로 교체합니다. Codex가 코드를 수정하지 않은 대화에는 화면이 열리지 않습니다. 플러그인은 변경된 소스 최대 8개, 파일당 12,000자까지 전송합니다. 작업 종료를 감지하며 기능 전체의 검증 완료 여부를 판정하지는 않습니다.

## API

- `GET /api/health` 서버 상태
- `POST /api/tasks` 작업 접수, HTTP 202 및 id/state/message/updatedAt 반환
- `GET /api/tasks/{id}` 생성 상태 조회
- `GET /api/tasks/latest` 가장 최근 설명 생성 상태, 대기 중에는 IDLE 반환
- `POST /api/activity` Codex 작업 중 변경 상태 전송
- `GET /api/activity/latest` 현재 작업 감지 상태
- `GET /api/stories/latest` 마지막으로 생성한 이야기, 없으면 HTTP 404

작업 요청은 requestId, root, prompt, changed 배열과 sourceContents 객체를 담습니다. 같은 requestId의 재전송은 기존 작업을 반환합니다. 생성 상태는 QUEUED → ANALYZING → READY 또는 FAILED로 바뀝니다. 생성 결과는 title, summary, scenes 배열과 evidence를 담습니다. scene에는 title, work, experience, kind, from, to, payload, explanation과 실제 이동 필드를 담은 data 배열이 있습니다.

## 로그인 데모와 보고 화면

- `demo-login/`은 Flow Story가 설명할 샘플 기능입니다. `cd demo-login && node server.mjs`로 실행해 http://127.0.0.1:3000 에서 로그인, 내 정보 조회, 15초 뒤 재발급을 직접 시험합니다. 데모 계정은 화면에 표시됩니다.
- http://127.0.0.1:5173 은 Flow Story의 한 화면 데이터 흐름도입니다. 왕복 화살표마다 이동하는 JSON 필드와 짧은 뜻을 보여주고, 「API 정보 보기」에서 원래 요청·응답 표기를 확인할 수 있습니다. 샘플 기능 화면과 별개입니다.
- Codex 자동 연결을 시험할 때는 `/Users/soeun/Desktop/Codex Hackathon`을 작업 폴더로 열고 `demo-login/` 코드를 실제로 수정해야 합니다. 훅을 신뢰하지 않았거나 다른 폴더에서 작업했다면 자동 감지가 실행되지 않습니다.
- 현재 훅은 도구 실행 직후 파일 변경 수를 즉시 알리고, 첫 변경에 중간 설명을 생성합니다. AI 설명은 수십 초 걸릴 수 있으므로 매 순간 완성된 흐름도가 갱신되는 방식은 아닙니다.

## 저장과 검증

DB 없이 작업 상태는 메모리, 마지막 이야기는 `server/data/story.json`에 저장합니다. 서버를 재시작해도 완성된 이야기는 다시 조회할 수 있습니다. 대기 작업과 실행 중인 작업 상태는 재시작하면 초기화됩니다. 실행 기록을 계측하지 않은 설명에는 ‘코드 기준’을 표시합니다.

서버 검증은 `JAVA_HOME=$(/usr/libexec/java_home -v 21) ./gradlew test`, 프론트 빌드 검증은 `npm run build`로 실행합니다. 기본 서버는 로컬 루프백으로 제한되어 있습니다. 공개 서비스 인증과 사용자별 데이터 관리가 필요한 단계에서는 별도 설계가 필요합니다.

브랜치는 `dev`, 원격은 https://github.com/soeunverse/codex-hackathon.git 입니다. 기존 공개 체험판은 https://flow-story-suwon.boxycello8.chatgpt.site 에 있습니다. 이번 client 변경은 로컬 개발용이며 해당 체험판은 이전 현장 결과를 재생합니다.
