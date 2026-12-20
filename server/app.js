import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import compression from 'compression';
import express from 'express';

import {
  comparePassword,
  createToken,
  hashPassword,
  normalizeEmail,
  validateEmail,
  validatePassword,
  verifyToken,
} from './auth.js';
import { createDatabase, sanitizeProfileInput } from './db.js';
import { checkMessage, maskInsults } from './content-filter.js';
import { applyStripeEvent, createCheckoutSession, createPortalSession, getPlans, verifyStripeSignature } from './billing.js';
import { buildVerificationEmail } from './email-templates.js';
import { createMailer } from './mailer.js';
import { createPhotoChecker } from './photo-check.js';
import { isValidUnsubscribeToken } from './reminders.js';
import { createOAuth, OAUTH_COOKIE, readCookie } from './oauth.js';
import { createRateLimiter } from './rate-limit.js';
import { createPush } from './push.js';
import { COMPAT_QUESTIONS } from './compat-questions.js';
import { createSelfieStore, createUploadStore, createVoiceStore, detectAudioType, detectImageType, MAX_UPLOAD_BYTES, MAX_VOICE_BYTES, ownUploadPattern, UPLOAD_MIME_TYPES, VOICE_CONTENT_TYPES, VOICE_MIME_TYPES } from './uploads.js';

export const TERMS_VERSION = '2026-10-18';
const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const REPORT_REASONS = new Set(['spam', 'harcelement', 'faux-profil', 'contenu-inapproprie', 'mineur', 'autre']);

function createHttpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function sendSession(res, token, profile) {
  res.json({
    token,
    user: {
      email: profile.email,
      emailVerified: profile.emailVerified,
      isAdmin: (res.app.locals.adminEmails ?? []).includes(profile.email),
      profile,
    },
  });
}

export function createApp(config) {
  const database = createDatabase(config.databaseFile, {
    seedDemoData: config.seedDemoData,
    requireEmailVerification: config.requireEmailVerification,
  });
  const mailer = createMailer(config);
  const isPhotoAllowed = createPhotoChecker({ ...config.photoModeration });
  const PHOTO_REFUSED = 'Cette photo a été refusée par le contrôle de contenu.';
  const push = createPush(config);
  const uploads = createUploadStore(config.uploadDir);
  const selfies = createSelfieStore(`${config.uploadDir.replace(/[\\/]+$/, '')}-selfies`);
  const voices = createVoiceStore(`${config.uploadDir.replace(/[\\/]+$/, '')}-voice`);
  const app = express();

  app.disable('x-powered-by');
  app.locals.adminEmails = config.adminEmails;
  app.set('trust proxy', config.trustProxy);
  app.post('/api/billing/webhook', express.raw({ type: '*/*', limit: '100kb' }), (req, res, next) => {
    try {
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
      if (!verifyStripeSignature(rawBody, req.headers['stripe-signature'], config.billing.webhookSecret)) {
        throw createHttpError(400, 'Signature invalide.');
      }

      applyStripeEvent(database, JSON.parse(rawBody));
      res.json({ received: true });
    } catch (error) {
      next(error);
    }
  });

  app.use(compression());
  app.use(express.json({ limit: '100kb' }));

  // Déploiement dédié à un seul site : le site est imposé côté serveur.
  app.get('/api/site', (_req, res) => {
    res.json({ siteOnly: config.siteOnly || null });
  });
  app.use('/api', (req, res, next) => {
    if (!config.siteOnly) {
      next();
      return;
    }
    if (req.path === '/auth/switch-site' && req.body?.site !== config.siteOnly) {
      next(createHttpError(403, 'Ce site est indépendant des autres sites Lifys.'));
      return;
    }
    if (req.body && typeof req.body === 'object') {
      if ('mode' in req.body || req.path === '/auth/register' || req.path === '/profile') req.body.mode = config.siteOnly;
      if (req.path === '/auth/login' || req.path === '/auth/switch-site') req.body.site = config.siteOnly;
    }
    if (req.query.site) req.query.site = config.siteOnly;
    if (req.query.mode && req.query.mode !== 'all') req.query.mode = config.siteOnly;
    next();
  });
  const adsEnabled = Boolean(config.ads?.client);
  const analyticsId = config.analyticsId || '';
  const gaScript = analyticsId ? ' https://www.googletagmanager.com' : '';
  const gaConnect = analyticsId ? ' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com' : '';
  const gaImg = analyticsId ? ' https://*.google-analytics.com https://*.googletagmanager.com' : '';
  const csp = adsEnabled
    ? `default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.adtrafficquality.google${gaScript}; connect-src 'self' https://*.googlesyndication.com https://*.google.com https://*.adtrafficquality.google${gaConnect}; frame-src https://*.googlesyndication.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
    : `default-src 'self'; img-src 'self' data: https://images.unsplash.com${gaImg}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'${gaScript}; connect-src 'self'${gaConnect}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', csp);
    if (config.nodeEnv === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    next();
  });

  const authLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: config.nodeEnv === 'test' ? 1000 : 30,
    message: 'Trop de tentatives. Réessayez dans quelques minutes.',
  });
  app.use('/api/auth', authLimiter);
  const uploadLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: config.nodeEnv === 'test' ? 1000 : 30,
    message: 'Trop d’envois de photos. Réessayez plus tard.',
  });
  app.use('/uploads', express.static(uploads.directory, {
    index: false,
    dotfiles: 'ignore',
    maxAge: '30d',
    immutable: true,
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  }));

  function requireAuth(req, _res, next) {
    const authorization = req.headers.authorization ?? '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';

    if (!token) {
      next(createHttpError(401, 'Authentification requise.'));
      return;
    }

    try {
      const payload = verifyToken(token, config);
      const profile = database.getProfileByUserId(payload.userId);

      if (!profile) {
        next(createHttpError(401, 'Session introuvable.'));
        return;
      }

      if (database.getUserById(payload.userId)?.status !== 'active') {
        next(createHttpError(403, 'Ce compte est suspendu.', 'account_suspended'));
        return;
      }

      req.auth = { token, userId: payload.userId, email: payload.email, profile };
      next();
    } catch {
      next(createHttpError(401, 'Session expirée ou invalide.'));
    }
  }

  function requireVerified(req, _res, next) {
    if (config.requireEmailVerification && !req.auth.profile.emailVerified) {
      next(createHttpError(403, 'Vérifiez votre adresse e-mail pour utiliser cette fonctionnalité.', 'email_not_verified'));
      return;
    }

    next();
  }

  function requireAdmin(req, _res, next) {
    if (!config.adminEmails.includes(req.auth.profile.email)) {
      next(createHttpError(403, 'Accès réservé aux administrateurs.'));
      return;
    }

    next();
  }

  async function sendVerificationEmail(userId, email, lang) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    database.createEmailVerification(userId, hashToken(rawToken), new Date(Date.now() + VERIFICATION_TTL_MS).toISOString());

    const message = buildVerificationEmail(lang, `${config.appUrl}/verify-email?token=${rawToken}`);
    await mailer.send({ to: email, ...message });
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/auth/register', async (req, res, next) => {
    try {
      const email = normalizeEmail(req.body.email);
      const password = req.body.password;
      const initialProfile = sanitizeProfileInput({
        name: req.body.name || email.split('@')[0] || 'Profil Lifys',
        mode: req.body.mode,
      });

      if (!validateEmail(email)) {
        throw createHttpError(400, 'Adresse e-mail invalide.');
      }

      if (!validatePassword(password)) {
        throw createHttpError(400, 'Le mot de passe doit contenir au moins 8 caractères.');
      }

      if (req.body.acceptTerms !== true) {
        throw createHttpError(400, 'Vous devez accepter les CGU et confirmer avoir au moins 18 ans.');
      }

      const account = database.getAccountByEmail(email);
      if (account) {
        if (database.getUserByEmail(email, initialProfile.mode) || !comparePassword(password, account.password_hash)) {
          throw createHttpError(409, 'Un compte existe déjà avec cet e-mail.');
        }
        if (account.status !== 'active') {
          throw createHttpError(403, 'Ce compte est suspendu.', 'account_suspended');
        }
        const joined = database.joinSite(account, initialProfile.mode, initialProfile.name || 'Profil Lifys');
        res.status(201);
        sendSession(res, createToken({ userId: joined.id, email }, config), database.getProfileByUserId(joined.id));
        return;
      }

      const created = database.createUser({
        email,
        passwordHash: hashPassword(password),
        name: initialProfile.name || 'Profil Lifys',
        mode: initialProfile.mode,
        termsVersion: TERMS_VERSION,
      });

      if (typeof req.body.ref === 'string') {
        database.applyReferral(created.userId, req.body.ref);
      }

      if (config.requireEmailVerification) {
        try {
          await sendVerificationEmail(created.userId, email, req.body.lang);
        } catch (mailError) {
          console.error('Verification e-mail failed:', mailError.message);
        }
      }

      const token = createToken({ userId: created.userId, email }, config);
      res.status(201);
      sendSession(res, token, created.profile);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/login', (req, res, next) => {
    try {
      const email = normalizeEmail(req.body.email);
      const password = req.body.password;
      const site = sanitizeProfileInput({ mode: req.body.site ?? req.body.mode }).mode;
      const account = database.getAccountByEmail(email);

      if (typeof password !== 'string' || !password || !account || !comparePassword(password, account.password_hash)) {
        throw createHttpError(401, 'Identifiants invalides.');
      }

      const user = database.getUserByEmail(email, site)
        ?? (account.status === 'active' ? database.joinSite(account, site, account.email.split('@')[0] || 'Profil Lifys') : account);

      if (user.status !== 'active') {
        throw createHttpError(403, 'Ce compte est suspendu.', 'account_suspended');
      }

      const token = createToken({ userId: user.id, email }, config);
      sendSession(res, token, database.getProfileByUserId(user.id));
    } catch (error) {
      next(error);
    }
  });

  const oauth = createOAuth(config);
  const oauthFetch = (...args) => (config.fetchImpl ?? fetch)(...args);
  const oauthFailure = (res, site, code) => {
    res.setHeader('Set-Cookie', `${OAUTH_COOKIE}=; Path=/api/auth/oauth; Max-Age=0; HttpOnly; SameSite=Lax`);
    res.redirect(`${config.appUrl}/${site}#oauth_error=${code}`);
  };

  app.get('/api/reminders/unsubscribe', (req, res) => {
    const userId = Number(req.query.u);
    if (!Number.isInteger(userId) || !isValidUnsubscribeToken(config, userId, req.query.t)) {
      return res.status(400).type('text/plain').send('Lien invalide.');
    }
    database.db.prepare('UPDATE users SET reminders_off = 1 WHERE email = (SELECT email FROM users WHERE id = ?)').run(userId);
    return res.type('text/html').send('<!doctype html><meta charset="utf-8"><title>Lifys</title><p style="font-family:sans-serif;margin:3rem auto;max-width:30rem">Vous ne recevrez plus de rappels par e-mail. / You will no longer receive reminder e-mails.</p>');
  });

  const familyToken = (profileId) => crypto.createHmac('sha256', config.jwtSecret).update(`family:${profileId}`).digest('hex').slice(0, 32);
  const escapeHtml = (value) => `${value ?? ''}`.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  app.get('/api/push/key', (_req, res) => {
    res.json({ publicKey: push.enabled ? config.vapid.publicKey : null });
  });

  app.post('/api/push/subscribe', requireAuth, (req, res, next) => {
    try {
      const { endpoint, keys } = req.body ?? {};
      if (!push.enabled || typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 600
        || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string') {
        throw createHttpError(400, 'Abonnement invalide.');
      }
      database.savePushSubscription(req.auth.userId, { endpoint, keys });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/push/unsubscribe', requireAuth, (req, res) => {
    if (typeof req.body?.endpoint === 'string') {
      database.removePushSubscription(req.body.endpoint);
    }
    res.status(204).end();
  });

  app.get('/api/referral', requireAuth, (req, res) => {
    res.json(database.referralStats(req.auth.userId));
  });

  app.get('/api/family/link', requireAuth, requireVerified, (req, res) => {
    const profile = database.getProfileByUserId(req.auth.userId);
    if (!profile || profile.mode !== 'mariage') {
      return res.status(403).json({ message: 'Réservé au site Mariage.' });
    }
    return res.json({ path: `/famille/${profile.id}/${familyToken(profile.id)}` });
  });

  const lobbyLimiter = createRateLimiter({
    windowMs: 10 * 1000,
    max: config.nodeEnv === 'test' ? 1000 : 6,
    message: 'Doucement ! Attendez quelques secondes avant de réécrire.',
  });

  app.get('/api/lobby', requireAuth, requireVerified, (req, res) => {
    res.json(database.listLobby(req.auth.userId, Number(req.query.after) || 0));
  });

  app.post('/api/lobby', requireAuth, requireVerified, lobbyLimiter, (req, res) => {
    let payload = req.body;
    if (payload?.kind !== 'nudge') {
      const checked = checkMessage(`${payload?.body ?? ''}`, { strict: true });
      if (!checked.ok) {
        return res.status(400).json({ message: checked.reason });
      }
      payload = { ...payload, body: checked.text };
    }
    const result = database.postLobby(req.auth.userId, payload);
    if (result.error) {
      return res.status(400).json({ message: result.error });
    }
    return res.status(201).json(result);
  });

  app.post('/api/lobby/:id/block', requireAuth, (req, res) => {
    if (!database.blockLobbyAuthor(req.auth.userId, req.params.id)) {
      return res.status(404).json({ message: 'Message introuvable.' });
    }
    return res.status(201).json({ blocked: true });
  });

  app.get('/api/network/friends/:profileId', requireAuth, (req, res) => {
    const friends = database.listFriendsOf(req.auth.userId, req.params.profileId);
    if (!friends) {
      return res.status(404).json({ error: 'Personne introuvable dans votre réseau.' });
    }
    return res.json({ friends });
  });

  app.get('/api/network', requireAuth, (req, res) => {
    res.json(database.listNetwork(req.auth.userId));
  });

  app.get('/api/family/tree', requireAuth, (req, res) => {
    res.json({ members: database.listFamilyMembers(req.auth.userId), links: database.listFamilyLinks(req.auth.userId) });
  });

  app.post('/api/family/tree', requireAuth, (req, res) => {
    const result = database.addFamilyMember(req.auth.userId, req.body);
    if (result.error) {
      return res.status(400).json({ message: result.error });
    }
    return res.status(201).json(result.member);
  });

  app.delete('/api/family/tree/:id', requireAuth, (req, res) => {
    if (!database.removeFamilyMember(req.auth.userId, req.params.id)) {
      return res.status(404).json({ message: 'Membre introuvable.' });
    }
    return res.json({ ok: true });
  });

  app.get('/famille/:id/:token', (req, res) => {
    const profile = database.getProfileByPublicId(req.params.id);
    const given = Buffer.from(`${req.params.token}`);
    const expected = Buffer.from(familyToken(req.params.id));
    if (!profile || profile.mode !== 'mariage' || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      return res.status(404).type('text/plain').send('Lien invalide.');
    }
    const details = Object.entries(profile.details ?? {})
      .filter(([, value]) => value !== '' && value !== false && !(Array.isArray(value) && !value.length))
      .map(([key, value]) => `<li><strong>${escapeHtml(key)}</strong> : ${escapeHtml(Array.isArray(value) ? value.join(', ') : value === true ? 'oui' : value)}</li>`)
      .join('');
    const generationLabels = { '-4': 'Ancêtres', '-3': 'Arrière-grands-parents', '-2': 'Grands-parents', '-1': 'Parents', 0: 'Fratrie et conjoints', 1: 'Enfants', 2: 'Petits-enfants', 3: 'Arrière-petits-enfants', 4: 'Descendants' };
    const members = database.listFamilyMembersByProfile(profile.id);
    const tree = Object.entries(generationLabels)
      .map(([generation, label]) => ({ label, people: members.filter((member) => member.generation === Number(generation)) }))
      .filter((group) => group.people.length)
      .map((group) => `<h2 style="font-size:1rem">${group.label}</h2><ul>${group.people.map((p) => `<li>${escapeHtml(p.name)}${p.note ? ` — ${escapeHtml(p.note)}` : ''}</li>`).join('')}</ul>`)
      .join('');
    res.set('X-Robots-Tag', 'noindex');
    return res.type('text/html').send(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lifys · Profil partagé</title><main style="font-family:sans-serif;margin:3rem auto;max-width:34rem;line-height:1.5"><h1>${escapeHtml(profile.name)}, ${escapeHtml(profile.age)} ans</h1><p>${escapeHtml(profile.city)}</p><p>${escapeHtml(profile.bio)}</p><ul>${details}</ul>${tree}<p style="color:#666;font-size:.85rem">Profil partagé par son propriétaire via Lifys. Aucune photo ni coordonnée n’est affichée.</p></main>`);
  });

  app.get('/api/auth/providers', (_req, res) => {
    res.json({ providers: oauth.providers() });
  });

  app.get('/api/auth/oauth/:provider', (req, res, next) => {
    const { provider } = req.params;
    if (!oauth.isEnabled(provider)) {
      next(createHttpError(404, 'Connexion indisponible.'));
      return;
    }
    const site = sanitizeProfileInput({ mode: req.query.site }).mode;
    const { state, nonce } = oauth.createState(provider, site);
    const secure = config.appUrl.startsWith('https://') ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${OAUTH_COOKIE}=${nonce}; Path=/api/auth/oauth; Max-Age=600; HttpOnly; SameSite=Lax${secure}`);
    res.redirect(oauth.authorizeUrl(provider, state));
  });

  app.get('/api/auth/oauth/:provider/callback', async (req, res, next) => {
    const { provider } = req.params;
    if (!oauth.isEnabled(provider)) {
      next(createHttpError(404, 'Connexion indisponible.'));
      return;
    }
    const state = oauth.readState(req.query.state, provider, readCookie(req, OAUTH_COOKIE));
    if (!state) {
      oauthFailure(res, 'amoureux', 'state');
      return;
    }
    const { site } = state;
    if (req.query.error || typeof req.query.code !== 'string' || !req.query.code) {
      oauthFailure(res, site, 'denied');
      return;
    }

    try {
      const identity = await oauth.fetchIdentity(provider, req.query.code, oauthFetch);
      if (!validateEmail(identity.email)) {
        oauthFailure(res, site, 'email');
        return;
      }

      const name = sanitizeProfileInput({ name: identity.name || identity.email.split('@')[0] }).name || 'Profil Lifys';
      const account = database.getAccountByEmail(identity.email);
      let userId;
      if (account) {
        if (account.status !== 'active') {
          oauthFailure(res, site, 'suspended');
          return;
        }
        userId = (database.getUserByEmail(identity.email, site) ?? database.joinSite(account, site, name)).id;
      } else {
        userId = database.createUser({
          email: identity.email,
          passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
          name,
          mode: site,
          termsVersion: TERMS_VERSION,
        }).userId;
      }
      database.markEmailVerified(userId);

      res.setHeader('Set-Cookie', `${OAUTH_COOKIE}=; Path=/api/auth/oauth; Max-Age=0; HttpOnly; SameSite=Lax`);
      res.redirect(`${config.appUrl}/${site}#oauth_token=${createToken({ userId, email: identity.email }, config)}`);
    } catch (error) {
      console.error('OAuth login failed:', error.message);
      oauthFailure(res, site, 'failed');
    }
  });

  app.post('/api/auth/switch-site', requireAuth, (req, res, next) => {
    try {
      const site = sanitizeProfileInput({ mode: req.body.site }).mode;
      const account = database.getUserById(req.auth.userId);
      const user = database.getUserByEmail(account.email, site)
        ?? database.joinSite(account, site, req.auth.profile.name || account.email.split('@')[0]);
      sendSession(res, createToken({ userId: user.id, email: account.email }, config), database.getProfileByUserId(user.id));
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/verify-email', (req, res, next) => {
    try {
      const rawToken = `${req.body.token ?? ''}`;
      const userId = rawToken ? database.verifyEmailToken(hashToken(rawToken)) : null;

      if (!userId) {
        throw createHttpError(400, 'Lien de confirmation invalide ou expiré.');
      }

      res.json({ verified: true });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/resend-verification', requireAuth, async (req, res, next) => {
    try {
      if (req.auth.profile.emailVerified) {
        res.json({ sent: false, alreadyVerified: true });
        return;
      }

      await sendVerificationEmail(req.auth.userId, req.auth.profile.email, req.body?.lang);
      res.json({ sent: true });
    } catch (error) {
      next(error);
    }
  });

  const billingConfigured = () => Boolean(config.billing.secretKey && config.billing.premiumPriceId);

  app.get('/api/billing/plans', (_req, res) => {
    res.json({ plans: getPlans(config), checkoutAvailable: billingConfigured(),
      ads: adsEnabled ? { client: config.ads.client, slot: config.ads.slot } : null,
      analytics: analyticsId ? { id: analyticsId } : null,
    });
  });

  app.post('/api/billing/checkout', requireAuth, requireVerified, async (req, res, next) => {
    try {
      if (!billingConfigured()) {
        throw createHttpError(503, 'Le paiement n’est pas encore disponible.', 'billing_unavailable');
      }

      if (req.auth.profile.plan === 'premium') {
        throw createHttpError(409, 'Vous êtes déjà abonné à Lifys Premium.');
      }

      const user = database.getUserById(req.auth.userId);
      const url = await createCheckoutSession(config, { userId: req.auth.userId, email: req.auth.profile.email, customerId: user.stripe_customer_id });
      res.json({ url });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/billing/portal', requireAuth, async (req, res, next) => {
    try {
      const user = database.getUserById(req.auth.userId);
      if (!billingConfigured() || !user.stripe_customer_id) {
        throw createHttpError(503, 'La gestion de l’abonnement n’est pas disponible.', 'billing_unavailable');
      }

      res.json({ url: await createPortalSession(config, user.stripe_customer_id) });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/auth/session', requireAuth, (req, res) => {
    sendSession(res, req.auth.token, database.getProfileByUserId(req.auth.userId));
  });

  app.get('/api/hub', requireAuth, (req, res) => {
    res.json({ sites: database.getAccountOverview(req.auth.userId) });
  });

  app.get('/api/bootstrap', requireAuth, (req, res) => {
    res.json({
      profile: database.getProfileByUserId(req.auth.userId),
      matches: database.listMatchesForUser(req.auth.userId),
      conversations: database.listConversationsForUser(req.auth.userId),
      streak: database.touchStreak(req.auth.userId),
    });
  });

  app.get('/api/profile', requireAuth, (req, res) => {
    res.json({ profile: database.getProfileByUserId(req.auth.userId) });
  });

  app.put('/api/profile', requireAuth, (req, res, next) => {
    try {
      const current = database.getProfileByUserId(req.auth.userId);
      const profile = sanitizeProfileInput({ ...req.body, mode: current?.mode ?? req.body.mode });

      if (!profile.name || !profile.city || !profile.bio || !profile.age) {
        throw createHttpError(400, 'Nom, âge, ville et bio sont requis.');
      }

      const previous = current?.avatar ?? '';
      if (profile.avatar.startsWith('/uploads/') && !ownUploadPattern(req.auth.userId).test(profile.avatar)) {
        throw createHttpError(400, 'Photo invalide.');
      }

      const updated = database.updateUserProfile(req.auth.userId, profile);
      if (previous !== profile.avatar && !(current?.photos ?? []).includes(previous)) uploads.removeByUrl(previous);
      res.json({ profile: updated });
    } catch (error) {
      next(error);
    }
  });

  app.post(
    '/api/profile/photo',
    requireAuth,
    uploadLimiter,
    express.raw({ type: UPLOAD_MIME_TYPES, limit: MAX_UPLOAD_BYTES }),
    async (req, res, next) => {
      try {
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          throw createHttpError(415, 'Envoyez une image JPEG, PNG ou WebP.');
        }
        const current = database.getProfileByUserId(req.auth.userId)?.avatar ?? '';
        if (!detectImageType(req.body)) throw createHttpError(415, 'Envoyez une image JPEG, PNG ou WebP.');
        if (!(await isPhotoAllowed(req.body))) throw createHttpError(422, PHOTO_REFUSED);
        uploads.removeAllForUser(req.auth.userId, [current, ...(database.getProfileByUserId(req.auth.userId)?.photos ?? [])]);
        const url = uploads.save(req.auth.userId, req.body);
        res.status(201).json({ url });
      } catch (error) {
        next(error);
      }
    },
  );

  app.post(
    '/api/profile/photos',
    requireAuth,
    uploadLimiter,
    express.raw({ type: UPLOAD_MIME_TYPES, limit: MAX_UPLOAD_BYTES }),
    async (req, res, next) => {
      try {
        if (!Buffer.isBuffer(req.body) || !detectImageType(req.body)) {
          throw createHttpError(415, 'Envoyez une image JPEG, PNG ou WebP.');
        }
        if ((database.getProfileByUserId(req.auth.userId)?.photos ?? []).length >= 4) {
          throw createHttpError(409, 'Vous pouvez ajouter 4 photos supplémentaires au maximum.');
        }
        if (!(await isPhotoAllowed(req.body))) throw createHttpError(422, PHOTO_REFUSED);
        const url = uploads.save(req.auth.userId, req.body);
        res.status(201).json({ profile: database.addProfilePhoto(req.auth.userId, url) });
      } catch (error) {
        next(error);
      }
    },
  );

  app.post('/api/profile/photos/remove', requireAuth, (req, res, next) => {
    try {
      const url = `${req.body.url ?? ''}`;
      const profile = ownUploadPattern(req.auth.userId).test(url) ? database.removeProfilePhoto(req.auth.userId, url) : null;
      if (!profile) {
        throw createHttpError(404, 'Photo introuvable.');
      }
      uploads.removeByUrl(url);
      res.json({ profile });
    } catch (error) {
      next(error);
    }
  });

  app.post(
    '/api/profile/selfie',
    requireAuth,
    uploadLimiter,
    express.raw({ type: UPLOAD_MIME_TYPES, limit: MAX_UPLOAD_BYTES }),
    (req, res, next) => {
      try {
        if (!Buffer.isBuffer(req.body) || !detectImageType(req.body)) {
          throw createHttpError(415, 'Envoyez une image JPEG, PNG ou WebP.');
        }
        const status = database.getProfileByUserId(req.auth.userId)?.selfieStatus;
        if (status === 'approved' || status === 'pending') {
          throw createHttpError(409, 'Vérification déjà en cours ou validée.');
        }
        selfies.save(req.auth.userId, req.body);
        res.status(201).json({ profile: database.submitSelfie(req.auth.userId) });
      } catch (error) {
        next(error);
      }
    },
  );

  app.post('/api/profile/boost', requireAuth, requireVerified, (req, res, next) => {
    try {
      res.json({ profile: database.boostProfile(req.auth.userId) });
    } catch (error) {
      if (error.nextBoostAt) {
        res.status(429).json({ error: 'Boost déjà utilisé récemment.', nextBoostAt: error.nextBoostAt });
        return;
      }
      next(error);
    }
  });

  app.get('/api/discovery', requireAuth, requireVerified, (req, res) => {
    res.json({
      profiles: database.listDiscoveryProfiles(req.auth.userId, {
        activeMode: req.query.mode ?? 'all',
        query: req.query.query ?? '',
        city: req.query.city ?? '',
        ageMin: req.query.ageMin,
        ageMax: req.query.ageMax,
        detail: req.query.detail ?? '',
        tonight: req.query.tonight,
        minScore: req.query.minScore,
        maxKm: req.query.maxKm,
      }),
    });
  });

  app.get('/api/daily', requireAuth, requireVerified, (req, res) => {
    res.json({ profile: database.getDailyPick(req.auth.userId) });
  });

  app.post('/api/interactions/like', requireAuth, requireVerified, (req, res, next) => {
    try {
      if (!req.body.profileId) {
        throw createHttpError(400, 'profileId est requis.');
      }

      const checkedNote = req.body.note ? checkMessage(`${req.body.note}`) : { ok: true, text: '' };
      if (!checkedNote.ok) {
        throw createHttpError(400, checkedNote.reason);
      }

      const result = database.likeProfile(req.auth.userId, req.body.profileId, {
        note: checkedNote.text,
        superLike: req.body.superLike === true,
      });
      if (result.limited) {
        throw createHttpError(429, 'Limite de Super likes atteinte aujourd’hui. Passez Premium pour en avoir plus.');
      }

      res.json(result);
      if (result.matched && result.match) {
        const target = database.getProfileByPublicId(req.body.profileId);
        if (target) push.notify(database, target.userId, { title: 'Lifys 💞', body: 'Nouveau match !', url: '/' });
      }
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/interactions/pass', requireAuth, requireVerified, (req, res, next) => {
    try {
      if (!req.body.profileId) {
        throw createHttpError(400, 'profileId est requis.');
      }

      if (!database.passProfile(req.auth.userId, req.body.profileId)) {
        throw createHttpError(404, 'Profil introuvable.');
      }

      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/interactions/rewind', requireAuth, requireVerified, (req, res) => {
    const result = database.rewindPass(req.auth.userId);
    if (result.limited) {
      throw createHttpError(403, 'Annuler un « passer » est réservé à Lifys Premium.');
    }
    res.json(result);
  });

  app.post('/api/messages/:messageId/reaction', requireAuth, requireVerified, (req, res, next) => {
    try {
      const conversation = database.setReaction(req.auth.userId, req.params.messageId, `${req.body.emoji ?? ''}`);
      if (!conversation) throw createHttpError(404, 'Message introuvable ou réaction invalide.');
      res.json({ conversation });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/notifications/prefs', requireAuth, (req, res) => {
    res.json({ prefs: database.getNotifyPrefs(req.auth.userId) });
  });
  app.put('/api/notifications/prefs', requireAuth, (req, res) => {
    res.json({ prefs: database.setNotifyPrefs(req.auth.userId, req.body) });
  });

  app.get('/api/compat/questions', requireAuth, (req, res) => {
    res.json({ questions: COMPAT_QUESTIONS, answers: database.getCompatAnswers(req.auth.userId) });
  });
  app.put('/api/compat/questions', requireAuth, (req, res) => {
    res.json({ answers: database.setCompatAnswers(req.auth.userId, req.body?.answers) });
  });
  app.get('/api/compat/:profileId', requireAuth, (req, res, next) => {
    try {
      const result = database.getCompatibility(req.auth.userId, req.params.profileId);
      if (!result) throw createHttpError(404, 'Membre introuvable.');
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  const typingState = new Map();
  app.post('/api/conversations/:conversationId/typing', requireAuth, requireVerified, (req, res) => {
    typingState.set(`${req.params.conversationId}:${req.auth.userId}`, Date.now());
    res.status(204).end();
  });
  app.get('/api/conversations/:conversationId/typing', requireAuth, requireVerified, (req, res) => {
    const other = database.getConversationRecipientId(req.params.conversationId, req.auth.userId);
    const at = other ? typingState.get(`${req.params.conversationId}:${other}`) : 0;
    res.json({ typing: Boolean(at) && Date.now() - at < 5000 });
  });

  app.post('/api/profiles/:profileId/view', requireAuth, requireVerified, (req, res) => {
    database.recordProfileView(req.auth.userId, req.params.profileId);
    res.status(204).end();
  });

  app.get('/api/visitors', requireAuth, requireVerified, (req, res) => {
    res.json(database.listProfileVisitors(req.auth.userId));
  });

  const community = (handler) => (req, res, next) => {
    try {
      handler(req, res);
    } catch (error) {
      next(error.status ? createHttpError(error.status, error.message) : error);
    }
  };

  app.get('/api/date-shares', requireAuth, requireVerified, community((req, res) => {
    res.json({ shares: database.listDateShares(req.auth.userId) });
  }));
  app.post('/api/date-shares', requireAuth, requireVerified, community((req, res) => {
    const share = database.createDateShare(req.auth.userId, req.body);
    if (!share) throw Object.assign(new Error('Lieu et date valides requis.'), { status: 400 });
    res.status(201).json({ share, url: `${config.appUrl}/api/date/${share.token}` });
  }));
  app.post('/api/date-shares/:id/check-in', requireAuth, community((req, res) => {
    const share = database.checkInDateShare(req.auth.userId, req.params.id, req.body?.status);
    if (!share) throw Object.assign(new Error('Rendez-vous introuvable.'), { status: 404 });
    res.json({ share });
  }));
  app.delete('/api/date-shares/:id', requireAuth, community((req, res) => {
    if (!database.deleteDateShare(req.auth.userId, req.params.id)) throw Object.assign(new Error('Rendez-vous introuvable.'), { status: 404 });
    res.status(204).end();
  }));
  app.get('/api/date/:token', (req, res) => {
    const share = /^[0-9a-f]{36}$/.test(req.params.token) ? database.getDateShareByToken(req.params.token) : null;
    if (!share) return res.status(404).type('text/plain').send('Lien invalide.');
    const status = share.status === 'safe' ? '✅ Tout va bien (check-in effectué)' : share.status === 'alert' ? '🚨 ALERTE : cette personne a signalé un problème, contactez-la' : '⏳ Rendez-vous prévu, pas encore de check-in';
    return res.set('Cache-Control', 'no-store').type('text/html').send(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Lifys</title><div style="font-family:sans-serif;margin:3rem auto;max-width:30rem"><h1>Rendez-vous de ${escapeHtml(share.owner_name || 'votre proche')}</h1><p>Lieu : <strong>${escapeHtml(share.place)}</strong></p><p>Quand : ${escapeHtml(new Date(share.starts_at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }))}</p>${share.with_name ? `<p>Avec : ${escapeHtml(share.with_name)}</p>` : ''}<p style="font-size:1.2rem">${status}</p></div>`);
  });

  const safetyLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: config.nodeEnv === 'test' ? 1000 : 5,
    message: 'Trop d’alertes envoyées. Réessayez plus tard.',
  });
  app.post('/api/safety/alert', requireAuth, requireVerified, safetyLimiter, async (req, res, next) => {
    try {
      const contact = `${req.body?.contactEmail ?? ''}`.trim().toLowerCase();
      if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(contact) || contact.length > 254) {
        throw createHttpError(400, 'Adresse e-mail du proche invalide.');
      }
      const details = `${req.body?.details ?? ''}`.replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
      const name = req.auth.profile?.name || 'Un membre';
      const time = new Date().toISOString();
      await mailer.send({
        to: contact,
        subject: `Lifys · ${name} vous prévient d’un rendez-vous / has shared a meeting with you`,
        text: `${name} utilise Lifys et souhaite que vous soyez informé(e) d’un rendez-vous.\nDétails : ${details || 'non précisés'}\nEnvoyé le ${time}.\n\nSi vous êtes inquiet(ète), contactez cette personne directement ou les secours (112 / 17).\n\n---\n\n${name} uses Lifys and wants you to know about a meeting.\nDetails: ${details || 'not specified'}\nSent ${time}.\n\nIf you are worried, contact them directly or emergency services (112).`,
      });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/events', requireAuth, requireVerified, community((req, res) => {
    res.json({ events: database.listEvents(req.auth.userId, { city: req.query.city ?? '' }) });
  }));
  app.post('/api/events', requireAuth, requireVerified, community((req, res) => {
    res.status(201).json({ event: database.createEvent(req.auth.userId, req.body) });
  }));
  app.post('/api/events/:eventId/join', requireAuth, requireVerified, community((req, res) => {
    res.json({ event: database.joinEvent(req.auth.userId, req.params.eventId) });
  }));
  app.post('/api/events/:eventId/leave', requireAuth, requireVerified, community((req, res) => {
    if (!database.leaveEvent(req.auth.userId, req.params.eventId)) throw Object.assign(new Error('Sortie introuvable.'), { status: 404 });
    res.status(204).end();
  }));

  const eventChatLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: config.nodeEnv === 'test' ? 1000 : 30,
    message: 'Trop de messages. Réessayez dans un instant.',
  });
  app.get('/api/events/:eventId/messages', requireAuth, requireVerified, community((req, res) => {
    res.json({ messages: database.listEventMessages(req.auth.userId, req.params.eventId, req.query.after) });
  }));
  app.post('/api/events/:eventId/messages', requireAuth, requireVerified, eventChatLimiter, community((req, res) => {
    const checked = checkMessage(`${req.body?.text ?? ''}`.trim());
    if (!checked.ok) throw createHttpError(400, checked.reason);
    res.status(201).json({ messages: database.postEventMessage(req.auth.userId, req.params.eventId, checked.text) });
  }));

  app.get('/api/icebreakers/:profileId', requireAuth, requireVerified, (req, res, next) => {
    try {
      const facts = database.getIcebreakerFacts(req.auth.userId, req.params.profileId);
      if (!facts) throw createHttpError(404, 'Profil introuvable.');
      res.json(facts);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/promo/redeem', requireAuth, requireVerified, (req, res, next) => {
    try {
      res.json(database.redeemPromo(req.auth.userId, req.body?.code, config.promoCodes));
    } catch (error) {
      next(error);
    }
  });

  const analyticsLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: config.nodeEnv === 'test' ? 1000 : 30,
    message: 'Trop de requêtes.',
  });
  app.post('/api/analytics/event', analyticsLimiter, (req, res) => {
    const name = `${req.body?.name ?? ''}`;
    if (/^[a-z_]{2,40}$/.test(name)) database.recordAnalytics(name, /^[a-z0-9_]{0,20}$/.test(`${req.body?.variant ?? ''}`) ? req.body.variant : '');
    res.status(204).end();
  });

  app.get('/api/admin/risk', requireAuth, requireAdmin, (_req, res) => {
    res.json({ profiles: database.listRiskyProfiles() });
  });
  app.get('/api/admin/analytics', requireAuth, requireAdmin, (_req, res) => {
    res.json({ events: database.analyticsSummary() });
  });

  app.get('/api/posts', requireAuth, requireVerified, community((req, res) => {
    res.json({ posts: database.listPosts(req.auth.userId) });
  }));
  app.post('/api/posts', requireAuth, requireVerified, community((req, res) => {
    res.status(201).json({ post: database.createPost(req.auth.userId, { ...req.body, content: maskInsults(`${req.body?.content ?? ''}`) }) });
  }));
  app.delete('/api/posts/:postId', requireAuth, community((req, res) => {
    if (!database.deletePost(req.auth.userId, req.params.postId)) throw Object.assign(new Error('Publication introuvable.'), { status: 404 });
    res.status(204).end();
  }));

  app.post('/api/tonight', requireAuth, requireVerified, community((req, res) => {
    res.json({ profile: database.setTonight(req.auth.userId, req.body.active === true) });
  }));

  app.get('/api/likes/received', requireAuth, requireVerified, community((req, res) => {
    res.json(database.listLikesReceived(req.auth.userId));
  }));

  app.get('/api/friends-of-friends', requireAuth, requireVerified, community((req, res) => {
    res.json({ profiles: database.listFriendsOfFriends(req.auth.userId).slice(0, 30) });
  }));

  app.get('/api/matches', requireAuth, (req, res) => {
    res.json({ matches: database.listMatchesForUser(req.auth.userId) });
  });

  app.get('/api/conversations', requireAuth, (req, res) => {
    res.json({ conversations: database.listConversationsForUser(req.auth.userId) });
  });

  app.post(
    '/api/conversations/:conversationId/voice',
    requireAuth,
    requireVerified,
    express.raw({ type: VOICE_MIME_TYPES, limit: MAX_VOICE_BYTES }),
    (req, res, next) => {
      try {
        if (!Buffer.isBuffer(req.body) || !detectAudioType(req.body)) {
          throw createHttpError(415, 'Envoyez un enregistrement audio WebM, Ogg, MP4 ou MP3.');
        }
        const name = voices.save(req.auth.userId, req.body);
        const conversation = database.addMessage(req.auth.userId, req.params.conversationId, '🎤', { kind: 'voice', media: name });
        if (!conversation) {
          fs.rmSync(voices.pathFor(name), { force: true });
          throw createHttpError(404, 'Conversation introuvable ou fermée.');
        }
        const recipientId = database.getConversationRecipientId(req.params.conversationId, req.auth.userId);
        if (recipientId) push.notify(database, recipientId, { title: 'Lifys', body: '🎤', url: '/' });
        res.status(201).json({ conversation });
      } catch (error) {
        next(error);
      }
    },
  );

  app.post(
    '/api/conversations/:conversationId/photo',
    requireAuth,
    requireVerified,
    express.raw({ type: UPLOAD_MIME_TYPES, limit: MAX_UPLOAD_BYTES }),
    async (req, res, next) => {
      try {
        if (Buffer.isBuffer(req.body) && detectImageType(req.body) && !(await isPhotoAllowed(req.body))) throw createHttpError(422, PHOTO_REFUSED);
        const name = Buffer.isBuffer(req.body) ? voices.saveImage(req.auth.userId, req.body) : null;
        if (!name) throw createHttpError(415, 'Envoyez une image JPEG, PNG ou WebP.');
        const conversation = database.addMessage(req.auth.userId, req.params.conversationId, '📷', { kind: 'image', media: name });
        if (!conversation) {
          fs.rmSync(voices.pathFor(name), { force: true });
          throw createHttpError(404, 'Conversation introuvable ou fermée.');
        }
        const recipientId = database.getConversationRecipientId(req.params.conversationId, req.auth.userId);
        if (recipientId) push.notify(database, recipientId, { title: 'Lifys', body: '📷', url: '/' });
        res.status(201).json({ conversation });
      } catch (error) {
        next(error);
      }
    },
  );

  app.get('/api/voice/:messageId', requireAuth, (req, res) => {
    const media = database.getVoiceMedia(req.auth.userId, req.params.messageId);
    const file = media ? voices.pathFor(media) : null;
    if (!file || !fs.existsSync(file)) {
      return res.status(404).json({ error: 'Message vocal introuvable.' });
    }
    return res.set('Cache-Control', 'private, max-age=3600').type(VOICE_CONTENT_TYPES[path.extname(file).slice(1)]).sendFile(file);
  });

  app.post('/api/conversations/:conversationId/messages', requireAuth, requireVerified, (req, res, next) => {
    try {
      const text = `${req.body.text ?? ''}`.trim();

      if (!text) {
        throw createHttpError(400, 'Le message est vide.');
      }

      const checked = checkMessage(text, { allowContact: database.otherHasSpoken(req.params.conversationId, req.auth.userId) });
      if (!checked.ok) {
        throw createHttpError(400, checked.reason);
      }

      const conversation = database.addMessage(req.auth.userId, req.params.conversationId, checked.text, { replyTo: req.body.replyTo });
      if (!conversation) {
        throw createHttpError(404, 'Conversation introuvable.');
      }

      const recipientId = database.getConversationRecipientId(req.params.conversationId, req.auth.userId);
      if (recipientId) {
        const senderName = database.getProfileByUserId(req.auth.userId)?.name || 'Lifys';
        push.notify(database, recipientId, { title: senderName, body: text.slice(0, 120), url: '/' });
      }

      res.status(201).json({ conversation });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/conversations/:conversationId/read', requireAuth, (req, res, next) => {
    try {
      const conversation = database.markConversationRead(req.auth.userId, req.params.conversationId);
      if (!conversation) {
        throw createHttpError(404, 'Conversation introuvable.');
      }

      res.json({ conversation });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/reports', requireAuth, (req, res, next) => {
    try {
      const reason = `${req.body.reason ?? ''}`;
      const kind = req.body.postId ? 'post' : req.body.eventId ? 'event' : req.body.lobbyId ? 'lobby' : req.body.messageId ? 'message' : 'profile';
      const ref = req.body.postId ?? req.body.eventId ?? req.body.lobbyId ?? req.body.messageId ?? req.body.profileId;
      if (!ref || !REPORT_REASONS.has(reason)) {
        throw createHttpError(400, 'Cible et motif valides requis.');
      }

      const details = `${req.body.details ?? ''}`.trim().slice(0, 1000);
      const reported = kind === 'profile'
        ? database.reportProfile(req.auth.userId, ref, { reason, details })
        : database.reportContent(req.auth.userId, kind, `${ref}`, { reason, details });
      if (!reported) {
        throw createHttpError(404, 'Contenu introuvable.');
      }

      res.status(201).json({ reported: true });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/blocks', requireAuth, (req, res, next) => {
    try {
      if (!req.body.profileId || !database.blockProfile(req.auth.userId, req.body.profileId)) {
        throw createHttpError(404, 'Profil introuvable.');
      }

      res.status(201).json({ blocked: true });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/stats', requireAuth, requireAdmin, (_req, res) => {
    const db = database.db;
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const sites = db.prepare(`
      SELECT p.mode AS site,
        COUNT(*) AS profiles,
        SUM(CASE WHEN p.created_at >= ? THEN 1 ELSE 0 END) AS newThisWeek,
        SUM(CASE WHEN u.plan = 'premium' THEN 1 ELSE 0 END) AS premium
      FROM profiles p JOIN users u ON u.id = p.user_id
      WHERE u.status = 'active' GROUP BY p.mode`).all(since);
    const matches = db.prepare(`
      SELECT p.mode AS site, COUNT(*) AS matches,
        SUM(CASE WHEN (SELECT COUNT(DISTINCT m.sender_user_id) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.match_id = mt.id) >= 2 THEN 1 ELSE 0 END) AS replied
      FROM matches mt JOIN profiles p ON p.user_id = mt.user_one_id GROUP BY p.mode`).all();
    const bySite = new Map(sites.map((row) => [row.site, { ...row, matches: 0, replied: 0 }]));
    for (const row of matches) {
      const entry = bySite.get(row.site) ?? { site: row.site, profiles: 0, newThisWeek: 0, premium: 0 };
      bySite.set(row.site, { ...entry, matches: row.matches, replied: row.replied ?? 0 });
    }
    res.json({
      sites: [...bySite.values()].map((row) => ({
        ...row,
        matchRate: row.profiles ? Math.round((row.matches / row.profiles) * 100) : 0,
        replyRate: row.matches ? Math.round((row.replied / row.matches) * 100) : 0,
      })),
    });
  });

  app.get('/api/admin/selfies', requireAuth, requireAdmin, (_req, res) => {
    res.json({ selfies: database.listPendingSelfies().map(({ userId, ...selfie }) => selfie) });
  });

  app.get('/api/admin/selfies/:id/image', requireAuth, requireAdmin, (req, res, next) => {
    const userId = database.getSelfieOwnerId(req.params.id);
    const file = userId ? selfies.pathFor(userId) : null;
    if (!file) {
      next(createHttpError(404, 'Selfie introuvable.'));
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file);
  });

  app.post('/api/admin/selfies/:id/resolve', requireAuth, requireAdmin, (req, res, next) => {
    try {
      const userId = database.resolveSelfie(req.params.id, req.body?.approve === true);
      if (!userId) throw createHttpError(404, 'Selfie introuvable.');
      selfies.remove(userId);
      res.json({ resolved: true });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/reports', requireAuth, requireAdmin, (_req, res) => {
    res.json({ reports: database.listOpenReports() });
  });

  app.post('/api/admin/reports/:reportId/resolve', requireAuth, requireAdmin, (req, res, next) => {
    try {
      const action = req.body.action;
      if (!['dismiss', 'suspend', 'remove'].includes(action) || !database.resolveReportById(req.params.reportId, action)) {
        throw createHttpError(400, 'Signalement introuvable ou action invalide.');
      }

      res.json({ resolved: true });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/account/export', requireAuth, (req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="lifys-donnees.json"');
    res.json(database.exportUserData(req.auth.userId));
  });

  app.delete('/api/account', requireAuth, (req, res, next) => {
    try {
      const user = database.getUserById(req.auth.userId);
      const password = req.body?.password;
      if (typeof password !== 'string' || !comparePassword(password, user.password_hash)) {
        throw createHttpError(401, 'Mot de passe incorrect.');
      }

      const userIds = database.listAccountUserIds(req.auth.userId);
      database.deleteAccount(req.auth.userId);
      userIds.forEach((userId) => { uploads.removeAllForUser(userId); selfies.remove(userId); voices.removeAllForUser(userId); });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/prototype/reset', requireAuth, (req, res) => {
    database.resetUserData(req.auth.userId);
    res.json({
      profile: database.getProfileByUserId(req.auth.userId),
      matches: database.listMatchesForUser(req.auth.userId),
      conversations: database.listConversationsForUser(req.auth.userId),
    });
  });

  const SITE_BRANDS = {
    amical: { name: 'Lifys Amis', path: '/Amical', theme: '#2f9e8f' },
    amoureux: { name: 'Lifys Love', path: '/Amoureux', theme: '#d6336c' },
    'sans-lendemain': { name: 'Lifys Éphémère', path: '/Sans-lendemain', theme: '#e8590c' },
    mariage: { name: 'Lifys Mariage', path: '/Mariage', theme: '#b8860b' },
    professionnel: { name: 'Lifys Pro', path: '/Professionnel', theme: '#1c7ed6' },
  };
  const HOST_SITES = { amis: 'amical', love: 'amoureux', ephemere: 'sans-lendemain', mariage: 'mariage', pro: 'professionnel' };

  app.get('/manifest.webmanifest', (req, res, next) => {
    const parts = String(req.hostname || '').toLowerCase().split('.');
    const site = config.siteOnly || (parts.length >= 3 ? HOST_SITES[parts[0]] : null);
    const brand = SITE_BRANDS[site];
    if (!brand) return next();
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(config.staticDir, 'manifest.webmanifest'), 'utf8'));
    } catch {
      return next();
    }
    res.type('application/manifest+json').json({
      ...manifest,
      name: brand.name,
      short_name: brand.name.replace('Lifys ', ''),
      theme_color: brand.theme,
      start_url: config.siteOnly || parts.length >= 3 ? '/' : brand.path,
      shortcuts: [],
    });
  });

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${config.appUrl}/sitemap.xml\n`);
  });

  const SEO_CITIES = {
    paris: 'Paris', lyon: 'Lyon', marseille: 'Marseille', toulouse: 'Toulouse', nice: 'Nice', nantes: 'Nantes',
    montpellier: 'Montpellier', strasbourg: 'Strasbourg', bordeaux: 'Bordeaux', lille: 'Lille', rennes: 'Rennes',
    grenoble: 'Grenoble', dijon: 'Dijon', angers: 'Angers', toulon: 'Toulon', reims: 'Reims', tours: 'Tours',
    rouen: 'Rouen', caen: 'Caen', metz: 'Metz', nancy: 'Nancy', brest: 'Brest', annecy: 'Annecy', avignon: 'Avignon',
  };

  app.get('/rencontres/:city', (req, res, next) => {
    const city = SEO_CITIES[`${req.params.city}`.toLowerCase()];
    if (!city) {
      return next();
    }
    const base = config.appUrl;
    const links = Object.values(SITE_BRANDS).map((brand) => `<li><a href="${brand.path}">${escapeHtml(brand.name)}</a></li>`).join('');
    const title = `Rencontres à ${city} : amitié, amour, mariage, pro · Lifys`;
    const description = `Faites des rencontres à ${city} sur Lifys : cinq sites distincts pour l’amitié, l’amour, le sans-lendemain, le mariage et le réseau professionnel. Profils modérés, inscription gratuite.`;
    return res.type('text/html').send(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${base}/rencontres/${req.params.city.toLowerCase()}"></head><body><main style="font-family:sans-serif;margin:3rem auto;max-width:36rem;line-height:1.6"><h1>Rencontres à ${escapeHtml(city)}</h1><p>${escapeHtml(description)}</p><ul>${links}</ul><p><a href="/">Créer mon compte gratuitement</a></p><p style="color:#666;font-size:.85rem">18 ans minimum. Les profils sont modérés ; aucune vérification d’identité officielle n’est effectuée.</p></main></body></html>`);
  });

  app.get('/sitemap.xml', (_req, res) => {
    const paths = ['/', ...Object.values(SITE_BRANDS).map((brand) => brand.path), ...Object.keys(SEO_CITIES).map((slug) => `/rencontres/${slug}`), '/a-propos', '/aide', '/securite', '/contact', '/cgu', '/confidentialite'];
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `  <url><loc>${config.appUrl}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
  });

  if (fs.existsSync(config.staticDir)) {
    app.use(express.static(config.staticDir));
    app.get(/^(?!\/(api|uploads)\/).*/, (req, res) => {
      res.sendFile('index.html', { root: config.staticDir });
    });
  }

  app.use((error, req, res, _next) => {
    if (!(error.status < 500) && config.errorWebhookUrl) {
      fetch(config.errorWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: `Lifys 500 ${req.method} ${req.path}: ${error.message}`, stack: `${error.stack ?? ''}`.slice(0, 2000) }),
        signal: AbortSignal.timeout(3000),
      }).catch(() => {});
    }
    res.status(error.status || 500).json({
      error: error.message || 'Une erreur inattendue est survenue.',
      ...(error.code ? { code: error.code } : {}),
    });
  });

  return { app, database, mailer };
}

