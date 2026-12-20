import { useState } from 'react';
import { safeReadJSON, safeWriteJSON } from '../utils/storage';

// Filtres de recherche sauvegardés (stockés dans le navigateur, par site).
export default function SavedFilters({ site, current, onApply, t }) {
  const key = `lifys-saved-filters-${site}`;
  const [saved, setSaved] = useState(() => safeReadJSON(key, [], { sanitize: (value) => (Array.isArray(value) ? value : []) }).data);
  const [name, setName] = useState('');
  const hasFilter = Object.values(current).some((value) => (typeof value === 'object' ? Object.values(value).some(Boolean) : Boolean(value)));

  const persist = (next) => {
    setSaved(next);
    safeWriteJSON(key, next);
  };

  const save = () => {
    const label = name.trim().slice(0, 30) || t('Ma recherche');
    persist([...saved.filter((item) => item.label !== label), { label, filters: current }].slice(-8));
    setName('');
  };

  if (!hasFilter && !saved.length) return null;
  return (
    <div className="saved-filters" aria-label={t('Filtres sauvegardés')}>
      {saved.map((item) => (
        <span key={item.label} className="pill">
          <button type="button" className="link-button" onClick={() => onApply(item.filters)}>🔖 {item.label}</button>
          <button type="button" className="reaction-toggle" aria-label={t('Supprimer')} onClick={() => persist(saved.filter((entry) => entry !== item))}>✕</button>
        </span>
      ))}
      {hasFilter ? (
        <span className="saved-filters-new">
          <input type="text" value={name} maxLength={30} onChange={(event) => setName(event.target.value)} placeholder={t('Nom de la recherche')} />
          <button type="button" className="secondary-button" onClick={save}>{t('Sauvegarder ces filtres')}</button>
        </span>
      ) : null}
    </div>
  );
}
