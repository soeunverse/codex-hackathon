const byId = (id) => document.getElementById(id);
const form = byId('login-form');
const fields = byId('login-fields');
const email = byId('email');
const password = byId('password');
const fillDemo = byId('fill-demo');
const loginResult = byId('login-result');
const loadProfile = byId('load-profile');
const resetSession = byId('reset-session');
const sessionState = byId('session-state');
const accessState = byId('access-state');
const refreshState = byId('refresh-state');
const activity = byId('activity');

const clock = new Intl.DateTimeFormat('ko-KR', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

let session = null;
let busy = false;

async function request(path, options) {
  try {
    const response = await fetch(path, options);
    const data = await response.json().catch(() => ({}));
    return { status: response.status, data };
  } catch {
    return { status: 0, data: { message: '서버에 연결할 수 없습니다.' } };
  }
}

function post(path, data) {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

function getProfile() {
  return request('/api/me', { headers: { Authorization: `Bearer ${session.accessToken}` } });
}

function setLoginResult(text, tone) {
  loginResult.textContent = text;
  loginResult.dataset.tone = tone;
}

function record(title, endpoint, status, tone) {
  const item = document.createElement('li');
  const time = document.createElement('time');
  const now = new Date();
  time.dateTime = now.toISOString();
  time.textContent = clock.format(now);

  const detail = document.createElement('div');
  const label = document.createElement('strong');
  label.textContent = title;
  detail.append(label);
  if (endpoint) {
    const route = document.createElement('code');
    route.textContent = endpoint;
    detail.append(route);
  }

  const outcome = document.createElement('span');
  outcome.className = 'activity-status';
  outcome.textContent = status;
  outcome.dataset.tone = tone;
  item.append(time, detail, outcome);
  byId('activity-empty').hidden = true;
  activity.prepend(item);
  if (activity.children.length > 30) activity.lastElementChild.remove();
}

function recordFailure(title, endpoint, response) {
  const message = response.data.message;
  record(message ? `${title} · ${message}` : title, endpoint, response.status || '연결 오류', 'error');
}

function showProfile(user) {
  byId('profile-details').hidden = !user;
  const empty = byId('profile-empty');
  empty.hidden = Boolean(user);
  empty.textContent = session ? '조회 결과가 여기에 표시됩니다.' : '로그인하면 이름과 이메일을 확인할 수 있습니다.';
  byId('profile-name').textContent = user?.name ?? '';
  byId('profile-email').textContent = user?.email ?? '';
}

function renderButtons() {
  fields.disabled = busy || Boolean(session);
  fillDemo.disabled = fields.disabled;
  loadProfile.disabled = busy || !session;
  resetSession.disabled = loadProfile.disabled;
}

function secondsRemaining(expiration, now) {
  return Math.max(0, Math.ceil((expiration - now) / 1000));
}

function showCountdown(element, seconds) {
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  const duration = minutes > 0 ? `${minutes}분 ${remaining}초` : `${remaining}초`;
  const text = seconds > 0 ? `${duration} 남음` : '만료';
  if (element.textContent !== text) element.textContent = text;
  element.dataset.expired = String(seconds === 0);
}

function renderSession() {
  if (!session) {
    sessionState.textContent = '로그인 전';
    sessionState.dataset.status = 'idle';
    for (const state of [accessState, refreshState]) {
      state.textContent = '발급 전';
      delete state.dataset.expired;
    }
    return;
  }

  const now = Date.now();
  const access = secondsRemaining(session.accessExpiresAt, now);
  const refresh = secondsRemaining(session.refreshExpiresAt, now);
  showCountdown(accessState, access);
  showCountdown(refreshState, refresh);

  const text = access > 0 ? '세션 활성' : '액세스 토큰 만료';
  if (sessionState.textContent !== text) sessionState.textContent = text;
  sessionState.dataset.status = access > 0 ? 'active' : 'expired';
}

function acceptTokens(data) {
  const now = Date.now();
  session = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    accessExpiresAt: now + data.expiresIn * 1000,
    refreshExpiresAt: now + data.refreshExpiresIn * 1000,
  };
  renderSession();
}

function clearSession() {
  session = null;
  renderSession();
  showProfile(null);
}

async function queryProfile() {
  let response = await getProfile();
  let retried = false;

  if (response.status === 401 && response.data.code === 'ACCESS_TOKEN_EXPIRED') {
    record('액세스 토큰 만료', 'GET /api/me', 401, 'warning');
    const refreshed = await post('/api/refresh', { refreshToken: session.refreshToken });
    if (refreshed.status !== 200) {
      recordFailure('재발급 실패', 'POST /api/refresh', refreshed);
      if (refreshed.status === 401) {
        clearSession();
        setLoginResult('세션이 만료되었습니다. 다시 로그인해 주세요.', 'error');
      }
      return;
    }

    acceptTokens(refreshed.data);
    record('재발급 성공 · 두 토큰 갱신', 'POST /api/refresh', 200, 'success');
    response = await getProfile();
    retried = true;
  }

  if (response.status === 200) {
    showProfile(response.data.user);
    record(retried ? '재발급 후 내 정보 조회 성공' : '내 정보 조회 성공', 'GET /api/me', 200, 'success');
    return;
  }

  recordFailure('내 정보 조회 실패', 'GET /api/me', response);
  showProfile(null);
  if (response.status === 401 && response.data.code === 'INVALID_ACCESS_TOKEN') {
    clearSession();
    setLoginResult('세션을 확인할 수 없습니다. 다시 로그인해 주세요.', 'error');
  }
}

async function runAction(action) {
  busy = true;
  renderButtons();
  try {
    await action();
  } finally {
    busy = false;
    renderButtons();
  }
}

fillDemo.addEventListener('click', () => {
  email.value = byId('demo-email').textContent;
  password.value = byId('demo-password').textContent;
  email.focus();
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy || session) return;

  void runAction(async () => {
    setLoginResult('로그인 정보를 확인하는 중입니다.', 'pending');
    const response = await post('/api/login', { email: email.value, password: password.value });
    if (response.status !== 200) {
      setLoginResult(`로그인 실패 · ${response.data.message ?? '서버 응답을 확인해 주세요.'}`, 'error');
      recordFailure('로그인 실패', 'POST /api/login', response);
      return;
    }

    acceptTokens(response.data);
    password.value = '';
    setLoginResult('로그인 성공 · 액세스 토큰과 리프레시 토큰이 발급되었습니다.', 'success');
    record('로그인 성공 · 두 토큰 발급', 'POST /api/login', 200, 'success');
    await queryProfile();
  });
});

loadProfile.addEventListener('click', () => {
  if (!busy && session) void runAction(queryProfile);
});

resetSession.addEventListener('click', () => {
  clearSession();
  renderButtons();
  setLoginResult('', '');
  record('브라우저 세션 초기화', '', '', '');
  email.focus();
});

setInterval(renderSession, 500);
