import { useState } from 'react';

import { SITE_FIELDS, socialKey, socialNetworksFor } from '../data/siteFields';

export function SiteFieldsForm({ site, details, onChange, t }) {
  const fields = SITE_FIELDS[site] ?? [];
  const networks = socialNetworksFor(site);
  const [extra, setExtra] = useState([]);
  if (!fields.length) return null;

  const set = (id, value) => onChange({ ...details, [id]: value });

  return (
    <fieldset className="site-fields">
      <legend>{t('Informations spécifiques')}</legend>
      <p className="muted small">{t('Tous ces champs sont facultatifs. Certaines informations (religion, tabac…) sont sensibles : ne renseignez que ce que vous souhaitez rendre visible.')}</p>
      <div className="site-fields-grid">
        {fields.map((field) => {
          const value = details?.[field.id];
          if (field.type === 'bool') {
            return (
              <label key={field.id} className="checkbox-row">
                <input type="checkbox" checked={Boolean(value)} onChange={(event) => set(field.id, event.target.checked)} />
                <span>{t(field.label)}</span>
              </label>
            );
          }
          return (
            <label key={field.id}>
              <span>{t(field.label)}</span>
              {field.type === 'select' ? (
                <select value={value ?? ''} onChange={(event) => set(field.id, event.target.value)}>
                  <option value="">—</option>
                  {field.options.map((option) => <option key={option} value={option}>{t(option)}</option>)}
                </select>
              ) : field.type === 'tags' ? (
                <input value={Array.isArray(value) ? value.join(', ') : value ?? ''} onChange={(event) => set(field.id, event.target.value)} placeholder={t('Séparés par des virgules')} />
              ) : field.type === 'longtext' ? (
                <textarea rows="2" maxLength="240" value={value ?? ''} onChange={(event) => set(field.id, event.target.value)} />
              ) : field.type === 'number' ? (
                <input type="number" min="18" max="99" value={value ?? ''} onChange={(event) => set(field.id, event.target.value)} />
              ) : (
                <input type={field.type === 'url' ? 'url' : 'text'} maxLength="200" value={value ?? ''} onChange={(event) => set(field.id, event.target.value)} placeholder={field.type === 'url' ? 'https://www.linkedin.com/in/…' : ''} />
              )}
            </label>
          );
        })}
      </div>
      <h4>{t('Réseaux sociaux')}</h4>
      <p className="muted small">{t('Liens publics visibles sur votre profil. Collez l’adresse complète (https://…) de votre page.')}</p>
      <div className="site-fields-grid">
        {networks.filter((network) => details?.[socialKey(network.id)] || extra.includes(network.id)).map((network) => (
          <label key={network.id}>
            <span>{network.icon} {network.label}</span>
            <input type="url" maxLength="200" value={details?.[socialKey(network.id)] ?? ''} onChange={(event) => set(socialKey(network.id), event.target.value)} placeholder={`https://${network.hosts[0]}/…`} />
          </label>
        ))}
      </div>
      <select className="social-add" value="" aria-label={t('Ajouter un réseau social')} onChange={(event) => event.target.value && setExtra([...extra, event.target.value])}>
        <option value="">+ {t('Ajouter un réseau social')}</option>
        {networks.filter((network) => !details?.[socialKey(network.id)] && !extra.includes(network.id)).map((network) => (
          <option key={network.id} value={network.id}>{network.icon} {network.label}</option>
        ))}
      </select>
    </fieldset>
  );
}

const CARD_FIELDS = {
  amoureux: ['situation', 'children', 'smoker', 'looking', 'lifestyle', 'values'],
  amical: ['availability', 'meetFormat', 'activities'],
  'sans-lendemain': ['expectations', 'discretion', 'meetPlace'],
  mariage: ['religion', 'childrenPlan', 'relocate', 'timeline', 'familyInvolved', 'values'],
  professionnel: ['job', 'company', 'seniority', 'openTo', 'sector', 'goal', 'lookingFor', 'proFormat', 'skills', 'offering'],
};

export function DetailChips({ person, t, onReact }) {
  const details = person.details ?? {};
  const fields = SITE_FIELDS[person.mode] ?? [];
  const chips = (CARD_FIELDS[person.mode] ?? [])
    .map((id) => fields.find((field) => field.id === id))
    .filter((field) => field && details[field.id] !== undefined)
    .flatMap((field) => (Array.isArray(details[field.id]) ? details[field.id] : [details[field.id]]).map((item) => ({ key: `${field.id}-${item}`, text: field.type === 'select' ? t(item) : item })));

  return (
    <>
      <div className="badge-row">
        {person.verified ? <span className="badge badge-ok">✔ {t('Profil vérifié')}</span> : null}
        {person.selfieVerified ? <span className="badge badge-ok">🤳 {t('Selfie vérifié')}</span> : null}
        {person.boosted ? <span className="badge">🚀 {t('Boosté')}</span> : null}
        {details.newInTown ? <span className="badge">📍 {t('Nouveau / nouvelle dans la ville')}</span> : null}
        {details.tonight ? <span className="badge badge-tonight">🌙 {t('Ce soir')}</span> : null}
        {person.activity ? <span className="badge activity-badge">{person.activity === 'now' ? '🟢 ' + t('Actif maintenant') : person.activity === 'today' ? '🟡 ' + t('Actif aujourd’hui') : '⚪ ' + t('Actif cette semaine')}</span> : null}
        {details.gender && details.gender !== 'Préfère ne pas dire' ? <span className="badge">{t(details.gender)}{details.pronouns && details.pronouns !== 'Préfère ne pas dire' ? ` · ${details.pronouns}` : ''}</span> : null}
        {details.consent ? <span className="badge">🤝 {t('Consentement affiché')}</span> : null}
        {socialNetworksFor(person.mode).filter((network) => details[socialKey(network.id)]).map((network) => (
          <a key={network.id} className="badge" href={details[socialKey(network.id)]} target="_blank" rel="noopener noreferrer nofollow">{network.icon} {network.label}</a>
        ))}
        {details.linkedin ? <a className="badge" href={details.linkedin} target="_blank" rel="noopener noreferrer nofollow">in LinkedIn</a> : null}
      </div>
      {details.promptQ && details.promptA ? (
        <blockquote className="profile-prompt">
          <strong>{t(details.promptQ)}</strong>
          <span>{details.promptA}</span>
          {onReact ? <button type="button" className="link-button prompt-react" onClick={() => onReact(details)}>💬 {t('Réagir à cette réponse')}</button> : null}
        </blockquote>
      ) : null}
      {details.education || details.experience ? (
        <p className="profile-cv">
          {details.education ? <strong>🎓 {details.education}</strong> : null}
          {details.experience ? <span>{details.experience}</span> : null}
        </p>
      ) : null}
      {chips.length ? (
        <div className="interest-row detail-row">
          {chips.map((chip) => <span key={chip.key}>{chip.text}</span>)}
        </div>
      ) : null}
    </>
  );
}
