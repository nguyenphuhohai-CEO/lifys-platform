const NO_ANSWER = 'Préfère ne pas dire';

export const SITE_FIELDS = {
  amoureux: [
    { id: 'situation', type: 'select', label: 'Situation', options: ['Célibataire', 'Divorcé(e)', 'Veuf / veuve'] },
    { id: 'children', type: 'select', label: 'Enfants', options: ['Sans enfant', 'Avec enfant(s)', 'Souhaite des enfants'] },
    { id: 'smoker', type: 'select', label: 'Fumeur', options: ['Non', 'Occasionnellement', 'Oui'] },
    { id: 'looking', type: 'select', label: 'Je recherche', options: ['Relation durable', 'À découvrir', 'Peu importe'] },
    { id: 'lifestyle', type: 'select', label: 'Style de vie', options: ['Casanier', 'Sportif', 'Sorties et culture', 'Voyageur'] },
    { id: 'values', type: 'tags', label: 'Valeurs' },
    { id: 'firstDate', type: 'select', label: 'Premier rendez-vous idéal', options: ['Un café', 'Un dîner', 'Une balade', 'Une activité'] },
    { id: 'promptQ', type: 'select', label: 'Question de profil', options: ['Mon dimanche idéal','Ce qui me fait craquer','Un voyage inoubliable','Ma plus grande passion'] },
    { id: 'promptA', type: 'longtext', label: 'Ma réponse' },
  ],
  amical: [
    { id: 'activities', type: 'tags', label: 'Activités favorites' },
    { id: 'availability', type: 'select', label: 'Disponibilités', options: ['En semaine', 'Le week-end', 'En soirée', 'Flexible'] },
    { id: 'meetFormat', type: 'select', label: 'Format préféré', options: ['En duo', 'En petit groupe', 'Les deux'] },
    { id: 'newInTown', type: 'bool', label: 'Nouveau / nouvelle dans la ville' },
    { id: 'wantedAgeMin', type: 'number', label: 'Âge recherché (min)' },
    { id: 'wantedAgeMax', type: 'number', label: 'Âge recherché (max)' },
    { id: 'promptQ', type: 'select', label: 'Question de profil', options: ['Mon activité préférée entre amis','Un lieu à me faire découvrir','Ce que j’aimerais apprendre','Mon meilleur souvenir entre amis'] },
    { id: 'promptA', type: 'longtext', label: 'Ma réponse' },
  ],
  'sans-lendemain': [
    { id: 'expectations', type: 'select', label: 'Attentes', options: ['Une soirée', 'Discuter puis voir', 'Récurrent sans attache'] },
    { id: 'discretion', type: 'select', label: 'Discrétion', options: ['Très discret(e)', 'Normale', 'Aucune'] },
    { id: 'meetPlace', type: 'select', label: 'Première rencontre', options: ['Lieu public d’abord', 'Peu importe'] },
    { id: 'consent', type: 'bool', label: 'Je m’engage au respect et au consentement mutuel' },
    { id: 'blurPhoto', type: 'bool', label: 'Masquer ma photo jusqu’au match' },
    { id: 'tonight', type: 'bool', label: 'Disponible ce soir (actif 12 h)' },
    { id: 'promptQ', type: 'select', label: 'Question de profil', options: ['Mon ambiance idéale','Mes limites claires','Ma soirée parfaite'] },
    { id: 'promptA', type: 'longtext', label: 'Ma réponse' },
  ],
  mariage: [
    { id: 'religion', type: 'select', label: 'Religion', options: ['Chrétienne', 'Musulmane', 'Juive', 'Bouddhiste', 'Athée / agnostique', 'Autre', NO_ANSWER] },
    { id: 'values', type: 'tags', label: 'Valeurs' },
    { id: 'childrenPlan', type: 'select', label: 'Projet d’enfants', options: ['Oui', 'Non', 'Ouvert'] },
    { id: 'relocate', type: 'select', label: 'Prêt(e) à déménager', options: ['Oui', 'Non', 'Selon le projet'] },
    { id: 'timeline', type: 'select', label: 'Calendrier du projet', options: ['Dans l’année', 'Dans 1 à 2 ans', 'Plus tard'] },
    { id: 'familyInvolved', type: 'select', label: 'Implication de la famille', options: ['Souhaitée', 'Modérée', 'Non'] },
    { id: 'family', type: 'text', label: 'Ma famille en quelques mots' },
    { id: 'promptQ', type: 'select', label: 'Question de profil', options: ['Ma vision du couple','Une valeur non négociable','Notre foyer idéal','Ce que j’attends d’un mariage'] },
    { id: 'promptA', type: 'longtext', label: 'Ma réponse' },
  ],
  professionnel: [
    { id: 'job', type: 'text', label: 'Métier' },
    { id: 'company', type: 'text', label: 'Entreprise' },
    { id: 'sector', type: 'select', label: 'Secteur', options: ['Tech', 'Design', 'Marketing', 'Finance', 'Santé', 'Éducation', 'Conseil', 'Autre'] },
    { id: 'seniority', type: 'select', label: 'Niveau d’expérience', options: ['Junior (0-2 ans)', 'Confirmé (3-7 ans)', 'Senior (8 ans et +)', 'Dirigeant / Fondateur'] },
    { id: 'openTo', type: 'select', label: 'Disponibilité', options: ['Ouvert aux opportunités', 'En poste, à l’écoute', 'Non disponible'] },
    { id: 'education', type: 'text', label: 'Formation' },
    { id: 'experience', type: 'longtext', label: 'Parcours et réalisations' },
    { id: 'skills', type: 'tags', label: 'Compétences' },
    { id: 'lookingFor', type: 'text', label: 'Je cherche (associé, mentor, client…)' },
    { id: 'offering', type: 'tags', label: 'Je propose' },
    { id: 'proFormat', type: 'select', label: 'Format de rencontre', options: ['Visio', 'En personne', 'Les deux'] },
    { id: 'goal', type: 'select', label: 'Objectif', options: ['Recruter', 'Collaborer', 'Mentor', 'Réseauter'] },
    { id: 'linkedin', type: 'url', label: 'Lien LinkedIn' },
    { id: 'promptQ', type: 'select', label: 'Question de profil', options: ['Ce que je recherche en collaboration','Mon plus beau projet','Comment je peux aider','Mon conseil carrière'] },
    { id: 'promptA', type: 'longtext', label: 'Ma réponse' },
  ],
};

const COMMON_FIELDS = [
  { id: 'gender', type: 'select', label: 'Genre', options: ['Femme', 'Homme', 'Non-binaire', 'Femme trans', 'Homme trans', 'Genre fluide', 'Autre', NO_ANSWER] },
  { id: 'pronouns', type: 'select', label: 'Pronoms', options: ['elle', 'il', 'iel', 'elle/iel', 'il/iel', NO_ANSWER] },
  { id: 'orientation', type: 'select', label: 'Orientation', options: ['Hétérosexuel(le)', 'Gay / lesbienne', 'Bisexuel(le)', 'Pansexuel(le)', 'Asexuel(le)', 'Autre', NO_ANSWER] },
  { id: 'hideAge', type: 'bool', label: 'Masquer mon âge' },
  { id: 'hideDistance', type: 'bool', label: 'Masquer ma distance' },
  { id: 'incognito', type: 'bool', label: 'Mode incognito (Premium) : ne pas laisser de trace dans « Qui a vu mon profil »' },
  { id: 'hideActivity', type: 'bool', label: 'Masquer mon statut « actif récemment »' },
  { id: 'paused', type: 'bool', label: 'Mettre mon profil en pause (invisible)' },
  { id: 'travelCity', type: 'text', label: 'Ville de voyage (je cherche là-bas)' },
];
for (const site of Object.keys(SITE_FIELDS)) SITE_FIELDS[site].push(...COMMON_FIELDS);

export const SOCIAL_NETWORKS = [
  { id: 'facebook', label: 'Facebook', icon: '📘', hosts: ['facebook.com', 'fb.com'] },
  { id: 'x', label: 'X (Twitter)', icon: '𝕏', hosts: ['x.com', 'twitter.com'] },
  { id: 'instagram', label: 'Instagram', icon: '📸', hosts: ['instagram.com'] },
  { id: 'snapchat', label: 'Snapchat', icon: '👻', hosts: ['snapchat.com'] },
  { id: 'linkedin', label: 'LinkedIn', icon: 'in', hosts: ['linkedin.com'] },
  { id: 'youtube', label: 'YouTube', icon: '▶️', hosts: ['youtube.com', 'youtu.be'] },
  { id: 'tiktok', label: 'TikTok', icon: '🎵', hosts: ['tiktok.com'] },
  { id: 'pinterest', label: 'Pinterest', icon: '📌', hosts: ['pinterest.com', 'pin.it'] },
  { id: 'twitch', label: 'Twitch', icon: '🎮', hosts: ['twitch.tv'] },
  { id: 'whatsapp', label: 'WhatsApp', icon: '💬', hosts: ['wa.me', 'whatsapp.com'] },
  { id: 'wechat', label: 'WeChat', icon: '💬', hosts: ['wechat.com', 'weixin.qq.com'] },
  { id: 'viber', label: 'Viber', icon: '📞', hosts: ['viber.com'] },
  { id: 'line', label: 'Line', icon: '💬', hosts: ['line.me'] },
  { id: 'telegram', label: 'Telegram', icon: '✈️', hosts: ['t.me', 'telegram.me'] },
  { id: 'messenger', label: 'Messenger', icon: '💬', hosts: ['m.me', 'messenger.com'] },
  { id: 'discord', label: 'Discord', icon: '🎧', hosts: ['discord.com', 'discord.gg'] },
  { id: 'slack', label: 'Slack', icon: '💼', hosts: ['slack.com'] },
  { id: 'skype', label: 'Skype', icon: '📞', hosts: ['skype.com', 'join.skype.com'] },
  { id: 'reddit', label: 'Reddit', icon: '👽', hosts: ['reddit.com'] },
  { id: 'tumblr', label: 'Tumblr', icon: '📝', hosts: ['tumblr.com'] },
  { id: 'quora', label: 'Quora', icon: '❓', hosts: ['quora.com'] },
  { id: '21buttons', label: '21Buttons', icon: '👗', hosts: ['21buttons.com'] },
  { id: 'mastodon', label: 'Mastodon', icon: '🐘', hosts: ['mastodon.social', 'mastodon.online', 'mstdn.social', 'piaille.fr'] },
  { id: 'medium', label: 'Medium', icon: '✍️', hosts: ['medium.com'] },
  { id: 'threads', label: 'Threads', icon: '🧵', hosts: ['threads.net', 'threads.com'] },
  { id: 'bluesky', label: 'Bluesky', icon: '🦋', hosts: ['bsky.app'] },
  { id: 'noplace', label: 'noplace', icon: '🔗', hosts: ['noplace.app'] },
  { id: 'substack', label: 'Substack', icon: '📰', hosts: ['substack.com'] },
  { id: 'bereal', label: 'BeReal', icon: '📷', hosts: ['bere.al', 'bereal.com'] },
  { id: 'yubo', label: 'Yubo', icon: '👋', hosts: ['yubo.live'] },
  { id: 'copainsdavant', label: 'Copains d’avant', icon: '🎓', hosts: ['copainsdavant.linternaute.com'] },
  { id: 'trombi', label: 'Trombi', icon: '🎓', hosts: ['trombi.com'] },
  { id: 'strava', label: 'Strava', icon: '🏃', hosts: ['strava.com'] },
  { id: 'runtastic', label: 'Adidas Running', icon: '👟', hosts: ['runtastic.com', 'adidas.com'] },
  { id: 'nikerunclub', label: 'Nike Run Club', icon: '👟', hosts: ['nike.com'] },
  { id: 'googlemaps', label: 'Google Maps', icon: '🗺️', hosts: ['google.com', 'maps.app.goo.gl'] },
  { id: 'foursquare', label: 'Foursquare', icon: '📍', hosts: ['foursquare.com', 'swarmapp.com'] },
  { id: 'mapstr', label: 'Mapstr', icon: '📍', hosts: ['mapstr.com'] },
  { id: 'partiful', label: 'Partiful', icon: '🎉', hosts: ['partiful.com'] },
  { id: 'flickr', label: 'Flickr', icon: '🖼️', hosts: ['flickr.com'] },
  { id: 'behance', label: 'Behance', icon: '🎨', hosts: ['behance.net'] },
  { id: 'mewe', label: 'MeWe', icon: '🙂', hosts: ['mewe.com'] },
  { id: '500px', label: '500px', icon: '📷', hosts: ['500px.com'] },
  { id: 'weheartit', label: 'We Heart It', icon: '💜', hosts: ['weheartit.com'] },
  { id: 'clubhouse', label: 'Clubhouse', icon: '🎙️', hosts: ['clubhouse.com', 'joinclubhouse.com'] },
  { id: 'soundcloud', label: 'SoundCloud', icon: '☁️', hosts: ['soundcloud.com'] },
  { id: 'mixcloud', label: 'Mixcloud', icon: '🎧', hosts: ['mixcloud.com'] },
  { id: 'spotify', label: 'Spotify', icon: '🎶', hosts: ['spotify.com'] },
  { id: 'deezer', label: 'Deezer', icon: '🎶', hosts: ['deezer.com'] },
  { id: 'applemusic', label: 'Apple Music', icon: '🎶', hosts: ['music.apple.com'] },
  { id: 'amazonmusic', label: 'Amazon Music', icon: '🎶', hosts: ['music.amazon.com', 'music.amazon.fr'] },
  { id: 'viadeo', label: 'Viadeo', icon: '💼', hosts: ['viadeo.com'] },
  { id: 'xing', label: 'Xing', icon: '💼', hosts: ['xing.com'] },
  { id: 'weibo', label: 'Weibo', icon: '🔗', hosts: ['weibo.com', 'weibo.cn'] },
  { id: 'vk', label: 'VKontakte', icon: '🔗', hosts: ['vk.com'] },
  { id: 'renren', label: 'Renren', icon: '🔗', hosts: ['renren.com'] },
  { id: 'odnoklassniki', label: 'Odnoklassniki', icon: '🔗', hosts: ['ok.ru'] },
  { id: 'xiaohongshu', label: 'Little Red Book', icon: '📕', hosts: ['xiaohongshu.com', 'xhslink.com'] },
  { id: 'qzone', label: 'Qzone', icon: '🔗', hosts: ['qzone.qq.com', 'user.qzone.qq.com'] },
  { id: 'qq', label: 'Tencent QQ', icon: '🔗', hosts: ['qq.com'] },
  { id: 'livejournal', label: 'LiveJournal', icon: '📓', hosts: ['livejournal.com'] },
  { id: 'kuaishou', label: 'Kuaishou', icon: '🔗', hosts: ['kuaishou.com'] },
  { id: 'github', label: 'GitHub', icon: '💻', hosts: ['github.com'] },
];

export const socialKey = (id) => `social_${id}`;

export function socialNetworksFor(site) {
  return SOCIAL_NETWORKS.filter((network) => !(site === 'professionnel' && network.id === 'linkedin'));
}

function cleanSocialUrl(network, value) {
  const url = `${value ?? ''}`.trim();
  if (!/^https:\/\/[^\s<>"]{1,200}$/i.test(url)) return '';
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^(www|m)\./, '');
    return network.hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ? url : '';
  } catch {
    return '';
  }
}

function cleanTags(value) {
  const items = Array.isArray(value) ? value : `${value ?? ''}`.split(',');
  return [...new Set(items.map((item) => `${item ?? ''}`.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 12);
}

export function sanitizeDetails(site, raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const details = {};

  for (const field of SITE_FIELDS[site] ?? []) {
    const value = source[field.id];
    if (field.type === 'select') {
      if (field.options.includes(value)) details[field.id] = value;
    } else if (field.type === 'tags') {
      const tags = cleanTags(value);
      if (tags.length) details[field.id] = tags;
    } else if (field.type === 'longtext') {
      const text = `${value ?? ''}`.trim().slice(0, 240);
      if (text) details[field.id] = text;
    } else if (field.type === 'text') {
      const text = `${value ?? ''}`.trim().slice(0, 120);
      if (text) details[field.id] = text;
    } else if (field.type === 'number') {
      const number = Number(value);
      if (value !== '' && value != null && Number.isFinite(number) && number >= 18 && number <= 99) details[field.id] = number;
    } else if (field.type === 'bool') {
      if (value === true || value === 'true') details[field.id] = true;
    } else if (field.type === 'url') {
      const url = `${value ?? ''}`.trim();
      if (/^https:\/\/([a-z0-9-]+\.)*linkedin\.com\/[^\s<>"]{0,200}$/i.test(url)) details[field.id] = url;
    }
  }

  for (const network of socialNetworksFor(site)) {
    const url = cleanSocialUrl(network, source[socialKey(network.id)]);
    if (url) details[socialKey(network.id)] = url;
  }

  if (!details.promptQ || !details.promptA) {
    delete details.promptQ;
    delete details.promptA;
  }

  return details;
}

function shared(a = [], b = []) {
  return a.filter((item) => b.includes(item));
}

function same(a, b) {
  return a !== undefined && a === b && a !== NO_ANSWER;
}

const PRO_COMPLEMENTS = { Recruter: ['Collaborer', 'Réseauter'], Collaborer: ['Recruter', 'Collaborer'], Mentor: ['Réseauter'], Réseauter: ['Mentor', 'Recruter'] };

export function computeCompatibility(current, target) {
  const a = current.details ?? {};
  const b = target.details ?? {};
  const reasons = [];
  let score = 40;
  const add = (points, reason) => {
    score += points;
    reasons.push(reason);
  };

  if (shared(current.interests, target.interests).length) add(Math.min(20, shared(current.interests, target.interests).length * 10), 'Centres d’intérêt communs');
  if (current.city && current.city.toLowerCase() === target.city.toLowerCase()) add(10, 'Même ville');

  switch (current.mode) {
    case 'mariage':
      if (shared(a.values, b.values).length) add(Math.min(20, shared(a.values, b.values).length * 10), 'Valeurs communes');
      if (same(a.childrenPlan, b.childrenPlan)) add(10, 'Même projet d’enfants');
      if (same(a.religion, b.religion)) add(10, 'Même religion');
      if (same(a.timeline, b.timeline)) add(10, 'Même calendrier de projet');
      if (same(a.familyInvolved, b.familyInvolved)) add(5, 'Même vision de la famille');
      break;
    case 'professionnel':
      if (shared(a.skills, b.skills).length) add(Math.min(20, shared(a.skills, b.skills).length * 10), 'Compétences communes');
      if (same(a.sector, b.sector)) add(10, 'Même secteur');
      if (same(a.goal, b.goal)) add(10, 'Même objectif');
      if (shared(a.offering, b.skills).length || shared(b.offering, a.skills).length) add(10, 'Offre et besoin complémentaires');
      if (same(a.proFormat, b.proFormat)) add(5, 'Même format de rencontre');
      if (PRO_COMPLEMENTS[a.goal]?.includes(b.goal)) add(15, 'Objectifs complémentaires');
      break;
    case 'amical':
      if (shared(a.activities, b.activities).length) add(Math.min(20, shared(a.activities, b.activities).length * 10), 'Activités communes');
      if (same(a.availability, b.availability)) add(10, 'Mêmes disponibilités');
      if (same(a.meetFormat, b.meetFormat)) add(5, 'Même format de rencontre');
      break;
    case 'amoureux':
      if (same(a.looking, b.looking)) add(15, 'Même recherche');
      if (same(a.smoker, b.smoker)) add(5, 'Même rapport au tabac');
      if (same(a.lifestyle, b.lifestyle)) add(10, 'Même style de vie');
      if (shared(a.values, b.values).length) add(Math.min(15, shared(a.values, b.values).length * 8), 'Valeurs communes');
      break;
    case 'sans-lendemain':
      if (same(a.expectations, b.expectations)) add(15, 'Mêmes attentes');
      if (same(a.discretion, b.discretion)) add(10, 'Même niveau de discrétion');
      if (same(a.meetPlace, b.meetPlace)) add(5, 'Même préférence de lieu');
      if (a.tonight && b.tonight) add(10, 'Tous deux disponibles ce soir');
      break;
    default:
  }

  return { score: Math.min(score, 99), reasons };
}
