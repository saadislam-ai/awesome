/** A small "What is this?" link that opens the help panel at one entry. */
import { CircleHelp } from 'lucide-react';
import { helpEntry } from './content';
import { openHelp } from './open';

export function HelpLink(props: { topic: string; label?: string; className?: string }) {
  const entry = helpEntry(props.topic);
  const name = entry ? (entry.part === 'keys' ? entry.action : entry.title) : '';
  const text = props.label ?? 'What is this?';
  return (
    <button
      type="button"
      className={`help-link${props.className ? ` ${props.className}` : ''}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openHelp(props.topic);
      }}
      aria-label={!name ? text || 'Open the help' : !text ? `Help on ${name}` : text === 'What is this?' ? `What is this? Help on ${name}` : `${text}, in the help`}
      title={name ? `Help on ${name}` : 'Open the help'}
    >
      <CircleHelp size={12} aria-hidden="true" />
      {text}
    </button>
  );
}
