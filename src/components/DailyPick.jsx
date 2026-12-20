import { useEffect, useState } from 'react';

import Avatar from './Avatar';
import { api } from '../lib/api';

export default function DailyPick({ token, t, refreshKey, onLike, onPass }) {
  const [person, setPerson] = useState(null);

  useEffect(() => {
    let alive = true;
    api.getDaily(token).then((result) => { if (alive) setPerson(result.profile); }).catch(() => {});
    return () => { alive = false; };
  }, [token, refreshKey]);

  if (!person) return null;

  return (
    <aside className="daily-pick" aria-label={t('Le jour J')}>
      <Avatar className="conversation-avatar" src={person.avatar} alt={person.name} fallback={person.name} />
      <div>
        <small>✨ {t('Le jour J')}</small>
        <strong>{person.name}{person.age ? `, ${person.age}` : ''}</strong>
        {person.compatibility ? <span>💞 {t('{score} % compatible', { score: person.compatibility.score })}</span> : null}
      </div>
      <div className="daily-actions">
        <button type="button" className="pass-button" onClick={() => onPass(person.id)}>{t('Pass')}</button>
        <button type="button" className="like-button" onClick={() => onLike(person.id)}>{t('Like')}</button>
      </div>
    </aside>
  );
}
