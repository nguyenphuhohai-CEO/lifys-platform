// Jauge de complétion du profil : plus il est complet, plus il inspire confiance.
export default function Completeness({ draft, photos = [], t }) {
  const interests = `${draft.interests ?? ''}`.split(',').map((item) => item.trim()).filter(Boolean);
  const steps = [
    [Boolean(draft.avatar), 'Ajouter une photo de profil'],
    [`${draft.bio ?? ''}`.trim().length >= 40, 'Écrire une bio d’au moins 40 caractères'],
    [interests.length >= 3, 'Choisir au moins 3 centres d’intérêt'],
    [photos.length >= 2, 'Ajouter 2 photos à la galerie'],
    [Object.values(draft.details ?? {}).filter((value) => value !== '' && value !== false && value != null).length >= 3, 'Renseigner au moins 3 champs de votre site'],
  ];
  const done = steps.filter(([ok]) => ok).length;
  const percent = Math.round((done / steps.length) * 100);
  const next = steps.find(([ok]) => !ok);

  return (
    <div className="completeness" role="group" aria-label={t('Complétion du profil')}>
      <p><strong>{t('Profil complété à {percent} %', { percent })}</strong></p>
      <progress max="100" value={percent} />
      {next ? <small>{t('Prochaine étape :')} {t(next[1])}</small> : <small>🎉 {t('Votre profil est complet !')}</small>}
    </div>
  );
}
