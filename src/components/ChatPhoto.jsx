import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

function shrink(file, maxSide = 1280) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const source = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(source);
      const ratio = Math.min(1, maxSide / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * ratio);
      canvas.height = Math.round(image.height * ratio);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('image'))), 'image/jpeg', 0.85);
    };
    image.onerror = () => reject(new Error('image'));
    image.src = source;
  });
}

export function PhotoButton({ token, conversationId, t, disabled, onError, onSent }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const blob = await shrink(file);
      const { conversation } = await api.sendPhoto(token, conversationId, blob);
      onSent(conversation);
    } catch (error) {
      onError(error, t('Envoi de la photo impossible.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pick} />
      <button type="button" className="secondary-button" disabled={disabled || busy} aria-label={t('Envoyer une photo')} onClick={() => input.current?.click()}>📷</button>
    </>
  );
}

export function PhotoBubble({ token, messageId, t }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let objectUrl = '';
    api.fetchVoice(token, messageId).then((value) => {
      objectUrl = value;
      if (alive) setUrl(value);
    }).catch(() => { if (alive) setFailed(true); });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [token, messageId]);

  if (failed) return <span>📷 {t('Photo indisponible')}</span>;
  return url ? <img className="chat-photo" src={url} alt={t('Photo envoyée')} /> : <span>📷 …</span>;
}
