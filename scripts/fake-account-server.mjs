#!/usr/bin/env node
// A tiny local stand-in for the account service and the Supabase REST API, for browser proofs only (never
// part of the production bundle, never run in CI). It speaks just enough of:
//   GET  /auth/v1/oauth/authorize   -> 302 back to redirect_uri with ?code=...&state=... (or ?error=access_denied&state=...)
//   POST /auth/v1/oauth/token       -> authorization_code (one use) and refresh_token grants, JWT-shaped access token
//   /rest/v1/<table>                -> GET (eq / in / offset / limit), POST upsert (on_conflict), DELETE; rows kept in memory
// Everything it holds is made up: person@example.test, fixed fake uuids, no real key or token. A build points at it
// with VITE_SUPABASE_URL=http://127.0.0.1:<port> (plain http is accepted for loopback only, src/account/config.ts).
//
//   node scripts/fake-account-server.mjs [--port 5198]
//
// Control (tests drive these): POST /__control {"authorize":"ok|denied|login-page|notice-expired|notice-unavailable","token":"ok|fail","rest":"ok|down","user":"A|B"},
// GET /__state (row counts per user/table, request log without bodies), POST /__control {"reset":true}.
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const FAKE_USERS = {
  A: { id: 'a1a1a1a1-1111-4111-a111-a1a1a1a1a1a1', email: 'person@example.test' },
  B: { id: 'b2b2b2b2-2222-4222-a222-b2b2b2b2b2b2', email: 'other@example.test' },
};
const SESSION_ID = 'c3c3c3c3-3333-4333-a333-c3c3c3c3c3c3';

const b64url = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

export function createFakeAccountServer({ port = 5198, host = '127.0.0.1' } = {}) {
  const origin = `http://${host}:${port}`;
  const control = { authorize: 'ok', token: 'ok', rest: 'ok', user: 'A', app: 'finance' };
  const tables = new Map();
  const log = [];
  const usedCodes = new Set();
  const codes = new Map(); // code -> { challenge, user }
  let codeCounter = 0;

  const rowsOf = (table) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table);
  };

  const mintAccess = (clientId, userKey) => {
    const user = FAKE_USERS[userKey];
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: `${origin}/auth/v1`,
      client_id: clientId,
      role: 'authenticated',
      aud: 'authenticated',
      sub: user.id,
      session_id: SESSION_ID,
      email: user.email,
      iat: now - 5,
      exp: now + 3600,
    };
    return `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(claims)}.fake-signature`;
  };

  const claimsOf = (header) => {
    const token = /^Bearer (.+)$/.exec(header ?? '')?.[1];
    const part = token?.split('.')[1];
    if (!part) return null;
    try {
      return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
  };

  const matches = (row, params) => {
    for (const [key, value] of params) {
      if (['select', 'order', 'offset', 'limit', 'on_conflict', 'columns'].includes(key)) continue;
      if (value.startsWith('eq.') && String(row[key]) !== value.slice(3)) return false;
      if (value.startsWith('in.')) {
        const list = value.slice(4, -1).split(',').map((item) => item.replace(/^"|"$/g, ''));
        if (!list.includes(String(row[key]))) return false;
      }
    }
    return true;
  };

  const readBody = (req) =>
    new Promise((resolve) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });

  const cors = (req, res) => {
    res.setHeader('access-control-allow-origin', req.headers.origin ?? '*');
    res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('access-control-allow-headers', req.headers['access-control-request-headers'] ?? '*');
    res.setHeader('access-control-expose-headers', 'content-range');
    res.setHeader('vary', 'origin');
  };

  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    const url = new URL(req.url ?? '/', origin);
    const path = url.pathname;

    if (path === '/__control' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      if (body.reset) {
        tables.clear();
        usedCodes.clear();
        codes.clear();
        log.length = 0;
        Object.assign(control, { authorize: 'ok', token: 'ok', rest: 'ok', user: 'A', app: 'finance' });
      }
      for (const key of ['authorize', 'token', 'rest', 'user', 'app']) if (typeof body[key] === 'string') control[key] = body[key];
      json(res, 200, control);
      return;
    }
    if (path === '/__state') {
      const counts = {};
      for (const [table, rows] of tables) for (const row of rows) counts[`${row.user_id}/${table}`] = (counts[`${row.user_id}/${table}`] ?? 0) + 1;
      json(res, 200, { control, counts, log });
      return;
    }

    // authorize "login-page": like the real account host, a signed-out person first sees a sign-in page
    // (/login?app=finance), and only its Sign in button sends the code back (scripts/standalone-proof.mjs).
    if (path === '/login' && req.method === 'GET') {
      const next = url.searchParams.get('next') ?? '';
      const app = url.searchParams.get('app') ?? '';
      log.push(`login page app=${app}`);
      const safeNext = next.startsWith('/auth/v1/oauth/authorize?') ? next : '/';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in (fake)</title>` +
          `<main style="font:16px system-ui;padding:24px"><h1>Sign in to your Fawxzzy account</h1>` +
          `<p data-testid="fake-login-app">App: ${app.replace(/[^a-z0-9-]/gi, '')}</p><p>Made-up account service for emulation proofs only.</p>` +
          `<a href="${safeNext.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" style="display:inline-block;min-height:44px;padding:12px 20px;background:#222;color:#fff">Sign in</a></main>`,
      );
      return;
    }

    if (path === '/auth/v1/oauth/authorize' && req.method === 'GET') {
      if (control.authorize === 'login-page' && url.searchParams.get('approved') !== '1') {
        const next = new URL(url);
        next.searchParams.set('approved', '1');
        const login = new URL('/login', origin);
        login.searchParams.set('app', control.app);
        login.searchParams.set('next', `${next.pathname}${next.search}`);
        log.push('authorize login-page');
        res.writeHead(302, { location: login.toString() }).end();
        return;
      }
      const redirect = url.searchParams.get('redirect_uri') ?? '';
      const state = url.searchParams.get('state') ?? '';
      const target = new URL(redirect);
      // authorize "notice-expired" / "notice-unavailable": the host stopped the request, like FawxzzyWeb
      // returnToAppSignIn -> oauthSignInNoticeUrl(app, notice): the app's registered redirect plus ?notice=, and
      // nothing else (no code, state or error).
      const stopped = /^notice-(expired|unavailable)$/.exec(control.authorize);
      if (stopped) {
        const back = new URL(`${target.origin}${target.pathname}`);
        back.searchParams.set('notice', stopped[1]);
        log.push(`authorize ${control.authorize}`);
        res.writeHead(302, { location: back.toString() }).end();
        return;
      }
      log.push(`authorize ${control.authorize} method=${url.searchParams.get('code_challenge_method')}`);
      if (control.authorize === 'denied') {
        target.searchParams.set('error', 'access_denied');
      } else {
        codeCounter += 1;
        const code = `fake-code-${codeCounter}`;
        codes.set(code, { challenge: url.searchParams.get('code_challenge') ?? '', user: control.user });
        target.searchParams.set('code', code);
      }
      target.searchParams.set('state', state);
      res.writeHead(302, { location: target.toString() }).end();
      return;
    }

    if (path === '/auth/v1/oauth/token' && req.method === 'POST') {
      const form = new URLSearchParams(await readBody(req));
      const grant = form.get('grant_type');
      log.push(`token ${grant} ${control.token}`);
      if (control.token === 'fail') {
        json(res, 400, { error: 'invalid_grant' });
        return;
      }
      let userKey = control.user;
      if (grant === 'authorization_code') {
        const code = form.get('code') ?? '';
        const issued = codes.get(code);
        const verifier = form.get('code_verifier') ?? '';
        const challenge = createHash('sha256').update(verifier).digest('base64url');
        if (!issued || usedCodes.has(code) || issued.challenge !== challenge) {
          json(res, 400, { error: 'invalid_grant' });
          return;
        }
        usedCodes.add(code);
        userKey = issued.user;
      } else if (grant !== 'refresh_token') {
        json(res, 400, { error: 'unsupported_grant_type' });
        return;
      }
      json(res, 200, {
        access_token: mintAccess(form.get('client_id') ?? '', userKey),
        refresh_token: `fake-refresh-${userKey}`,
        token_type: 'bearer',
        expires_in: 3600,
      });
      return;
    }

    const rest = /^\/rest\/v1\/([a-z_]+)$/.exec(path);
    if (rest) {
      const table = rest[1];
      const claims = claimsOf(req.headers.authorization);
      log.push(`rest ${req.method} ${table}`);
      if (control.rest === 'down') {
        json(res, 503, { message: 'fake outage' });
        return;
      }
      if (!claims?.sub) {
        json(res, 401, { message: 'JWT required' });
        return;
      }
      const rows = rowsOf(table);
      // Row level security stand-in: a request only ever sees and touches the signed-in user's own rows.
      const own = (row) => row.user_id === claims.sub;
      if (req.method === 'GET') {
        const found = rows.filter((row) => own(row) && matches(row, url.searchParams));
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? found.length);
        json(res, 200, found.slice(offset, offset + limit));
        return;
      }
      if (req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || 'null');
        const keys = (url.searchParams.get('on_conflict') ?? 'id').split(',');
        for (const incoming of Array.isArray(body) ? body : [body]) {
          if (incoming.user_id !== undefined && incoming.user_id !== claims.sub) {
            json(res, 403, { message: 'new row violates row-level security policy' });
            return;
          }
          const row = { ...incoming, user_id: claims.sub };
          const at = rows.findIndex((existing) => keys.every((key) => existing[key] === row[key]));
          if (at >= 0 && !own(rows[at])) {
            json(res, 403, { message: 'new row violates row-level security policy' });
            return;
          }
          if (at >= 0) rows[at] = { ...rows[at], ...row };
          else rows.push({ id: randomUUID(), ...row }); // the database fills a missing id
        }
        res.writeHead(201).end();
        return;
      }
      if (req.method === 'DELETE') {
        tables.set(table, rows.filter((row) => !(own(row) && matches(row, url.searchParams))));
        res.writeHead(204).end();
        return;
      }
    }
    json(res, 404, { message: 'not found' });
  });

  return {
    origin,
    control,
    tables,
    log,
    listen: () => new Promise((resolve) => server.listen(port, host, () => resolve())),
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const at = process.argv.indexOf('--port');
  const fake = createFakeAccountServer({ port: at >= 0 ? Number(process.argv[at + 1]) : 5198 });
  await fake.listen();
  console.log(`[fake-account-server] listening on ${fake.origin} (made-up data only; Ctrl+C to stop)`);
}
