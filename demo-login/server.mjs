import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const DEMO_ACCOUNT = {
  user: { id: 'demo-user', email: 'demo@flowstory.test', name: '데모 사용자' },
  password: 'demo1234!',
};
const ACCESS_LIFETIME = 15;
const REFRESH_LIFETIME = 10 * 60;
const MAX_BODY_BYTES = 4096;
const sessionsByAccessToken = new Map();
const sessionsByRefreshToken = new Map();

const assets = new Map([
  ['/', { file: 'index.html', contentType: 'text/html' }],
  ['/index.html', { file: 'index.html', contentType: 'text/html' }],
  ['/styles.css', { file: 'styles.css', contentType: 'text/css' }],
  ['/app.js', { file: 'app.js', contentType: 'text/javascript' }],
]);

class RequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const mediaType = request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    request.resume();
    throw new RequestError(415, 'INVALID_CONTENT_TYPE', '요청 형식은 application/json이어야 합니다.');
  }

  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) {
      request.resume();
      throw new RequestError(413, 'BODY_TOO_LARGE', '요청 본문이 너무 큽니다.');
    }
    chunks.push(chunk);
  }

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'INVALID_JSON', '요청 본문을 JSON으로 읽을 수 없습니다.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestError(400, 'INVALID_JSON', '요청 본문에 JSON 객체를 보내 주세요.');
  }
  return body;
}

function issueTokens() {
  const now = Date.now();
  const accessToken = randomBytes(32).toString('base64url');
  const refreshToken = randomBytes(32).toString('base64url');
  const session = {
    accessToken,
    refreshToken,
    accessExpiresAt: now + ACCESS_LIFETIME * 1000,
    refreshExpiresAt: now + REFRESH_LIFETIME * 1000,
  };
  sessionsByAccessToken.set(accessToken, session);
  sessionsByRefreshToken.set(refreshToken, session);
  return { accessToken, refreshToken, expiresIn: ACCESS_LIFETIME, refreshExpiresIn: REFRESH_LIFETIME };
}

function removeSession(session) {
  sessionsByAccessToken.delete(session.accessToken);
  sessionsByRefreshToken.delete(session.refreshToken);
}

async function login(request, response) {
  const { email, password } = await readJson(request);
  if (typeof email !== 'string' || email.trim().toLowerCase() !== DEMO_ACCOUNT.user.email || password !== DEMO_ACCOUNT.password) {
    throw new RequestError(401, 'INVALID_CREDENTIALS', '이메일 또는 비밀번호가 올바르지 않습니다.');
  }
  sendJson(response, 200, issueTokens());
}

function profile(request, response) {
  const token = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(request.headers.authorization ?? '')?.[1];
  const session = sessionsByAccessToken.get(token);
  if (!session) {
    throw new RequestError(401, 'INVALID_ACCESS_TOKEN', '유효한 액세스 토큰이 필요합니다.');
  }
  if (session.accessExpiresAt <= Date.now()) {
    throw new RequestError(401, 'ACCESS_TOKEN_EXPIRED', '액세스 토큰이 만료되었습니다.');
  }
  sendJson(response, 200, { user: DEMO_ACCOUNT.user });
}

async function refresh(request, response) {
  const { refreshToken } = await readJson(request);
  const session = sessionsByRefreshToken.get(refreshToken);
  if (!session) {
    throw new RequestError(401, 'INVALID_REFRESH_TOKEN', '유효한 리프레시 토큰이 필요합니다.');
  }

  // Consume the old token before issuing its replacement, without yielding to another request.
  removeSession(session);
  if (session.refreshExpiresAt <= Date.now()) {
    throw new RequestError(401, 'INVALID_REFRESH_TOKEN', '리프레시 토큰이 만료되었습니다. 다시 로그인해 주세요.');
  }
  sendJson(response, 200, issueTokens());
}

const api = new Map([
  ['/api/login', { method: 'POST', handle: login }],
  ['/api/me', { method: 'GET', handle: profile }],
  ['/api/refresh', { method: 'POST', handle: refresh }],
]);

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  const pathname = request.url.split('?', 1)[0];
  const endpoint = api.get(pathname);
  const asset = assets.get(pathname);

  try {
    if (endpoint) {
      if (request.method !== endpoint.method) {
        response.setHeader('Allow', endpoint.method);
        throw new RequestError(405, 'METHOD_NOT_ALLOWED', '지원하지 않는 요청 방식입니다.');
      }
      await endpoint.handle(request, response);
      return;
    }

    if (!asset) {
      throw new RequestError(404, 'NOT_FOUND', '요청한 경로를 찾을 수 없습니다.');
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      throw new RequestError(405, 'METHOD_NOT_ALLOWED', '지원하지 않는 요청 방식입니다.');
    }
    const content = await readFile(new URL(asset.file, import.meta.url));
    response.writeHead(200, { 'Content-Type': `${asset.contentType}; charset=utf-8`, 'Content-Length': content.length });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    if (response.destroyed) return;
    request.resume();
    if (error instanceof RequestError) {
      sendJson(response, error.status, { code: error.code, message: error.message });
      return;
    }
    console.error(error);
    sendJson(response, 500, { code: 'SERVER_ERROR', message: '서버에서 요청을 처리하지 못했습니다.' });
  }
});

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const session of sessionsByRefreshToken.values()) {
    if (session.refreshExpiresAt <= now) removeSession(session);
  }
}, 60_000);
cleanup.unref();
server.on('close', () => clearInterval(cleanup));

const port = Number(process.env.PORT ?? 3000);
server.listen(port, '127.0.0.1', () => {
  console.log(`Demo login: http://127.0.0.1:${server.address().port}`);
});
