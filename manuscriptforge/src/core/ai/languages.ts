import { languageName } from '../text/language';

/**
 * How well a model can be expected to handle a language.
 *
 * This is an estimate from the model's family and size, not a measurement:
 * model makers publish which languages a family was trained for, and small
 * models are markedly worse outside English. It exists so that the app can
 * say "this model is weak in Polish" before a whole book is edited badly.
 */
export type LanguageLevel = 'good' | 'fair' | 'weak' | 'unknown';

export interface LanguageSupport {
  level: LanguageLevel;
  /** A sentence for the publisher, or empty when there is nothing to warn about. */
  message: string;
}

/** Languages with the most written material, which every capable model handles. */
const MAJOR = new Set(['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'ru', 'zh', 'ja']);
/** Languages most multilingual models handle reasonably. */
const COMMON = new Set(['pl', 'cs', 'ro', 'hu', 'sv', 'da', 'no', 'fi', 'el', 'tr', 'ar', 'he', 'ko', 'uk', 'id', 'vi', 'hi', 'ca', 'th', 'bg', 'hr', 'sr', 'sk', 'fa']);

interface Family {
  match: RegExp;
  name: string;
  /** Languages the family is strong in, beyond English. "all" for broadly multilingual families. */
  strong: Set<string> | 'all';
  fair: Set<string> | 'common';
}

const FAMILIES: Family[] = [
  { match: /gemma/i, name: 'Gemma', strong: 'all', fair: 'common' },
  { match: /aya|command-?r/i, name: 'Aya', strong: 'all', fair: 'common' },
  { match: /qwen/i, name: 'Qwen', strong: new Set(['zh', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'ja', 'ko', 'ar', 'vi', 'th', 'id']), fair: 'common' },
  { match: /mistral|mixtral|nemo|ministral/i, name: 'Mistral', strong: new Set(['fr', 'de', 'es', 'it', 'pt', 'nl']), fair: new Set(['ru', 'pl', 'zh', 'ja', 'ko', 'ar', 'sv', 'cs', 'ro', 'ca']) },
  { match: /llama/i, name: 'Llama', strong: new Set(['de', 'fr', 'it', 'pt', 'es']), fair: new Set(['hi', 'th', 'nl', 'ru', 'zh', 'ja']) },
  { match: /phi/i, name: 'Phi', strong: new Set<string>(), fair: new Set(['es', 'fr', 'de', 'it', 'pt', 'zh', 'ja']) },
];

/** The size of a model in billions of parameters, read from its name ("Qwen2.5 3B", "gemma-3-27b-it"). */
export function parameterSize(modelName: string): number | null {
  const found = /(?:^|[^\d.])(\d+(?:\.\d+)?)\s?b(?![a-z])/i.exec(modelName);
  return found ? Number(found[1]) : null;
}

const LOWER: Record<LanguageLevel, LanguageLevel> = { good: 'fair', fair: 'weak', weak: 'weak', unknown: 'unknown' };

export function languageSupport(model: { name: string; kind: 'local' | 'cloud' | 'custom' }, language: string): LanguageSupport {
  if (!language || language === 'und' || language === 'en') return { level: 'good', message: '' };
  const name = languageName(language);
  const estimate = 'This is an estimate from the kind and size of the model.';
  if (model.kind === 'cloud') {
    if (MAJOR.has(language) || COMMON.has(language)) return { level: 'good', message: '' };
    return { level: 'fair', message: `Cloud models handle ${name} less surely than the major languages. Read the first suggestions closely before accepting many.` };
  }
  const family = FAMILIES.find((f) => f.match.test(model.name));
  if (!family) {
    return { level: 'unknown', message: `It is not known how well "${model.name}" handles ${name}. Try a chapter first and judge the suggestions before editing the whole book.` };
  }
  let level: LanguageLevel;
  if (family.strong === 'all') level = MAJOR.has(language) || COMMON.has(language) ? 'good' : 'fair';
  else if (family.strong.has(language)) level = 'good';
  else if (family.fair === 'common' ? MAJOR.has(language) || COMMON.has(language) : family.fair.has(language)) level = 'fair';
  else level = 'weak';
  // Small models lose far more outside English than large ones do.
  const size = parameterSize(model.name);
  if (size !== null && size < 8) level = LOWER[level];
  if (level === 'good') return { level, message: '' };
  const smaller = size !== null && size < 8 ? ` It is also a small model (${size}B), and small models are much weaker outside English.` : '';
  if (level === 'fair') {
    return { level, message: `${model.name} is only fair in ${name}.${smaller} Expect some unnatural phrasing: check the first suggestions closely. Gemma 3 (12B or 27B) covers more languages, and so do cloud models. ${estimate}` };
  }
  return { level, message: `${model.name} is weak in ${name}.${smaller} It is likely to make mistakes or drift into English. For this book use Gemma 3 (12B or 27B), which covers over 100 languages, or cloud mode. ${estimate}` };
}
