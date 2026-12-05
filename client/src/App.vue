<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const story = ref(null);
const loaded = ref(false);
const task = ref({ state: 'IDLE' });
const activity = ref({ state: 'IDLE' });
const connectionError = ref('');
const activeMoment = ref(0);
const playing = ref(false);
const technicalOpen = ref(false);
const reducedMotion = ref(false);
let pollTimer;
let playTimer;
let disposed = false;
let storyFingerprint = '';

const scenes = computed(() => story.value?.scenes || []);
const moments = computed(() => {
  const groups = [];
  for (let i = 0; i < scenes.value.length; i += 1) {
    const current = scenes.value[i];
    const next = scenes.value[i + 1];
    const paired = current.kind === 'request' && next && ['response', 'result'].includes(next.kind);
    groups.push({ steps: paired ? [current, next] : [current], title: momentTitle(current, groups.length) });
    if (paired) i += 1;
  }
  return groups;
});
const actors = computed(() => {
  const names = [...new Set(scenes.value.flatMap((scene) => [scene.from, scene.to]).filter(Boolean))];
  const rank = (name) => /사용자/.test(name) ? 0 : /브라우저|화면|클라이언트/.test(name) ? 1 : /서버|API/.test(name) ? 2 : 3;
  return (names.length ? names : ['사용자', '브라우저', '서버']).sort((a, b) => rank(a) - rank(b));
});
const working = computed(() => activity.value.state === 'WORKING');
const generating = computed(() => ['QUEUED', 'ANALYZING'].includes(task.value.state));
const hasTokens = computed(() => scenes.value.some((scene) => /accessToken|refreshToken|액세스 토큰|리프레시 토큰/.test(`${scene.payload} ${scene.title}`)));
const headline = computed(() => /로그인/.test(story.value?.title || '') ? '로그인하면 무슨 일이 일어날까?' : story.value?.title || '개발 작업을 기다리고 있어요');
const statusText = computed(() => {
  if (connectionError.value) return connectionError.value;
  if (working.value) return activity.value.changedCount ? `Codex가 수정 중 · ${activity.value.changedCount}개 파일 감지` : 'Codex 작업 시작';
  if (generating.value) return '새 흐름을 그리는 중';
  if (task.value.state === 'FAILED') return '새 흐름 생성에 실패했어요';
  return story.value ? '최근 작업이 반영됐어요' : 'Codex 작업을 기다리는 중';
});
const emptyTitle = computed(() => {
  if (!loaded.value) return '작업을 확인하고 있어요';
  if (connectionError.value) return '연결을 확인해 주세요';
  if (task.value.state === 'FAILED') return '설명을 만들지 못했어요';
  if (working.value || generating.value) return '첫 번째 설명을 만들고 있어요';
  return '아직 설명할 작업이 없어요';
});
const emptyDescription = computed(() => {
  if (!loaded.value) return '';
  if (connectionError.value) return 'Flow Story 서버가 실행 중인지 확인해 주세요.';
  if (task.value.state === 'FAILED') return task.value.message || '잠시 후 다시 시도해 주세요.';
  if (working.value || generating.value) return 'Codex가 수정한 코드를 읽고 있어요. 잠시만 기다려 주세요.';
  return 'Codex에서 기능을 만들면 이곳에 데이터 흐름이 나타나요.';
});

function momentTitle(scene, index) {
  const text = `${scene.title} ${scene.payload}`;
  if (/\/api\/login/.test(text)) return '로그인하기';
  if (/\/api\/refresh/.test(text)) return '로그인 이어가기';
  if (/\/api\/me/.test(text) && /재시도|새 토큰|다시/.test(text)) return '내 정보 다시 보기';
  if (/\/api\/me/.test(text)) return index > 1 ? '내 정보 다시 보기' : '내 정보 확인하기';
  return scene.title.replace(/(요청|전송|결과)$/, '').trim() || scene.title;
}
function plainActor(name) {
  if (/사용자/.test(name)) return '나';
  if (/브라우저|클라이언트|화면/.test(name)) return '내 화면';
  if (/서버|API/.test(name)) return '앱 서버';
  return name;
}
function actorEmoji(name) {
  if (/사용자/.test(name)) return '🙂';
  if (/브라우저|클라이언트|화면/.test(name)) return '🖥️';
  if (/서버|API/.test(name)) return '🗄️';
  return '🌐';
}
function actorX(name) {
  const index = actors.value.indexOf(name);
  return (Math.max(0, index) + 0.5) * 800 / actors.value.length;
}
function movement(scene) {
  const from = actorX(scene.from);
  const to = actorX(scene.to);
  return { from, to, middle: (from + to) / 16 };
}
function plainMessage(scene) {
  const text = `${scene.title} ${scene.payload}`;
  if (/\/api\/login/.test(text)) return scene.kind === 'request' ? '이메일과 비밀번호' : '성공하면 토큰 2개 · 틀리면 오류';
  if (/\/api\/refresh/.test(text)) return scene.kind === 'request' ? '재발급용 토큰' : '새 토큰 2개';
  if (/\/api\/me/.test(text)) {
    if (scene.kind === 'request') return '로그인 확인 토큰';
    return scene.kind === 'result' ? '이름과 이메일 표시' : '내 정보 또는 만료 알림';
  }
  return scene.title;
}
function fieldsFor(scene) {
  if (scene.data?.length) return scene.data;
  const meanings = {
    email: '이메일', password: '[숨김]', accessToken: '짧은 출입증',
    refreshToken: '재발급권', expiresIn: '15초', refreshExpiresIn: '10분',
    Authorization: 'Bearer 토큰', user: '{id, name, email}', code: '오류 종류', message: '안내 문구',
  };
  const names = [...new Set((scene.payload.match(/\b(email|password|accessToken|refreshToken|expiresIn|refreshExpiresIn|Authorization|user|code|message)\b/g) || []))];
  return (names.length ? names : ['data']).slice(0, 5).map((key) => ({ key, value: meanings[key] || '전달값' }));
}
function endpointFor(scene) {
  return scene.payload.match(/\b(GET|POST|PUT|PATCH|DELETE)\s+\/[^\s|{}·]+/)?.[0] || '';
}
function responseGroups(scene) {
  const fields = fieldsFor(scene);
  const statuses = [...new Set(scene.payload.match(/\b[1-5]\d\d\b/g) || [])];
  const success = statuses.find((status) => status.startsWith('2'));
  const failure = statuses.find((status) => status.startsWith('4') || status.startsWith('5'));
  if (scene.kind === 'request') {
    const headers = fields.filter((field) => /^(Authorization|Cookie|Content-Type)$/i.test(field.key));
    const body = fields.filter((field) => !headers.includes(field));
    return [
      ...(body.length ? [{ label: `보내는 JSON${endpointFor(scene) ? ` · ${endpointFor(scene)}` : ''}`, fields: body, tone: 'request' }] : []),
      ...(headers.length ? [{ label: `요청 헤더${endpointFor(scene) ? ` · ${endpointFor(scene)}` : ''}`, fields: headers, tone: 'request' }] : []),
    ];
  }
  if (scene.kind === 'response' && success && failure && fields.some((field) => field.key === 'code')) {
    const errorFields = fields.filter((field) => ['code', 'message'].includes(field.key));
    const successFields = fields.filter((field) => !errorFields.includes(field));
    return [
      { label: `${success} 성공`, fields: successFields, tone: 'success' },
      { label: `${failure} 오류`, fields: errorFields, tone: 'error' },
    ].filter((group) => group.fields.length);
  }
  if (scene.kind === 'response') {
    return [{ label: `${success || failure || '응답'} · 돌아온 JSON`, fields, tone: failure && !success ? 'error' : 'success' }];
  }
  return [{ label: '화면에 표시', fields, tone: 'result' }];
}
function exampleValue(field, scene) {
  const value = String(field.value);
  if (/password|token|secret|api.?key/i.test(field.key)) return '[숨김]';
  if (field.key === 'Authorization' && /Bearer/i.test(scene.payload)) return 'Bearer [숨김]';
  if (field.key === 'expiresIn' || field.key === 'refreshExpiresIn') {
    const seconds = Number.parseInt(value, 10);
    if (Number.isFinite(seconds)) return seconds;
  }
  if (field.key === 'code' && value.includes(' 또는 ')) return value.split(' 또는 ')[0];
  return value;
}
function jsonText(fields, scene) {
  const object = Object.create(null);
  for (const field of fields) {
    const parts = field.key.split('.');
    let parent = object;
    for (const part of parts.slice(0, -1)) {
      if (!parent[part] || typeof parent[part] !== 'object') parent[part] = Object.create(null);
      parent = parent[part];
    }
    parent[parts.at(-1)] = exampleValue(field, scene);
  }
  return JSON.stringify(object, null, 2);
}
function meaningFor(field) {
  if (field.key === 'code' && String(field.value).includes(' 또는 ')) {
    return `오류 종류 · ${String(field.value).split(' 또는 ').slice(1).join(' 또는 ')}도 가능`;
  }
  const meanings = {
    email: '로그인할 계정', password: '본인 확인용', accessToken: '잠깐 쓰는 출입증',
    refreshToken: '새 출입증 교환권', expiresIn: '액세스 토큰 유효 시간(초)',
    refreshExpiresIn: '리프레시 토큰 유효 시간(초)', Authorization: '인증 정보를 담는 헤더',
    'user.id': '사용자 식별자', 'user.name': '화면에 보여줄 이름',
    'user.email': '계정 이메일', code: '오류 종류', message: '사용자 안내 문구',
  };
  return field.meaning || meanings[field.key] || '';
}
function stopPlayback() {
  clearInterval(playTimer);
  playing.value = false;
}
function playFlow() {
  if (playing.value) { stopPlayback(); return; }
  if (!moments.value.length) return;
  activeMoment.value = 0;
  if (reducedMotion.value) return;
  playing.value = true;
  playTimer = setInterval(() => {
    if (activeMoment.value >= moments.value.length - 1) { stopPlayback(); return; }
    activeMoment.value += 1;
  }, 2900);
}
async function readJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('서버 연결을 확인해 주세요');
  return response.json();
}
async function refresh() {
  try {
    const [nextTask, nextActivity, nextStory] = await Promise.all([
      readJson('/api/tasks/latest'), readJson('/api/activity/latest'), readJson('/api/stories/latest'),
    ]);
    if (disposed) return;
    task.value = nextTask || { state: 'IDLE' };
    activity.value = nextActivity || { state: 'IDLE' };
    connectionError.value = '';
    if (nextStory?.scenes?.length) {
      const fingerprint = JSON.stringify(nextStory);
      if (fingerprint !== storyFingerprint) {
        storyFingerprint = fingerprint;
        stopPlayback();
        activeMoment.value = 0;
        story.value = nextStory;
      }
    }
  } catch (error) {
    connectionError.value = error.message || 'Spring 서버를 실행해 주세요';
  } finally {
    if (!disposed) {
      loaded.value = true;
      pollTimer = setTimeout(refresh, 1000);
    }
  }
}
onMounted(() => {
  reducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  refresh();
});
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(pollTimer);
  stopPlayback();
});
</script>

<template>
  <div class="app-shell">
    <header v-if="story" class="app-header">
      <a class="brand" href="/"><span class="brand-mark">f</span><span>flow story</span></a>
      <span class="live-pill" :class="{ running: working || generating, error: connectionError }"><i></i>{{ statusText }}</span>
    </header>

    <main :class="{ 'main-empty': !story }">
      <div v-if="story" class="intro">
        <p class="intro-label">방금 만든 기능, 그림으로 이해하기</p>
        <h1>{{ headline }}</h1>
        <p>내 화면과 서버가 주고받는 것을 한눈에 볼 수 있어요.</p>
      </div>

      <section v-if="story" class="journey" aria-label="전체 데이터 흐름">
        <div class="journey-toolbar">
          <div><h2>전체 흐름 <span>{{ moments.length }}번의 왕복</span></h2><small>위에서 아래로 따라가 보세요</small></div>
          <div class="actions">
            <button class="quiet-button" type="button" :aria-pressed="technicalOpen" @click="technicalOpen = !technicalOpen">{{ technicalOpen ? '쉬운 설명 보기' : 'API 정보 보기' }}</button>
            <button class="play-button" type="button" @click="playFlow">{{ playing ? '멈추기' : '▶ 움직임 보기' }}</button>
          </div>
        </div>
        <p v-if="working || generating" class="updating">✨ Codex가 작업 중이에요. 새 그림이 준비되면 자동으로 바뀝니다.</p>
        <div class="actor-bar" :style="{ '--actor-count': actors.length }">
          <div class="actor-spacer"></div>
          <div class="actor-list">
            <div v-for="actor in actors" :key="actor" class="actor">
              <span class="actor-picture" aria-hidden="true">{{ actorEmoji(actor) }}</span>
              <strong>{{ plainActor(actor) }}</strong>
            </div>
          </div>
        </div>

        <div class="moment-list">
          <div v-for="(moment, number) in moments" :key="number" class="moment" :class="{ active: activeMoment === number }">
            <button class="moment-main" type="button" :aria-label="`${number + 1}번 ${moment.title}`" @click="activeMoment = number; stopPlayback()">
              <div class="moment-summary">
                <span class="moment-number">{{ number + 1 }}</span>
                <div><h3>{{ moment.title }}</h3></div>
              </div>
              <div class="moment-routes">
                <div v-for="(step, stepIndex) in moment.steps" :key="stepIndex" class="route" :class="step.kind">
                  <div v-for="(_, actorIndex) in actors" :key="actorIndex" class="lifeline" :style="{ left: `${(actorIndex + 0.5) * 100 / actors.length}%` }"></div>
                  <svg viewBox="0 0 800 52" preserveAspectRatio="none" aria-hidden="true">
                    <defs><marker :id="`arrow-${number}-${stepIndex}`" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="currentColor" stroke-width="2"/></marker></defs>
                    <line :x1="movement(step).from" y1="26" :x2="movement(step).to" y2="26" stroke="currentColor" stroke-width="3" stroke-linecap="round" :marker-end="`url(#arrow-${number}-${stepIndex})`" />
                    <circle :cx="movement(step).from" cy="26" r="5" fill="currentColor" />
                    <circle v-if="activeMoment === number && movement(step).from !== movement(step).to && !reducedMotion" :key="`${number}-${stepIndex}-${playing}`" :cx="movement(step).from" cy="26" r="8" fill="currentColor" class="packet"><animate attributeName="cx" :from="movement(step).from" :to="movement(step).to" dur="2.1s" repeatCount="indefinite"/></circle>
                  </svg>
                  <span class="route-label" :style="{ left: `${movement(step).middle}%` }">{{ plainMessage(step) }}</span>
                  <div class="object-variants" :class="{ split: responseGroups(step).length > 1 }">
                    <div v-for="group in responseGroups(step)" :key="group.label" class="data-object" :class="group.tone">
                      <div class="object-head"><span>{{ group.label }}</span><span>예시 데이터</span></div>
                      <pre class="json-code">{{ jsonText(group.fields, step) }}</pre>
                      <div v-if="group.fields.some((field) => meaningFor(field))" class="json-meaning">
                        <span v-for="field in group.fields.filter((item) => meaningFor(item))" :key="field.key"><code>{{ field.key }}</code> {{ meaningFor(field) }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </button>
            <div v-if="technicalOpen && activeMoment === number" class="technical-panel">
              <p>이 단계의 실제 API</p>
              <div v-for="(step, stepIndex) in moment.steps" :key="stepIndex" class="technical-line">
                <span>{{ step.kind === 'request' ? '보낼 때' : step.kind === 'response' ? '돌아올 때' : '화면에는' }}</span>
                <code>{{ step.payload }}</code>
                <small>{{ step.explanation }}</small>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section v-else class="empty-state" aria-live="polite">
        <div class="empty-brand" aria-label="Flow Story">
          <span class="brand-mark" aria-hidden="true">f</span>
          <strong>flow story</strong>
        </div>
        <h1>{{ emptyTitle }}</h1>
        <p v-if="emptyDescription">{{ emptyDescription }}</p>
        <span v-if="working || generating" class="empty-progress" aria-hidden="true"></span>
      </section>

      <div v-if="story && hasTokens" class="tiny-guide">
        <span>🔑 <b>액세스 토큰</b> 잠깐 쓰는 출입증</span>
        <span>🔄 <b>리프레시 토큰</b> 새 출입증을 받는 교환권</span>
      </div>
      <p v-if="story" class="evidence-note">코드에서 읽은 예상 흐름 · 실제 실행 검증과는 구분해요</p>
    </main>
  </div>
</template>
