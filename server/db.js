import { COMPAT_QUESTIONS } from './compat-questions.js';
import { textRiskSignals } from './content-filter.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import Database from 'better-sqlite3';

import { DEMO_PROFILES, MODES } from '../src/data/demoData.js';
import { computeCompatibility, sanitizeDetails } from '../src/data/siteFields.js';
import { distanceKm } from '../src/data/cities.js';
import { normalizeEmail } from './auth.js';

const TONIGHT_DURATION_MS = 12 * 60 * 60 * 1000;
const SUPER_LIKES_PER_DAY = { free: 1, premium: 5 };

const MODE_IDS = new Set(MODES.map((mode) => mode.id));

function now() {
  return new Date().toISOString();
}

const REFERRAL_DAYS = 7;
const REFERRAL_MAX = 10;

function createPublicId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

function pairKey(userIdA, userIdB) {
  return [userIdA, userIdB].sort((a, b) => a - b).join(':');
}

export function normalizeInterests(value) {
  const items = Array.isArray(value) ? value : `${value ?? ''}`.split(',');

  return [...new Set(
    items
      .map((item) => `${item ?? ''}`.trim().toLowerCase())
      .filter(Boolean),
  )];
}

const MAX_PHOTOS = 4;
const OWN_UPLOAD = /^\/uploads\/\d+-[a-f0-9]{32}\.(jpg|png|webp)$/;
const CONTENT_HIDE_THRESHOLD = 3;

export function sanitizeProfileInput(value = {}) {
  const age = Number(value.age);
  const avatar = `${value.avatar ?? ''}`.trim();

  const mode = MODE_IDS.has(value.mode) ? value.mode : 'amoureux';

  return {
    details: sanitizeDetails(mode, value.details),
    name: `${value.name ?? ''}`.trim(),
    age: Number.isFinite(age) && age >= 18 && age <= 80 ? age : null,
    city: `${value.city ?? ''}`.trim(),
    bio: `${value.bio ?? ''}`.trim(),
    interests: normalizeInterests(value.interests),
    mode: MODE_IDS.has(value.mode) ? value.mode : 'amoureux',
    avatar: avatar && (/^https?:\/\//i.test(avatar) || /^\/uploads\/\d+-[a-f0-9]{32}\.(jpg|png|webp)$/.test(avatar)) ? avatar : '',
  };
}

function parseInterests(rawValue) {
  try {
    return normalizeInterests(JSON.parse(rawValue ?? '[]'));
  } catch {
    return [];
  }
}

function parseDetails(rawValue) {
  try {
    const parsed = JSON.parse(rawValue ?? '{}');
    const { tonightUntil, ...details } = parsed && typeof parsed === 'object' ? parsed : {};
    if (tonightUntil && new Date(tonightUntil).getTime() > Date.now()) {
      details.tonight = true;
    }
    return details;
  } catch {
    return {};
  }
}

function parsePhotos(rawValue) {
  try {
    const parsed = JSON.parse(rawValue ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((url) => typeof url === 'string').slice(0, MAX_PHOTOS) : [];
  } catch {
    return [];
  }
}

function parseTonightUntil(rawValue) {
  try {
    const { tonightUntil } = JSON.parse(rawValue ?? '{}');
    return tonightUntil && new Date(tonightUntil).getTime() > Date.now() ? tonightUntil : null;
  } catch {
    return null;
  }
}

function isVerifiedProfile(row) {
  return Boolean(row.email_verified_at) && /^\/uploads\//.test(row.avatar ?? '');
}

function isPremium(row) {
  return row.plan === 'premium' && (!row.plan_until || new Date(row.plan_until).getTime() > Date.now());
}

const BOOST_DURATION_MS = 30 * 60 * 1000;
const BOOST_COOLDOWN_FREE_MS = 7 * 24 * 60 * 60 * 1000;
const BOOST_COOLDOWN_PREMIUM_MS = 24 * 60 * 60 * 1000;

function isBoosted(row) {
  return Boolean(row.boost_until) && new Date(row.boost_until).getTime() > Date.now();
}

function serializeProfile(row) {
  return {
    id: row.public_id,
    userId: row.user_id,
    userPublicId: row.user_public_id,
    email: row.email,
    emailVerified: Boolean(row.email_verified_at),
    plan: isPremium(row) ? 'premium' : 'free',
    selfieStatus: row.selfie_status ?? 'none',
    boostUntil: isBoosted(row) ? row.boost_until : null,
    nextBoostAt: row.last_boost_at ? new Date(new Date(row.last_boost_at).getTime() + (isPremium(row) ? BOOST_COOLDOWN_PREMIUM_MS : BOOST_COOLDOWN_FREE_MS)).toISOString() : null,
    name: row.name,
    age: row.age,
    city: row.city,
    bio: row.bio,
    interests: parseInterests(row.interests),
    details: parseDetails(row.details),
    tonightUntil: parseTonightUntil(row.details),
    photos: parsePhotos(row.photos),
    verified: isVerifiedProfile(row),
    selfieVerified: row.selfie_status === 'approved',
    boosted: isBoosted(row),
    mode: row.mode,
    avatar: row.avatar,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const TRUST_BADGES = ['email', 'photo', 'selfie', 'seniority', 'complete'];

function computeTrust(row) {
  const badges = [];
  if (row.email_verified_at || row.is_demo) badges.push('email');
  if (/^\/uploads\//.test(row.avatar ?? '')) badges.push('photo');
  if (row.selfie_status === 'approved') badges.push('selfie');
  if (row.created_at && Date.now() - new Date(row.created_at).getTime() > 30 * 86400000) badges.push('seniority');
  if (`${row.bio ?? ''}`.trim().length >= 40 && parseInterests(row.interests).length >= 3 && badges.includes('photo')) badges.push('complete');
  return { badges, score: Math.round((badges.length / TRUST_BADGES.length) * 100) };
}

function serializePublicProfile(row) {
  return {
    id: row.public_id,
    name: row.name,
    age: row.age,
    city: row.city,
    bio: row.bio,
    interests: parseInterests(row.interests),
    details: parseDetails(row.details),
    photos: parsePhotos(row.photos),
    verified: isVerifiedProfile(row),
    selfieVerified: row.selfie_status === 'approved',
    trust: computeTrust(row),
    boosted: isBoosted(row),
    mode: row.mode,
    avatar: row.avatar,
    isDemo: Boolean(row.is_demo),
  };
}

// Sur ces sites, un match disparaît si personne n'écrit dans les 24 h.
const EXPIRING_SITES = new Set(['amoureux', 'sans-lendemain', 'amical']);
const MATCH_TTL_MS = 24 * 60 * 60 * 1000;

function isExpired(expiresAt) {
  return Boolean(expiresAt) && expiresAt <= new Date().toISOString();
}

function serializeMatch(row) {
  return {
    expiresAt: row.expires_at ?? null,
    id: row.match_public_id,
    profileId: row.profile_public_id,
    name: row.name,
    city: row.city,
    mode: row.mode,
    avatar: row.avatar,
    reason: row.reason,
    matchedAt: row.created_at,
  };
}

function buildMatchReason(currentProfile, targetProfile, hasReciprocalLike) {
  if (hasReciprocalLike) {
    return 'Like mutuel confirmé sur Lifys.';
  }

  if (currentProfile.mode === targetProfile.mode) {
    return `Même intention : ${currentProfile.mode}.`;
  }

  if (currentProfile.city && currentProfile.city.toLowerCase() === targetProfile.city.toLowerCase()) {
    return `Même ville : ${targetProfile.city}.`;
  }

  const sharedInterest = targetProfile.interests.find((interest) => currentProfile.interests.includes(interest));
  if (sharedInterest) {
    return `Centre d’intérêt partagé : ${sharedInterest}.`;
  }

  return 'Affinité démonstrative validée par le moteur de matching.';
}

const PROMO_CODE_PATTERN = /^[A-Z0-9_-]{3,32}$/;

export function createDatabase(databaseFile, options = {}) {
  const { seedDemoData: shouldSeedDemoData = true, requireEmailVerification = false } = options;
  fs.mkdirSync(path.dirname(databaseFile), { recursive: true });
  const db = new Database(databaseFile);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      site TEXT NOT NULL DEFAULT 'amoureux',
      UNIQUE(email, site)
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      public_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      age INTEGER,
      city TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      interests TEXT NOT NULL DEFAULT '[]',
      mode TEXT NOT NULL,
      avatar TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS likes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, target_user_id)
    );

    CREATE TABLE IF NOT EXISTS passes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, target_user_id)
    );

    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      pair_key TEXT NOT NULL UNIQUE,
      user_one_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_two_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      match_id INTEGER NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS profile_views (
      viewer_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewed_at TEXT NOT NULL,
      PRIMARY KEY (viewer_user_id, target_user_id)
    );

    CREATE TABLE IF NOT EXISTS email_verifications (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      host_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      place TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      starts_at TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 6,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_attendees (
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(event_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS event_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS promo_redemptions (
      email TEXT NOT NULL,
      code TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (email, code)
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      variant TEXT NOT NULL DEFAULT '',
      day TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'post',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blocks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, blocked_user_id)
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      reporter_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
  `);

  const userColumns = new Set(db.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
  for (const [column, definition] of [
    ['email_verified_at', 'TEXT'],
    ['status', "TEXT NOT NULL DEFAULT 'active'"],
    ['terms_accepted_at', 'TEXT'],
    ['terms_version', 'TEXT'],
    ['plan', "TEXT NOT NULL DEFAULT 'free'"],
    ['plan_until', 'TEXT'],
    ['stripe_customer_id', 'TEXT'],
    ['stripe_subscription_id', 'TEXT'],
    ['site', "TEXT NOT NULL DEFAULT 'amoureux'"],
  ]) {
    if (!userColumns.has(column)) {
      db.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition}`);
    }
  }
  const profileColumns = new Set(db.prepare('PRAGMA table_info(profiles)').all().map((column) => column.name));
  if (!profileColumns.has('details')) {
    db.exec("ALTER TABLE profiles ADD COLUMN details TEXT NOT NULL DEFAULT '{}'");
  }
  if (!profileColumns.has('photos')) {
    db.exec("ALTER TABLE profiles ADD COLUMN photos TEXT NOT NULL DEFAULT '[]'");
  }
  const eventColumns = new Set(db.prepare('PRAGMA table_info(events)').all().map((column) => column.name));
  if (!eventColumns.has('site')) {
    db.exec("ALTER TABLE events ADD COLUMN site TEXT NOT NULL DEFAULT 'amical'");
  }
  const matchColumns = new Set(db.prepare('PRAGMA table_info(matches)').all().map((column) => column.name));
  if (!matchColumns.has('expires_at')) {
    db.exec('ALTER TABLE matches ADD COLUMN expires_at TEXT');
  }
  const messageColumns = new Set(db.prepare('PRAGMA table_info(messages)').all().map((column) => column.name));
  if (!messageColumns.has('reply_to')) {
    db.exec('ALTER TABLE messages ADD COLUMN reply_to TEXT');
  }
  if (!messageColumns.has('read_at')) {
    db.exec('ALTER TABLE messages ADD COLUMN read_at TEXT');
    db.exec('UPDATE messages SET read_at = created_at');
  }
  if (!messageColumns.has('kind')) {
    db.exec("ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'");
  }
  if (!messageColumns.has('media')) {
    db.exec("ALTER TABLE messages ADD COLUMN media TEXT NOT NULL DEFAULT ''");
  }
  const reportColumns = new Set(db.prepare('PRAGMA table_info(reports)').all().map((column) => column.name));
  for (const [column, definition] of [
    ['content_kind', "TEXT NOT NULL DEFAULT 'profile'"],
    ['content_ref', "TEXT NOT NULL DEFAULT ''"],
    ['content_excerpt', "TEXT NOT NULL DEFAULT ''"],
  ]) {
    if (!reportColumns.has(column)) db.exec(`ALTER TABLE reports ADD COLUMN ${column} ${definition}`);
  }
  const likeColumns = new Set(db.prepare('PRAGMA table_info(likes)').all().map((column) => column.name));
  if (!likeColumns.has('note')) {
    db.exec("ALTER TABLE likes ADD COLUMN note TEXT NOT NULL DEFAULT ''");
  }
  if (!likeColumns.has('super')) {
    db.exec('ALTER TABLE likes ADD COLUMN super INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColumns.has('site')) {
    db.exec('UPDATE users SET site = COALESCE((SELECT mode FROM profiles WHERE profiles.user_id = users.id), \'amoureux\')');
  }

  // Bases créées avant les sites séparés : l'e-mail était unique globalement, il doit l'être par site.
  const hasGlobalEmailUnique = db.prepare('PRAGMA index_list(users)').all().some((index) => {
    if (!index.unique) return false;
    const columns = db.prepare(`PRAGMA index_info(${JSON.stringify(index.name)})`).all();
    return columns.length === 1 && columns[0].name === 'email';
  });
  if (hasGlobalEmailUnique) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE users_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            public_id TEXT NOT NULL UNIQUE,
            email TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            is_demo INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            site TEXT NOT NULL DEFAULT 'amoureux',
            email_verified_at TEXT,
            status TEXT NOT NULL DEFAULT 'active',
            terms_accepted_at TEXT,
            terms_version TEXT,
            plan TEXT NOT NULL DEFAULT 'free',
            plan_until TEXT,
            stripe_customer_id TEXT,
            stripe_subscription_id TEXT,
            UNIQUE(email, site)
          );
          INSERT INTO users_new (id, public_id, email, password_hash, is_demo, created_at, site, email_verified_at, status, terms_accepted_at, terms_version, plan, plan_until, stripe_customer_id, stripe_subscription_id)
          SELECT id, public_id, email, password_hash, is_demo, created_at, site, email_verified_at, status, terms_accepted_at, terms_version, plan, plan_until, stripe_customer_id, stripe_subscription_id FROM users;
          DROP TABLE users;
          ALTER TABLE users_new RENAME TO users;
        `);
        if (db.pragma('foreign_key_check').length) {
          throw new Error('users migration broke foreign keys');
        }
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }
  db.exec('UPDATE users SET email_verified_at = created_at WHERE is_demo = 1 AND email_verified_at IS NULL');
  const lateUserColumns = new Set(db.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
  for (const [column, definition] of [['selfie_status', "TEXT NOT NULL DEFAULT 'none'"], ['selfie_file', 'TEXT'], ['reminders_off', 'INTEGER NOT NULL DEFAULT 0'], ['last_reminder_at', 'TEXT'], ['referred_by', 'TEXT'], ['streak', 'INTEGER NOT NULL DEFAULT 0'], ['streak_day', 'TEXT'], ['last_active_at', 'TEXT'], ['notify_prefs', 'TEXT'], ['compat_answers', 'TEXT']]) {
    if (!lateUserColumns.has(column)) db.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition}`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS family_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    relation TEXT NOT NULL,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS lobby_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    site TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text',
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS date_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    contact_name TEXT NOT NULL DEFAULT '',
    with_name TEXT NOT NULL DEFAULT '',
    place TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'planned',
    checked_at TEXT,
    created_at TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS family_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    from_id TEXT NOT NULL,
    to_id TEXT NOT NULL,
    kind TEXT NOT NULL
  )`);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);
    CREATE INDEX IF NOT EXISTS idx_likes_target ON likes(target_user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_passes_target ON passes(target_user_id);
    CREATE INDEX IF NOT EXISTS idx_matches_two ON matches(user_two_id);
    CREATE INDEX IF NOT EXISTS idx_views_target ON profile_views(target_user_id, viewed_at);
    CREATE INDEX IF NOT EXISTS idx_events_start ON events(starts_at);
    CREATE INDEX IF NOT EXISTS idx_attendees_user ON event_attendees(user_id);
    CREATE INDEX IF NOT EXISTS idx_event_msgs ON event_messages(event_id, id);
    CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_blocks_blocked ON blocks(blocked_user_id);
    CREATE INDEX IF NOT EXISTS idx_reports_target ON reports(target_user_id, status);
    CREATE INDEX IF NOT EXISTS idx_analytics_day ON analytics_events(day, name);
    CREATE INDEX IF NOT EXISTS idx_lobby_site ON lobby_messages(site, id);
    CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
    CREATE INDEX IF NOT EXISTS idx_family_user ON family_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_shares_user ON date_shares(user_id);
  `);
  if (!db.prepare('PRAGMA table_info(family_members)').all().some((column) => column.name === 'generation')) {
    db.exec('ALTER TABLE family_members ADD COLUMN generation INTEGER');
    const legacyGeneration = { grandparent: -2, parent: -1, uncle: -1, sibling: 0, cousin: 0, child: 1 };
    for (const row of db.prepare('SELECT public_id, user_id, relation FROM family_members').all()) {
      db.prepare('UPDATE family_members SET generation = ? WHERE public_id = ?').run(legacyGeneration[row.relation] ?? 0, row.public_id);
      if (row.relation === 'parent') {
        db.prepare("INSERT INTO family_links (user_id, from_id, to_id, kind) VALUES (?, ?, 'me', 'parent')").run(row.user_id, row.public_id);
      } else if (row.relation === 'child') {
        db.prepare("INSERT INTO family_links (user_id, from_id, to_id, kind) VALUES (?, 'me', ?, 'parent')").run(row.user_id, row.public_id);
      }
    }
  }
  const lateProfileColumns = new Set(db.prepare('PRAGMA table_info(profiles)').all().map((column) => column.name));
  for (const column of ['boost_until', 'last_boost_at']) {
    if (!lateProfileColumns.has(column)) db.exec(`ALTER TABLE profiles ADD COLUMN ${column} TEXT`);
  }

  const statements = {
    insertUser: db.prepare(`
      INSERT INTO users (public_id, email, password_hash, is_demo, created_at, terms_accepted_at, terms_version, email_verified_at, site)
      VALUES (@public_id, @email, @password_hash, @is_demo, @created_at, @terms_accepted_at, @terms_version, @email_verified_at, @site)
    `),
    insertProfile: db.prepare(`
      INSERT INTO profiles (user_id, public_id, name, age, city, bio, interests, mode, avatar, created_at, updated_at)
      VALUES (@user_id, @public_id, @name, @age, @city, @bio, @interests, @mode, @avatar, @created_at, @updated_at)
    `),
    findUserByEmail: db.prepare(`SELECT * FROM users WHERE email = ? AND site = ?`),
    findUserById: db.prepare(`SELECT * FROM users WHERE id = ?`),
    findProfileByUserId: db.prepare(`
      SELECT profiles.*, users.public_id AS user_public_id, users.email, users.is_demo, users.email_verified_at, users.status, users.plan, users.plan_until, users.selfie_status
      FROM profiles
      JOIN users ON users.id = profiles.user_id
      WHERE profiles.user_id = ?
    `),
    findProfileByPublicId: db.prepare(`
      SELECT profiles.*, users.public_id AS user_public_id, users.email, users.is_demo, users.email_verified_at, users.status, users.plan, users.plan_until, users.selfie_status
      FROM profiles
      JOIN users ON users.id = profiles.user_id
      WHERE profiles.public_id = ?
    `),
    listProfilesExcludingUser: db.prepare(`
      SELECT profiles.*, users.public_id AS user_public_id, users.email, users.is_demo, users.email_verified_at, users.status, users.plan, users.plan_until, users.selfie_status
      FROM profiles
      JOIN users ON users.id = profiles.user_id
      WHERE profiles.user_id != @user_id
        AND users.status = 'active'
        AND (users.is_demo = 1 OR users.email_verified_at IS NOT NULL OR @include_unverified = 1)
        AND NOT EXISTS (
          SELECT 1 FROM blocks
          WHERE (blocks.user_id = @user_id AND blocks.blocked_user_id = users.id)
             OR (blocks.user_id = users.id AND blocks.blocked_user_id = @user_id)
        )
      ORDER BY users.is_demo DESC, profiles.updated_at DESC
    `),
    matchPartnerIds: db.prepare(`
      SELECT CASE WHEN user_one_id = ? THEN user_two_id ELSE user_one_id END AS id
      FROM matches WHERE user_one_id = ? OR user_two_id = ?
    `),
    insertVerification: db.prepare(`INSERT OR REPLACE INTO email_verifications (token_hash, user_id, expires_at) VALUES (?, ?, ?)`),
    deleteVerificationsForUser: db.prepare(`DELETE FROM email_verifications WHERE user_id = ?`),
    findVerification: db.prepare(`SELECT * FROM email_verifications WHERE token_hash = ?`),
    setPlanByCustomer: db.prepare(`UPDATE users SET plan = @plan, plan_until = @plan_until, stripe_subscription_id = COALESCE(@subscription_id, stripe_subscription_id) WHERE stripe_customer_id = @customer_id`),
    setPlanById: db.prepare(`UPDATE users SET plan = @plan, plan_until = @plan_until, stripe_customer_id = COALESCE(@customer_id, stripe_customer_id), stripe_subscription_id = COALESCE(@subscription_id, stripe_subscription_id) WHERE email = (SELECT email FROM users u WHERE u.id = @user_id)`),
    markEmailVerified: db.prepare(`UPDATE users SET email_verified_at = ? WHERE email = (SELECT email FROM users u WHERE u.id = ?) AND email_verified_at IS NULL`),
    insertBlock: db.prepare(`INSERT OR IGNORE INTO blocks (user_id, blocked_user_id, created_at) VALUES (?, ?, ?)`),
    isBlockedPair: db.prepare(`
      SELECT 1 FROM blocks
      WHERE (user_id = @a AND blocked_user_id = @b) OR (user_id = @b AND blocked_user_id = @a)
      LIMIT 1
    `),
    insertReport: db.prepare(`
      INSERT INTO reports (public_id, reporter_user_id, target_user_id, reason, details, created_at, content_kind, content_ref, content_excerpt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    listOpenReports: db.prepare(`
      SELECT reports.public_id, reports.reason, reports.details, reports.created_at,
        reports.content_kind, reports.content_ref, reports.content_excerpt,
        reporter.email AS reporter_email, target.email AS target_email, target.public_id AS target_user_public_id,
        target.status AS target_status, target_profile.name AS target_name
      FROM reports
      JOIN users AS reporter ON reporter.id = reports.reporter_user_id
      JOIN users AS target ON target.id = reports.target_user_id
      JOIN profiles AS target_profile ON target_profile.user_id = target.id
      WHERE reports.status = 'open'
      ORDER BY reports.created_at ASC
    `),
    findReport: db.prepare(`SELECT * FROM reports WHERE public_id = ?`),
    resolveReport: db.prepare(`UPDATE reports SET status = ?, resolved_at = ? WHERE id = ?`),
    resolveReportsForTarget: db.prepare(`UPDATE reports SET status = 'actioned', resolved_at = ? WHERE target_user_id = ? AND status = 'open'`),
    setUserStatus: db.prepare(`UPDATE users SET status = ? WHERE email = (SELECT email FROM users u WHERE u.id = ?)`),
    listAccountUserIds: db.prepare(`SELECT id FROM users WHERE email = (SELECT email FROM users u WHERE u.id = ?)`),
    findAnyUserByEmail: db.prepare(`SELECT * FROM users WHERE email = ? AND is_demo = 0 ORDER BY id LIMIT 1`),
    deleteUser: db.prepare(`DELETE FROM users WHERE email = (SELECT email FROM users u WHERE u.id = ?) AND is_demo = 0`),
    deleteDemoUsers: db.prepare(`DELETE FROM users WHERE is_demo = 1`),
    listLikesGiven: db.prepare(`
      SELECT profiles.public_id AS profile_id, likes.created_at FROM likes
      JOIN profiles ON profiles.user_id = likes.target_user_id WHERE likes.user_id = ?
    `),
    updateProfile: db.prepare(`
      UPDATE profiles
      SET name = @name, age = @age, city = @city, bio = @bio, interests = @interests, mode = @mode, avatar = @avatar, details = @details, updated_at = @updated_at
      WHERE user_id = @user_id
    `),
    setPhotos: db.prepare('UPDATE profiles SET photos = ? WHERE user_id = ?'),
    setDetails: db.prepare('UPDATE profiles SET details = ? WHERE user_id = ?'),
    setProfileDetailsIfEmpty: db.prepare(`UPDATE profiles SET details = ? WHERE public_id = ? AND details = '{}'`),
    upsertLike: db.prepare(`
      INSERT INTO likes (user_id, target_user_id, created_at, note, super) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, target_user_id) DO UPDATE SET note = excluded.note, super = excluded.super
    `),
    getLike: db.prepare(`SELECT note, super FROM likes WHERE user_id = ? AND target_user_id = ?`),
    countSuperLikesSince: db.prepare(`SELECT COUNT(*) AS count FROM likes WHERE user_id = ? AND super = 1 AND created_at >= ?`),
    deletePassForPair: db.prepare(`DELETE FROM passes WHERE user_id = ? AND target_user_id = ?`),
    upsertPass: db.prepare(`INSERT OR IGNORE INTO passes (user_id, target_user_id, created_at) VALUES (?, ?, ?)`),
    hiddenTargetIds: db.prepare(`
      SELECT target_user_id AS id FROM likes WHERE user_id = ?
      UNION
      SELECT target_user_id AS id FROM passes WHERE user_id = ?
    `),
    hasReciprocalLike: db.prepare(`SELECT 1 FROM likes WHERE user_id = ? AND target_user_id = ? LIMIT 1`),
    insertMatch: db.prepare(`
      INSERT OR IGNORE INTO matches (public_id, pair_key, user_one_id, user_two_id, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `),
    findMatchByPairKey: db.prepare(`SELECT * FROM matches WHERE pair_key = ?`),
    insertConversation: db.prepare(`
      INSERT OR IGNORE INTO conversations (public_id, match_id, created_at)
      VALUES (?, ?, ?)
    `),
    findConversationByMatchId: db.prepare(`SELECT * FROM conversations WHERE match_id = ?`),
    insertMessage: db.prepare(`
      INSERT INTO messages (public_id, conversation_id, sender_user_id, content, created_at, kind, media)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    listMatchesForUser: db.prepare(`
      SELECT
        matches.public_id AS match_public_id,
        matches.reason,
        matches.created_at,
        matches.expires_at,
        profiles.public_id AS profile_public_id,
        profiles.name,
        profiles.city,
        profiles.mode,
        profiles.avatar
      FROM matches
      JOIN users ON users.id = CASE WHEN matches.user_one_id = @user_id THEN matches.user_two_id ELSE matches.user_one_id END
      JOIN profiles ON profiles.user_id = users.id
      WHERE (matches.user_one_id = @user_id OR matches.user_two_id = @user_id)
        AND users.status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM blocks
          WHERE (blocks.user_id = @user_id AND blocks.blocked_user_id = users.id)
             OR (blocks.user_id = users.id AND blocks.blocked_user_id = @user_id)
        )
      ORDER BY matches.created_at DESC
    `),
    listConversationsForUser: db.prepare(`
      SELECT
        conversations.id AS conversation_id,
        conversations.public_id AS conversation_public_id,
        conversations.created_at AS conversation_created_at,
        matches.public_id AS match_public_id,
        matches.expires_at,
        profiles.public_id AS profile_public_id,
        profiles.name,
        profiles.mode,
        profiles.avatar,
        profiles.city
      FROM conversations
      JOIN matches ON matches.id = conversations.match_id
      JOIN users ON users.id = CASE WHEN matches.user_one_id = @user_id THEN matches.user_two_id ELSE matches.user_one_id END
      JOIN profiles ON profiles.user_id = users.id
      WHERE (matches.user_one_id = @user_id OR matches.user_two_id = @user_id)
        AND users.status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM blocks
          WHERE (blocks.user_id = @user_id AND blocks.blocked_user_id = users.id)
             OR (blocks.user_id = users.id AND blocks.blocked_user_id = @user_id)
        )
      ORDER BY conversations.created_at DESC
    `),
    listMessagesForConversation: db.prepare(`
      SELECT messages.public_id, messages.content, messages.created_at, messages.sender_user_id, messages.read_at, messages.kind, messages.media,
        messages.reply_to, (SELECT content FROM messages r WHERE r.public_id = messages.reply_to) AS reply_text,
        (SELECT emoji FROM message_reactions WHERE message_id = messages.id AND user_id = @user_id) AS my_reaction,
        (SELECT emoji FROM message_reactions WHERE message_id = messages.id AND user_id != @user_id LIMIT 1) AS their_reaction
      FROM messages
      JOIN conversations ON conversations.id = messages.conversation_id
      JOIN matches ON matches.id = conversations.match_id
      WHERE conversations.public_id = @conversation_public_id
        AND (matches.user_one_id = @user_id OR matches.user_two_id = @user_id)
      ORDER BY messages.created_at ASC
    `),
    findConversationContext: db.prepare(`
      SELECT conversations.id, conversations.public_id, matches.user_one_id, matches.user_two_id
      FROM conversations
      JOIN matches ON matches.id = conversations.match_id
      WHERE conversations.public_id = ?
    `),
    deleteMessagesForUser: db.prepare(`
      DELETE FROM messages
      WHERE conversation_id IN (
        SELECT conversations.id
        FROM conversations
        JOIN matches ON matches.id = conversations.match_id
        WHERE matches.user_one_id = ? OR matches.user_two_id = ?
      )
    `),
    deleteConversationsForUser: db.prepare(`
      DELETE FROM conversations
      WHERE match_id IN (
        SELECT id FROM matches WHERE user_one_id = ? OR user_two_id = ?
      )
    `),
    deleteMatchesForUser: db.prepare(`DELETE FROM matches WHERE user_one_id = ? OR user_two_id = ?`),
    deleteLikesForUser: db.prepare(`DELETE FROM likes WHERE user_id = ?`),
    deletePassesForUser: db.prepare(`DELETE FROM passes WHERE user_id = ?`),
    deleteDemoMessagesForUser: db.prepare(`
      DELETE FROM messages
      WHERE conversation_id IN (
        SELECT conversations.id
        FROM conversations
        JOIN matches ON matches.id = conversations.match_id
        JOIN users AS other_user ON other_user.id = CASE
          WHEN matches.user_one_id = @user_id THEN matches.user_two_id
          ELSE matches.user_one_id
        END
        WHERE (matches.user_one_id = @user_id OR matches.user_two_id = @user_id)
          AND other_user.is_demo = 1
      )
    `),
    deleteDemoConversationsForUser: db.prepare(`
      DELETE FROM conversations
      WHERE match_id IN (
        SELECT matches.id
        FROM matches
        JOIN users AS other_user ON other_user.id = CASE
          WHEN matches.user_one_id = @user_id THEN matches.user_two_id
          ELSE matches.user_one_id
        END
        WHERE (matches.user_one_id = @user_id OR matches.user_two_id = @user_id)
          AND other_user.is_demo = 1
      )
    `),
    deleteDemoMatchesForUser: db.prepare(`
      DELETE FROM matches
      WHERE id IN (
        SELECT matches.id
        FROM matches
        JOIN users AS other_user ON other_user.id = CASE
          WHEN matches.user_one_id = @user_id THEN matches.user_two_id
          ELSE matches.user_one_id
        END
        WHERE (matches.user_one_id = @user_id OR matches.user_two_id = @user_id)
          AND other_user.is_demo = 1
      )
    `),
  };

  if (shouldSeedDemoData) {
    seedDemoData(db, statements);
  } else {
    statements.deleteDemoUsers.run();
  }

  function createUser({ email, passwordHash, name, mode = 'amoureux', termsVersion = null }) {
    const createdAt = now();
    const userResult = statements.insertUser.run({
      public_id: createPublicId('user'),
      email: normalizeEmail(email),
      password_hash: passwordHash,
      is_demo: 0,
      created_at: createdAt,
      terms_accepted_at: termsVersion ? createdAt : null,
      terms_version: termsVersion,
      email_verified_at: requireEmailVerification ? null : createdAt,
      site: mode,
    });

    statements.insertProfile.run({
      user_id: userResult.lastInsertRowid,
      public_id: createPublicId('profile'),
      name,
      age: null,
      city: '',
      bio: '',
      interests: '[]',
      mode,
      avatar: '',
      created_at: createdAt,
      updated_at: createdAt,
    });

    return {
      userId: userResult.lastInsertRowid,
      profile: getProfileByUserId(userResult.lastInsertRowid),
    };
  }

  function savePushSubscription(userId, { endpoint, keys }) {
    db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth')
      .run(userId, endpoint, keys.p256dh, keys.auth, now());
  }

  function removePushSubscription(endpoint) {
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  }

  function listPushSubscriptions(userId) {
    return db.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?').all(userId);
  }

  const FAMILY_LINKS = ['parent', 'child', 'partner', 'sibling'];
  const FAMILY_MAX_GENERATION = 4;
  const FAMILY_LIMIT = 40;

  // L'arbre appartient au compte : il est partagé entre les 5 sites.
  function listAccountUserIds(userId) {
    return db.prepare('SELECT id FROM users WHERE email = (SELECT email FROM users WHERE id = ?)').all(userId).map((row) => row.id);
  }

  function accountIdList(userId) {
    return listAccountUserIds(userId).join(',') || '0';
  }

  function listFamilyMembers(userId) {
    return db.prepare(`SELECT public_id AS id, relation, name, note, COALESCE(generation, 0) AS generation FROM family_members WHERE user_id IN (${accountIdList(userId)}) ORDER BY id`).all();
  }

  function listFamilyLinks(userId) {
    return db.prepare(`SELECT from_id AS "from", to_id AS "to", kind FROM family_links WHERE user_id IN (${accountIdList(userId)}) ORDER BY id`).all();
  }

  function listNetwork(userId) {
    const friends = listAccountUserIds(userId).flatMap((id) => listMatchesForUser(id));
    return {
      family: listFamilyMembers(userId),
      familyLinks: listFamilyLinks(userId),
      friends: friends.map(({ id, name, city, mode }) => ({ id, name, city, site: mode })),
      friendsOfFriends: listFriendsOfFriends(userId).slice(0, 20).map(({ id, name, city, degree, via }) => ({ id, name, city, degree, via })),
    };
  }

  function listFamilyMembersByProfile(profilePublicId) {
    const row = statements.findProfileByPublicId.get(profilePublicId);
    return row ? listFamilyMembers(row.user_id) : [];
  }

  function addFamilyMember(userId, input) {
    const relation = FAMILY_LINKS.includes(input?.link) ? input.link : null;
    const name = `${input?.name ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 60);
    const note = `${input?.note ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!relation || !name) {
      return { error: 'Lien familial et prénom requis.' };
    }
    const members = listFamilyMembers(userId);
    if (members.length >= FAMILY_LIMIT) {
      return { error: `Maximum ${FAMILY_LIMIT} membres.` };
    }
    const anchor = `${input?.anchor ?? 'me'}`;
    const anchorMember = anchor === 'me' ? { id: 'me', generation: 0 } : members.find((member) => member.id === anchor);
    if (!anchorMember) {
      return { error: 'Membre de référence introuvable.' };
    }
    const generation = anchorMember.generation + (relation === 'child' ? 1 : relation === 'parent' ? -1 : 0);
    if (Math.abs(generation) > FAMILY_MAX_GENERATION) {
      return { error: 'Arbre trop étendu.' };
    }

    const id = createPublicId('fam');
    const addLink = db.prepare('INSERT INTO family_links (user_id, from_id, to_id, kind) VALUES (?, ?, ?, ?)');
    db.transaction(() => {
      db.prepare('INSERT INTO family_members (public_id, user_id, relation, name, note, created_at, generation) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, userId, relation, name, note, now(), generation);
      if (relation === 'child') {
        addLink.run(userId, anchorMember.id, id, 'parent');
      } else if (relation === 'parent') {
        addLink.run(userId, id, anchorMember.id, 'parent');
      } else if (relation === 'partner') {
        addLink.run(userId, anchorMember.id, id, 'partner');
      } else {
        for (const link of listFamilyLinks(userId).filter((item) => item.kind === 'parent' && item.to === anchorMember.id)) {
          addLink.run(userId, link.from, id, 'parent');
        }
      }
    })();
    return { member: { id, relation, name, note, generation } };
  }

  function removeFamilyMember(userId, publicId) {
    const removed = db.prepare(`DELETE FROM family_members WHERE public_id = ? AND user_id IN (${accountIdList(userId)})`).run(publicId).changes > 0;
    if (removed) {
      db.prepare(`DELETE FROM family_links WHERE (from_id = ? OR to_id = ?) AND user_id IN (${accountIdList(userId)})`).run(publicId, publicId);
    }
    return removed;
  }

  const lobbyPresence = new Map();
  const LOBBY_KEEP = 500;
  const LOBBY_ONLINE_MS = 60 * 1000;

  function lobbyTouch(userId, profile) {
    lobbyPresence.set(userId, { name: profile.name, site: profile.mode, at: Date.now() });
  }

  function listLobby(userId, afterId = 0) {
    lobbyTouch(userId, getProfileByUserId(userId) ?? { name: '?', mode: '' });
    const rows = afterId
      ? db.prepare('SELECT id, user_id, name, site, kind, body, created_at FROM lobby_messages WHERE id > ? ORDER BY id LIMIT 100').all(afterId)
      : db.prepare('SELECT * FROM (SELECT id, user_id, name, site, kind, body, created_at FROM lobby_messages ORDER BY id DESC LIMIT 50) ORDER BY id').all();
    const blocked = new Set(db.prepare('SELECT blocked_user_id AS id FROM blocks WHERE user_id = ? UNION SELECT user_id AS id FROM blocks WHERE blocked_user_id = ?').all(userId, userId).map((row) => row.id));
    const cutoff = Date.now() - LOBBY_ONLINE_MS;
    const flagged = new Set(db.prepare("SELECT content_ref FROM reports WHERE content_kind = 'lobby' AND status = 'open' GROUP BY content_ref HAVING COUNT(DISTINCT reporter_user_id) >= ?").all(CONTENT_HIDE_THRESHOLD).map((row) => row.content_ref));
    return {
      messages: rows.filter((row) => !blocked.has(row.user_id) && !flagged.has(String(row.id))).map((row) => ({ id: row.id, mine: row.user_id === userId, name: row.name, site: row.site, kind: row.kind, body: row.body, at: row.created_at })),
      online: [...lobbyPresence.entries()].filter(([id, entry]) => entry.at >= cutoff && !blocked.has(id)).map(([id, entry]) => ({ name: entry.name, site: entry.site, me: id === userId })),
    };
  }

  function blockLobbyAuthor(userId, messageId) {
    const row = db.prepare('SELECT user_id FROM lobby_messages WHERE id = ?').get(Number(messageId) || 0);
    if (!row || row.user_id === userId) {
      return false;
    }
    statements.insertBlock.run(userId, row.user_id, now());
    return true;
  }

  function postLobby(userId, input) {
    const profile = getProfileByUserId(userId);
    const kind = input?.kind === 'nudge' ? 'nudge' : 'text';
    const body = kind === 'nudge' ? '' : `${input?.body ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!profile || (kind === 'text' && !body)) {
      return { error: 'Message vide.' };
    }
    lobbyTouch(userId, profile);
    const info = db.prepare('INSERT INTO lobby_messages (user_id, name, site, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(userId, profile.name, profile.mode, kind, body, now());
    db.prepare('DELETE FROM lobby_messages WHERE id <= ?').run(Number(info.lastInsertRowid) - LOBBY_KEEP);
    return { id: Number(info.lastInsertRowid) };
  }

  function getConversationRecipientId(conversationPublicId, senderId) {
    const conversation = statements.findConversationContext.get(conversationPublicId);
    if (!conversation) return null;
    return conversation.user_one_id === senderId ? conversation.user_two_id : conversation.user_one_id;
  }

  function grantPremiumDays(email, days) {
    const rows = db.prepare('SELECT plan, plan_until FROM users WHERE email = ?').all(email);
    if (rows.some((row) => row.plan === 'premium' && !row.plan_until)) {
      return false;
    }
    const base = rows.reduce((max, row) => Math.max(max, row.plan_until ? new Date(row.plan_until).getTime() : 0), Date.now());
    const until = new Date(Math.max(base, Date.now()) + days * 24 * 3600 * 1000).toISOString();
    db.prepare("UPDATE users SET plan = 'premium', plan_until = ? WHERE email = ?").run(until, email);
    return true;
  }

  function referralStats(userId) {
    const me = db.prepare('SELECT public_id FROM users WHERE id = ?').get(userId);
    const rewarded = db.prepare('SELECT COUNT(DISTINCT email) AS n FROM users WHERE referred_by = ?').get(me.public_id).n;
    return { code: me.public_id, rewarded, max: REFERRAL_MAX, days: REFERRAL_DAYS };
  }

  // Parrainage : 7 jours Premium pour le parrain et le filleul, 10 filleuls maximum par parrain.
  function applyReferral(newUserId, code) {
    const referrer = db.prepare('SELECT id, email, public_id FROM users WHERE public_id = ? AND is_demo = 0 AND status = ?').get(`${code ?? ''}`.slice(0, 40), 'active');
    const newcomer = db.prepare('SELECT email FROM users WHERE id = ?').get(newUserId);
    if (!referrer || !newcomer || referrer.email === newcomer.email) {
      return false;
    }
    if (referralStats(referrer.id).rewarded >= REFERRAL_MAX) {
      return false;
    }
    db.prepare('UPDATE users SET referred_by = ? WHERE id = ?').run(referrer.public_id, newUserId);
    grantPremiumDays(newcomer.email, REFERRAL_DAYS);
    grantPremiumDays(referrer.email, REFERRAL_DAYS);
    return true;
  }

  // Un compte = un e-mail et un mot de passe ; chaque site en tient un profil distinct.
  function getAccountByEmail(email) {
    return statements.findAnyUserByEmail.get(normalizeEmail(email));
  }

  function listAccountUserIds(userId) {
    return statements.listAccountUserIds.all(userId).map((row) => row.id);
  }

  function joinSite(account, site, name) {
    const createdAt = now();
    const userResult = statements.insertUser.run({
      public_id: createPublicId('user'),
      email: account.email,
      password_hash: account.password_hash,
      is_demo: 0,
      created_at: createdAt,
      terms_accepted_at: account.terms_accepted_at,
      terms_version: account.terms_version,
      email_verified_at: account.email_verified_at,
      site,
    });
    const userId = userResult.lastInsertRowid;
    db.prepare('UPDATE users SET status = ?, plan = ?, plan_until = ?, stripe_customer_id = ?, stripe_subscription_id = ? WHERE id = ?')
      .run(account.status, account.plan, account.plan_until, account.stripe_customer_id, account.stripe_subscription_id, userId);

    statements.insertProfile.run({
      user_id: userId,
      public_id: createPublicId('profile'),
      name,
      age: null,
      city: '',
      bio: '',
      interests: '[]',
      mode: site,
      avatar: '',
      created_at: createdAt,
      updated_at: createdAt,
    });

    return statements.findUserById.get(userId);
  }

  function getUserByEmail(email, site = 'amoureux') {
    return statements.findUserByEmail.get(normalizeEmail(email), site);
  }

  function getProfileByUserId(userId) {
    const row = statements.findProfileByUserId.get(userId);
    return row ? serializeProfile(row) : null;
  }

  function getProfileByPublicId(profilePublicId) {
    const row = statements.findProfileByPublicId.get(profilePublicId);
    return row ? serializeProfile(row) : null;
  }

  function updateUserProfile(userId, input) {
    const profile = sanitizeProfileInput(input);
    const { tonight, ...storedDetails } = profile.details;
    if (tonight) {
      storedDetails.tonightUntil = new Date(Date.now() + TONIGHT_DURATION_MS).toISOString();
    }
    statements.updateProfile.run({
      user_id: userId,
      name: profile.name,
      age: profile.age,
      city: profile.city,
      bio: profile.bio,
      interests: JSON.stringify(profile.interests),
      mode: profile.mode,
      avatar: profile.avatar,
      details: JSON.stringify(storedDetails),
      updated_at: now(),
    });
    return getProfileByUserId(userId);
  }

  // « Actif récemment » : seulement une tranche grossière, jamais l'heure exacte.
  function activityBucket(userId) {
    const last = db.prepare('SELECT last_active_at FROM users WHERE id = ?').get(userId)?.last_active_at;
    if (!last) return null;
    const age = Date.now() - new Date(last).getTime();
    if (age < 15 * 60 * 1000) return 'now';
    if (age < 24 * 3600 * 1000) return 'today';
    if (age < 7 * 24 * 3600 * 1000) return 'week';
    return null;
  }

  // La photo d'un profil « flouté » reste masquée tant qu'il n'y a pas de match.
  function serializeForViewer(viewerId, row) {
    const profile = serializePublicProfile(row);
    if (profile.details.hideAge) profile.age = null;
    profile.activity = profile.details.hideActivity ? null : activityBucket(row.user_id);
    if (profile.details.blurPhoto && !statements.findMatchByPairKey.get(pairKey(viewerId, row.user_id))) {
      return { ...profile, avatar: '', photos: [], photoHidden: true };
    }
    return profile;
  }

  // Profils que j'ai likés : leurs centres d'intérêt servent à affiner le classement.
  function likedInterestWeights(userId) {
    const weights = new Map();
    const liked = db.prepare('SELECT p.interests FROM likes l JOIN profiles p ON p.user_id = l.target_user_id WHERE l.user_id = ? ORDER BY l.created_at DESC LIMIT 50').all(userId);
    for (const row of liked) {
      let list = [];
      try { list = JSON.parse(row.interests || '[]'); } catch { list = []; }
      for (const item of list) {
        const key = `${item}`.toLowerCase();
        weights.set(key, (weights.get(key) ?? 0) + 1);
      }
    }
    return weights;
  }

  // Centres d'intérêt des profils que j'ai passés : signal négatif léger.
  function passedInterestWeights(userId) {
    const weights = new Map();
    const passed = db.prepare('SELECT p.interests FROM passes s JOIN profiles p ON p.user_id = s.target_user_id WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 50').all(userId);
    for (const row of passed) {
      for (const item of parseInterests(row.interests)) {
        const key = `${item}`.toLowerCase();
        weights.set(key, (weights.get(key) ?? 0) + 1);
      }
    }
    return weights;
  }

  function learnedBonus(weights, profile) {
    let bonus = 0;
    for (const item of profile.interests ?? []) {
      bonus += Math.min(weights.get(`${item}`.toLowerCase()) ?? 0, 3);
    }
    return Math.min(bonus * 2, 12);
  }

  function listDiscoveryProfiles(userId, filters = {}) {
    const weights = likedInterestWeights(userId);
    const hiddenUserIds = new Set(statements.hiddenTargetIds.all(userId, userId).map((row) => row.id));
    const activeMode = `${filters.activeMode ?? 'all'}`;
    const siteMode = statements.findProfileByUserId.get(userId)?.mode ?? null;
    const query = `${filters.query ?? ''}`.trim().toLowerCase();
    const city = `${filters.city ?? ''}`.trim().toLowerCase();
    const ageMin = Number(filters.ageMin) || 0;
    const ageMax = Number(filters.ageMax) || 0;
    const detail = `${filters.detail ?? ''}`.trim().toLowerCase();
    const minScore = Number(filters.minScore) || 0;
    const maxKm = Number(filters.maxKm) || 0;
    const tonightOnly = filters.tonight === true || filters.tonight === 'true' || filters.tonight === '1';
    const currentProfile = getProfileByUserId(userId);

    const rows = statements.listProfilesExcludingUser.all({ user_id: userId, include_unverified: requireEmailVerification ? 0 : 1 });
    const userIdByProfile = new Map(rows.map((row) => [row.public_id, row.user_id]));
    const likedMe = new Set(db.prepare('SELECT user_id FROM likes WHERE target_user_id = ?').all(userId).map((row) => row.user_id));
    const passWeights = passedInterestWeights(userId);
    const rankScore = (profile) => (profile.compatibility?.score ?? 0)
      + learnedBonus(weights, profile)
      - learnedBonus(passWeights, profile) / 2
      + (likedMe.has(userIdByProfile.get(profile.id)) ? 15 : 0)
      + Math.round((profile.trust?.score ?? 0) / 10)
      + ({ now: 8, today: 4, week: 1 }[profile.activity] ?? 0);

    return rows
      .filter((row) => !hiddenUserIds.has(row.user_id))
      .map((row) => serializeForViewer(userId, row))
      .filter((profile) => !profile.details.paused)
      .filter((profile) => !siteMode || profile.mode === siteMode)
      .filter((profile) => !city || profile.city.toLowerCase().includes(city))
      .filter((profile) => !ageMin || (profile.age ?? 0) >= ageMin)
      .filter((profile) => !ageMax || (profile.age ?? 0) <= ageMax)
      .filter((profile) => !tonightOnly || profile.details.tonight)
      .filter((profile) => !detail || Object.values(profile.details).flat().join(' ').toLowerCase().includes(detail))
      .filter((profile) => {
        if (!query) {
          return true;
        }

        return [profile.name, profile.city, profile.bio, ...profile.interests]
          .join(' ')
          .toLowerCase()
          .includes(query);
      })
      .map((profile) => (currentProfile ? { ...profile, compatibility: computeCompatibility(currentProfile, profile) } : profile))
      .map((profile) => ({ ...profile, distanceKm: currentProfile && !profile.details.hideDistance ? distanceKm(currentProfile.details?.travelCity || currentProfile.city, profile.city) : null }))
      .filter((profile) => !minScore || (profile.compatibility?.score ?? 0) >= minScore)
      .filter((profile) => !maxKm || (profile.distanceKm !== null && profile.distanceKm <= maxKm))
      .sort((left, right) => Number(right.boosted) - Number(left.boosted) || rankScore(right) - rankScore(left));
  }

  // Série de jours consécutifs d'activité (une visite par jour) et badges associés.
  function touchStreak(userId) {
    const row = db.prepare('SELECT streak, streak_day FROM users WHERE id = ?').get(userId);
    if (!row) return { count: 0, badges: [] };
    db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now(), userId);
    const today = new Date().toISOString().slice(0, 10);
    let count = row.streak ?? 0;
    if (row.streak_day !== today) {
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      count = row.streak_day === yesterday ? count + 1 : 1;
      db.prepare('UPDATE users SET streak = ?, streak_day = ? WHERE id = ?').run(count, today, userId);
    }
    return { count, badges: [3, 7, 30].filter((days) => count >= days) };
  }

  // « Le jour J » : une suggestion par jour, stable sur la journée, tirée parmi les meilleurs profils.
  function getDailyPick(userId) {
    const candidates = listDiscoveryProfiles(userId, {}).slice(0, 5);
    if (!candidates.length) return null;
    const day = new Date().toISOString().slice(0, 10);
    const hash = crypto.createHash('sha256').update(`${userId}:${day}`).digest().readUInt32BE(0);
    return candidates[hash % candidates.length];
  }

  // Amis d'amis (degré 2) et amis des amis des amis (degré 3), via les matchs existants.
  function listFriendsOfFriends(userId, maxDegree = 3) {
    const partners = (id) => statements.matchPartnerIds.all(id, id, id).map((row) => row.id);
    const degrees = new Map([[userId, 0]]);
    const via = new Map();
    let frontier = [userId];

    for (let degree = 1; degree <= maxDegree; degree += 1) {
      const next = [];
      for (const id of frontier) {
        for (const friend of partners(id)) {
          if (!degrees.has(friend)) {
            degrees.set(friend, degree);
            via.set(friend, new Set());
            next.push(friend);
          }
          if (degrees.get(friend) === degree && degree > 1) {
            via.get(friend).add(id);
          }
        }
      }
      frontier = next;
    }

    const hidden = new Set(statements.hiddenTargetIds.all(userId, userId).map((row) => row.id));
    const siteMode = statements.findProfileByUserId.get(userId)?.mode ?? null;
    const currentProfile = getProfileByUserId(userId);
    const rows = new Map(statements.listProfilesExcludingUser.all({ user_id: userId, include_unverified: requireEmailVerification ? 0 : 1 }).map((row) => [row.user_id, row]));

    return [...degrees.entries()]
      .filter(([id, degree]) => degree >= 2 && rows.has(id) && !hidden.has(id) && (!siteMode || rows.get(id).mode === siteMode))
      .map(([id, degree]) => {
        const profile = serializeForViewer(userId, rows.get(id));
        return {
          ...profile,
          degree,
          via: [...via.get(id)].map((friendId) => statements.findProfileByUserId.get(friendId)?.name).filter(Boolean).slice(0, 3),
          compatibility: currentProfile ? computeCompatibility(currentProfile, profile) : undefined,
        };
      })
      .sort((a, b) => a.degree - b.degree || (b.compatibility?.score ?? 0) - (a.compatibility?.score ?? 0));
  }

  // Amis d'une personne du réseau (dépliage de l'arbre) : uniquement si elle est atteignable depuis le compte.
  function listFriendsOf(userId, profilePublicId, maxDepth = 8) {
    const target = statements.findProfileByPublicId.get(profilePublicId);
    if (!target) {
      return null;
    }
    const mine = new Set(listAccountUserIds(userId));
    const partners = (id) => statements.matchPartnerIds.all(id, id, id).map((row) => row.id);
    const seen = new Set(mine);
    let frontier = [...mine];
    let reachable = false;
    for (let depth = 0; depth < maxDepth && frontier.length && !reachable; depth += 1) {
      const next = [];
      for (const id of frontier) {
        for (const friend of partners(id)) {
          if (friend === target.user_id) {
            reachable = true;
          }
          if (!seen.has(friend)) {
            seen.add(friend);
            next.push(friend);
          }
        }
      }
      frontier = next;
    }
    if (!reachable || mine.has(target.user_id)) {
      return null;
    }
    const people = new Map();
    for (const accountId of listAccountUserIds(target.user_id)) {
      for (const friendId of partners(accountId)) {
        if (mine.has(friendId) || people.has(friendId)) {
          continue;
        }
        const row = statements.findProfileByUserId.get(friendId);
        if (row && row.status !== 'banned') {
          people.set(friendId, { id: row.public_id, name: row.name, city: row.city, site: row.mode, hasMore: partners(friendId).some((p) => !mine.has(p) && p !== accountId) });
        }
      }
    }
    return [...people.values()];
  }

  function getOrCreateMatch(userId, targetUserId, currentProfile, targetProfile) {
    const key = pairKey(userId, targetUserId);
    const reciprocal = Boolean(statements.hasReciprocalLike.get(targetUserId, userId));
    const reason = buildMatchReason(currentProfile, targetProfile, reciprocal);
    const createdAt = now();

    const inserted = statements.insertMatch.run(
      createPublicId('match'),
      key,
      Math.min(userId, targetUserId),
      Math.max(userId, targetUserId),
      reason,
      createdAt,
    ).changes > 0;

    const matchRow = statements.findMatchByPairKey.get(key);
    if (inserted && EXPIRING_SITES.has(currentProfile.mode)) {
      db.prepare('UPDATE matches SET expires_at = ? WHERE id = ?').run(new Date(Date.now() + MATCH_TTL_MS).toISOString(), matchRow.id);
    }
    statements.insertConversation.run(createPublicId('conversation'), matchRow.id, createdAt);
    const conversationRow = statements.findConversationByMatchId.get(matchRow.id);
    const existingMessages = statements.listMessagesForConversation.all({
      conversation_public_id: conversationRow.public_id,
      user_id: userId,
    });

    if (!existingMessages.length) {
      for (const [senderId, receiverId] of [[userId, targetUserId], [targetUserId, userId]]) {
        const like = statements.getLike.get(senderId, receiverId);
        if (like?.note) {
          statements.insertMessage.run(createPublicId('message'), conversationRow.id, senderId, like.note, createdAt, 'text', '');
        }
      }

      statements.insertMessage.run(
        createPublicId('message'),
        conversationRow.id,
        targetUserId,
        `Bonjour ${currentProfile.name || 'et bienvenue'} ! Ce premier message confirme votre match Lifys.`,
        createdAt,
        'text',
        '',
      );
    }

    return {
      match: listMatchesForUser(userId).find((item) => item.id === matchRow.public_id) ?? null,
      conversationId: conversationRow.public_id,
    };
  }

  function likeProfile(userId, profilePublicId, options = {}) {
    const currentProfile = getProfileByUserId(userId);
    const targetProfile = getProfileByPublicId(profilePublicId);

    if (!currentProfile || !targetProfile || targetProfile.userId === userId || targetProfile.mode !== currentProfile.mode) {
      return { matched: false, match: null, conversationId: null };
    }

    const targetStatus = statements.findUserById.get(targetProfile.userId);
    if (
      targetStatus?.status !== 'active'
      || (requireEmailVerification && !targetStatus.is_demo && !targetStatus.email_verified_at)
      || statements.isBlockedPair.get({ a: userId, b: targetProfile.userId })
    ) {
      return { matched: false, match: null, conversationId: null };
    }

    const note = `${options.note ?? ''}`.trim().slice(0, 280);
    const superLike = Boolean(options.superLike);
    if (superLike) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const used = statements.countSuperLikesSince.get(userId, since).count;
      if (used >= SUPER_LIKES_PER_DAY[currentProfile.plan]) {
        return { matched: false, match: null, conversationId: null, limited: true };
      }
    }

    statements.upsertLike.run(userId, targetProfile.userId, now(), note, superLike ? 1 : 0);
    statements.deletePassForPair.run(userId, targetProfile.userId);

    const reciprocal = Boolean(statements.hasReciprocalLike.get(targetProfile.userId, userId));
    const shouldMatch = reciprocal || targetProfile.isDemo;

    if (!shouldMatch) {
      return { matched: false, match: null, conversationId: null };
    }

    const result = getOrCreateMatch(userId, targetProfile.userId, currentProfile, targetProfile);
    return { matched: true, ...result };
  }

  function passProfile(userId, profilePublicId) {
    const targetProfile = getProfileByPublicId(profilePublicId);
    if (!targetProfile || targetProfile.userId === userId) {
      return false;
    }

    statements.upsertPass.run(userId, targetProfile.userId, now());
    return true;
  }

  // Rewind (Premium) : annule le dernier « passer » et renvoie le profil.
  function rewindPass(userId) {
    if (getProfileByUserId(userId)?.plan !== 'premium') return { limited: true };
    const last = db.prepare('SELECT target_user_id FROM passes WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(userId);
    if (!last) return { profile: null };
    db.prepare('DELETE FROM passes WHERE user_id = ? AND target_user_id = ?').run(userId, last.target_user_id);
    const row = statements.listProfilesExcludingUser.all({ user_id: userId, include_unverified: 1 }).find((item) => item.user_id === last.target_user_id);
    return { profile: row ? serializeForViewer(userId, row) : null };
  }

  function listMatchesForUser(userId) {
    return statements.listMatchesForUser.all({ user_id: userId }).filter((row) => !isExpired(row.expires_at)).map(serializeMatch);
  }

  function listConversationsForUser(userId) {
    return statements.listConversationsForUser.all({ user_id: userId }).filter((row) => !isExpired(row.expires_at)).map((conversation) => ({
      expiresAt: conversation.expires_at ?? null,
      id: conversation.conversation_public_id,
      matchId: conversation.match_public_id,
      profileId: conversation.profile_public_id,
      name: conversation.name,
      mode: conversation.mode,
      avatar: conversation.avatar,
      city: conversation.city,
      messages: statements.listMessagesForConversation.all({
        conversation_public_id: conversation.conversation_public_id,
        user_id: userId,
      }).map((message) => ({
        id: message.public_id,
        sender: message.sender_user_id === userId ? 'me' : 'them',
        text: message.content,
        createdAt: message.created_at,
        readAt: message.read_at,
        kind: message.kind,
        voice: message.kind === 'voice' ? message.public_id : undefined,
        image: message.kind === 'image' ? message.public_id : undefined,
        replyTo: message.reply_to ? { id: message.reply_to, text: message.reply_text ?? '' } : null,
        reaction: message.my_reaction ?? null,
        theirReaction: message.their_reaction ?? null,
      })),
    })).map((conversation) => ({
      ...conversation,
      unread: conversation.messages.filter((message) => message.sender === 'them' && !message.readAt).length,
    }));
  }

  const REACTIONS = ['❤️', '😂', '👍', '😮', '😢', '🔥'];

  // Réaction emoji à un message (une par personne) ; emoji vide = retirer.
  function setReaction(userId, messagePublicId, emoji) {
    const message = db.prepare('SELECT m.id, c.public_id AS conversation_public_id FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN matches mt ON mt.id = c.match_id WHERE m.public_id = ? AND (mt.user_one_id = ? OR mt.user_two_id = ?)').get(messagePublicId, userId, userId);
    if (!message) return null;
    if (!emoji) {
      db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?').run(message.id, userId);
    } else {
      if (!REACTIONS.includes(emoji)) return null;
      db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?) ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji').run(message.id, userId, emoji);
    }
    return listConversationsForUser(userId).find((item) => item.id === message.conversation_public_id) ?? null;
  }

  function getNotifyPrefs(userId) {
    let prefs = {};
    try { prefs = JSON.parse(db.prepare('SELECT notify_prefs FROM users WHERE id = ?').get(userId)?.notify_prefs || '{}'); } catch { prefs = {}; }
    return { messages: prefs.messages !== false, likes: prefs.likes !== false, visits: prefs.visits !== false };
  }

  function getCompatAnswers(userId) {
    try {
      const parsed = JSON.parse(db.prepare('SELECT compat_answers FROM users WHERE id = ?').get(userId)?.compat_answers || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
  }

  function setCompatAnswers(userId, input) {
    const next = {};
    for (const id of COMPAT_QUESTIONS) {
      const entry = input?.[id];
      if (entry && (entry.a === 'yes' || entry.a === 'no')) next[id] = { a: entry.a, deal: entry.deal === true };
    }
    db.prepare('UPDATE users SET compat_answers = ? WHERE id = ?').run(JSON.stringify(next), userId);
    return next;
  }

  // Pourcentage d'accord sur les questions communes ; un désaccord sur un critère éliminatoire force 0 %.
  function getCompatibility(userId, profilePublicId) {
    const row = db.prepare('SELECT user_id FROM profiles WHERE public_id = ?').get(profilePublicId);
    if (!row || row.user_id === userId) return null;
    const mine = getCompatAnswers(userId);
    const theirs = getCompatAnswers(row.user_id);
    let common = 0;
    let agree = 0;
    let dealbreaker = false;
    for (const id of COMPAT_QUESTIONS) {
      if (!mine[id] || !theirs[id]) continue;
      common += 1;
      if (mine[id].a === theirs[id].a) agree += 1;
      else if (mine[id].deal || theirs[id].deal) dealbreaker = true;
    }
    if (!common) return { percent: null, common: 0, dealbreaker: false };
    return { percent: dealbreaker ? 0 : Math.round((agree / common) * 100), common, dealbreaker };
  }

  function setNotifyPrefs(userId, input) {
    const current = getNotifyPrefs(userId);
    const next = {};
    for (const key of Object.keys(current)) next[key] = typeof input?.[key] === 'boolean' ? input[key] : current[key];
    db.prepare('UPDATE users SET notify_prefs = ? WHERE id = ?').run(JSON.stringify(next), userId);
    return next;
  }

  function isIncognito(userId) {
    const profile = getProfileByUserId(userId);
    return profile?.plan === 'premium' && Boolean(profile.details?.incognito);
  }

  // Enregistre une visite de profil (sauf mode incognito Premium ou profil caché/bloqué).
  function recordProfileView(viewerId, profilePublicId) {
    const target = getProfileByPublicId(profilePublicId);
    if (!target || target.userId === viewerId || isBlocked(viewerId, target.userId)) return false;
    if (isIncognito(viewerId)) return false;
    db.prepare('INSERT INTO profile_views (viewer_user_id, target_user_id, viewed_at) VALUES (?, ?, ?) ON CONFLICT(viewer_user_id, target_user_id) DO UPDATE SET viewed_at = excluded.viewed_at').run(viewerId, target.userId, now());
    return true;
  }

  function listProfileVisitors(userId) {
    const me = getProfileByUserId(userId);
    const rows = db.prepare('SELECT viewer_user_id FROM profile_views WHERE target_user_id = ? ORDER BY viewed_at DESC LIMIT 50').all(userId)
      .filter((row) => !isBlocked(userId, row.viewer_user_id));
    const profiles = rows
      .map((row) => statements.findProfileByUserId.get(row.viewer_user_id))
      .filter((row) => row && row.status === 'active')
      .map(serializePublicProfile);
    return me?.plan === 'premium'
      ? { count: profiles.length, profiles, locked: false }
      : { count: profiles.length, profiles: [], locked: true };
  }

  function markConversationRead(userId, conversationPublicId) {
    const conversation = statements.findConversationContext.get(conversationPublicId);
    if (!conversation || (conversation.user_one_id !== userId && conversation.user_two_id !== userId)) {
      return null;
    }
    db.prepare('UPDATE messages SET read_at = ? WHERE conversation_id = ? AND sender_user_id != ? AND read_at IS NULL')
      .run(now(), conversation.id, userId);
    return listConversationsForUser(userId).find((item) => item.id === conversationPublicId) ?? null;
  }

  function otherHasSpoken(conversationPublicId, userId) {
    const conversation = statements.findConversationContext.get(conversationPublicId);
    if (!conversation) return false;
    return Boolean(db.prepare('SELECT 1 FROM messages WHERE conversation_id = ? AND sender_user_id != ? LIMIT 1').get(conversation.id, userId));
  }

  function getVoiceMedia(userId, messagePublicId) {
    const row = db.prepare("SELECT m.media FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN matches mt ON mt.id = c.match_id WHERE m.public_id = ? AND m.kind IN ('voice', 'image') AND (mt.user_one_id = ? OR mt.user_two_id = ?)").get(messagePublicId, userId, userId);
    return row?.media ?? null;
  }

  function addMessage(userId, conversationPublicId, text, { kind = 'text', media = '', replyTo = '' } = {}) {
    const conversation = statements.findConversationContext.get(conversationPublicId);
    if (!conversation || (conversation.user_one_id !== userId && conversation.user_two_id !== userId)) {
      return null;
    }

    const otherUserId = conversation.user_one_id === userId ? conversation.user_two_id : conversation.user_one_id;
    if (statements.isBlockedPair.get({ a: userId, b: otherUserId }) || statements.findUserById.get(otherUserId)?.status !== 'active') {
      return null;
    }
    const match = db.prepare('SELECT expires_at FROM matches WHERE id = (SELECT match_id FROM conversations WHERE id = ?)').get(conversation.id);
    if (isExpired(match?.expires_at)) {
      return null;
    }
    const messagePublicId = createPublicId('message');
    statements.insertMessage.run(messagePublicId, conversation.id, userId, `${text}`.trim(), now(), kind, media);
    if (replyTo && db.prepare('SELECT 1 FROM messages WHERE public_id = ? AND conversation_id = ?').get(`${replyTo}`, conversation.id)) {
      db.prepare('UPDATE messages SET reply_to = ? WHERE public_id = ?').run(`${replyTo}`, messagePublicId);
    }
    db.prepare('UPDATE matches SET expires_at = NULL WHERE id = (SELECT match_id FROM conversations WHERE id = ?)').run(conversation.id);
    return listConversationsForUser(userId).find((item) => item.id === conversationPublicId) ?? null;
  }

  const resetUserData = db.transaction((userId) => {
    statements.deleteDemoMessagesForUser.run({ user_id: userId });
    statements.deleteDemoConversationsForUser.run({ user_id: userId });
    statements.deleteDemoMatchesForUser.run({ user_id: userId });
    statements.deleteLikesForUser.run(userId);
    statements.deletePassesForUser.run(userId);
    statements.updateProfile.run({
      user_id: userId,
      name: 'Profil Lifys',
      age: null,
      city: '',
      bio: '',
      interests: '[]',
      mode: 'amoureux',
      avatar: '',
      updated_at: now(),
    });
  });

  function getUserById(userId) {
    return statements.findUserById.get(userId);
  }

  function createEmailVerification(userId, tokenHash, expiresAt) {
    statements.deleteVerificationsForUser.run(userId);
    statements.insertVerification.run(tokenHash, userId, expiresAt);
  }

  function markEmailVerified(userId) {
    statements.markEmailVerified.run(now(), userId);
  }

  function verifyEmailToken(tokenHash) {
    const row = statements.findVerification.get(tokenHash);
    if (!row || row.expires_at < now()) {
      return null;
    }

    statements.markEmailVerified.run(now(), row.user_id);
    statements.deleteVerificationsForUser.run(row.user_id);
    return row.user_id;
  }

  function blockProfile(userId, profilePublicId) {
    const target = getProfileByPublicId(profilePublicId);
    if (!target || target.userId === userId) {
      return false;
    }

    statements.insertBlock.run(userId, target.userId, now());
    return true;
  }

  function reportProfile(userId, profilePublicId, { reason, details }) {
    const target = getProfileByPublicId(profilePublicId);
    if (!target || target.userId === userId) {
      return null;
    }

    const publicId = createPublicId('report');
    statements.insertReport.run(publicId, userId, target.userId, reason, details, now(), 'profile', '', '');
    return publicId;
  }

  function reportContent(userId, kind, ref, { reason, details }) {
    const row = kind === 'post'
      ? db.prepare('SELECT user_id AS owner, content AS excerpt FROM posts WHERE public_id = ?').get(ref)
      : kind === 'message'
        ? db.prepare('SELECT m.sender_user_id AS owner, m.content AS excerpt FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN matches mt ON mt.id = c.match_id WHERE m.public_id = ? AND (mt.user_one_id = ? OR mt.user_two_id = ?)').get(ref, userId, userId)
        : kind === 'lobby'
        ? db.prepare("SELECT user_id AS owner, CASE WHEN kind = 'nudge' THEN '(wizz)' ELSE body END AS excerpt FROM lobby_messages WHERE id = ?").get(Number(ref) || 0)
        : db.prepare('SELECT host_user_id AS owner, title AS excerpt FROM events WHERE public_id = ?').get(ref);
    if (!row || row.owner === userId) {
      return null;
    }

    const existing = db.prepare("SELECT public_id FROM reports WHERE reporter_user_id = ? AND content_kind = ? AND content_ref = ? AND status = 'open'").get(userId, kind, ref);
    if (existing) {
      return existing.public_id;
    }

    const publicId = createPublicId('report');
    statements.insertReport.run(publicId, userId, row.owner, reason, details, now(), kind, ref, row.excerpt.slice(0, 200));
    return publicId;
  }

  function isContentHidden(kind, ref) {
    const { count } = db.prepare("SELECT COUNT(DISTINCT reporter_user_id) AS count FROM reports WHERE content_kind = ? AND content_ref = ? AND status = 'open'").get(kind, ref);
    return count >= CONTENT_HIDE_THRESHOLD;
  }

  function addProfilePhoto(userId, url) {
    const profile = getProfileByUserId(userId);
    const photos = profile?.photos ?? [];
    if (!profile || !OWN_UPLOAD.test(url) || photos.length >= MAX_PHOTOS) {
      return null;
    }
    statements.setPhotos.run(JSON.stringify([...photos, url]), userId);
    return getProfileByUserId(userId);
  }

  function removeProfilePhoto(userId, url) {
    const photos = getProfileByUserId(userId)?.photos ?? [];
    if (!photos.includes(url)) {
      return null;
    }
    statements.setPhotos.run(JSON.stringify(photos.filter((item) => item !== url)), userId);
    return getProfileByUserId(userId);
  }

  function setTonight(userId, active) {
    const row = statements.findProfileByUserId.get(userId);
    if (!row || row.mode !== 'sans-lendemain') {
      throw Object.assign(new Error('Fonctionnalité indisponible sur ce site.'), { status: 403 });
    }
    const stored = JSON.parse(row.details || '{}');
    if (active) {
      stored.tonightUntil = new Date(Date.now() + TONIGHT_DURATION_MS).toISOString();
    } else {
      delete stored.tonightUntil;
    }
    statements.setDetails.run(JSON.stringify(stored), userId);
    return getProfileByUserId(userId);
  }

  function listOpenReports() {
    return statements.listOpenReports.all().map((row) => ({
      id: row.public_id,
      reason: row.reason,
      details: row.details,
      createdAt: row.created_at,
      reporterEmail: row.reporter_email,
      content: { kind: row.content_kind, ref: row.content_ref, excerpt: row.content_excerpt },
      target: {
        userId: row.target_user_public_id,
        email: row.target_email,
        name: row.target_name,
        status: row.target_status,
      },
    }));
  }

  const resolveReportById = db.transaction((reportPublicId, action) => {
    const report = statements.findReport.get(reportPublicId);
    if (!report || report.status !== 'open') {
      return false;
    }

    if (action === 'remove' && report.content_kind !== 'profile') {
      if (report.content_kind === 'post') {
        db.prepare('DELETE FROM posts WHERE public_id = ?').run(report.content_ref);
      } else if (report.content_kind === 'message') {
        db.prepare('DELETE FROM messages WHERE public_id = ?').run(report.content_ref);
      } else if (report.content_kind === 'lobby') {
        db.prepare('DELETE FROM lobby_messages WHERE id = ?').run(Number(report.content_ref) || 0);
      } else {
        db.prepare('DELETE FROM events WHERE public_id = ?').run(report.content_ref);
      }
      db.prepare("UPDATE reports SET status = 'actioned', resolved_at = ? WHERE content_kind = ? AND content_ref = ? AND status = 'open'").run(now(), report.content_kind, report.content_ref);
    } else if (action === 'suspend') {
      statements.setUserStatus.run('suspended', report.target_user_id);
      statements.resolveReportsForTarget.run(now(), report.target_user_id);
    } else {
      statements.resolveReport.run('dismissed', now(), report.id);
    }

    return true;
  });

  function setUserPlan({ userId, customerId, plan, planUntil, subscriptionId }) {
    const params = { plan, plan_until: planUntil ?? null, customer_id: customerId ?? null, subscription_id: subscriptionId ?? null };
    if (userId) {
      return statements.setPlanById.run({ ...params, user_id: userId }).changes > 0;
    }
    return Boolean(customerId) && statements.setPlanByCustomer.run(params).changes > 0;
  }

  function boostProfile(userId) {
    const row = statements.findProfileByUserId.get(userId);
    const cooldown = isPremium(row) ? BOOST_COOLDOWN_PREMIUM_MS : BOOST_COOLDOWN_FREE_MS;
    const nextAt = row.last_boost_at ? new Date(row.last_boost_at).getTime() + cooldown : 0;
    if (nextAt > Date.now()) {
      throw Object.assign(new Error('Boost déjà utilisé récemment.'), { status: 429, nextBoostAt: new Date(nextAt).toISOString() });
    }
    const start = now();
    db.prepare('UPDATE profiles SET boost_until = ?, last_boost_at = ? WHERE user_id = ?')
      .run(new Date(Date.now() + BOOST_DURATION_MS).toISOString(), start, userId);
    return getProfileByUserId(userId);
  }

  function submitSelfie(userId) {
    const user = statements.findUserById.get(userId);
    if (user.selfie_status === 'approved' || user.selfie_status === 'pending') {
      throw Object.assign(new Error('Vérification déjà en cours ou validée.'), { status: 409 });
    }
    db.prepare('UPDATE users SET selfie_status = ?, selfie_file = ? WHERE id = ?').run('pending', 'stored', userId);
    db.prepare("UPDATE users SET selfie_status = 'pending' WHERE email = ? AND selfie_status != 'approved'").run(user.email);
    return getProfileByUserId(userId);
  }

  function listPendingSelfies() {
    return db.prepare(`
      SELECT users.id AS user_id, users.public_id, users.email, users.site, profiles.name
      FROM users LEFT JOIN profiles ON profiles.user_id = users.id
      WHERE users.selfie_status = 'pending' AND users.selfie_file IS NOT NULL
      ORDER BY users.id
    `).all().map((row) => ({ id: row.public_id, userId: row.user_id, email: row.email, site: row.site, name: row.name ?? '' }));
  }

  function resolveSelfie(publicId, approve) {
    const user = db.prepare('SELECT * FROM users WHERE public_id = ? AND selfie_status = ?').get(publicId, 'pending');
    if (!user) return null;
    const status = approve ? 'approved' : 'rejected';
    db.prepare('UPDATE users SET selfie_status = ? WHERE email = ?').run(status, user.email);
    db.prepare('UPDATE users SET selfie_file = NULL WHERE id = ?').run(user.id);
    return user.id;
  }

  function getSelfieOwnerId(publicId) {
    return db.prepare("SELECT id FROM users WHERE public_id = ? AND selfie_status = 'pending'").get(publicId)?.id ?? null;
  }

  const COMMUNITY_ERROR = (message) => Object.assign(new Error(message), { status: 400 });

  function requireMode(userId, mode) {
    const profile = getProfileByUserId(userId);
    if (!profile || profile.mode !== mode) {
      throw Object.assign(new Error('Fonctionnalité indisponible sur ce site.'), { status: 403 });
    }
    return profile;
  }

  function isBlocked(userId, otherId) {
    return Boolean(statements.isBlockedPair.get({ a: userId, b: otherId }));
  }

  function serializeEvent(row, userId) {
    const attendees = db.prepare('SELECT COUNT(*) AS count FROM event_attendees WHERE event_id = ?').get(row.id).count;
    const joined = Boolean(db.prepare('SELECT 1 FROM event_attendees WHERE event_id = ? AND user_id = ?').get(row.id, userId));
    return {
      id: row.public_id,
      title: row.title,
      place: row.place,
      city: row.city,
      description: row.description,
      startsAt: row.starts_at,
      capacity: row.capacity,
      attendees,
      joined,
      isHost: row.host_user_id === userId,
      hostName: row.host_name,
    };
  }

  const EVENT_SITES = new Set(['amical', 'professionnel', 'amoureux', 'mariage']);

  function requireEventSite(userId) {
    const profile = getProfileByUserId(userId);
    if (!profile || !EVENT_SITES.has(profile.mode)) {
      throw Object.assign(new Error('Fonctionnalité indisponible sur ce site.'), { status: 403 });
    }
    return profile;
  }

  function listEvents(userId, { city = '' } = {}) {
    const { mode } = requireEventSite(userId);
    const wanted = `${city}`.trim().toLowerCase();
    return db.prepare(`
      SELECT events.*, profiles.name AS host_name FROM events
      JOIN users ON users.id = events.host_user_id
      JOIN profiles ON profiles.user_id = events.host_user_id
      WHERE events.starts_at >= ? AND users.status = 'active' AND events.site = ?
      ORDER BY events.starts_at ASC LIMIT 100
    `).all(new Date().toISOString(), mode)
      .filter((row) => !isBlocked(userId, row.host_user_id))
      .filter((row) => !isContentHidden('event', row.public_id))
      .filter((row) => !wanted || row.city.toLowerCase().includes(wanted))
      .map((row) => serializeEvent(row, userId));
  }

  function createEvent(userId, input = {}) {
    const profile = requireEventSite(userId);
    const title = `${input.title ?? ''}`.trim().slice(0, 80);
    const startsAt = new Date(input.startsAt);
    const capacity = Math.round(Number(input.capacity) || 6);

    if (title.length < 3) throw COMMUNITY_ERROR('Le titre doit contenir au moins 3 caractères.');
    if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() < Date.now()) throw COMMUNITY_ERROR('La date doit être dans le futur.');
    if (capacity < 2 || capacity > 50) throw COMMUNITY_ERROR('Le nombre de places doit être compris entre 2 et 50.');

    const publicId = createPublicId('event');
    const result = db.prepare(`
      INSERT INTO events (public_id, host_user_id, title, place, city, description, starts_at, capacity, created_at, site)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      publicId,
      userId,
      title,
      `${input.place ?? ''}`.trim().slice(0, 80),
      `${input.city ?? profile.city ?? ''}`.trim().slice(0, 60),
      `${input.description ?? ''}`.trim().slice(0, 500),
      startsAt.toISOString(),
      capacity,
      now(),
      profile.mode,
    );
    db.prepare('INSERT INTO event_attendees (event_id, user_id, created_at) VALUES (?, ?, ?)').run(result.lastInsertRowid, userId, now());
    return listEvents(userId).find((event) => event.id === publicId);
  }

  function joinEvent(userId, eventPublicId) {
    const { mode } = requireEventSite(userId);
    const event = db.prepare('SELECT * FROM events WHERE public_id = ?').get(eventPublicId);
    if (!event || event.site !== mode || isBlocked(userId, event.host_user_id)) throw Object.assign(new Error('Sortie introuvable.'), { status: 404 });
    const count = db.prepare('SELECT COUNT(*) AS count FROM event_attendees WHERE event_id = ?').get(event.id).count;
    const already = db.prepare('SELECT 1 FROM event_attendees WHERE event_id = ? AND user_id = ?').get(event.id, userId);
    if (!already && count >= event.capacity) throw Object.assign(new Error('Cette sortie est complète.'), { status: 409 });
    db.prepare('INSERT OR IGNORE INTO event_attendees (event_id, user_id, created_at) VALUES (?, ?, ?)').run(event.id, userId, now());
    return listEvents(userId).find((item) => item.id === eventPublicId);
  }

  function leaveEvent(userId, eventPublicId) {
    const event = db.prepare('SELECT * FROM events WHERE public_id = ?').get(eventPublicId);
    if (!event) return false;
    if (event.host_user_id === userId) {
      db.prepare('DELETE FROM events WHERE id = ?').run(event.id);
    } else {
      db.prepare('DELETE FROM event_attendees WHERE event_id = ? AND user_id = ?').run(event.id, userId);
    }
    return true;
  }

  function eventForMember(userId, eventPublicId) {
    const { mode } = requireEventSite(userId);
    const event = db.prepare('SELECT * FROM events WHERE public_id = ?').get(eventPublicId);
    const member = event && event.site === mode && db.prepare('SELECT 1 FROM event_attendees WHERE event_id = ? AND user_id = ?').get(event.id, userId);
    if (!member) throw Object.assign(new Error('Sortie introuvable.'), { status: 404 });
    return event;
  }

  // Chat de groupe réservé aux inscrits à la sortie.
  function listEventMessages(userId, eventPublicId, afterId = 0) {
    const event = eventForMember(userId, eventPublicId);
    return db.prepare(`
      SELECT m.id, m.content, m.created_at, m.user_id, p.name FROM event_messages m
      JOIN profiles p ON p.user_id = m.user_id
      WHERE m.event_id = ? AND m.id > ? ORDER BY m.id ASC LIMIT 200
    `).all(event.id, Number(afterId) || 0)
      .filter((row) => row.user_id === userId || !isBlocked(userId, row.user_id))
      .map((row) => ({ id: row.id, text: row.content, name: row.name, mine: row.user_id === userId, createdAt: row.created_at }));
  }

  function postEventMessage(userId, eventPublicId, text) {
    const event = eventForMember(userId, eventPublicId);
    const content = `${text ?? ''}`.trim().slice(0, 500);
    if (!content) throw COMMUNITY_ERROR('Le message est vide.');
    db.prepare('INSERT INTO event_messages (event_id, user_id, content, created_at) VALUES (?, ?, ?, ?)').run(event.id, userId, content, now());
    return listEventMessages(userId, eventPublicId);
  }

  function listPosts(userId) {
    requireMode(userId, 'professionnel');
    return db.prepare(`
      SELECT posts.*, profiles.name, profiles.avatar, profiles.details, users.email_verified_at
      FROM posts
      JOIN users ON users.id = posts.user_id
      JOIN profiles ON profiles.user_id = posts.user_id
      WHERE users.status = 'active' AND profiles.mode = 'professionnel'
      ORDER BY posts.created_at DESC LIMIT 50
    `).all()
      .filter((row) => !isBlocked(userId, row.user_id))
      .filter((row) => !isContentHidden('post', row.public_id))
      .map((row) => {
        const details = parseDetails(row.details);
        return {
          id: row.public_id,
          kind: row.kind,
          content: row.content,
          createdAt: row.created_at,
          authorName: row.name,
          authorAvatar: row.avatar,
          authorJob: [details.job, details.company].filter(Boolean).join(' · '),
          mine: row.user_id === userId,
        };
      });
  }

  function createPost(userId, input = {}) {
    requireMode(userId, 'professionnel');
    const content = `${input.content ?? ''}`.trim().slice(0, 1000);
    const kind = ['post', 'offre', 'recherche'].includes(input.kind) ? input.kind : 'post';
    if (content.length < 3) throw COMMUNITY_ERROR('La publication est trop courte.');
    const publicId = createPublicId('post');
    db.prepare('INSERT INTO posts (public_id, user_id, kind, content, created_at) VALUES (?, ?, ?, ?, ?)').run(publicId, userId, kind, content, now());
    return listPosts(userId).find((post) => post.id === publicId);
  }

  function deletePost(userId, postPublicId) {
    return db.prepare('DELETE FROM posts WHERE public_id = ? AND user_id = ?').run(postPublicId, userId).changes > 0;
  }

  function listLikesReceived(userId) {
    const me = requireMode(userId, 'amoureux');
    const hidden = new Set(statements.hiddenTargetIds.all(userId, userId).map((row) => row.id));
    const rows = db.prepare('SELECT user_id FROM likes WHERE target_user_id = ? ORDER BY created_at DESC LIMIT 100').all(userId)
      .filter((row) => !hidden.has(row.user_id) && !isBlocked(userId, row.user_id));
    const profiles = rows
      .map((row) => statements.findProfileByUserId.get(row.user_id))
      .filter((row) => row && row.mode === 'amoureux' && row.status === 'active')
      .map(serializePublicProfile);

    return me.plan === 'premium'
      ? { count: profiles.length, profiles, locked: false }
      : { count: profiles.length, profiles: [], locked: true };
  }

  // Vue d'ensemble du compte : une entrée par site, avec ce qui attend l'utilisateur.
  function getAccountOverview(userId) {
    const sites = {};
    for (const id of listAccountUserIds(userId)) {
      const profile = getProfileByUserId(id);
      if (!profile || profile.status === 'suspended') continue;
      const conversations = listConversationsForUser(id);
      sites[profile.mode] = {
        joined: true,
        completed: Boolean(profile.age && profile.city && profile.bio),
        matches: listMatchesForUser(id).length,
        conversations: conversations.length,
        awaitingReply: conversations.filter((c) => c.messages.at(-1)?.sender === 'them').length,
      };
    }
    return sites;
  }

  function serializeDateShare(row) {
    return { id: row.public_id, token: row.token, contactName: row.contact_name, withName: row.with_name, place: row.place, startsAt: row.starts_at, status: row.status, checkedAt: row.checked_at };
  }

  function listDateShares(userId) {
    return db.prepare('SELECT * FROM date_shares WHERE user_id = ? ORDER BY starts_at DESC LIMIT 20').all(userId).map(serializeDateShare);
  }

  function createDateShare(userId, input = {}) {
    const place = `${input.place ?? ''}`.trim().slice(0, 120);
    const startsAt = new Date(input.startsAt);
    if (place.length < 2 || Number.isNaN(startsAt.getTime())) {
      return null;
    }
    const token = crypto.randomBytes(18).toString('hex');
    db.prepare('INSERT INTO date_shares (public_id, user_id, token, contact_name, with_name, place, starts_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(createPublicId('date'), userId, token, `${input.contactName ?? ''}`.trim().slice(0, 60), `${input.withName ?? ''}`.trim().slice(0, 60), place, startsAt.toISOString(), now());
    return listDateShares(userId)[0] ?? null;
  }

  function checkInDateShare(userId, publicId, status) {
    if (!['safe', 'alert'].includes(status)) return null;
    const info = db.prepare('UPDATE date_shares SET status = ?, checked_at = ? WHERE public_id = ? AND user_id = ?').run(status, now(), publicId, userId);
    return info.changes > 0 ? listDateShares(userId).find((item) => item.id === publicId) : null;
  }

  function deleteDateShare(userId, publicId) {
    return db.prepare('DELETE FROM date_shares WHERE public_id = ? AND user_id = ?').run(publicId, userId).changes > 0;
  }

  function getDateShareByToken(token) {
    const row = db.prepare('SELECT d.*, p.name AS owner_name FROM date_shares d LEFT JOIN profiles p ON p.user_id = d.user_id WHERE d.token = ?').get(`${token}`);
    return row ?? null;
  }

  function deleteAccount(userId) {
    return statements.deleteUser.run(userId).changes > 0;
  }

  function exportUserData(userId) {
    const user = statements.findUserById.get(userId);
    return {
      account: {
        email: user.email,
        createdAt: user.created_at,
        emailVerifiedAt: user.email_verified_at,
        termsAcceptedAt: user.terms_accepted_at,
        termsVersion: user.terms_version,
        plan: user.plan,
        planUntil: user.plan_until,
      },
      profile: getProfileByUserId(userId),
      likesGiven: statements.listLikesGiven.all(userId).map((row) => ({ profileId: row.profile_id, createdAt: row.created_at })),
      matches: listMatchesForUser(userId),
      conversations: listConversationsForUser(userId),
      dateShares: listDateShares(userId),
      familyMembers: db.prepare('SELECT relation, name, note, generation, created_at AS createdAt FROM family_members WHERE user_id = ?').all(userId),
      familyLinks: db.prepare('SELECT from_id AS fromId, to_id AS toId, kind FROM family_links WHERE user_id = ?').all(userId),
      lobbyMessages: db.prepare('SELECT name, site, kind, body, created_at AS createdAt FROM lobby_messages WHERE user_id = ? ORDER BY id').all(userId),
      streak: { count: user.streak ?? 0, lastDay: user.streak_day ?? null },
    };
  }

  // Score de risque 0-100 : plus il est haut, plus le profil mérite une relecture par un modérateur.
  function computeRisk(row) {
    const reasons = [];
    let score = 0;
    const add = (points, reason) => { score += points; reasons.push(reason); };
    const hourAgo = new Date(Date.now() - 3600000).toISOString();
    const signals = textRiskSignals(row.bio);
    if (row.created_at && Date.now() - new Date(row.created_at).getTime() < 86400000) add(10, 'compte de moins de 24 h');
    if (!/^\/uploads\//.test(row.avatar ?? '')) add(10, 'aucune photo');
    if (signals.scam) add(35, 'bio évoquant de l’argent ou une arnaque');
    if (signals.contact || signals.url) add(20, 'coordonnées ou lien dans la bio');
    const reports = db.prepare("SELECT COUNT(*) AS n FROM reports WHERE target_user_id = ? AND status = 'open'").get(row.user_id).n;
    if (reports) add(Math.min(reports * 20, 40), `${reports} signalement(s) ouvert(s)`);
    const blocks = db.prepare('SELECT COUNT(*) AS n FROM blocks WHERE blocked_user_id = ?').get(row.user_id).n;
    if (blocks >= 3) add(20, `bloqué par ${blocks} personnes`);
    const likes = db.prepare('SELECT COUNT(*) AS n FROM likes WHERE user_id = ? AND created_at > ?').get(row.user_id, hourAgo).n;
    if (likes > 30) add(20, 'likes en rafale');
    const sent = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE sender_user_id = ? AND created_at > ?').get(row.user_id, hourAgo).n;
    if (sent > 40) add(15, 'messages en rafale');
    return { score: Math.min(score, 100), reasons };
  }

  function listRiskyProfiles(threshold = 40) {
    return db.prepare(`
      SELECT profiles.*, users.public_id AS user_public_id FROM profiles
      JOIN users ON users.id = profiles.user_id
      WHERE users.is_demo = 0 AND users.status = 'active'
    `).all()
      .map((row) => ({ row, risk: computeRisk(row) }))
      .filter((item) => item.risk.score >= threshold)
      .sort((a, b) => b.risk.score - a.risk.score)
      .slice(0, 50)
      .map(({ row, risk }) => ({ id: row.public_id, name: row.name, city: row.city, mode: row.mode, score: risk.score, reasons: risk.reasons }));
  }

  // Codes promo : « CODE:jours » dans PROMO_CODES, utilisables une fois par compte.
  function redeemPromo(userId, rawCode, codes) {
    const code = `${rawCode ?? ''}`.trim().toUpperCase();
    const days = PROMO_CODE_PATTERN.test(code) ? Number(codes?.[code]) : 0;
    if (!days) throw Object.assign(new Error('Code promo invalide.'), { status: 400 });
    const user = db.prepare('SELECT email FROM users WHERE id = ?').get(userId);
    if (!user) throw Object.assign(new Error('Code promo invalide.'), { status: 400 });
    const inserted = db.prepare('INSERT OR IGNORE INTO promo_redemptions (email, code, created_at) VALUES (?, ?, ?)').run(user.email, code, now());
    if (!inserted.changes) throw Object.assign(new Error('Ce code a déjà été utilisé.'), { status: 409 });
    grantPremiumDays(user.email, days);
    return { days };
  }

  // Mesure anonyme (aucun identifiant) : nom d'événement + variante A/B + jour.
  function recordAnalytics(name, variant) {
    db.prepare('INSERT INTO analytics_events (name, variant, day) VALUES (?, ?, ?)').run(`${name}`.slice(0, 40), `${variant ?? ''}`.slice(0, 20), now().slice(0, 10));
  }

  function analyticsSummary() {
    return db.prepare(`
      SELECT name, variant, COUNT(*) AS count FROM analytics_events
      WHERE day >= ? GROUP BY name, variant ORDER BY name, variant
    `).all(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  }

  // Éléments factuels pour des brise-glace personnalisés (centres d'intérêt et ville en commun).
  function getIcebreakerFacts(userId, profilePublicId) {
    const me = getProfileByUserId(userId);
    const other = getProfileByPublicId(profilePublicId);
    if (!me || !other) return null;
    const mine = new Set(me.interests.map((item) => `${item}`.toLowerCase()));
    return {
      sharedInterests: other.interests.filter((item) => mine.has(`${item}`.toLowerCase())).slice(0, 3),
      sameCity: Boolean(me.city) && me.city.toLowerCase() === (other.city ?? '').toLowerCase(),
      city: other.city,
      firstInterest: other.interests[0] ?? null,
    };
  }

  return {
    db,
    listEventMessages,
    postEventMessage,
    listRiskyProfiles,
    redeemPromo,
    recordAnalytics,
    analyticsSummary,
    getIcebreakerFacts,
    listDateShares,
    getDailyPick,
    touchStreak,
    getVoiceMedia,
    createDateShare,
    checkInDateShare,
    deleteDateShare,
    getDateShareByToken,
    createUser,
    getUserByEmail,
    getUserById,
    getAccountByEmail,
    listAccountUserIds,
    getAccountOverview,
    joinSite,
    createEmailVerification,
    verifyEmailToken,
    markEmailVerified,
    blockProfile,
    reportProfile,
    listOpenReports,
      reportContent,
      addProfilePhoto,
      removeProfilePhoto,
      setTonight,
    resolveReportById,
    deleteAccount,
    listEvents,
    createEvent,
    joinEvent,
    leaveEvent,
    listPosts,
    createPost,
    deletePost,
    listLikesReceived,
    setUserPlan,
    exportUserData,
    getProfileByUserId,
    getProfileByPublicId,
    updateUserProfile,
    listDiscoveryProfiles,
    listFriendsOfFriends,
    listFriendsOf,
    applyReferral,
    savePushSubscription,
    removePushSubscription,
    listPushSubscriptions,
    listFamilyMembers,
    listFamilyLinks,
    listLobby,
    blockLobbyAuthor,
    postLobby,
    listNetwork,
    listFamilyMembersByProfile,
    addFamilyMember,
    removeFamilyMember,
    getConversationRecipientId,
    referralStats,
    boostProfile,
    submitSelfie,
    listPendingSelfies,
    resolveSelfie,
    getSelfieOwnerId,
    likeProfile,
    passProfile,
    rewindPass,
    setReaction,
    getNotifyPrefs,
    getCompatAnswers,
    setCompatAnswers,
    getCompatibility,
    setNotifyPrefs,
    recordProfileView,
    listProfileVisitors,
    listMatchesForUser,
    listConversationsForUser,
    markConversationRead,
    addMessage,
    otherHasSpoken,
    resetUserData,
  };
}

function seedDemoData(db, statements) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_demo = 1').get();
  if (existing.count > 0) {
    for (const demoProfile of DEMO_PROFILES) {
      statements.setProfileDetailsIfEmpty.run(JSON.stringify(sanitizeDetails(demoProfile.mode, demoProfile.details)), demoProfile.id);
    }
    return;
  }

  const transaction = db.transaction(() => {
    const createdAt = now();

    for (const demoProfile of DEMO_PROFILES) {
      const userResult = statements.insertUser.run({
        public_id: `user-${demoProfile.id}`,
        email: `demo-${demoProfile.id}@lifys.local`,
        password_hash: 'demo-account',
        is_demo: 1,
        created_at: createdAt,
        terms_accepted_at: null,
        terms_version: null,
        email_verified_at: createdAt,
        site: demoProfile.mode,
      });

      statements.insertProfile.run({
        user_id: userResult.lastInsertRowid,
        public_id: demoProfile.id,
        name: demoProfile.name,
        age: demoProfile.age,
        city: demoProfile.city,
        bio: demoProfile.bio,
        interests: JSON.stringify(normalizeInterests(demoProfile.interests)),
        mode: demoProfile.mode,
        avatar: demoProfile.avatar,
        created_at: createdAt,
        updated_at: createdAt,
      });
      statements.setProfileDetailsIfEmpty.run(JSON.stringify(sanitizeDetails(demoProfile.mode, demoProfile.details)), demoProfile.id);
    }
  });

  transaction();
}


