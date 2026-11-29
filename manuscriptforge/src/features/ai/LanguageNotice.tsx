import { Languages } from 'lucide-react';
import { useAi } from '../../app/ai';
import { languageSupport } from '../../core/ai/languages';

/** Warns when the model in use is not at home in the language of the book. Shows nothing when all is well. */
export function LanguageNotice({ language }: { language: string }) {
  const { model, settings, hasEngine } = useAi();
  if (model.state !== 'ready') return null;
  const support = languageSupport({ name: model.name, kind: settings.mode === 'cloud' ? 'cloud' : hasEngine ? 'local' : 'custom' }, language);
  if (!support.message) return null;
  return (
    <p className={`notice ${support.level === 'weak' ? 'notice-warning' : 'notice-info'} language-notice`} data-testid="language-notice" data-level={support.level}>
      <Languages size={16} /> <span>{support.message}</span>
    </p>
  );
}
