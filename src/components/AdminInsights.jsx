import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useI18n } from '../i18n';

const EXPERIMENT_LABELS = { pricing_view: 'Page Offres vue', checkout_click: 'Clic sur Premium', signup_view: 'Inscription vue' };

// Profils à risque (heuristiques) et résultats des tests A/B, réservés aux administrateurs.
export default function AdminInsights({ token, onError }) {
  const { t } = useI18n();
  const [risky, setRisky] = useState(null);
  const [metrics, setMetrics] = useState(null);

  useEffect(() => {
    api.getAdminRisk(token).then((response) => setRisky(response.profiles ?? response.risky ?? [])).catch((error) => onError(error, t('Action impossible.')));
    api.getAdminAnalytics(token).then((response) => setMetrics(response.events ?? response.summary ?? [])).catch((error) => onError(error, t('Action impossible.')));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="content-panel admin-stats">
      <p className="eyebrow">{t('Administration')}</p>
      <h2>{t('Profils à risque')}</h2>
      {risky === null ? <p>{t('Chargement…')}</p> : risky.length === 0 ? <p>{t('Aucun profil à risque détecté.')}</p> : (
        <table>
          <thead><tr><th>{t('Profil')}</th><th>{t('Score')}</th><th>{t('Raisons')}</th></tr></thead>
          <tbody>
            {risky.map((item) => (
              <tr key={item.id}><td>{item.name} · {item.city}</td><td>{item.score}</td><td>{item.reasons.map((reason) => t(reason)).join(', ')}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <h2>{t('Mesures et tests A/B (30 jours)')}</h2>
      {metrics === null ? <p>{t('Chargement…')}</p> : metrics.length === 0 ? <p>{t('Aucune mesure pour le moment.')}</p> : (
        <table>
          <thead><tr><th>{t('Événement')}</th><th>{t('Variante')}</th><th>{t('Nombre')}</th></tr></thead>
          <tbody>
            {metrics.map((row) => (
              <tr key={`${row.name}-${row.variant}`}><td>{t(EXPERIMENT_LABELS[row.name] ?? row.name)}</td><td>{row.variant || '–'}</td><td>{row.count}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
