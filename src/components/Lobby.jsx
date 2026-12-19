import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '../lib/api';
import { ReportInline } from './Community';

const SITE_LABELS = { amical: 'Amis', amoureux: 'Love', 'sans-lendemain': 'Éphémère', mariage: 'Mariage', professionnel: 'Pro' };
const EMOTICONS = [[':)', '😊'], [':-)', '😊'], [':D', '😄'], [';)', '😉'], [':p', '😛'], [':P', '😛'], [':(', '😞'], [':o', '😮'], ['(L)', '❤️'], ['(y)', '👍'], ['(n)', '👎'], ['(h)', '😎'], ['(k)', '😘'], ['(*)', '⭐']];
const PICKER = ['😊', '😄', '😉', '😛', '😞', '😮', '❤️', '👍', '😎', '😘'];

function withEmoticons(text) {
  return EMOTICONS.reduce((out, [code, emoji]) => out.split(code).join(emoji), text);
}

const SPEECH_LOCALES = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', vi: 'vi-VN' };
const getRecognition = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);

export default function Lobby({ token, t, lang = 'fr', onError, showToast }) {
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const speechSupported = Boolean(getRecognition());

  useEffect(() => () => recognitionRef.current?.abort(), []);

  const toggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const Recognition = getRecognition();
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = SPEECH_LOCALES[lang] ?? 'fr-FR';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const spoken = Array.from(event.results).map((result) => result[0].transcript).join(' ').trim();
      if (spoken) setText((current) => `${current}${current && !current.endsWith(' ') ? ' ' : ''}${spoken}`.slice(0, 300));
    };
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        showToast?.({ type: 'error', title: t('Micro refusé'), message: t('Autorisez le micro dans votre navigateur pour dicter un message.') });
      }
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
    }
  };

  const [messages, setMessages] = useState([]);
  const [online, setOnline] = useState([]);
  const [text, setText] = useState('');
  const [shake, setShake] = useState(false);
  const lastId = useRef(0);
  const logRef = useRef(null);

  const poll = useCallback(async () => {
    try {
      const data = await api.getLobby(token, lastId.current);
      setOnline(data.online);
      if (data.messages.length) {
        lastId.current = data.messages[data.messages.length - 1].id;
        setMessages((current) => [...current, ...data.messages].slice(-200));
        if (data.messages.some((message) => message.kind === 'nudge' && !message.mine)) {
          setShake(true);
          setTimeout(() => setShake(false), 800);
        }
      }
    } catch (error) {
      if (error?.status !== 429) onError(error, t('Impossible de charger le salon.'));
    }
  }, [token, onError, t]);

  useEffect(() => {
    poll();
    const timer = setInterval(poll, 3000);
    return () => clearInterval(timer);
  }, [poll]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages]);

  const send = async (payload) => {
    try {
      await api.postLobby(token, payload);
      setText('');
      poll();
    } catch (error) {
      onError(error, t('Message non envoyé.'));
    }
  };

  const block = async (message) => {
    try {
      await api.blockLobbyAuthor(token, message.id);
      setMessages((current) => current.filter((item) => item.name !== message.name || item.mine));
      showToast?.({ type: 'success', title: t('Personne bloquée'), message: message.name });
    } catch (error) {
      onError(error, t('Action impossible.'));
    }
  };

  const submit = (event) => {
    event.preventDefault();
    if (text.trim()) send({ body: text });
  };

  return (
    <section className={`content-panel msn${shake ? ' msn-shake' : ''}`}>
      <header className="panel-header">
        <p className="eyebrow">{t('Salon')}</p>
        <h2>{t('Salon Lifys')}</h2>
        <p className="muted">{t('Restez courtois : soyez respectueux, 18 ans minimum.')}</p>
      </header>
      <div className="msn-window">
        <aside className="msn-contacts">
          <h3>{t('En ligne')} ({online.length})</h3>
          <ul>
            {online.map((person, index) => (
              <li key={index}><span className="msn-dot" />{person.me ? t('Vous') : person.name}<small> {t(SITE_LABELS[person.site] ?? person.site)}</small></li>
            ))}
          </ul>
        </aside>
        <div className="msn-chat">
          <div className="msn-log" ref={logRef} aria-live="polite">
            {messages.length === 0 ? <p className="muted">{t('Personne n’a encore écrit. Lancez la conversation !')}</p> : null}
            {messages.map((message) => (
              message.kind === 'nudge'
                ? <p key={message.id} className="msn-system">{message.mine ? t('Vous avez envoyé un wizz !') : t('{name} a envoyé un wizz !', { name: message.name })}</p>
                : <p key={message.id} className={message.mine ? 'msn-line msn-mine' : 'msn-line'}><strong>{message.name}</strong> <small>({t(SITE_LABELS[message.site] ?? message.site)})</small> : {withEmoticons(message.body)}{message.mine ? null : (
                  <span className="msn-actions">
                    <ReportInline token={token} target={{ lobbyId: message.id }} t={t} onError={onError} showToast={showToast ?? (() => {})} />
                    <button type="button" className="link-button" onClick={() => block(message)}>{t('Bloquer')}</button>
                  </span>
                )}</p>
            ))}
          </div>
          <div className="msn-emojis">
            {PICKER.map((emoji) => <button key={emoji} type="button" aria-label={emoji} onClick={() => setText((current) => current + emoji)}>{emoji}</button>)}
            <button type="button" className="msn-wizz" onClick={() => send({ kind: 'nudge' })}>📳 {t('Wizz')}</button>
          </div>
          <form className="msn-form" onSubmit={submit}>
            <input value={text} maxLength={300} onChange={(event) => setText(event.target.value)} placeholder={t('Écrire un message…')} aria-label={t('Message')} />
            {speechSupported ? (
              <button type="button" className={`msn-mic${listening ? ' msn-mic-on' : ''}`} onClick={toggleVoice} aria-pressed={listening} aria-label={listening ? t('Arrêter la dictée') : t('Dicter un message')} title={listening ? t('Arrêter la dictée') : t('Dicter un message')}>{listening ? '⏹️' : '🎤'}</button>
            ) : null}
            <button type="submit" className="primary-button">{t('Envoyer')}</button>
          </form>
        </div>
      </div>
    </section>
  );
}
