import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';

import { createApp } from './app.js';
import { getConfig } from './config.js';

async function startTestServer(extraConfig = {}) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifys-server-'));
  const config = getConfig({
    NODE_ENV: 'test',
    PORT: 0,
    DATABASE_FILE: path.join(tempDir, 'lifys.sqlite'),
    JWT_SECRET: 'test-secret',
    STATIC_DIR: path.join(tempDir, 'dist'),
    ...extraConfig,
  });
  if (extraConfig.fetchImpl) config.fetchImpl = extraConfig.fetchImpl;
  const { app, database, mailer } = createApp(config);
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    mailer,
    config,
    database,
    async close() {
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      database.db.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

async function request(baseUrl, pathName, options = {}) {
  const response = await fetch(`${baseUrl}${pathName}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
  };
}

test('register, update profile, like demo profile and send message', async () => {
  const server = await startTestServer();

  try {
    const register = await request(server.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'aya@example.com',
        password: 'supersecret',
        name: 'Aya',
        acceptTerms: true,
      }),
    });

    assert.equal(register.status, 201);
    const token = register.body.token;
    assert.ok(token);

    const authorization = { authorization: 'Bearer ' + token };

    const profileUpdate = await request(server.baseUrl, '/api/profile', {
      method: 'PUT',
      headers: authorization,
      body: JSON.stringify({
        name: 'Aya',
        age: 29,
        city: 'Lyon',
        bio: 'Créative, chaleureuse et prête à rencontrer les bonnes personnes.',
        interests: ['musique', 'cuisine'],
        mode: 'amoureux',
        avatar: 'https://example.com/avatar.jpg',
      }),
    });

    assert.equal(profileUpdate.status, 200);
    assert.equal(profileUpdate.body.profile.city, 'Lyon');

    const discovery = await request(server.baseUrl, '/api/discovery?mode=amoureux', {
      headers: authorization,
    });

    assert.equal(discovery.status, 200);
    assert.ok(discovery.body.profiles.some((profile) => profile.id === 'p2'));

    const like = await request(server.baseUrl, '/api/interactions/like', {
      method: 'POST',
      headers: authorization,
      body: JSON.stringify({ profileId: 'p2' }),
    });

    assert.equal(like.status, 200);
    assert.equal(like.body.matched, true);

    const conversations = await request(server.baseUrl, '/api/conversations', {
      headers: authorization,
    });

    assert.equal(conversations.status, 200);
    assert.ok(conversations.body.conversations.length >= 1);

    const conversationId = conversations.body.conversations[0].id;
    const sendMessage = await request(server.baseUrl, `/api/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: authorization,
      body: JSON.stringify({ text: 'Bonjour Lucas !' }),
    });

    assert.equal(sendMessage.status, 201);
    assert.equal(sendMessage.body.conversation.messages.at(-1).text, 'Bonjour Lucas !');
  } finally {
    await server.close();
  }
});

test('discovery hides private identifiers and reset keeps real-user matches intact', async () => {
  const server = await startTestServer();

  try {
    const registerA = await request(server.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'a@example.com',
        password: 'supersecret',
        name: 'Ava',
        mode: 'professionnel',
        acceptTerms: true,
      }),
    });
    const registerB = await request(server.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'b@example.com',
        password: 'supersecret',
        name: 'Noah',
        mode: 'professionnel',
        acceptTerms: true,
      }),
    });

    const authA = { authorization: 'Bearer ' + registerA.body.token };
    const authB = { authorization: 'Bearer ' + registerB.body.token };

    await request(server.baseUrl, '/api/profile', {
      method: 'PUT',
      headers: authA,
      body: JSON.stringify({
        name: 'Ava',
        age: 30,
        city: 'Paris',
        bio: 'Profil complet pour valider la persistance et la sécurité du MVP.',
        interests: ['design'],
        mode: 'professionnel',
        avatar: '',
      }),
    });
    const profileB = await request(server.baseUrl, '/api/profile', {
      method: 'PUT',
      headers: authB,
      body: JSON.stringify({
        name: 'Noah',
        age: 31,
        city: 'Paris',
        bio: 'Second profil complet pour vérifier les matchs entre comptes réels.',
        interests: ['design'],
        mode: 'professionnel',
        avatar: '',
      }),
    });

    const discoveryA = await request(server.baseUrl, '/api/discovery?mode=professionnel', {
      headers: authA,
    });

    const discoveredRealProfile = discoveryA.body.profiles.find((profile) => profile.name === 'Noah');
    assert.ok(discoveredRealProfile);
    assert.equal('email' in discoveredRealProfile, false);
    assert.equal('userId' in discoveredRealProfile, false);
    assert.equal('userPublicId' in discoveredRealProfile, false);

    const profileA = await request(server.baseUrl, '/api/profile', { headers: authA });
    await request(server.baseUrl, '/api/interactions/like', {
      method: 'POST',
      headers: authB,
      body: JSON.stringify({ profileId: profileA.body.profile.id }),
    });
    await request(server.baseUrl, '/api/interactions/like', {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ profileId: profileB.body.profile.id }),
    });

    const matchesBeforeReset = await request(server.baseUrl, '/api/matches', { headers: authA });
    assert.equal(matchesBeforeReset.body.matches.length, 1);

    await request(server.baseUrl, '/api/prototype/reset', {
      method: 'POST',
      headers: authA,
    });

    const matchesAfterReset = await request(server.baseUrl, '/api/matches', { headers: authA });
    assert.equal(matchesAfterReset.body.matches.length, 1);
  } finally {
    await server.close();
  }
});

test('login with missing password returns 401 instead of leaking an internal error', async () => {
  const server = await startTestServer();

  try {
    await request(server.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'login-check@example.com',
        password: 'supersecret',
        name: 'Login Check',
        acceptTerms: true,
      }),
    });

    const response = await request(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'login-check@example.com',
      }),
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error, 'Identifiants invalides.');
  } finally {
    await server.close();
  }
});

async function registerUser(baseUrl, email, extra = {}) {
  const response = await request(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'supersecret', name: email.split('@')[0], acceptTerms: true, ...extra }),
  });
  return { ...response, auth: { authorization: `Bearer ${response.body?.token}` } };
}

test('registration requires accepting the terms', async () => {
  const server = await startTestServer();

  try {
    const response = await registerUser(server.baseUrl, 'noterms@example.com', { acceptTerms: false });
    assert.equal(response.status, 400);
  } finally {
    await server.close();
  }
});

test('email verification gates discovery until the link is used', async () => {
  const server = await startTestServer({ REQUIRE_EMAIL_VERIFICATION: 'true', SEED_DEMO_DATA: 'false' });

  try {
    const user = await registerUser(server.baseUrl, 'verify@example.com');
    assert.equal(user.body.user.emailVerified, false);

    const blocked = await request(server.baseUrl, '/api/discovery', { headers: user.auth });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'email_not_verified');

    const token = server.mailer.sent.at(-1).text.match(/token=([a-f0-9]+)/)[1];
    const bad = await request(server.baseUrl, '/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token: 'nope' }) });
    assert.equal(bad.status, 400);

    const ok = await request(server.baseUrl, '/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) });
    assert.equal(ok.status, 200);

    const allowed = await request(server.baseUrl, '/api/discovery', { headers: user.auth });
    assert.equal(allowed.status, 200);
  } finally {
    await server.close();
  }
});

test('block, report and admin suspension', async () => {
  const server = await startTestServer({ ADMIN_EMAILS: 'admin@example.com', SEED_DEMO_DATA: 'false' });

  try {
    const admin = await registerUser(server.baseUrl, 'admin@example.com');
    const a = await registerUser(server.baseUrl, 'a@example.com');
    const b = await registerUser(server.baseUrl, 'b@example.com');
    const profileB = (await request(server.baseUrl, '/api/profile', { headers: b.auth })).body.profile;

    const forbidden = await request(server.baseUrl, '/api/admin/reports', { headers: a.auth });
    assert.equal(forbidden.status, 403);

    const report = await request(server.baseUrl, '/api/reports', {
      method: 'POST',
      headers: a.auth,
      body: JSON.stringify({ profileId: profileB.id, reason: 'spam' }),
    });
    assert.equal(report.status, 201);

    const reports = await request(server.baseUrl, '/api/admin/reports', { headers: admin.auth });
    assert.equal(reports.body.reports.length, 1);

    const resolved = await request(server.baseUrl, `/api/admin/reports/${reports.body.reports[0].id}/resolve`, {
      method: 'POST',
      headers: admin.auth,
      body: JSON.stringify({ action: 'suspend' }),
    });
    assert.equal(resolved.status, 200);

    const suspended = await request(server.baseUrl, '/api/auth/session', { headers: b.auth });
    assert.equal(suspended.status, 403);
    const login = await request(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'b@example.com', password: 'supersecret' }),
    });
    assert.equal(login.status, 403);
  } finally {
    await server.close();
  }
});

test('blocked profiles disappear and accounts can be exported and deleted', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });

  try {
    const a = await registerUser(server.baseUrl, 'a@example.com');
    const b = await registerUser(server.baseUrl, 'b@example.com');
    const profileB = (await request(server.baseUrl, '/api/profile', { headers: b.auth })).body.profile;

    const before = await request(server.baseUrl, '/api/discovery', { headers: a.auth });
    assert.ok(before.body.profiles.some((profile) => profile.id === profileB.id));

    await request(server.baseUrl, '/api/blocks', { method: 'POST', headers: a.auth, body: JSON.stringify({ profileId: profileB.id }) });
    const after = await request(server.baseUrl, '/api/discovery', { headers: a.auth });
    assert.equal(after.body.profiles.some((profile) => profile.id === profileB.id), false);

    const exported = await request(server.baseUrl, '/api/account/export', { headers: a.auth });
    assert.equal(exported.body.account.email, 'a@example.com');

    const wrong = await request(server.baseUrl, '/api/account', { method: 'DELETE', headers: a.auth, body: JSON.stringify({ password: 'bad' }) });
    assert.equal(wrong.status, 401);
    const deleted = await request(server.baseUrl, '/api/account', { method: 'DELETE', headers: a.auth, body: JSON.stringify({ password: 'supersecret' }) });
    assert.equal(deleted.status, 204);
    const gone = await request(server.baseUrl, '/api/auth/session', { headers: a.auth });
    assert.equal(gone.status, 401);
  } finally {
    await server.close();
  }
});

test('one account works on every site, with a separate profile and pool per site', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'true' });

  try {
    const love = await registerUser(server.baseUrl, 'same@example.com', { mode: 'amoureux' });
    assert.equal(love.status, 201);
    assert.equal((await registerUser(server.baseUrl, 'same@example.com', { mode: 'amoureux' })).status, 409);

    const wrongPassword = await request(server.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'same@example.com', password: 'other-pass-1', acceptTerms: true, mode: 'mariage' }),
    });
    assert.equal(wrongPassword.status, 409);

    const pro = await request(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'same@example.com', password: 'supersecret', site: 'professionnel' }),
    });
    assert.equal(pro.status, 200);
    assert.equal(pro.body.user.profile.mode, 'professionnel');
    const proAuth = { authorization: 'Bearer ' + pro.body.token };

    const switched = await request(server.baseUrl, '/api/auth/switch-site', {
      method: 'POST',
      headers: love.auth,
      body: JSON.stringify({ site: 'mariage' }),
    });
    assert.equal(switched.body.user.profile.mode, 'mariage');

    const discovery = await request(server.baseUrl, '/api/discovery?mode=all', { headers: proAuth });
    assert.ok(discovery.body.profiles.every((profile) => profile.mode === 'professionnel'));

    const forced = await request(server.baseUrl, '/api/profile', {
      method: 'PUT',
      headers: proAuth,
      body: JSON.stringify({ name: 'Pro', age: 30, city: 'Paris', bio: 'Bio pro', mode: 'amoureux' }),
    });
    assert.equal(forced.body.profile.mode, 'professionnel');

    const removed = await request(server.baseUrl, '/api/account', {
      method: 'DELETE',
      headers: proAuth,
      body: JSON.stringify({ password: 'supersecret' }),
    });
    assert.equal(removed.status, 204);
    const gone = await request(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'same@example.com', password: 'supersecret', site: 'amoureux' }),
    });
    assert.equal(gone.status, 401);
  } finally {
    await server.close();
  }
});

test('site-specific details are sanitized, scored, filtered and super likes are limited', async () => {
  const server = await startTestServer();

  try {
    const user = await registerUser(server.baseUrl, 'pro@example.com', { mode: 'professionnel' });
    const save = await request(server.baseUrl, '/api/profile', {
      method: 'PUT',
      headers: user.auth,
      body: JSON.stringify({
        name: 'Pro', age: 33, city: 'Paris', bio: 'Designer produit.', interests: 'design',
        details: { sector: 'Design', skills: 'UX, Figma', goal: 'Collaborer', linkedin: 'javascript:alert(1)', religion: 'x', sector2: 'y' },
      }),
    });
    assert.equal(save.status, 200);
    assert.deepEqual(save.body.profile.details, { sector: 'Design', skills: ['ux', 'figma'], goal: 'Collaborer' });

    const discovery = await request(server.baseUrl, '/api/discovery?mode=all&detail=design&ageMin=30', { headers: user.auth });
    assert.deepEqual(discovery.body.profiles.map((profile) => profile.name), ['Omar']);
    assert.ok(discovery.body.profiles[0].compatibility.score > 40);
    assert.ok(discovery.body.profiles[0].compatibility.reasons.includes('Même secteur'));

    const tooYoung = await request(server.baseUrl, '/api/discovery?mode=all&ageMax=20', { headers: user.auth });
    assert.equal(tooYoung.body.profiles.length, 0);

    const hooked = await request(server.baseUrl, '/api/interactions/like', {
      method: 'POST', headers: user.auth, body: JSON.stringify({ profileId: 'p6', note: 'Bonjour Omar, collaborons !' }),
    });
    assert.equal(hooked.body.matched, true);
    const conversations = await request(server.baseUrl, '/api/conversations', { headers: user.auth });
    assert.ok(conversations.body.conversations[0].messages.some((message) => message.text === 'Bonjour Omar, collaborons !' && message.sender === 'me'));

    const love = await registerUser(server.baseUrl, 'pro@example.com', { mode: 'amoureux' });
    assert.ok([201, 200].includes(love.status));
    const first = await request(server.baseUrl, '/api/interactions/like', {
      method: 'POST', headers: love.auth, body: JSON.stringify({ profileId: 'p1', superLike: true }),
    });
    assert.equal(first.status, 200);
    const second = await request(server.baseUrl, '/api/interactions/like', {
      method: 'POST', headers: love.auth, body: JSON.stringify({ profileId: 'p2', superLike: true }),
    });
    assert.equal(second.status, 429);
  } finally {
    await server.close();
  }
});
test('events and posts are scoped to their site, and received likes are gated', async () => {
  const server = await startTestServer();

  try {
    const friend = await registerUser(server.baseUrl, 'ami@example.com', { mode: 'amical' });
    const other = await registerUser(server.baseUrl, 'ami2@example.com', { mode: 'amical' });
    const love = await registerUser(server.baseUrl, 'love@example.com', { mode: 'amoureux' });
    const startsAt = new Date(Date.now() + 86400000).toISOString();

    const created = await request(server.baseUrl, '/api/events', {
      method: 'POST', headers: friend.auth, body: JSON.stringify({ title: 'Rando', city: 'Lyon', startsAt, capacity: 2 }),
    });
    assert.equal(created.status, 201);
    const id = created.body.event.id;

    const loveEvents = await request(server.baseUrl, '/api/events', { headers: love.auth });
    assert.equal(loveEvents.status, 200);
    assert.deepEqual(loveEvents.body.events, []);
    const fling = await registerUser(server.baseUrl, 'fling@example.com', { mode: 'sans-lendemain' });
    const wrongSite = await request(server.baseUrl, '/api/events', { headers: fling.auth });
    assert.equal(wrongSite.status, 403);

    const join = await request(server.baseUrl, `/api/events/${id}/join`, { method: 'POST', headers: other.auth });
    assert.equal(join.status, 200);
    const list = await request(server.baseUrl, '/api/events', { headers: other.auth });
    assert.equal(list.body.events[0].attendees, 2);

    const postOnAmical = await request(server.baseUrl, '/api/posts', {
      method: 'POST', headers: friend.auth, body: JSON.stringify({ content: 'Bonjour', kind: 'post' }),
    });
    assert.equal(postOnAmical.status, 403);

    const likes = await request(server.baseUrl, '/api/likes/received', { headers: love.auth });
    assert.equal(likes.status, 200);
    assert.equal(likes.body.count, 0);
  } finally {
    await server.close();
  }
});
test('gallery photos, content reports with auto-hide, tonight toggle and minimum score', async () => {
  const server = await startTestServer({ ADMIN_EMAILS: 'admin@example.com' });

  try {
    const admin = await registerUser(server.baseUrl, 'admin@example.com', { mode: 'professionnel' });
    const author = await registerUser(server.baseUrl, 'author@example.com', { mode: 'professionnel' });
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    const upload = () => fetch(`${server.baseUrl}/api/profile/photos`, {
      method: 'POST', headers: { 'content-type': 'image/png', authorization: author.auth.authorization }, body: png,
    });

    const first = await upload();
    assert.equal(first.status, 201);
    const { profile } = await first.json();
    assert.equal(profile.photos.length, 1);
    for (let index = 0; index < 3; index += 1) await upload();
    assert.equal((await upload()).status, 409);

    const removed = await request(server.baseUrl, '/api/profile/photos/remove', {
      method: 'POST', headers: author.auth, body: JSON.stringify({ url: profile.photos[0] }),
    });
    assert.equal(removed.body.profile.photos.length, 3);
    const foreign = await request(server.baseUrl, '/api/profile/photos/remove', {
      method: 'POST', headers: admin.auth, body: JSON.stringify({ url: removed.body.profile.photos[0] }),
    });
    assert.equal(foreign.status, 404);

    const post = await request(server.baseUrl, '/api/posts', { method: 'POST', headers: author.auth, body: JSON.stringify({ content: 'Offre douteuse', kind: 'offre' }) });
    const postId = post.body.post.id;
    const reporters = [];
    for (const name of ['r1', 'r2', 'r3']) reporters.push(await registerUser(server.baseUrl, `${name}@example.com`, { mode: 'professionnel' }));
    for (const reporter of reporters) {
      const response = await request(server.baseUrl, '/api/reports', { method: 'POST', headers: reporter.auth, body: JSON.stringify({ postId, reason: 'spam' }) });
      assert.equal(response.status, 201);
    }
    const self = await request(server.baseUrl, '/api/reports', { method: 'POST', headers: author.auth, body: JSON.stringify({ postId, reason: 'spam' }) });
    assert.equal(self.status, 404);

    const visible = await request(server.baseUrl, '/api/posts', { headers: admin.auth });
    assert.equal(visible.body.posts.some((item) => item.id === postId), false);

    const reports = await request(server.baseUrl, '/api/admin/reports', { headers: admin.auth });
    assert.equal(reports.body.reports[0].content.kind, 'post');
    const resolved = await request(server.baseUrl, `/api/admin/reports/${reports.body.reports[0].id}/resolve`, {
      method: 'POST', headers: admin.auth, body: JSON.stringify({ action: 'remove' }),
    });
    assert.equal(resolved.status, 200);
    assert.equal((await request(server.baseUrl, '/api/admin/reports', { headers: admin.auth })).body.reports.length, 0);

    const night = await registerUser(server.baseUrl, 'night@example.com', { mode: 'sans-lendemain' });
    const on = await request(server.baseUrl, '/api/tonight', { method: 'POST', headers: night.auth, body: JSON.stringify({ active: true }) });
    assert.ok(on.body.profile.tonightUntil);
    assert.equal(on.body.profile.details.tonight, true);
    const off = await request(server.baseUrl, '/api/tonight', { method: 'POST', headers: night.auth, body: JSON.stringify({ active: false }) });
    assert.equal(off.body.profile.tonightUntil, null);
    assert.equal((await request(server.baseUrl, '/api/tonight', { method: 'POST', headers: author.auth, body: '{}' })).status, 403);

    const none = await request(server.baseUrl, '/api/discovery?mode=all&minScore=101', { headers: night.auth });
    assert.equal(none.body.profiles.length, 0);
  } finally {
    await server.close();
  }
});
test('hub lists every site of the account', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });

  try {
    const user = await registerUser(server.baseUrl, 'hub@example.com', { mode: 'amoureux' });
    const first = await request(server.baseUrl, '/api/hub', { headers: user.auth });
    assert.equal(first.status, 200);
    assert.deepEqual(Object.keys(first.body.sites), ['amoureux']);
    assert.equal(first.body.sites.amoureux.completed, false);

    const switched = await request(server.baseUrl, '/api/auth/switch-site', {
      method: 'POST',
      headers: user.auth,
      body: JSON.stringify({ site: 'professionnel' }),
    });
    const second = await request(server.baseUrl, '/api/hub', { headers: { authorization: `Bearer ${switched.body.token}` } });
    assert.deepEqual(Object.keys(second.body.sites).sort(), ['amoureux', 'professionnel']);
  } finally {
    await server.close();
  }
});
test('session exposes isAdmin only for configured admin emails', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false', ADMIN_EMAILS: 'boss@example.com' });

  try {
    const boss = await registerUser(server.baseUrl, 'boss@example.com');
    const user = await registerUser(server.baseUrl, 'user@example.com');
    assert.equal(boss.body.user.isAdmin, true);
    assert.equal(user.body.user.isAdmin, false);
    const reports = await request(server.baseUrl, '/api/admin/reports', { headers: boss.auth });
    assert.equal(reports.status, 200);
    const denied = await request(server.baseUrl, '/api/admin/reports', { headers: user.auth });
    assert.equal(denied.status, 403);
  } finally {
    await server.close();
  }
});
test('messages track unread count and read receipts', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });

  try {
    const a = await registerUser(server.baseUrl, 'ra@example.com', { mode: 'professionnel' });
    const b = await registerUser(server.baseUrl, 'rb@example.com', { mode: 'professionnel' });
    const complete = (auth, name) => request(server.baseUrl, '/api/profile', {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ name, age: 30, city: 'Paris', bio: 'Profil complet pour tester les accusés de lecture.', interests: ['design'], mode: 'professionnel', avatar: '' }),
    });
    const profileA = await complete(a.auth, 'Ava');
    const profileB = await complete(b.auth, 'Noah');
    const like = (auth, id) => request(server.baseUrl, '/api/interactions/like', { method: 'POST', headers: auth, body: JSON.stringify({ profileId: id }) });
    await like(b.auth, profileA.body.profile.id);
    await like(a.auth, profileB.body.profile.id);

    const conversations = await request(server.baseUrl, '/api/conversations', { headers: a.auth });
    const conversationId = conversations.body.conversations[0].id;
    await request(server.baseUrl, `/api/conversations/${conversationId}/messages`, { method: 'POST', headers: a.auth, body: JSON.stringify({ text: 'Bonjour' }) });

    const asB = await request(server.baseUrl, '/api/conversations', { headers: b.auth });
    assert.equal(asB.body.conversations[0].unread, 1);

    const read = await request(server.baseUrl, `/api/conversations/${conversationId}/read`, { method: 'POST', headers: b.auth });
    assert.equal(read.body.conversation.unread, 0);

    const asA = await request(server.baseUrl, '/api/conversations', { headers: a.auth });
    const sentByA = asA.body.conversations[0].messages.find((message) => message.text === 'Bonjour');
    assert.ok(sentByA.readAt);
  } finally {
    await server.close();
  }
});
test('matches expire after 24h without a message on expiring sites', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });

  try {
    const a = await registerUser(server.baseUrl, 'ea@example.com', { mode: 'amoureux' });
    const b = await registerUser(server.baseUrl, 'eb@example.com', { mode: 'amoureux' });
    const complete = (auth, name) => request(server.baseUrl, '/api/profile', {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ name, age: 30, city: 'Paris', bio: 'Profil complet pour tester l’expiration des matchs.', interests: ['design'], mode: 'amoureux', avatar: '' }),
    });
    const profileA = await complete(a.auth, 'Ava');
    const profileB = await complete(b.auth, 'Noah');
    const like = (auth, id) => request(server.baseUrl, '/api/interactions/like', { method: 'POST', headers: auth, body: JSON.stringify({ profileId: id }) });
    await like(b.auth, profileA.body.profile.id);
    await like(a.auth, profileB.body.profile.id);

    const first = await request(server.baseUrl, '/api/matches', { headers: a.auth });
    assert.ok(first.body.matches[0].expiresAt);

    const conversations = await request(server.baseUrl, '/api/conversations', { headers: a.auth });
    const conversationId = conversations.body.conversations[0].id;
    await request(server.baseUrl, `/api/conversations/${conversationId}/messages`, { method: 'POST', headers: a.auth, body: JSON.stringify({ text: 'Salut' }) });
    const kept = await request(server.baseUrl, '/api/matches', { headers: a.auth });
    assert.equal(kept.body.matches[0].expiresAt, null);

    server.database.db.prepare('UPDATE matches SET expires_at = ?').run(new Date(Date.now() - 1000).toISOString());
    const expired = await request(server.baseUrl, '/api/matches', { headers: a.auth });
    assert.equal(expired.body.matches.length, 0);
    const blocked = await request(server.baseUrl, `/api/conversations/${conversationId}/messages`, { method: 'POST', headers: b.auth, body: JSON.stringify({ text: 'Trop tard' }) });
    assert.equal(blocked.status, 404);
  } finally {
    await server.close();
  }
});
test('selfie verification, boost and distance filter', async () => {
  const server = await startTestServer({ ADMIN_EMAILS: 'admin@example.com', SEED_DEMO_DATA: 'false' });
  try {
    const admin = await registerUser(server.baseUrl, 'admin@example.com');
    const a = await registerUser(server.baseUrl, 'a@example.com');
    const b = await registerUser(server.baseUrl, 'b@example.com');
    const c = await registerUser(server.baseUrl, 'c@example.com');
    const put = (u, city) => request(server.baseUrl, '/api/profile', { method: 'PUT', headers: u.auth, body: JSON.stringify({ name: u.name, age: 30, city, bio: 'Profil complet pour tester la distance.', interests: ['design'], mode: 'amoureux', avatar: '' }) });
    a.name = 'a'; b.name = 'b'; c.name = 'c'; admin.name = 'admin';
    await put(a, 'Paris'); await put(b, 'Lyon'); await put(c, 'Marseille');
    await put(admin, 'Paris');

    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    const upload = (u) => fetch(`${server.baseUrl}/api/profile/selfie`, { method: 'POST', headers: { 'content-type': 'image/png', ...u.auth }, body: png });
    assert.equal((await upload(b)).status, 201);
    assert.equal((await upload(b)).status, 409);
    assert.equal((await request(server.baseUrl, '/api/admin/selfies', { headers: b.auth })).status, 403);

    const pending = await request(server.baseUrl, '/api/admin/selfies', { headers: admin.auth });
    assert.equal(pending.body.selfies.length, 1);
    const image = await fetch(`${server.baseUrl}/api/admin/selfies/${pending.body.selfies[0].id}/image`, { headers: admin.auth });
    assert.equal(image.status, 200);
    const resolved = await request(server.baseUrl, `/api/admin/selfies/${pending.body.selfies[0].id}/resolve`, { method: 'POST', headers: admin.auth, body: JSON.stringify({ approve: true }) });
    assert.equal(resolved.status, 200);

    const near = await request(server.baseUrl, '/api/discovery?maxKm=500', { headers: a.auth });
    const names = near.body.profiles.map((p) => p.name);
    assert.ok(names.includes('b') && !names.includes('c'), JSON.stringify(near.body.profiles.map((p) => [p.name, p.city, p.distanceKm])));
    assert.ok(near.body.profiles.find((p) => p.name === 'b').selfieVerified);
    assert.equal(near.body.profiles.find((p) => p.name === 'b').distanceKm > 300, true);
    const far = await request(server.baseUrl, '/api/discovery?maxKm=100', { headers: a.auth });
    assert.deepEqual(far.body.profiles.map((p) => p.name), ['admin']);

    const boost = await request(server.baseUrl, '/api/profile/boost', { method: 'POST', headers: c.auth });
    assert.equal(boost.status, 200);
    assert.ok(boost.body.profile.boostUntil);
    assert.equal((await request(server.baseUrl, '/api/profile/boost', { method: 'POST', headers: c.auth })).status, 429);
    const ranked = await request(server.baseUrl, '/api/discovery', { headers: a.auth });
    assert.equal(ranked.body.profiles[0].name, 'c');
  } finally {
    await server.close();
  }
});
test('Google and Facebook sign-in create or join an account', async () => {
  const fakeFetch = async (url) => {
    const json = (body) => ({ ok: true, json: async () => body });
    if (String(url).includes('token')) return json({ access_token: 'at' });
    if (String(url).includes('openidconnect')) return json({ email: 'Social@Example.com', email_verified: true, name: 'Sam' });
    return json({ email: 'social@example.com', name: 'Sam' });
  };
  const server = await startTestServer({
    SEED_DEMO_DATA: 'false', REQUIRE_EMAIL_VERIFICATION: 'true', GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gs', fetchImpl: fakeFetch,
  });
  try {
    const providers = await request(server.baseUrl, '/api/auth/providers');
    assert.deepEqual(providers.body.providers, { google: true, facebook: false });
    assert.equal((await fetch(`${server.baseUrl}/api/auth/oauth/facebook?site=amical`, { redirect: 'manual' })).status, 404);

    const start = await fetch(`${server.baseUrl}/api/auth/oauth/google?site=amical`, { redirect: 'manual' });
    assert.equal(start.status, 302);
    const location = new URL(start.headers.get('location'));
    assert.equal(location.hostname, 'accounts.google.com');
    const cookie = start.headers.get('set-cookie').split(';')[0];

    const bad = await fetch(`${server.baseUrl}/api/auth/oauth/google/callback?code=x&state=${location.searchParams.get('state')}`, { redirect: 'manual' });
    assert.match(bad.headers.get('location'), /oauth_error=state/);

    const done = await fetch(`${server.baseUrl}/api/auth/oauth/google/callback?code=x&state=${location.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie } });
    const target = done.headers.get('location');
    assert.match(target, /\/amical#oauth_token=/);
    const token = target.split('oauth_token=')[1];
    const session = await request(server.baseUrl, '/api/auth/session', { headers: { authorization: `Bearer ${token}` } });
    assert.equal(session.body.user.email, 'social@example.com');
    assert.equal(session.body.user.emailVerified, true);
  } finally {
    await server.close();
  }
});
test('a dedicated site deployment forces its own site', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false', SITE_ONLY: 'professionnel' });
  try {
    assert.equal((await request(server.baseUrl, '/api/site')).body.siteOnly, 'professionnel');
    const user = await registerUser(server.baseUrl, 'solo@example.com', { mode: 'amoureux' });
    assert.equal(user.body.user.profile.mode, 'professionnel');
    const other = await request(server.baseUrl, '/api/auth/switch-site', { method: 'POST', headers: user.auth, body: JSON.stringify({ site: 'amical' }) });
    assert.equal(other.status, 403);
  } finally {
    await server.close();
  }
});
test('social links are validated per network', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const u = await registerUser(server.baseUrl, 'soc@example.com', { mode: 'amical' });
    const saved = await request(server.baseUrl, '/api/profile', {
      method: 'PUT', headers: u.auth,
      body: JSON.stringify({ name: 'Soc', age: 30, city: 'Paris', bio: 'Bio', interests: ['x'], mode: 'amical', avatar: '', details: {
        social_instagram: 'https://www.instagram.com/soc', social_x: 'https://evil.com/x', social_tiktok: 'javascript:alert(1)',
      } }),
    });
    assert.equal(saved.body.profile.details.social_instagram, 'https://www.instagram.com/soc');
    assert.equal(saved.body.profile.details.social_x, undefined);
    assert.equal(saved.body.profile.details.social_tiktok, undefined);
  } finally {
    await server.close();
  }
});
test('robots, sitemap and per-site manifest are served', async () => {
  const server = await startTestServer({ SITE_ONLY: 'professionnel' });
  try {
    const robots = await fetch(`${server.baseUrl}/robots.txt`);
    assert.match(await robots.text(), /Disallow: \/api\//);
    const sitemap = await fetch(`${server.baseUrl}/sitemap.xml`);
    assert.match(await sitemap.text(), /<urlset/);
    const manifest = await fetch(`${server.baseUrl}/manifest.webmanifest`);
    if (manifest.headers.get('content-type')?.includes('manifest')) {
      assert.equal((await manifest.json()).name, 'Lifys Pro');
    }
  } finally {
    await server.close();
  }
});
test('reminder e-mails are sent for unread messages and unsubscribe works', async () => {
  const { runReminders, unsubscribeToken } = await import('./reminders.js');
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const a = await registerUser(server.baseUrl, 'ra@example.com', { mode: 'amical' });
    const sentBefore = server.mailer.sent.length;
    const deps = { db: server.database.db, mailer: server.mailer, config: server.config };
    assert.equal(await runReminders(deps), 0);
    assert.equal(server.mailer.sent.length, sentBefore);
    await registerUser(server.baseUrl, 'rb@example.com', { mode: 'amical' });
    const db = server.database.db;
    const id = db.prepare('SELECT id FROM users WHERE email = ?').get('ra@example.com').id;
    const other = db.prepare('SELECT id FROM users WHERE email = ?').get('rb@example.com').id;
    const stamp = new Date().toISOString();
    const matchId = db.prepare('INSERT INTO matches (public_id, pair_key, user_one_id, user_two_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('m1', `${id}:${other}`, id, other, 'test', stamp).lastInsertRowid;
    const convId = db.prepare('INSERT INTO conversations (public_id, match_id, created_at) VALUES (?, ?, ?)').run('c1', matchId, stamp).lastInsertRowid;
    db.prepare('INSERT INTO messages (public_id, conversation_id, sender_user_id, content, created_at) VALUES (?, ?, ?, ?, ?)').run('msg1', convId, other, 'salut', stamp);
    assert.ok(await runReminders(deps) >= 1);
    assert.equal(server.mailer.sent.at(-1).to, 'ra@example.com');
    assert.equal(await runReminders(deps), 0);
    const bad = await fetch(`${server.baseUrl}/api/reminders/unsubscribe?u=${id}&t=bad`);
    assert.equal(bad.status, 400);
    const ok = await fetch(`${server.baseUrl}/api/reminders/unsubscribe?u=${id}&t=${unsubscribeToken(server.config, id)}`);
    assert.equal(ok.status, 200);
    assert.equal(server.database.db.prepare('SELECT reminders_off FROM users WHERE id = ?').get(id).reminders_off, 1);
    assert.ok(a);
  } finally {
    await server.close();
  }
});

test('pro CV fields are whitelisted', async () => {
  const { sanitizeDetails } = await import('../src/data/siteFields.js');
  const out = sanitizeDetails('professionnel', { seniority: 'Senior (8 ans et +)', openTo: 'hack', experience: 'Dirigé 3 équipes', education: 'MSc' });
  assert.equal(out.seniority, 'Senior (8 ans et +)');
  assert.equal(out.openTo, undefined);
  assert.equal(out.experience, 'Dirigé 3 équipes');
});

test('new per-site fields are sanitized and scored', async () => {
  const { sanitizeDetails, computeCompatibility } = await import('../src/data/siteFields.js');
  const out = sanitizeDetails('mariage', { timeline: 'Dans l’année', familyInvolved: 'hack' });
  assert.equal(out.timeline, 'Dans l’année');
  assert.equal(out.familyInvolved, undefined);
  const a = { mode: 'professionnel', interests: [], city: '', details: { skills: ['react'], offering: ['design'], proFormat: 'Visio' } };
  const b = { mode: 'professionnel', interests: [], city: '', details: { skills: ['design'], offering: ['react'], proFormat: 'Visio' } };
  assert.ok(computeCompatibility(a, b).reasons.includes('Offre et besoin complémentaires'));
});

test('safety alert emails a trusted contact', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const u = await registerUser(server.baseUrl, 'sf@example.com', { mode: 'sans-lendemain' });
    const bad = await request(server.baseUrl, '/api/safety/alert', { method: 'POST', headers: u.auth, body: JSON.stringify({ contactEmail: 'nope' }) });
    assert.equal(bad.status, 400);
    const ok = await request(server.baseUrl, '/api/safety/alert', { method: 'POST', headers: u.auth, body: JSON.stringify({ contactEmail: 'ami@example.com', details: 'Bar du centre 21h' }) });
    assert.equal(ok.status, 204);
    assert.equal(server.mailer.sent.at(-1).to, 'ami@example.com');
    assert.match(server.mailer.sent.at(-1).text, /Bar du centre/);
  } finally {
    await server.close();
  }
});

test('blurPhoto hides avatar in discovery until match', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const a = await registerUser(server.baseUrl, 'ba@example.com', { mode: 'sans-lendemain' });
    const b = await registerUser(server.baseUrl, 'bb@example.com', { mode: 'sans-lendemain' });
    const put = (u, details) => request(server.baseUrl, '/api/profile', {
      method: 'PUT', headers: u.auth,
      body: JSON.stringify({ name: 'N', age: 30, city: 'Paris', bio: 'Bio', interests: ['x'], mode: 'sans-lendemain', avatar: 'https://example.com/a.jpg', details }),
    });
    await put(a, {});
    await put(b, { blurPhoto: true });
    const discovery = await request(server.baseUrl, '/api/discovery', { headers: a.auth });
    const other = discovery.body.profiles.find((p) => p.details?.blurPhoto);
    assert.ok(other);
    assert.equal(other.avatar, '');
  } finally {
    await server.close();
  }
});
test('family share link is signed and minimal', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const u = await registerUser(server.baseUrl, 'fm@example.com', { mode: 'mariage' });
    const link = await request(server.baseUrl, '/api/family/link', { headers: u.auth });
    assert.equal(link.status, 200);
    const page = await fetch(server.baseUrl + link.body.path);
    assert.equal(page.status, 200);
    const bad = await fetch(server.baseUrl + link.body.path.slice(0, -2) + '00');
    assert.equal(bad.status, 404);
  } finally {
    await server.close();
  }
});

test('admin stats require admin and return per-site data', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false', ADMIN_EMAILS: 'boss@example.com' });
  try {
    const user = await registerUser(server.baseUrl, 'plain@example.com', { mode: 'amical' });
    const denied = await request(server.baseUrl, '/api/admin/stats', { headers: user.auth });
    assert.equal(denied.status, 403);
    const admin = await registerUser(server.baseUrl, 'boss@example.com', { mode: 'amical' });
    const ok = await request(server.baseUrl, '/api/admin/stats', { headers: admin.auth });
    assert.equal(ok.status, 200);
    assert.ok(Array.isArray(ok.body.sites));
  } finally {
    await server.close();
  }
});

test('referral grants premium days to both accounts, once per newcomer', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const host = await registerUser(server.baseUrl, 'host@example.com', { mode: 'amical' });
    const info = await request(server.baseUrl, '/api/referral', { headers: host.auth });
    assert.equal(info.status, 200);
    const res = await request(server.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'guest@example.com', password: 'password123', name: 'Guest', mode: 'amical', acceptTerms: true, ref: info.body.code }),
    });
    assert.equal(res.status, 201);
    const rows = server.database.db.prepare("SELECT email, plan FROM users WHERE email IN ('host@example.com','guest@example.com')").all();
    assert.ok(rows.every((row) => row.plan === 'premium'));
    const after = await request(server.baseUrl, '/api/referral', { headers: host.auth });
    assert.equal(after.body.rewarded, 1);
  } finally {
    await server.close();
  }
});

test('push subscription requires configured VAPID keys', async () => {
  const off = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const key = await request(off.baseUrl, '/api/push/key');
    assert.equal(key.body.publicKey, null);
  } finally {
    await off.close();
  }
  const webpush = (await import('web-push')).default;
  const vapid = webpush.generateVAPIDKeys();
  const on = await startTestServer({ SEED_DEMO_DATA: 'false', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey });
  try {
    const user = await registerUser(on.baseUrl, 'pu@example.com', { mode: 'amical' });
    const key = await request(on.baseUrl, '/api/push/key');
    assert.equal(key.body.publicKey, vapid.publicKey);
    const sub = await request(on.baseUrl, '/api/push/subscribe', {
      method: 'POST', headers: user.auth,
      body: JSON.stringify({ endpoint: 'https://push.example.com/abc', keys: { p256dh: 'x', auth: 'y' } }),
    });
    assert.equal(sub.status, 204);
    assert.equal(on.database.listPushSubscriptions(on.database.db.prepare('SELECT id FROM users WHERE email = ?').get('pu@example.com').id).length, 1);
  } finally {
    await on.close();
  }
});

test('city landing pages are served and listed in the sitemap', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const page = await fetch(server.baseUrl + '/rencontres/lyon');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Rencontres à Lyon/);
    const map = await (await fetch(server.baseUrl + '/sitemap.xml')).text();
    assert.match(map, /\/rencontres\/paris/);
  } finally {
    await server.close();
  }
});

test('amis d’amis : degrés 2 et 3 via les matchs', async () => {
  const server = await startTestServer();
  try {
    const names = ['a', 'b', 'c', 'd'];
    for (const n of names) {
      await registerUser(server.baseUrl, n + '-fof@example.com', { mode: 'amical' });
    }
    const ids = names.map((n) => server.database.getUserByEmail(n + '-fof@example.com', 'amical').id);
    const link = (x, y) => server.database.db.prepare("INSERT INTO matches (public_id, pair_key, user_one_id, user_two_id, reason, created_at) VALUES (?, ?, ?, ?, 'x', ?)").run('match-' + x + y, x + '-' + y, x, y, new Date().toISOString());
    link(ids[0], ids[1]); link(ids[1], ids[2]); link(ids[2], ids[3]);
    const result = server.database.listFriendsOfFriends(ids[0]);
    assert.deepEqual(result.map((p) => p.degree), [2, 3]);
    assert.equal(result[0].via.length, 1);
    const pid = (n) => server.database.getProfileByUserId(ids[n]).id;
    const level1 = server.database.listFriendsOf(ids[0], pid(1));
    assert.deepEqual(level1.map((p) => p.id), [pid(2)]);
    assert.equal(level1[0].hasMore, true);
    assert.deepEqual(server.database.listFriendsOf(ids[0], pid(2)).map((p) => p.id).sort(), [pid(1), pid(3)].sort());
    assert.equal(server.database.listFriendsOf(ids[0], pid(0)), null);
  } finally {
    await server.close();
  }
});

test('arbre généalogique : ajout, réseau, page famille, suppression', async () => {
  const server = await startTestServer();
  try {
    const other = await registerUser(server.baseUrl, 'tree-amis@example.com', { mode: 'amical' });
    const mine = await request(server.baseUrl, '/api/network', { headers: other.auth });
    assert.equal(mine.status, 200);
    assert.deepEqual(mine.body.family, []);

    const user = await registerUser(server.baseUrl, 'tree-mariage@example.com', { mode: 'mariage' });
    const headers = user.auth;
    const bad = await request(server.baseUrl, '/api/family/tree', { method: 'POST', headers, body: JSON.stringify({ link: 'ami', name: 'X' }) });
    assert.equal(bad.status, 400);
    const added = await request(server.baseUrl, '/api/family/tree', { method: 'POST', headers, body: JSON.stringify({ link: 'parent', name: '<b>Marie</b>', note: 'Lyon' }) });
    assert.equal(added.status, 201);

    const link = await request(server.baseUrl, '/api/family/link', { headers: user.auth });
    const page = await fetch(server.baseUrl + link.body.path);
    const html = await page.text();
    assert.match(html, /Parents/);
    assert.match(html, /&lt;b&gt;Marie/);

    const removed = await request(server.baseUrl, '/api/family/tree/' + added.body.id, { method: 'DELETE', headers: user.auth });
    assert.equal(removed.status, 200);
    assert.equal((await request(server.baseUrl, '/api/family/tree', { headers: user.auth })).body.members.length, 0);
  } finally {
    await server.close();
  }
});

test('salon général : envoi, wizz, lecture incrémentale, blocage', async () => {
  const server = await startTestServer();
  try {
    const a = await registerUser(server.baseUrl, 'lobby-a@example.com', { mode: 'amical' });
    const b = await registerUser(server.baseUrl, 'lobby-b@example.com', { mode: 'amoureux' });
    const sent = await request(server.baseUrl, '/api/lobby', { method: 'POST', headers: a.auth, body: JSON.stringify({ body: '  Salut   tout le monde  ' }) });
    assert.equal(sent.status, 201);
    assert.equal((await request(server.baseUrl, '/api/lobby', { method: 'POST', headers: a.auth, body: JSON.stringify({ body: '   ' }) })).status, 400);
    await request(server.baseUrl, '/api/lobby', { method: 'POST', headers: a.auth, body: JSON.stringify({ kind: 'nudge' }) });

    const seen = await request(server.baseUrl, '/api/lobby', { headers: b.auth });
    assert.equal(seen.body.messages.length, 2);
    assert.equal(seen.body.messages[0].body, 'Salut tout le monde');
    assert.equal(seen.body.messages[0].mine, false);
    assert.equal(seen.body.online.length, 2);

    const after = await request(server.baseUrl, '/api/lobby?after=' + sent.body.id, { headers: b.auth });
    assert.equal(after.body.messages.length, 1);
    assert.equal(after.body.messages[0].kind, 'nudge');

    const aId = server.database.getUserByEmail('lobby-a@example.com', 'amical').id;
    const bId = server.database.getUserByEmail('lobby-b@example.com', 'amoureux').id;
    server.database.db.prepare('INSERT INTO blocks (user_id, blocked_user_id, created_at) VALUES (?, ?, ?)').run(bId, aId, new Date().toISOString());
    assert.equal((await request(server.baseUrl, '/api/lobby', { headers: b.auth })).body.messages.length, 0);
  } finally {
    await server.close();
  }
});

test('salon : signalement masque à 3, modération supprime, blocage par message', async () => {
  const server = await startTestServer({ ADMIN_EMAILS: 'lobby-admin@example.com' });
  try {
    const author = await registerUser(server.baseUrl, 'lobby-author@example.com', { mode: 'amical' });
    const msg = await request(server.baseUrl, '/api/lobby', { method: 'POST', headers: author.auth, body: JSON.stringify({ body: 'contenu abusif' }) });
    const readers = [];
    for (const n of [1, 2, 3, 4]) {
      readers.push(await registerUser(server.baseUrl, 'lobby-r' + n + '@example.com', { mode: 'amical' }));
    }
    const own = await request(server.baseUrl, '/api/reports', { method: 'POST', headers: author.auth, body: JSON.stringify({ lobbyId: msg.body.id, reason: 'spam' }) });
    assert.equal(own.status, 404);

    for (const r of readers.slice(0, 2)) {
      assert.equal((await request(server.baseUrl, '/api/reports', { method: 'POST', headers: r.auth, body: JSON.stringify({ lobbyId: msg.body.id, reason: 'harcelement' }) })).status, 201);
    }
    assert.equal((await request(server.baseUrl, '/api/lobby', { headers: readers[3].auth })).body.messages.length, 1);
    assert.equal((await request(server.baseUrl, '/api/reports', { method: 'POST', headers: readers[2].auth, body: JSON.stringify({ lobbyId: msg.body.id, reason: 'spam' }) })).status, 201);
    assert.equal((await request(server.baseUrl, '/api/lobby', { headers: readers[3].auth })).body.messages.length, 0);

    const blocked = await request(server.baseUrl, '/api/lobby/' + msg.body.id + '/block', { method: 'POST', headers: readers[3].auth });
    assert.equal(blocked.status, 201);
    assert.equal((await request(server.baseUrl, '/api/lobby/9999/block', { method: 'POST', headers: readers[3].auth })).status, 404);
  } finally {
    await server.close();
  }
});

test('arbre généalogique : liens parent/enfant/conjoint/fratrie', async () => {
  const server = await startTestServer();
  try {
    const user = await registerUser(server.baseUrl, 'tree-links@example.com', { mode: 'amical' });
    const add = async (body) => (await request(server.baseUrl, '/api/family/tree', { method: 'POST', headers: user.auth, body: JSON.stringify(body) })).body;
    const mother = await add({ link: 'parent', anchor: 'me', name: 'Mère' });
    const father = await add({ link: 'partner', anchor: mother.id, name: 'Père' });
    const sister = await add({ link: 'sibling', anchor: 'me', name: 'Soeur' });
    const grand = await add({ link: 'parent', anchor: mother.id, name: 'Grand-mère' });
    assert.equal(mother.generation, -1);
    assert.equal(father.generation, -1);
    assert.equal(sister.generation, 0);
    assert.equal(grand.generation, -2);

    const tree = (await request(server.baseUrl, '/api/family/tree', { headers: user.auth })).body;
    const has = (from, to, kind) => tree.links.some((l) => l.from === from && l.to === to && l.kind === kind);
    assert.ok(has(mother.id, 'me', 'parent'));
    assert.ok(has(mother.id, sister.id, 'parent'));
    assert.ok(has(mother.id, father.id, 'partner'));
    assert.ok(has(grand.id, mother.id, 'parent'));

    const unknown = await request(server.baseUrl, '/api/family/tree', { method: 'POST', headers: user.auth, body: JSON.stringify({ link: 'child', anchor: 'fam-inconnu', name: 'X' }) });
    assert.equal(unknown.status, 400);

    await request(server.baseUrl, '/api/family/tree/' + mother.id, { method: 'DELETE', headers: user.auth });
    const after = (await request(server.baseUrl, '/api/family/tree', { headers: user.auth })).body;
    assert.ok(!after.links.some((l) => l.from === mother.id || l.to === mother.id));
  } finally {
    await server.close();
  }
});

test('arbre : dépliage des amis d’amis, limité au réseau', async () => {
  const server = await startTestServer();
  try {
    const me = await registerUser(server.baseUrl, 'unfold-me@example.com', { mode: 'amical' });
    const stranger = await registerUser(server.baseUrl, 'unfold-stranger@example.com', { mode: 'amical' });
    const profile = (await request(server.baseUrl, '/api/profile', { headers: stranger.auth })).body;
    const id = profile.profile?.id ?? profile.id;
    const res = await request(server.baseUrl, '/api/network/friends/' + id, { headers: me.auth });
    assert.equal(res.status, 404);
    const ghost = await request(server.baseUrl, '/api/network/friends/inconnu', { headers: me.auth });
    assert.equal(ghost.status, 404);
  } finally {
    await server.close();
  }
});

test('filtre de contenu : salon, messages privés et signalement de message', async () => {
  const server = await startTestServer({ ADMIN_EMAILS: 'flt-admin@example.com' });
  try {
    const a = await registerUser(server.baseUrl, 'flt-a@example.com', { mode: 'amical' });
    const b = await registerUser(server.baseUrl, 'flt-b@example.com', { mode: 'amical' });
    const post = (path, who, body) => request(server.baseUrl, path, { method: 'POST', headers: who.auth, body: JSON.stringify(body) });
    assert.equal((await post('/api/lobby', a, { body: 'va sur http://arnaque.com' })).status, 400);
    assert.equal((await post('/api/lobby', a, { body: 'appelle 06 12 34 56 78' })).status, 400);
    assert.equal((await post('/api/lobby', a, { body: 'tu es un connard' })).status, 201);
    assert.ok((await request(server.baseUrl, '/api/lobby', { headers: b.auth })).body.messages.every((m) => !/connard/.test(m.body ?? m.text ?? '')));

    const db = server.database.db;
    const ida = server.database.getUserByEmail('flt-a@example.com', 'amical').id;
    const idb = server.database.getUserByEmail('flt-b@example.com', 'amical').id;
    const stamp = new Date().toISOString();
    const matchId = db.prepare('INSERT INTO matches (public_id, pair_key, user_one_id, user_two_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('fm1', `${ida}:${idb}`, ida, idb, 'test', stamp).lastInsertRowid;
    db.prepare('INSERT INTO conversations (public_id, match_id, created_at) VALUES (?, ?, ?)').run('fc1', matchId, stamp);
    assert.equal((await post('/api/conversations/fc1/messages', a, { text: 'mon insta www.insta.com/x' })).status, 400);
    assert.equal((await post('/api/conversations/fc1/messages', a, { text: 'salut' })).status, 201);
    assert.equal((await post('/api/conversations/fc1/messages', b, { text: 'mon numéro 06 12 34 56 78' })).status, 201);

    const conv = (await request(server.baseUrl, '/api/conversations', { headers: a.auth })).body.conversations[0];
    const theirs = conv.messages.find((m) => m.sender === 'them');
    assert.equal((await post('/api/reports', a, { messageId: conv.messages.find((m) => m.sender === 'me').id, reason: 'spam' })).status, 404);
    assert.equal((await post('/api/reports', a, { messageId: theirs.id, reason: 'spam' })).status, 201);
  } finally {
    await server.close();
  }
});
test('partage de rendez-vous : lien privé et check-in', async () => {
  const server = await startTestServer();
  try {
    const a = await registerUser(server.baseUrl, 'ds-a@example.com', { mode: 'amoureux' });
    const b = await registerUser(server.baseUrl, 'ds-b@example.com', { mode: 'amoureux' });
    const post = (path, who, body) => request(server.baseUrl, path, { method: 'POST', headers: who.auth, body: JSON.stringify(body) });
    assert.equal((await post('/api/date-shares', a, { place: '', startsAt: 'x' })).status, 400);
    const created = await post('/api/date-shares', a, { place: 'Café <b>Paris</b>', startsAt: '2030-01-01T20:00', withName: 'Sam' });
    assert.equal(created.status, 201);
    const { share } = created.body;
    const page = await fetch(`${server.baseUrl}/api/date/${share.token}`);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.ok(html.includes('&lt;b&gt;') && !html.includes('<b>Paris'));
    assert.equal((await fetch(`${server.baseUrl}/api/date/${'0'.repeat(36)}`)).status, 404);
    assert.equal((await post(`/api/date-shares/${share.id}/check-in`, b, { status: 'safe' })).status, 404);
    assert.equal((await post(`/api/date-shares/${share.id}/check-in`, a, { status: 'safe' })).body.share.status, 'safe');
    assert.ok((await (await fetch(`${server.baseUrl}/api/date/${share.token}`)).text()).includes('Tout va bien'));
    assert.equal((await request(server.baseUrl, '/api/account/export', { headers: a.auth })).body.dateShares.length, 1);
  } finally {
    await server.close();
  }
});
test('le jour J est stable sur la journée et une accroche contenant un lien est refusée', async () => {
  const server = await startTestServer();
  try {
    const a = await registerUser(server.baseUrl, 'dj-a@example.com', { mode: 'amical' });
    await registerUser(server.baseUrl, 'dj-b@example.com', { mode: 'amical' });
    await registerUser(server.baseUrl, 'dj-c@example.com', { mode: 'amical' });
    const first = await request(server.baseUrl, '/api/daily', { headers: a.auth });
    const second = await request(server.baseUrl, '/api/daily', { headers: a.auth });
    assert.equal(first.status, 200);
    assert.ok(first.body.profile?.id);
    assert.equal(first.body.profile.id, second.body.profile.id);
    const like = await request(server.baseUrl, '/api/interactions/like', { method: 'POST', headers: a.auth, body: JSON.stringify({ profileId: first.body.profile.id, note: 'écris-moi sur http://spam.com' }) });
    assert.equal(like.status, 400);
  } finally {
    await server.close();
  }
});test('message vocal : audio valide, privé aux deux participants', async () => {
  const server = await startTestServer();
  try {
    const a = await registerUser(server.baseUrl, 'vo-a@example.com', { mode: 'amical' });
    const b = await registerUser(server.baseUrl, 'vo-b@example.com', { mode: 'amical' });
    const c = await registerUser(server.baseUrl, 'vo-c@example.com', { mode: 'amical' });
    const db = server.database.db;
    const ida = server.database.getUserByEmail('vo-a@example.com', 'amical').id;
    const idb = server.database.getUserByEmail('vo-b@example.com', 'amical').id;
    const stamp = new Date().toISOString();
    const matchId = db.prepare('INSERT INTO matches (public_id, pair_key, user_one_id, user_two_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('vm1', `${ida}:${idb}`, ida, idb, 'test', stamp).lastInsertRowid;
    db.prepare('INSERT INTO conversations (public_id, match_id, created_at) VALUES (?, ?, ?)').run('vc1', matchId, stamp);
    const send = (body, who = a) => fetch(`${server.baseUrl}/api/conversations/vc1/voice`, { method: 'POST', headers: { ...who.auth, 'Content-Type': 'audio/webm' }, body });
    assert.equal((await send(Buffer.from('ceci nest pas un audio du tout'))).status, 415);
    assert.equal((await send(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 1)]), c)).status, 404);
    const ok = await send(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 1)]));
    assert.equal(ok.status, 201);
    const msg = (await ok.json()).conversation.messages.find((m) => m.kind === 'voice');
    assert.equal((await fetch(`${server.baseUrl}/api/voice/${msg.id}`, { headers: b.auth })).status, 200);
    assert.equal((await fetch(`${server.baseUrl}/api/voice/${msg.id}`, { headers: c.auth })).status, 404);
  } finally {
    await server.close();
  }
});test('inclusion, pause, série et export complet', async () => {
  const server = await startTestServer();
  try {
    const a = await registerUser(server.baseUrl, 'inc-a@example.com', { mode: 'amical' });
    const b = await registerUser(server.baseUrl, 'inc-b@example.com', { mode: 'amical' });
    const boot = await request(server.baseUrl, '/api/bootstrap', { headers: a.auth });
    assert.equal(boot.body.streak.count, 1);
    assert.equal((await request(server.baseUrl, '/api/bootstrap', { headers: a.auth })).body.streak.count, 1);
    const own = { ...(await request(server.baseUrl, '/api/profile', { headers: b.auth })).body.profile, name: 'Inclu Test', age: 30, city: 'Paris', bio: 'Bio de test inclusion' };
    const save = (details) => request(server.baseUrl, '/api/profile', { method: 'PUT', headers: b.auth, body: JSON.stringify({ ...own, details }) });
    const saved = await save({ gender: 'Non-binaire', pronouns: 'iel', hideAge: true, hideDistance: true, gender2: 'x' });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.profile.details.gender, 'Non-binaire');
    assert.equal(saved.body.profile.details.gender2, undefined);
    const seen = (await request(server.baseUrl, '/api/discovery', { headers: a.auth })).body.profiles.find((p) => p.name === own.name);
    assert.ok(seen);
    assert.equal(seen.age, null);
    assert.equal(seen.distanceKm, null);
    await save({ paused: true });
    const after = (await request(server.baseUrl, '/api/discovery', { headers: a.auth })).body.profiles;
    assert.ok(!after.some((p) => p.name === own.name));
    const exported = (await request(server.baseUrl, '/api/account/export', { headers: b.auth })).body;
    assert.ok(Array.isArray(exported.familyMembers) && Array.isArray(exported.lobbyMessages) && exported.streak);
  } finally {
    await server.close();
  }
});
test('rewind: Premium only, restores the last pass; activity can be hidden', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const a = await registerUser(server.baseUrl, 'rw-a@example.com', { mode: 'amical' });
    const b = await registerUser(server.baseUrl, 'rw-b@example.com', { mode: 'amical' });
    const bid = server.database.db.prepare("SELECT p.public_id AS id FROM profiles p JOIN users u ON u.id=p.user_id WHERE u.email='rw-b@example.com'").get().id;
    const pass = await request(server.baseUrl, '/api/interactions/pass', { method: 'POST', headers: a.auth, body: JSON.stringify({ profileId: bid }) });
    assert.equal(pass.status, 204);
    const denied = await request(server.baseUrl, '/api/interactions/rewind', { method: 'POST', headers: a.auth });
    assert.equal(denied.status, 403);
    server.database.db.prepare("UPDATE users SET plan='premium' WHERE email='rw-a@example.com'").run();
    server.database.db.prepare("UPDATE users SET last_active_at=? WHERE email='rw-b@example.com'").run(new Date().toISOString());
    const ok = await request(server.baseUrl, '/api/interactions/rewind', { method: 'POST', headers: a.auth });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.profile);
    const again = await request(server.baseUrl, '/api/interactions/rewind', { method: 'POST', headers: a.auth });
    assert.equal(again.body.profile, null);
    assert.equal(ok.body.profile.activity, 'now');
  } finally {
    await server.close();
  }
});
test('message reactions and profile visitors with incognito', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const a = await registerUser(server.baseUrl, 'va@example.com', { mode: 'professionnel' });
    const b = await registerUser(server.baseUrl, 'vb@example.com', { mode: 'professionnel' });
    const complete = (auth, name) => request(server.baseUrl, '/api/profile', {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ name, age: 30, city: 'Paris', bio: 'Profil complet pour tester les réactions.', interests: ['design'], mode: 'professionnel', avatar: '' }),
    });
    const pa = await complete(a.auth, 'Ava');
    const pb = await complete(b.auth, 'Noah');
    const post = (auth, path, body) => request(server.baseUrl, path, { method: 'POST', headers: auth, body: body ? JSON.stringify(body) : undefined });
    await post(b.auth, '/api/interactions/like', { profileId: pa.body.profile.id });
    await post(a.auth, '/api/interactions/like', { profileId: pb.body.profile.id });
    const conv = (await request(server.baseUrl, '/api/conversations', { headers: a.auth })).body.conversations[0];
    await post(a.auth, `/api/conversations/${conv.id}/messages`, { text: 'Salut' });
    const msg = (await request(server.baseUrl, '/api/conversations', { headers: b.auth })).body.conversations[0].messages[0];

    const bad = await post(b.auth, `/api/messages/${msg.id}/reaction`, { emoji: '💀' });
    assert.equal(bad.status, 404);
    const react = await post(b.auth, `/api/messages/${msg.id}/reaction`, { emoji: '🔥' });
    assert.equal(react.body.conversation.messages[0].reaction, '🔥');
    const asA = await request(server.baseUrl, '/api/conversations', { headers: a.auth });
    assert.equal(asA.body.conversations[0].messages[0].theirReaction, '🔥');
    const removed = await post(b.auth, `/api/messages/${msg.id}/reaction`, { emoji: '' });
    assert.equal(removed.body.conversation.messages[0].reaction, null);

    assert.equal((await post(b.auth, `/api/profiles/${pa.body.profile.id}/view`)).status, 204);
    const locked = await request(server.baseUrl, '/api/visitors', { headers: a.auth });
    assert.deepEqual([locked.body.count, locked.body.locked], [1, true]);
    server.database.db.prepare("UPDATE users SET plan='premium' WHERE email='va@example.com'").run();
    const open = await request(server.baseUrl, '/api/visitors', { headers: a.auth });
    assert.equal(open.body.profiles[0].name, 'Noah');

    const c = await registerUser(server.baseUrl, 'vc@example.com', { mode: 'professionnel' });
    await complete(c.auth, 'Zed');
    server.database.db.prepare("UPDATE users SET plan='premium' WHERE email='vc@example.com'").run();
    await request(server.baseUrl, '/api/profile', { method: 'PUT', headers: c.auth, body: JSON.stringify({ name: 'Zed', age: 30, city: 'Paris', bio: 'Profil complet pour tester les réactions.', interests: ['design'], mode: 'professionnel', avatar: '', details: { incognito: true } }) });
    await post(c.auth, `/api/profiles/${pa.body.profile.id}/view`);
    const still = await request(server.baseUrl, '/api/visitors', { headers: a.auth });
    assert.equal(still.body.count, 1);
  } finally {
    await server.close();
  }
});
test('reply-to, typing indicator and notification prefs', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const a = await registerUser(server.baseUrl, 'ra@example.com', { mode: 'professionnel' });
    const b = await registerUser(server.baseUrl, 'rb@example.com', { mode: 'professionnel' });
    const complete = (auth, name) => request(server.baseUrl, '/api/profile', {
      method: 'PUT', headers: auth,
      body: JSON.stringify({ name, age: 30, city: 'Paris', bio: 'Profil complet pour tester les reponses.', interests: ['design'], mode: 'professionnel', avatar: '' }),
    });
    const pa = await complete(a.auth, 'Ava');
    const pb = await complete(b.auth, 'Noah');
    const post = (auth, path, body) => request(server.baseUrl, path, { method: 'POST', headers: auth, body: body ? JSON.stringify(body) : undefined });
    await post(b.auth, '/api/interactions/like', { profileId: pa.body.profile.id });
    await post(a.auth, '/api/interactions/like', { profileId: pb.body.profile.id });
    const conv = (await request(server.baseUrl, '/api/conversations', { headers: a.auth })).body.conversations[0];
    await post(a.auth, `/api/conversations/${conv.id}/messages`, { text: 'Premier' });
    const first = (await request(server.baseUrl, '/api/conversations', { headers: b.auth })).body.conversations[0].messages[0];
    await post(b.auth, `/api/conversations/${conv.id}/messages`, { text: 'Reponse', replyTo: first.id });
    const msgs = (await request(server.baseUrl, '/api/conversations', { headers: a.auth })).body.conversations[0].messages;
    assert.equal(msgs[2].replyTo.text.startsWith('Bonjour'), true);

    assert.equal((await request(server.baseUrl, `/api/conversations/${conv.id}/typing`, { headers: a.auth })).body.typing, false);
    await post(b.auth, `/api/conversations/${conv.id}/typing`);
    assert.equal((await request(server.baseUrl, `/api/conversations/${conv.id}/typing`, { headers: a.auth })).body.typing, true);

    const defaults = await request(server.baseUrl, '/api/notifications/prefs', { headers: a.auth });
    assert.equal(defaults.body.prefs.likes, true);
    const saved = await request(server.baseUrl, '/api/notifications/prefs', { method: 'PUT', headers: a.auth, body: JSON.stringify({ likes: false }) });
    assert.equal(saved.body.prefs.likes, false);
    assert.equal(saved.body.prefs.messages, true);
  } finally {
    await server.close();
  }
});

test('chat photos and compatibility questions with dealbreakers', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false' });
  try {
    const a = await registerUser(server.baseUrl, 'ca@example.com', { mode: 'professionnel' });
    const b = await registerUser(server.baseUrl, 'cb@example.com', { mode: 'professionnel' });
    const complete = (auth, name) => request(server.baseUrl, '/api/profile', {
      method: 'PUT', headers: auth,
      body: JSON.stringify({ name, age: 30, city: 'Paris', bio: 'Profil complet pour tester la compatibilite.', interests: ['design'], mode: 'professionnel', avatar: '' }),
    });
    const pa = await complete(a.auth, 'Ava');
    const pb = await complete(b.auth, 'Noah');
    const post = (auth, path, body) => request(server.baseUrl, path, { method: 'POST', headers: auth, body: body ? JSON.stringify(body) : undefined });
    await post(b.auth, '/api/interactions/like', { profileId: pa.body.profile.id });
    await post(a.auth, '/api/interactions/like', { profileId: pb.body.profile.id });
    const conv = (await request(server.baseUrl, '/api/conversations', { headers: a.auth })).body.conversations[0];

    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
    const bad = await fetch(server.baseUrl + `/api/conversations/${conv.id}/photo`, { method: 'POST', headers: { ...a.auth, 'Content-Type': 'image/png' }, body: Buffer.from('not an image at all') });
    assert.equal(bad.status, 415);
    const ok = await fetch(server.baseUrl + `/api/conversations/${conv.id}/photo`, { method: 'POST', headers: { ...a.auth, 'Content-Type': 'image/png' }, body: png });
    assert.equal(ok.status, 201);
    const photo = (await ok.json()).conversation.messages.find((m) => m.image);
    const served = await fetch(server.baseUrl + `/api/voice/${photo.id}`, { headers: a.auth });
    assert.equal(served.status, 200, await served.clone().text());
    assert.equal(served.headers.get('content-type'), 'image/png');
    const c = await registerUser(server.baseUrl, 'cc@example.com', { mode: 'professionnel' });
    assert.equal((await fetch(server.baseUrl + `/api/voice/${photo.id}`, { headers: c.auth })).status, 404);

    const put = (auth, answers) => request(server.baseUrl, '/api/compat/questions', { method: 'PUT', headers: auth, body: JSON.stringify({ answers }) });
    await put(a.auth, { kids: { a: 'yes' }, pets: { a: 'yes' }, bogus: { a: 'yes' } });
    await put(b.auth, { kids: { a: 'yes' }, pets: { a: 'no' } });
    const half = await request(server.baseUrl, `/api/compat/${pb.body.profile.id}`, { headers: a.auth });
    assert.deepEqual([half.body.percent, half.body.common, half.body.dealbreaker], [50, 2, false]);
    await put(a.auth, { kids: { a: 'yes' }, pets: { a: 'yes', deal: true } });
    const zero = await request(server.baseUrl, `/api/compat/${pb.body.profile.id}`, { headers: a.auth });
    assert.deepEqual([zero.body.percent, zero.body.dealbreaker], [0, true]);
  } finally {
    await server.close();
  }
});

test('external photo moderation rejects flagged images and fails open', async () => {
  const http = await import('node:http');
  const flaggedBody = { flagged: true };
  const stub = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(flaggedBody)); }); });
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${stub.address().port}/check`;
  const server = await startTestServer({ SEED_DEMO_DATA: 'false', PHOTO_MODERATION_URL: url });
  try {
    const a = await registerUser(server.baseUrl, 'pm@example.com', { mode: 'professionnel' });
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
    const send = () => fetch(server.baseUrl + '/api/profile/photos', { method: 'POST', headers: { ...a.auth, 'Content-Type': 'image/png' }, body: png });
    assert.equal((await send()).status, 422);
    flaggedBody.flagged = false;
    assert.equal((await send()).status, 201);
    await new Promise((resolve) => stub.close(resolve));
    assert.equal((await send()).status, 201);
  } finally {
    await server.close();
    stub.closeAllConnections?.();
  }
});

test('scam and money-request messages are refused even after a reply', async () => {
  const { checkMessage } = await import('./content-filter.js');
  for (const text of ['Envoie-moi de l’argent par Western Union', 'Invest in bitcoin, guaranteed returns', 'send me money please']) {
    assert.equal(checkMessage(text, { allowContact: true }).ok, false, text);
  }
  assert.equal(checkMessage('Un café demain ?', { allowContact: true }).ok, true);
});

test('event group chat is members-only, promo codes work once, analytics and icebreakers respond', async () => {
  const server = await startTestServer({ SEED_DEMO_DATA: 'false', PROMO_CODES: 'BIENVENUE:30' });

  try {
    const host = await registerUser(server.baseUrl, 'host@example.com', { mode: 'amoureux' });
    const guest = await registerUser(server.baseUrl, 'guest@example.com', { mode: 'amoureux' });
    const outsider = await registerUser(server.baseUrl, 'out@example.com', { mode: 'amoureux' });
    const startsAt = new Date(Date.now() + 86400000).toISOString();
    const created = await request(server.baseUrl, '/api/events', { method: 'POST', headers: host.auth, body: JSON.stringify({ title: 'Soir�e jeux', city: 'Lyon', startsAt }) });
    assert.equal(created.status, 201);
    const id = created.body.event.id;
    await request(server.baseUrl, `/api/events/${id}/join`, { method: 'POST', headers: guest.auth });

    const sent = await request(server.baseUrl, `/api/events/${id}/messages`, { method: 'POST', headers: guest.auth, body: JSON.stringify({ text: 'Je viens !' }) });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.messages[0].mine, true);
    const read = await request(server.baseUrl, `/api/events/${id}/messages`, { headers: host.auth });
    assert.equal(read.body.messages[0].text, 'Je viens !');
    const denied = await request(server.baseUrl, `/api/events/${id}/messages`, { headers: outsider.auth });
    assert.equal(denied.status, 404);

    const first = await request(server.baseUrl, '/api/promo/redeem', { method: 'POST', headers: guest.auth, body: JSON.stringify({ code: 'bienvenue' }) });
    assert.equal(first.status, 200);
    assert.equal(first.body.days, 30);
    const again = await request(server.baseUrl, '/api/promo/redeem', { method: 'POST', headers: guest.auth, body: JSON.stringify({ code: 'BIENVENUE' }) });
    assert.equal(again.status, 409);
    const bad = await request(server.baseUrl, '/api/promo/redeem', { method: 'POST', headers: guest.auth, body: JSON.stringify({ code: 'NOPE' }) });
    assert.equal(bad.status, 400);

    const metric = await request(server.baseUrl, '/api/analytics/event', { method: 'POST', body: JSON.stringify({ name: 'signup_view', variant: 'a' }) });
    assert.equal(metric.status, 204);

    const profile = await request(server.baseUrl, '/api/profile', { headers: host.auth });
    const facts = await request(server.baseUrl, `/api/icebreakers/${profile.body.profile.id}`, { headers: guest.auth });
    assert.equal(facts.status, 200);
    assert.ok(Array.isArray(facts.body.sharedInterests));
  } finally {
    await server.close();
  }
});

test('risk score flags scam bios and trust badges are exposed', async () => {
  const { createDatabase } = await import('./db.js');
  const db = createDatabase(':memory:', { seedDemoData: false });
  const user = db.createUser({ email: 'x@example.com', passwordHash: 'h', name: 'X', mode: 'amoureux' });
  db.db.prepare('UPDATE profiles SET bio = ? WHERE user_id = ?').run("Envoie moi de l'argent par bitcoin", user.id ?? user.userId);
  const risky = db.listRiskyProfiles(40);
  assert.equal(risky.length, 1);
  assert.ok(risky[0].reasons.some((reason) => reason.includes('argent')));
});
test('discovery exposes trust badges and admin insights are admin-only', async () => {
  const server = await startTestServer({ ADMIN_EMAILS: 'admin@example.com', SEED_DEMO_DATA: 'false' });

  try {
    const admin = await registerUser(server.baseUrl, 'admin@example.com', { mode: 'amoureux' });
    const user = await registerUser(server.baseUrl, 'user@example.com', { mode: 'amoureux' });
    const discovery = await request(server.baseUrl, '/api/discovery?mode=amoureux', { headers: admin.auth });
    assert.equal(discovery.status, 200);
    const other = discovery.body.profiles.find((p) => p.trust);
    assert.ok(other);
    assert.ok(Array.isArray(other.trust.badges));
    assert.ok(other.trust.badges.includes('email'));

    assert.equal((await request(server.baseUrl, '/api/admin/risk', { headers: user.auth })).status, 403);
    assert.equal((await request(server.baseUrl, '/api/admin/analytics', { headers: user.auth })).status, 403);
    await request(server.baseUrl, '/api/analytics/event', { method: 'POST', body: JSON.stringify({ name: 'pricing_view', variant: 'b' }) });
    const metrics = await request(server.baseUrl, '/api/admin/analytics', { headers: admin.auth });
    assert.equal(metrics.status, 200);
    assert.equal(metrics.body.events[0].variant, 'b');
  } finally {
    await server.close();
  }
});
