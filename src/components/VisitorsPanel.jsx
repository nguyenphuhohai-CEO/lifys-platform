import { useEffect, useState } from 'react';
import Avatar from './Avatar';
import { api } from '../lib/api';

// « Qui a vu mon profil » : liste réservée à Premium, compteur pour les autres.
export default function VisitorsPanel({ token, t, isPremium, onUpgrade }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    api.getVisitors(token).then((result) => { if (active) setData(result); }).catch(() => {});
    return () => { active = false; };
  }, [token, isPremium]);

  if (!data) return null;

  return (
    <div className="visitors-panel">
      <p><strong>👀 {t('Qui a vu mon profil')}</strong></p>
      {data.count === 0 ? (
        <small>{t('Aucune visite pour le moment.')}</small>
      ) : data.locked ? (
        <>
          <small>{t('{count} personne(s) ont consulté votre profil.', { count: data.count })}</small>
          <button type="button" className="secondary-button" onClick={onUpgrade}>{t('Découvrir Premium')}</button>
        </>
      ) : (
        <ul className="visitors-list">
          {data.profiles.map((person) => (
            <li key={person.id}>
              <Avatar className="visitor-avatar" src={person.avatar} alt={person.name} fallback={person.name} />
              <span>{person.name}{person.age ? `, ${person.age}` : ''}{person.city ? ` · ${person.city}` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
