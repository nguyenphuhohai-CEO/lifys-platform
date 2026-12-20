import { useEffect, useState } from 'react';
import { api } from '../lib/api';

const THEME_KEY = 'lifys-theme';

export function applyStoredTheme() {
  try {
    document.documentElement.dataset.theme = localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch { /* stockage indisponible */ }
}

// Préférences : notifications par type (e-mail récapitulatif) et thème sombre.
export default function Preferences({ token, t, onError }) {
  const [prefs, setPrefs] = useState(null);
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) === 'dark'; } catch { return false; }
  });

  useEffect(() => {
    let active = true;
    api.getNotifyPrefs(token).then((result) => { if (active) setPrefs(result.prefs); }).catch(() => {});
    return () => { active = false; };
  }, [token]);

  const toggle = async (key) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    try {
      await api.setNotifyPrefs(token, next);
    } catch (error) {
      setPrefs(prefs);
      onError(error, t('Impossible d’enregistrer vos préférences.'));
    }
  };

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    try { localStorage.setItem(THEME_KEY, next ? 'dark' : 'light'); } catch { /* stockage indisponible */ }
    applyStoredTheme();
  };

  return (
    <div className="preferences-panel">
      <p><strong>🔔 {t('Notifications par e-mail')}</strong></p>
      {prefs ? [['messages', 'Messages non lus'], ['likes', 'Nouveaux likes'], ['visits', 'Visites de mon profil']].map(([key, label]) => (
        <label key={key} className="check-row"><input type="checkbox" checked={prefs[key]} onChange={() => toggle(key)} /> {t(label)}</label>
      )) : null}
      <label className="check-row"><input type="checkbox" checked={dark} onChange={toggleTheme} /> 🌙 {t('Mode sombre')}</label>
    </div>
  );
}
