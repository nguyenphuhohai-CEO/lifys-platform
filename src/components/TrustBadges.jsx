const LABELS = {
  email: ['✉️', 'E-mail vérifié'],
  photo: ['📷', 'Photo ajoutée'],
  selfie: ['🤳', 'Selfie vérifié'],
  seniority: ['⏳', 'Membre depuis plus d’un mois'],
  complete: ['✅', 'Profil complet'],
};

export default function TrustBadges({ trust, t }) {
  if (!trust?.badges?.length) return null;
  return (
    <ul className="trust-badges" aria-label={t('Badges de confiance')}>
      {trust.badges.filter((id) => LABELS[id]).map((id) => (
        <li key={id} title={t(LABELS[id][1])}><span aria-hidden="true">{LABELS[id][0]}</span> {t(LABELS[id][1])}</li>
      ))}
    </ul>
  );
}
