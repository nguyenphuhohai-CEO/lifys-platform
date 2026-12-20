import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { ICEBREAKERS, DATE_IDEAS } from '../data/icebreakers';

// Suggestions de premier message : personnalisées (intérêts / ville en commun) puis génériques du site.
export default function Icebreakers({ token, profileId, site, t, onPick }) {
  const [facts, setFacts] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setFacts(null);
    api.getIcebreakers(token, profileId).then((response) => { if (!cancelled) setFacts(response); }).catch(() => {});
    return () => { cancelled = true; };
  }, [token, profileId]);

  const personal = [];
  if (facts?.sharedInterests?.length) {
    personal.push(t('Moi aussi j’aime {interest} ! Comment as-tu découvert ça ?', { interest: facts.sharedInterests[0] }));
  } else if (facts?.firstInterest) {
    personal.push(t('J’ai vu que tu aimes {interest}, ça m’intéresse. Tu me racontes ?', { interest: facts.firstInterest }));
  }
  if (facts?.sameCity && facts.city) {
    personal.push(t('On est tous les deux à {city} ! Tu connais un bon endroit ?', { city: facts.city }));
  }

  const ideas = DATE_IDEAS[site] ?? [];
  return (
    <div className="icebreakers" aria-label={t('Idées pour démarrer')}>
      {personal.map((text) => <button key={text} type="button" className="icebreaker personal" onClick={() => onPick(text)}>✨ {text}</button>)}
      {(ICEBREAKERS[site] ?? []).map((text) => (
        <button key={text} type="button" className="icebreaker" onClick={() => onPick(t(text))}>{t(text)}</button>
      ))}
      <button type="button" className="icebreaker" onClick={() => { if (ideas.length) onPick(t(ideas[Math.floor(Math.random() * ideas.length)])); }}>💡 {t('Idée de rendez-vous')}</button>
    </div>
  );
}
