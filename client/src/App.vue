<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

const story = ref(null);
const task = ref({ state: 'IDLE' });
const connectionError = ref('');
const index = ref(0);
const detailOpen = ref(false);
const playing = ref(false);
const packet = ref(null);
const connection = ref(null);
let pollTimer;
let playTimer;
let animation;
let disposed = false;
let storyFingerprint = '';
const scene = computed(() => story.value?.scenes[index.value]);
const busy = computed(() => ['QUEUED', 'ANALYZING'].includes(task.value.state));
const kindLabels = {
  setup: '이번에 연결한 것', request: 'REQUEST · 보내는 정보',
  response: 'RESPONSE · 돌아오는 정보', result: '사용자에게 생긴 변화',
};
const transferring = computed(() => {
  const item = scene.value;
  return item && item.from !== item.to && /서버/.test(item.from + item.to);
});
const returning = computed(() => transferring.value && /서버/.test(scene.value.from));

function stopPlayback() {
  clearInterval(playTimer);
  playing.value = false;
}
async function showScene(number) {
  index.value = number;
  detailOpen.value = false;
  await nextTick();
  if (disposed || !packet.value || !connection.value) return;
  animation?.cancel();
  const distance = Math.max(0, connection.value.clientWidth - packet.value.offsetWidth);
  const start = returning.value ? distance : 0;
  const end = returning.value || !transferring.value ? 0 : distance;
  animation = packet.value.animate([
    { transform: `translateX(${start}px)` },
    { transform: `translateX(${end}px)` },
  ], {
    duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 1800,
    fill: 'forwards', easing: 'ease-in-out',
  });
}
function navigate(number) {
  stopPlayback();
  showScene(number);
}
function togglePlayback() {
  if (playing.value) { stopPlayback(); return; }
  playing.value = true;
  showScene(0);
  playTimer = setInterval(() => {
    if (index.value === story.value.scenes.length - 1) { stopPlayback(); return; }
    showScene(index.value + 1);
  }, 4500);
}
async function refresh() {
  try {
    const response = await fetch('/api/tasks/latest', { cache: 'no-store' });
    if (!response.ok) throw new Error('서버 연결을 확인해 주세요.');
    task.value = await response.json();
    connectionError.value = '';
    if (busy.value) { stopPlayback(); return; }
    if (task.value.state === 'FAILED') return;
    const result = await fetch('/api/stories/latest', { cache: 'no-store' });
    if (result.status === 404) return;
    if (!result.ok) throw new Error('이야기를 불러올 수 없어요.');
    const next = await result.json();
    if (!next.scenes?.length) throw new Error('이야기의 장면을 확인해 주세요.');
    const fingerprint = JSON.stringify(next);
    if (fingerprint === storyFingerprint || disposed) return;
    storyFingerprint = fingerprint;
    stopPlayback();
    story.value = next;
    showScene(0);
  } catch (error) {
    connectionError.value = error.message || 'Spring 서버를 실행해 주세요.';
  } finally {
    if (!disposed) pollTimer = setTimeout(refresh, 2000);
  }
}
function resize() { if (scene.value) showScene(index.value); }
onMounted(() => { refresh(); window.addEventListener('resize', resize); });
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(pollTimer);
  stopPlayback();
  animation?.cancel();
  window.removeEventListener('resize', resize);
});
</script>

<template>
  <header>
    <a class="brand" href="/"><span class="brand-icon">f</span>flow story<span class="brand-tag">내 앱을 이해하는 시간</span></a>
    <span class="mode">CODEX → STORY</span>
  </header>
  <main>
    <section class="intro">
      <p class="eyebrow">작업 완료, 이제 이해할 차례</p>
      <h1>{{ busy ? '이번 작업의 이야기를 만들고 있어요' : story?.title || '내 앱에서는 무슨 일이 일어날까?' }}</h1>
      <p id="summary">{{ busy ? task.message : story?.summary || 'Codex에서 기능을 만들면, 데이터와 화면의 변화를 짧게 보여줘요.' }}</p>
      <p class="evidence">{{ busy ? '분석 중' : story?.evidence || '작업 대기 중' }}</p>
    </section>
    <section v-if="scene && !busy" class="player" aria-label="개발 흐름 이야기">
      <div class="player-top"><span>{{ index + 1 }} / {{ story.scenes.length }} 장면</span><span class="time-label">한 장면씩, 천천히</span></div>
      <div class="progress">
        <button v-for="(item, number) in story.scenes" :key="number" :class="{ active: number <= index }" :aria-label="`${number + 1}번째 장면 ${item.title}`" :aria-current="number === index ? 'step' : undefined" @click="navigate(number)"></button>
      </div>
      <div class="scene-head"><span class="scene-kicker">{{ kindLabels[scene.kind] }}</span><h2>{{ scene.title }}</h2><p id="work">{{ scene.work }}</p></div>
      <div class="stage" :class="{ response: returning, local: !transferring }">
        <div class="actor"><div class="screen"><div class="screen-top"><b></b><b></b><b></b></div><div class="screen-body"><span class="avatar">☺</span><span class="screen-line"></span><span class="screen-line short"></span></div></div><span>브라우저</span><small>사용자가 보는 화면</small></div>
        <div ref="connection" class="connection"><div class="lane"></div><button ref="packet" class="packet" :aria-expanded="detailOpen" @click="detailOpen = !detailOpen">{{ scene.payload }}</button><span class="route">{{ !transferring ? `${scene.from} → ${scene.to}` : returning ? 'Response' : 'Request' }}</span></div>
        <div class="actor"><div class="server"><div><i></i><span></span></div><div><i></i><span></span></div><div><i></i><span></span></div></div><span>앱 서버</span><small>요청을 처리하는 곳</small></div>
      </div>
      <div v-if="detailOpen" class="payload-detail"><strong>{{ scene.payload }}</strong><p>{{ scene.explanation }}</p></div>
      <div class="experience"><span>화면에서는</span><p>{{ scene.experience }}</p></div>
      <div class="controls"><button :disabled="index === 0" @click="navigate(index - 1)">이전 장면</button><button class="primary" @click="togglePlayback">{{ playing ? '일시 정지' : '전체 재생' }}</button><button :disabled="index === story.scenes.length - 1" @click="navigate(index + 1)">다음 장면</button></div>
    </section>
    <p class="footer-note" :class="{ error: connectionError || task.state === 'FAILED' }" role="status" aria-live="polite">{{ connectionError || task.message || '실제 개발 작업을 바탕으로 만든 이야기 · 데이터는 예시예요.' }}</p>
    <details class="about"><summary>이 이야기는 어떻게 만들어졌나요?</summary><p>Codex에 맡긴 작업과 변경된 코드를 읽고 구성해요. ‘코드 기준’은 구현에서 파악한 흐름을 뜻해요. 데이터는 이해를 위한 예시예요.</p></details>
  </main>
</template>
