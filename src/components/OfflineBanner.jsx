import { useEffect, useState } from 'react';

export default function OfflineBanner({ t }) {
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine !== false);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  return online ? null : <div className="offline-banner" role="status">📡 {t('Vous êtes hors ligne : les données affichées peuvent être anciennes.')}</div>;
}
