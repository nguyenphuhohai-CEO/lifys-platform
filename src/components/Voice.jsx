import { useEffect, useRef, useState } from 'react';

import { api } from '../lib/api';

const MAX_SECONDS = 60;

export function VoiceRecorder({ token, conversationId, t, disabled, onSent, onError }) {
  const [recording, setRecording] = useState(false);
  const recorder = useRef(null);
  const timer = useRef(null);

  const supported = typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => () => {
    clearTimeout(timer.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  if (!supported) return null;

  const stop = () => {
    clearTimeout(timer.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
  };

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const media = new MediaRecorder(stream);
      recorder.current = media;
      media.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      media.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const blob = new Blob(chunks, { type: media.mimeType || 'audio/webm' });
        if (!blob.size) return;
        try {
          const response = await api.sendVoice(token, conversationId, blob);
          onSent(response.conversation);
        } catch (error) {
          onError(error, t('Impossible d’envoyer le message vocal.'));
        }
      };
      media.start();
      setRecording(true);
      timer.current = setTimeout(stop, MAX_SECONDS * 1000);
    } catch (error) {
      onError(error, t('Micro indisponible. Autorisez l’accès au micro.'));
    }
  };

  return (
    <button
      type="button"
      className={recording ? 'secondary-button voice-rec recording' : 'secondary-button voice-rec'}
      disabled={disabled}
      title={recording ? t('Arrêter et envoyer') : t('Message vocal')}
      aria-label={recording ? t('Arrêter et envoyer') : t('Message vocal')}
      onClick={recording ? stop : start}
    >
      {recording ? '⏹' : '🎙️'}
    </button>
  );
}

export function VoiceBubble({ token, messageId, t }) {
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

  if (failed) return <span>🎤 {t('Message vocal indisponible')}</span>;
  return url ? <audio controls preload="none" src={url} aria-label={t('Message vocal')} /> : <span>🎤 …</span>;
}
