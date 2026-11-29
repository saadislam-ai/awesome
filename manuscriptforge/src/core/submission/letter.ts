import type { AiProvider, ChatMessage, ChatOptions } from '../ai/provider';
import { AiError } from '../ai/provider';
import { languageName } from '../text/language';
import { countWords } from '../text/words';

/**
 * Editorial letters to authors. A letter can be drafted from a plain
 * template (no AI needed) or written by the model. Either way it is built
 * only from what the assessment says, it is a draft for the publisher to
 * edit, and the app never sends anything: the publisher copies or saves it.
 */

export type LetterPurpose = 'accept' | 'revise' | 'decline';
export type LetterTone = 'encouraging' | 'direct' | 'kind';

export const LETTER_PURPOSES: { value: LetterPurpose; label: string; description: string }[] = [
  { value: 'revise', label: 'Ask for a revision', description: 'Say what works, what needs work, and invite the author to send the book again.' },
  { value: 'accept', label: 'Accept', description: 'Say that you want to publish the book and what happens next.' },
  { value: 'decline', label: 'Decline', description: 'Say no, with a reason the author can use.' },
];

export const LETTER_TONES: { value: LetterTone; label: string; description: string }[] = [
  { value: 'encouraging', label: 'Encouraging', description: 'Warm. Leads with what is good, and frames problems as the next step.' },
  { value: 'direct', label: 'Direct', description: 'Plain and businesslike. Says what is needed without padding.' },
  { value: 'kind', label: 'Kind', description: 'Gentle and respectful. With "Decline", this is a kind rejection.' },
];

export interface LetterContext {
  author: string;
  title: string;
  /** Who signs the letter, and for which publishing house. */
  publisherName: string;
  publisherHouse: string;
  purpose: LetterPurpose;
  tone: LetterTone;
  /** From the assessment. Nothing else about the book may appear in the letter. */
  verdict: string;
  strengths: string[];
  weaknesses: string[];
  /** Anything the publisher wants said, in their own words. */
  note?: string;
  /** Language to write in, as a short code. English when not given. */
  language?: string;
}

const firstName = (author: string) => author.trim().split(/\s+/)[0] ?? '';
const lower = (sentence: string) => (/^[A-Z][a-z]/.test(sentence) && !/^I\b/.test(sentence) ? sentence.charAt(0).toLowerCase() + sentence.slice(1) : sentence);
const stop = (sentence: string) => sentence.trim().replace(/[.!?]*$/, '.');

function signOff(context: LetterContext): string {
  const closing = context.tone === 'direct' ? 'Yours sincerely,' : context.purpose === 'decline' ? 'With best wishes,' : 'With warm regards,';
  return [closing, context.publisherName.trim() || '[Your name]', context.publisherHouse.trim()].filter(Boolean).join('\n');
}

/**
 * A letter assembled from the assessment without any AI. It is plain on
 * purpose: a correct starting point that the publisher makes their own.
 */
export function templateLetter(context: LetterContext): string {
  const name = firstName(context.author) || 'author';
  const strengths = context.strengths.slice(0, 2);
  const weaknesses = context.weaknesses.slice(0, context.purpose === 'decline' ? 1 : 3);
  const warm = context.tone !== 'direct';
  const paragraphs: string[] = [`Dear ${context.author.trim() ? name : 'Author'},`];

  paragraphs.push(warm ? `Thank you for sending me "${context.title}". I have read it with care, and I am grateful that you thought of us for it.` : `Thank you for submitting "${context.title}". I have now read it in full.`);

  if (context.purpose === 'accept') {
    paragraphs.push(`I am glad to say that I would like to publish it.${strengths.length ? ` What convinced me: ${strengths.map((s) => lower(stop(s))).join(' ')}` : ''}`);
    if (weaknesses.length) paragraphs.push(`There is editing ahead of us, as with every book. The main things I would want us to work on together: ${weaknesses.map((w) => lower(stop(w))).join(' ')}`);
    paragraphs.push('I will write again shortly about the next steps. In the meantime, please let me know if the manuscript is still available.');
  } else if (context.purpose === 'revise') {
    if (strengths.length) paragraphs.push(`There is a good deal here that works. ${strengths.map(stop).join(' ')}`);
    if (weaknesses.length) {
      paragraphs.push(warm ? 'It is not yet ready for publication, and I want to be specific about why, because I think the problems can be solved:' : 'It is not ready for publication as it stands. The main problems are these:');
      paragraphs.push(weaknesses.map((w) => `- ${stop(w)}`).join('\n'));
    }
    paragraphs.push(warm ? 'If you decide to revise the manuscript along these lines, I would be glad to read it again. There is no deadline: take the time the book needs.' : 'If you revise the manuscript to address these points, I will read it again.');
  } else {
    paragraphs.push(warm ? 'I am sorry to say that I will not be able to offer to publish it. This is never an easy letter to write, and I do not want to leave you without a reason.' : 'I am sorry to say that I will not be making an offer for it.');
    if (strengths.length && warm) paragraphs.push(`There are real qualities in your writing. ${stop(strengths[0])}`);
    if (weaknesses.length) paragraphs.push(`${warm ? 'What held me back in the end' : 'The main reason'}: ${lower(stop(weaknesses[0]))}`);
    paragraphs.push(warm ? 'Another publisher may well see it differently, and I hope you will keep sending it out. I wish you every success with it.' : 'I wish you success in placing it elsewhere.');
  }
  if (context.note?.trim()) paragraphs.push(context.note.trim());
  paragraphs.push(signOff(context));
  return paragraphs.join('\n\n');
}

const TONE_RULES: Record<LetterTone, string> = {
  encouraging: 'Tone: warm and encouraging. Lead with what is good. Present each problem as something that can be solved, and say that you believe the author can do it. Never gush.',
  direct: 'Tone: direct and professional. Short sentences. No small talk and no softening phrases, but always courteous.',
  kind: 'Tone: kind and respectful. Acknowledge the work that went into the manuscript. Be gentle, but do not blur the message.',
};

const PURPOSE_RULES: Record<LetterPurpose, string[]> = {
  accept: [
    'The message: the publisher wants to publish this book.',
    'Say what convinced the publisher, mention briefly that editing lies ahead and on what, and say that a second letter about next steps will follow.',
    'Do not mention money, an advance, royalties, a contract, a print run or any date. Those are for the publisher to state.',
  ],
  revise: [
    'The message: the manuscript is not ready, and the publisher invites the author to revise it and send it again.',
    'Say what works, then set out the problems clearly enough that the author knows what to do, most important first.',
    'Make no promise to publish the revised version. Say only that the publisher will gladly read it again.',
  ],
  decline: [
    'The message: the publisher will not publish this book. Say so clearly in the first half of the letter. The author must not be left wondering.',
    'Give one honest reason the author can use, briefly. Do not list every fault.',
    'Do not invite a resubmission of this book, and do not suggest the decision might change.',
  ],
};

export function buildLetterMessages(context: LetterContext, previous?: string): ChatMessage[] {
  const language = context.language && context.language !== 'en' && context.language !== 'und' ? languageName(context.language) : 'English';
  const system = [
    `You write letters to authors on behalf of a book publisher. The letter is signed by ${context.publisherName.trim() || 'the publisher'}${context.publisherHouse.trim() ? ` of ${context.publisherHouse.trim()}` : ''} and written in the first person singular.`,
    '',
    ...PURPOSE_RULES[context.purpose].map((rule) => `- ${rule}`),
    `- ${TONE_RULES[context.tone]}`,
    '- Use only the points you are given about the manuscript. Do not invent scenes, characters, quotations, comparisons with other books, or praise that the notes do not support.',
    '- Write to the author as a person. No headings, no bullet points, no subject line. Between 180 and 320 words.',
    `- Write in ${language}.`,
    '- Begin with the greeting and end with the sign-off and the name given. Output only the letter.',
  ].join('\n');
  const user = [
    `Author: ${context.author.trim() || '(name not known: use "Dear Author")'}`,
    `Manuscript: "${context.title}"`,
    `Signed by: ${[context.publisherName.trim(), context.publisherHouse.trim()].filter(Boolean).join(', ') || '(leave "[Your name]" for the publisher to fill in)'}`,
    ...(context.verdict ? ['', `The publisher's assessment: ${context.verdict}`] : []),
    // A rejection gets one strength and one reason. Given the whole list, a model writes a revision letter instead.
    ...(context.purpose === 'decline'
      ? [
          '',
          'The decision: DECLINE. The publisher will not publish this manuscript, and the letter must say so plainly in its first or second paragraph.',
          ...(context.strengths.length ? [`One thing that is good, which may be mentioned in a sentence: ${context.strengths[0]}`] : []),
          ...(context.weaknesses.length ? [`The reason for declining: ${context.weaknesses[0]}`] : []),
        ]
      : [
          ...(context.purpose === 'accept' ? ['', 'The decision: ACCEPT. The publisher wants to publish this manuscript.'] : ['', 'The decision: ASK FOR A REVISION. Not an acceptance and not a rejection.']),
          ...(context.strengths.length ? ['', 'What works:', ...context.strengths.map((s) => `- ${s}`)] : []),
          ...(context.weaknesses.length ? ['', 'What does not yet work:', ...context.weaknesses.map((w) => `- ${w}`)] : []),
        ]),
    ...(context.note?.trim() && !previous ? ['', `The publisher also wants this said: ${context.note.trim()}`] : []),
    '',
    'Write the letter.',
  ].join('\n');
  const messages: ChatMessage[] = [{ role: 'system', content: system }, { role: 'user', content: user }];
  if (previous) {
    messages.push({ role: 'assistant', content: previous });
    messages.push({ role: 'user', content: `The publisher wants it changed: "${(context.note ?? '').trim()}"\nWrite the letter again with that change, following the same rules.` });
  }
  return messages;
}

/** Takes the letter out of a model's reply: no preamble, no code fences, no markdown. */
export function parseLetter(reply: string): string {
  let text = reply.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '').replace(/```[a-z]*\n?/gi, '').replace(/\r/g, '');
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/^#{1,6}\s+.*$/gm, '').replace(/^\s*subject\s*:.*$/gim, '');
  const lines = text.split('\n');
  // Drop anything before the greeting ("Here is the letter:") and after the signature ("Let me know if...").
  const start = lines.findIndex((line) => /^\s*(?:dear|hello|hi|estimad[oa]|querid[oa]|cher|chère|liebe[r]?|gentile|caro|cara)\b/i.test(line));
  if (start > 0 && lines.slice(0, start).join(' ').split(/\s+/).filter(Boolean).length < 30) lines.splice(0, start);
  while (lines.length && /^\s*(?:\(?note:|let me know|i hope this (?:letter )?(?:helps|works)|feel free|word count)/i.test(lines[lines.length - 1])) lines.pop();
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const REFUSAL =
  /\b(?:not (?:be )?(?:able|in a position) to (?:offer|publish|take|accept)|(?:will|shall|would|can|do) not (?:be )?(?:making an offer|publish(?:ing)?|offer(?:ing)?|take|taking|accept(?:ing)?|proceed(?:ing)?|move forward|moving forward)|won't be (?:publishing|offering|taking)|cannot (?:offer|publish|take|accept)|(?:have )?decided not to|must (?:decline|pass)|unable to (?:offer|publish|take|accept)|(?:is|was) not (?:right|a fit|the right fit|suitable) for (?:us|our list|me)|pass on (?:this|it|the)|decline(?:d)? to (?:offer|publish|take))/i;

/** True when a letter says no in so many words. */
export function refusesClearly(letter: string): boolean {
  return REFUSAL.test(letter);
}

/** Things in a letter that the publisher should look at before sending it. */
export function checkLetter(letter: string, context: Pick<LetterContext, 'purpose' | 'title' | 'author'> & { /** What the letter was written from. Figures found nowhere in it are flagged. */ facts?: string }): string[] {
  const warnings: string[] = [];
  if (context.facts !== undefined) {
    // A model asked to pass on "567 words" has been seen to write "567,000 words". Any figure the assessment does not contain is suspect.
    const figures = (value: string) => (value.match(/\d[\d,.\s]*\d|\d/g) ?? []).map((f) => f.replace(/[^\d]/g, '')).filter((f) => f.length >= 2);
    const known = new Set(figures(`${context.facts} ${context.title}`));
    const strange = [...new Set((letter.match(/\d[\d,.]*\d|\d{2,}/g) ?? []).filter((f) => !known.has(f.replace(/[^\d]/g, ''))))];
    if (strange.length) warnings.push(`The letter gives a figure that is not in the assessment: ${strange.slice(0, 3).join(', ')}. Check it.`);
  }
  const text = letter.toLowerCase();
  const placeholders = letter.match(/\[[^\]\n]{2,40}\]/g) ?? [];
  if (placeholders.length) warnings.push(`A blank is still to be filled in: ${[...new Set(placeholders)].slice(0, 3).join(', ')}`);
  if (context.title.trim() && !text.includes(context.title.trim().toLowerCase())) warnings.push('The letter does not mention the title of the manuscript.');
  // "Advance the plot" is not an advance.
  if (/\b(?:an advance\b|advance (?:of|against|payment)|royalt(?:y|ies)\b|contract\b|print run\b|per cent of\b|percent of\b)|[$£€]\s?\d/i.test(letter)) warnings.push('The letter mentions money or contract terms. Make sure it says exactly what you mean to offer.');
  const offers = /\b(?:pleased|delighted|happy|glad|thrilled) to (?:offer|publish|accept)|would (?:like|love) to publish|we (?:will|are going to) publish|offer of publication/i.test(letter);
  const refuses = REFUSAL.test(letter);
  if (context.purpose === 'decline' && offers) warnings.push('This is meant to decline, but a sentence reads like an offer to publish.');
  if (context.purpose === 'decline' && !refuses) warnings.push('This is meant to decline, but it does not clearly say no. An author should not be left wondering.');
  if (context.purpose === 'accept' && refuses) warnings.push('This is meant to accept, but a sentence reads like a refusal.');
  if (context.purpose === 'revise' && offers) warnings.push('This asks for a revision, but a sentence reads like a promise to publish.');
  if (context.purpose === 'decline' && /\b(?:resubmit|send (?:it|the manuscript) (?:to us |to me )?again|look forward to (?:reading|seeing) (?:a|the|your) (?:revis|new version))/i.test(letter)) {
    warnings.push('This is meant to decline, but it invites the author to send the book again.');
  }
  const words = countWords(letter);
  // A rejection may be brief. Other letters owe the author more.
  if (words < (context.purpose === 'decline' ? 35 : 60)) warnings.push('The letter is very short.');
  if (words > 520) warnings.push(`The letter is long (${words} words). Authors read the first page.`);
  return warnings;
}

/** Has the model write the letter, or write it again with a change. */
export async function writeLetter(provider: AiProvider, context: LetterContext, chat: ChatOptions = {}, previous?: string): Promise<{ letter: string; tokens: number }> {
  const reply = await provider.chat({ messages: buildLetterMessages(context, previous), temperature: 0.6, maxTokens: 900 }, chat);
  let letter = parseLetter(reply.text);
  let tokens = reply.completionTokens ?? 0;
  if (countWords(letter) < 40) throw new AiError('The model did not write a usable letter.', true);
  // A rejection that does not reject is worse than no letter. The model gets one more chance, told what was wrong.
  const fails = () => context.purpose === 'decline' && (!refusesClearly(letter) || /\b(?:look forward to (?:working|reading|seeing)|resubmit|revis(?:ed|ion) (?:manuscript|version))\b/i.test(letter));
  if (fails()) {
    const again = await provider.chat(
      {
        messages: [
          ...buildLetterMessages(context, previous),
          { role: 'assistant', content: letter },
          { role: 'user', content: 'That letter does not decline. The publisher is NOT going to publish this manuscript and is NOT asking for a revision. Write it again. It must say plainly that the publisher will not be publishing the manuscript, give the one reason briefly, wish the author well, and stop. Do not ask for changes and do not mention working together.' },
        ],
        temperature: 0.4, maxTokens: 900,
      },
      chat,
    );
    tokens += again.completionTokens ?? 0;
    letter = parseLetter(again.text);
    if (countWords(letter) < 40 || fails()) {
      throw new AiError('The model did not write a clear rejection: its letter read like a request for a revision. Use "Start from the template" for this letter, which says no plainly, and edit that.');
    }
  }
  return { letter, tokens };
}
