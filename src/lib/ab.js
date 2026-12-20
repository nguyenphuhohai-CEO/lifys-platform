import { getConsent } from './consent';
import { api } from './api';

const KEY = 'lifys-ab';
const EXPERIMENTS = { pricing_cta: ['a', 'b'] };

// Variante stable par navigateur ; l'envoi de mesures n'a lieu qu'avec le consentement.
export function getVariant(experiment) {
  const options = EXPERIMENTS[experiment];
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (options.includes(stored[experiment])) return stored[experiment];
    const variant = options[Math.floor(Math.random() * options.length)];
    localStorage.setItem(KEY, JSON.stringify({ ...stored, [experiment]: variant }));
    return variant;
  } catch {
    return options[0];
  }
}

export function track(name, variant) {
  if (getConsent() !== 'granted') return;
  api.sendAnalytics({ name, variant }).catch(() => {});
}
