import { useState } from 'react';

const EMOJIS = ['❤️', '😂', '👍', '😮', '😢', '🔥'];

// Réactions emoji sur un message : affichage des réactions et sélecteur discret.
export default function ReactionBar({ message, onReact, t }) {
  const [open, setOpen] = useState(false);
  const shown = [message.reaction, message.theirReaction].filter(Boolean);

  return (
    <span className="reaction-bar">
      {shown.length ? <span className="reaction-shown" aria-label={t('Réactions')}>{shown.join(' ')}</span> : null}
      <button type="button" className="reaction-toggle" aria-label={t('Réagir')} aria-expanded={open} onClick={() => setOpen(!open)}>☺</button>
      {open ? (
        <span className="reaction-picker" role="menu">
          {EMOJIS.map((emoji) => (
            <button key={emoji} type="button" role="menuitem" className={message.reaction === emoji ? 'active' : ''} onClick={() => { onReact(message.id, message.reaction === emoji ? '' : emoji); setOpen(false); }}>{emoji}</button>
          ))}
        </span>
      ) : null}
    </span>
  );
}
