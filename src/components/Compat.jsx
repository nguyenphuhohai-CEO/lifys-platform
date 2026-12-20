import { useEffect, useState } from 'react';
import { api } from '../lib/api';

const LABELS = {
  kids: 'Je souhaite avoir des enfants',
  smoke: 'Je tolère la fumée de cigarette',
  night: 'J’aime sortir tard le soir',
  travel: 'J’aime voyager souvent',
  pets: 'Les animaux de compagnie comptent pour moi',
  faith: 'La religion est importante pour moi',
};

// Questions de compatibilité : réponse oui/non, avec option « critère éliminatoire ».
export function CompatQuestions({ token, t, onError, showToast }) {
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});

  useEffect(() => {
    let active = true;
    api.getCompatQuestions(token).then((result) => {
      if (!active) return;
      setQuestions(result.questions);
      setAnswers(result.answers);
    }).catch(() => {});
    return () => { active = false; };
  }, [token]);

  const save = async (next) => {
    setAnswers(next);
    try {
      const result = await api.setCompatAnswers(token, next);
      setAnswers(result.answers);
    } catch (error) {
      onError(error, t('Impossible d’enregistrer vos réponses.'));
    }
  };

  const choose = (id, a) => {
    const next = { ...answers };
    if (next[id]?.a === a) delete next[id];
    else next[id] = { a, deal: next[id]?.deal === true };
    save(next);
  };

  const toggleDeal = (id) => save({ ...answers, [id]: { ...answers[id], deal: !answers[id].deal } });

  if (!questions.length) return null;
  return (
    <details className="compat-panel">
      <summary>💞 {t('Questions de compatibilité')}</summary>
      <p className="muted">{t('Répondez pour voir votre pourcentage d’accord avec chaque match. « Non négociable » : un désaccord met la compatibilité à 0 %.')}</p>
      {questions.map((id) => (
        <div key={id} className="compat-row">
          <span>{t(LABELS[id])}</span>
          <button type="button" className={answers[id]?.a === 'yes' ? 'pill active' : 'pill'} onClick={() => choose(id, 'yes')}>{t('Oui')}</button>
          <button type="button" className={answers[id]?.a === 'no' ? 'pill active' : 'pill'} onClick={() => choose(id, 'no')}>{t('Non')}</button>
          {answers[id] ? (
            <label className="check-row"><input type="checkbox" checked={answers[id].deal} onChange={() => toggleDeal(id)} /> {t('Non négociable')}</label>
          ) : null}
        </div>
      ))}
    </details>
  );
}

export function CompatBadge({ token, profileId, t }) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    setResult(null);
    if (profileId) api.getCompatibility(token, profileId).then((value) => { if (active) setResult(value); }).catch(() => {});
    return () => { active = false; };
  }, [token, profileId]);

  if (!result || result.percent === null) return null;
  return (
    <small className="compat-badge" title={result.dealbreaker ? t('Désaccord sur un critère non négociable') : undefined}>
      💞 {t('Compatibilité')} {result.percent} %{result.dealbreaker ? ' ⛔' : ''}
    </small>
  );
}
