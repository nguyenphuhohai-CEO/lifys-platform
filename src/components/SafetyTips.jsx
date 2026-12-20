// Conseils de sécurité avant une première rencontre.
const TIPS = [
  'Choisissez un lieu public et fréquenté pour le premier rendez-vous.',
  'Prévenez un proche avec « Partager mon rendez-vous » ci-dessous.',
  'Ne communiquez ni argent, ni code bancaire, ni documents d’identité.',
  'Faites confiance à votre instinct : signalez ou bloquez en cas de doute.',
];

export default function SafetyTips({ t }) {
  return (
    <details className="safety-tips">
      <summary>🛡️ {t('Conseils de sécurité avant de vous rencontrer')}</summary>
      <ul>
        {TIPS.map((tip) => <li key={tip}>{t(tip)}</li>)}
      </ul>
    </details>
  );
}
