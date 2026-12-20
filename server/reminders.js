import crypto from 'node:crypto';

import { wrapHtml } from './email-templates.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function unsubscribeToken(config, userId) {
  return crypto.createHmac('sha256', config.jwtSecret).update(`unsub:${userId}`).digest('hex').slice(0, 32);
}

export function isValidUnsubscribeToken(config, userId, token) {
  const expected = Buffer.from(unsubscribeToken(config, userId));
  const given = Buffer.from(`${token ?? ''}`);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

function buildReminderEmail({ unread, expiring, likes = 0, visits = 0 }, link, unsubscribeLink) {
  const parts = [];
  const partsEn = [];
  if (unread) {
    parts.push(`${unread} message(s) non lu(s)`);
    partsEn.push(`${unread} unread message(s)`);
  }
  if (likes) {
    parts.push(`${likes} nouveau(x) like(s)`);
    partsEn.push(`${likes} new like(s)`);
  }
  if (visits) {
    parts.push(`${visits} visite(s) de votre profil`);
    partsEn.push(`${visits} profile visit(s)`);
  }
  if (expiring) {
    parts.push(`${expiring} match(s) qui expire(nt) dans moins de 12 h`);
    partsEn.push(`${expiring} match(es) expiring within 12 hours`);
  }
  const html = wrapHtml({
    title: 'On vous attend sur Lifys / Someone is waiting for you',
    paragraphs: [`Vous avez : ${parts.join(' et ')}.`, `You have: ${partsEn.join(' and ')}.`],
    button: 'Répondre / Reply',
    link,
    footer: `<a href="${unsubscribeLink}" style="color:#637081">Se désinscrire / Unsubscribe</a>`,
  });
  return {
    html,
    subject: 'Lifys · on vous attend / someone is waiting for you',
    text: `Bonjour,\n\nVous avez : ${parts.join(' et ')}.\nRépondez maintenant : ${link}\n\n---\n\nHello,\n\nYou have: ${partsEn.join(' and ')}.\nReply now: ${link}\n\nSe désinscrire / Unsubscribe : ${unsubscribeLink}`,
  };
}

export async function runReminders({ db, mailer, config, now = new Date() }) {
  const nowIso = now.toISOString();
  const soonIso = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();
  const dueBefore = new Date(now.getTime() - DAY_MS).toISOString();

  const users = db.prepare(`
    SELECT id, email FROM users
    WHERE is_demo = 0 AND reminders_off = 0 AND status = 'active' AND email_verified_at IS NOT NULL
      AND (last_reminder_at IS NULL OR last_reminder_at < ?)
  `).all(dueBefore);

  const unreadStmt = db.prepare(`
    SELECT COUNT(*) AS n FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    JOIN matches mt ON mt.id = c.match_id
    WHERE (mt.user_one_id = @u OR mt.user_two_id = @u) AND m.sender_user_id != @u AND m.read_at IS NULL
      AND (mt.expires_at IS NULL OR mt.expires_at > @now)
  `);
  const expiringStmt = db.prepare(`
    SELECT COUNT(*) AS n FROM matches
    WHERE (user_one_id = @u OR user_two_id = @u) AND expires_at IS NOT NULL AND expires_at > @now AND expires_at <= @soon
  `);
  const likesStmt = db.prepare('SELECT COUNT(*) AS n FROM likes WHERE target_user_id = ? AND created_at > ?');
  const visitsStmt = db.prepare('SELECT COUNT(*) AS n FROM profile_views WHERE target_user_id = ? AND viewed_at > ?');
  const prefsStmt = db.prepare('SELECT notify_prefs FROM users WHERE id = ?');
  const mark = db.prepare('UPDATE users SET last_reminder_at = ? WHERE email = (SELECT email FROM users WHERE id = ?)');

  const seen = new Set();
  let sent = 0;
  for (const user of users) {
    if (seen.has(user.email)) continue;
    seen.add(user.email);
    let prefs = {};
    try { prefs = JSON.parse(prefsStmt.get(user.id)?.notify_prefs || '{}'); } catch { prefs = {}; }
    const wants = (key) => prefs[key] !== false;
    const unread = wants('messages') ? unreadStmt.get({ u: user.id, now: nowIso }).n : 0;
    const expiring = wants('messages') ? expiringStmt.get({ u: user.id, now: nowIso, soon: soonIso }).n : 0;
    const likes = wants('likes') ? likesStmt.get(user.id, dueBefore).n : 0;
    const visits = wants('visits') ? visitsStmt.get(user.id, dueBefore).n : 0;
    if (!unread && !expiring && !likes && !visits) continue;
    const unsubscribeLink = `${config.appUrl}/api/reminders/unsubscribe?u=${user.id}&t=${unsubscribeToken(config, user.id)}`;
    try {
      await mailer.send({ to: user.email, ...buildReminderEmail({ unread, expiring, likes, visits }, config.appUrl, unsubscribeLink) });
      mark.run(nowIso, user.id);
      sent += 1;
    } catch (error) {
      console.error('Rappel non envoyé :', error.message);
    }
  }
  return sent;
}

export function startReminderSchedule(deps, intervalHours) {
  if (!intervalHours) return { stop() {} };
  const timer = setInterval(() => runReminders(deps).catch((error) => console.error('Rappels :', error.message)), intervalHours * 60 * 60 * 1000);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
