import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import HubPage from './pages/HubPage';
import LegalPage from './pages/LegalPage';
import VerifyEmailPage from './pages/VerifyEmailPage';
import InfoPage from './pages/InfoPage';
import { getInfoPage, getLegalPage, getModeFromPathname } from './utils/routing';
import { fetchSiteOnly, getSiteFromHostname } from './utils/siteLock';
import { I18nProvider } from './i18n';
import { applyStoredTheme } from './components/Preferences';
import './styles.css';

applyStoredTheme();

const DEDICATED_TITLES = {
  amical: 'Lifys Amis · Rencontres amicales',
  amoureux: 'Lifys Love · Rencontres amoureuses',
  'sans-lendemain': 'Lifys Éphémère · Rencontres sans lendemain',
  mariage: 'Lifys Mariage · Rencontres pour se marier',
  professionnel: 'Lifys Pro · Réseau professionnel',
};

function Root() {
  const [pathname, setPathname] = useState(window.location.pathname);
  const [lockedSite, setLockedSite] = useState(() => getSiteFromHostname() ?? undefined);

  useEffect(() => {
    if (lockedSite === undefined) fetchSiteOnly().then((site) => setLockedSite(site));
  }, [lockedSite]);

  useEffect(() => {
    const sync = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const legalPage = getLegalPage(pathname);
  if (legalPage) {
    return <LegalPage page={legalPage} />;
  }

  const infoPage = getInfoPage(pathname);
  if (infoPage) {
    return <InfoPage page={infoPage} />;
  }

  if (pathname.replace(/\/+$/, '').toLowerCase() === '/verify-email') {
    return <VerifyEmailPage />;
  }

  if (lockedSite === undefined) {
    return null;
  }
  if (lockedSite) {
    const brand = DEDICATED_TITLES[lockedSite];
    if (brand) document.title = brand;
    return <App key={lockedSite} site={lockedSite} dedicated />;
  }

  const mode = getModeFromPathname(pathname);
  return mode ? <App key={mode.id} site={mode.id} /> : <HubPage />;
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <I18nProvider>
      <Root />
    </I18nProvider>
  </React.StrictMode>
);

