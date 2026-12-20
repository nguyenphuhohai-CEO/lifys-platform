const INSULTS = [
  'connard', 'connasse', 'salope', 'pute', 'putain', 'encule', 'enculé', 'batard', 'bâtard', 'merde', 'nique ta', 'ntm', 'fdp', 'pd', 'tg',
  'fuck', 'fucking', 'bitch', 'asshole', 'cunt', 'dick', 'slut', 'whore', 'bastard',
  'puta', 'cabron', 'cabrón', 'gilipollas', 'mierda', 'coño',
];

const INSULT_PATTERN = new RegExp(`(^|[^\\p{L}])(${INSULTS.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=$|[^\\p{L}])`, 'giu');
const URL_PATTERN = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|fr|net|org|io|me|ly|to|co|app|xyz|info|ru|cn|top|click|link)\b(\/\S*)?/i;
const EMAIL_PATTERN = /[a-z0-9._%+-]+\s*(@|\(at\)|\[at\])\s*[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE_PATTERN = /(?:\+|00)?\d(?:[\s.\-()]?\d){8,}/;
const LIFYS_ROOM = /https:\/\/meet\.jit\.si\/Lifys-[0-9a-f]{16}/g;

const SCAM_PATTERN = /(bitcoin|\bbtc\b|\busdt\b|crypto(monnaie|currency)?|western\s*union|moneygram|carte\s*cadeau|gift\s*card|paypal\.me|investissement\s+garanti|guaranteed\s+returns?|envoie[rz]?\s+(moi\s+)?(de\s+l['’]?argent|des\s+sous)|send\s+me\s+money|wire\s+(me\s+)?money|enviame\s+dinero)/i;
const SCAM_REASON = 'Les demandes d’argent et les offres d’investissement sont interdites : signalez ce type de message.';

const hasUrl = (text) => URL_PATTERN.test(text);
const hasContact = (text) => EMAIL_PATTERN.test(text) || PHONE_PATTERN.test(text);

export function maskInsults(text) {
  return `${text ?? ''}`.replace(INSULT_PATTERN, (_match, lead, word) => `${lead}${'*'.repeat(word.length)}`);
}

// Retourne le texte nettoyé, ou une raison de refus.
// strict : lieux publics (salon) où aucun lien ni coordonnée n'est accepté.
// Sinon : refuse les liens et coordonnées tant que l'autre personne n'a pas répondu (arnaques, spam).
export function checkMessage(text, { strict = false, allowContact = false } = {}) {
  const masked = maskInsults(text);
  const scanned = masked.replace(LIFYS_ROOM, '');
  if (SCAM_PATTERN.test(scanned)) return { ok: false, reason: SCAM_REASON };
  if (hasUrl(scanned) && !allowContact) {
    return { ok: false, reason: strict ? 'Les liens ne sont pas autorisés dans le salon.' : 'Les liens sont autorisés une fois que l’autre personne vous a répondu.' };
  }
  if (hasContact(scanned) && !allowContact) {
    return { ok: false, reason: strict ? 'Les numéros et e-mails ne sont pas autorisés dans le salon.' : 'Les coordonnées sont autorisées une fois que l’autre personne vous a répondu.' };
  }
  return { ok: true, text: masked };
}

// Signaux textuels utilis�s pour le score de risque des profils (bio).
export function textRiskSignals(text) {
  const value = `${text ?? ''}`;
  return { scam: SCAM_PATTERN.test(value), contact: hasContact(value), url: hasUrl(value) };
}
