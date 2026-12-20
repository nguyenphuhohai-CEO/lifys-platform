import { useCallback, useEffect, useState } from 'react';

import { api } from '../lib/api';

export default function DateShare({ token, withName, t, onError, showToast }) {
  const [open, setOpen] = useState(false);
  const [shares, setShares] = useState([]);
  const [form, setForm] = useState({ place: '', startsAt: '', contactName: '' });

  const load = useCallback(async () => {
    try {
      setShares((await api.getDateShares(token)).shares);
    } catch (error) {
      onError(error, t('Chargement impossible.'));
    }
  }, [token, onError, t]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const linkFor = (share) => `${window.location.origin}/api/date/${share.token}`;

  const create = async (event) => {
    event.preventDefault();
    try {
      const { share } = await api.createDateShare(token, { ...form, withName });
      setShares((list) => [share, ...list]);
      setForm({ place: '', startsAt: '', contactName: '' });
      const link = linkFor(share);
      if (navigator.share) {
        navigator.share({ title: 'Lifys', text: t('Mon rendez-vous Lifys'), url: link }).catch(() => {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(link).then(() => showToast({ type: 'success', title: t('Lien copié'), message: t('Envoyez-le à une personne de confiance.') }));
      }
    } catch (error) {
      onError(error, t('Partage impossible.'));
    }
  };

  const checkIn = async (share, status) => {
    try {
      const result = await api.checkInDateShare(token, share.id, status);
      setShares((list) => list.map((item) => (item.id === share.id ? result.share : item)));
    } catch (error) {
      onError(error, t('Check-in impossible.'));
    }
  };

  const remove = async (share) => {
    try {
      await api.deleteDateShare(token, share.id);
      setShares((list) => list.filter((item) => item.id !== share.id));
    } catch (error) {
      onError(error, t('Suppression impossible.'));
    }
  };

  return (
    <div className="date-share">
      <button type="button" className="link-button" aria-expanded={open} onClick={() => setOpen(!open)}>🛡️ {t('Partager mon rendez-vous')}</button>
      {open ? (
        <div className="date-share-body">
          <p className="muted">{t('Un proche reçoit un lien privé avec le lieu, l’heure et votre statut de sécurité.')}</p>
          <form onSubmit={create}>
            <input required placeholder={t('Lieu du rendez-vous')} value={form.place} maxLength={120} onChange={(event) => setForm({ ...form, place: event.target.value })} />
            <input required type="datetime-local" aria-label={t('Date du rendez-vous')} value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} />
            <button type="submit" className="secondary-button">{t('Créer le lien')}</button>
          </form>
          <ul>
            {shares.map((share) => (
              <li key={share.id}>
                <strong>{share.place}</strong> · {new Date(share.startsAt).toLocaleString()}
                <span className={`date-status ${share.status}`}> {share.status === 'safe' ? `✅ ${t('Je vais bien')}` : share.status === 'alert' ? `🚨 ${t('Alerte')}` : `⏳ ${t('Prévu')}`}</span>
                <span className="date-actions">
                  <button type="button" className="link-button" onClick={() => navigator.clipboard?.writeText(linkFor(share))}>{t('Copier le lien')}</button>
                  <button type="button" className="link-button" onClick={() => checkIn(share, 'safe')}>{t('Je vais bien')}</button>
                  <button type="button" className="link-button" onClick={() => checkIn(share, 'alert')}>{t('Besoin d’aide')}</button>
                  <button type="button" className="link-button" onClick={() => remove(share)}>{t('Supprimer')}</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
