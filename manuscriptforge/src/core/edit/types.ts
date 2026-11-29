import type { VoiceNumbers } from '../analysis/types';

export type EditLevel = 'proofread' | 'line' | 'developmental' | 'expand';
/** The two levels that go straight to work. The other two make a plan for approval first. */
export type DirectLevel = 'proofread' | 'line';
export type EditStrength = 'light' | 'medium' | 'heavy';

export const EDIT_LEVELS: { value: EditLevel; label: string; description: string; plan?: true }[] = [
  { value: 'proofread', label: 'Proofread', description: 'Spelling, grammar and punctuation only. Wording is left alone.' },
  { value: 'line', label: 'Line and copy edit', description: 'Clarity, flow, word choice, repetition and consistency, in the author\'s voice.' },
  { value: 'developmental', label: 'Developmental edit', description: 'Structure, pacing, plot holes, continuity and character arcs. You approve a plan before anything is rewritten.', plan: true },
  { value: 'expand', label: 'Expand and lengthen', description: 'New scenes, depth, examples or chapters to reach a length you set. You approve a plan before anything is written.', plan: true },
];

export const EDIT_STRENGTHS: { value: EditStrength; label: string; description: string }[] = [
  { value: 'light', label: 'Light', description: 'Only clear problems.' },
  { value: 'medium', label: 'Medium', description: 'A normal professional edit.' },
  { value: 'heavy', label: 'Heavy', description: 'Rework any sentence that can be better.' },
];

/** Things a human should double-check about a proposed change. */
export type Flag =
  | 'names' | 'numbers' | 'length' | 'formatting' | 'dialogue' | 'beyond-proofread'
  // For text the AI wrote or rewrote freely.
  | 'voice' | 'new-names' | 'repeats' | 'verify' | 'short' | 'long' | 'narration' | 'contradiction' | 'reading-level';

export const FLAG_LABELS: Record<Flag, string> = {
  names: 'A name may have changed',
  numbers: 'A number changed',
  length: 'Much longer or shorter than the original',
  formatting: 'Italics or bold changed',
  dialogue: 'Quotation marks changed',
  'beyond-proofread': 'Rewords more than a proofread should',
  voice: "Sentence rhythm differs from the author's",
  'new-names': 'Introduces a name that is not in the book',
  repeats: 'Repeats wording that is already in the chapter',
  verify: 'Contains a claim marked [VERIFY]',
  short: 'Much shorter than planned',
  long: 'Much longer than planned',
  narration: 'Point of view or tense may differ from the book',
  contradiction: 'May contradict the Book Bible',
  'reading-level': 'Sentences are long for the age group',
};

/** What a suggestion does to the chapter: change a paragraph, add new paragraphs, or remove one. */
export type SuggestionKind = 'edit' | 'insert' | 'cut';

export interface EditOptions {
  level: EditLevel;
  strength: EditStrength;
  /** Language of the book as a short code, for example "en". */
  language: string;
  bookType: 'fiction' | 'nonfiction' | 'children';
  /** Per-book instructions from the publisher. */
  instructions?: string;
  /** The publisher's reusable style guide. */
  styleGuide?: string;
  /** A digest of the Book Bible: narration, voice, names and terms to keep consistent. */
  bible?: string;
  /** Names from the Book Bible that an edit must never alter. */
  names?: string[];
  /** For a developmental edit: the approved plan for each chapter, by chapter id. */
  directives?: Record<string, string[]>;
  /** The author's voice, for text the AI writes: numbers, a description, and the narration. */
  voice?: { numbers: VoiceNumbers | null; description: string; dialogueStyle: string; pov: string; tense: string };
  /** Facts from the Book Bible that new text is checked against. */
  facts?: string;
}

/** One paragraph handed to the model. */
export interface ChunkItem {
  /** 1-based number within the chunk, used to match the reply. */
  n: number;
  /** Position of the paragraph in the chapter when the job was created. */
  blockIndex: number;
  /** The paragraph in light Markdown. */
  markup: string;
  heading?: boolean;
}

export interface Chunk {
  items: ChunkItem[];
  /** The end of the text just before this passage, for continuity. It is not edited. */
  contextBefore: string;
  words: number;
}

export interface ParagraphEdit {
  blockIndex: number;
  original: string;
  revised: string;
  note: string;
  flags: Flag[];
}

export interface ChunkResult {
  edits: ParagraphEdit[];
  /** Paragraphs whose reply was unusable and was discarded for safety. */
  discarded: number;
  /** Paragraphs the model did not return at all. */
  missing: number;
  completionTokens: number;
  tokensPerSecond?: number;
}
