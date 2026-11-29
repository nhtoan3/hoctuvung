export type VocabStatus = 0 | 1 | 2;

export interface VocabItem {
  id: number;
  hanzi: string;
  pinyin: string;
  meaning: string;
  radicals: string;
  status: VocabStatus;
}

export interface Lesson {
  id: string;
  name: string;
  createdAt: number;
  items: VocabItem[];
}

export interface ParsedVocabRow {
  hanzi: string;
  pinyin: string;
  meaning: string;
  radicals: string;
}

export type AudioMode = 0 | 1 | 2; // 0: Tự động, 1: Offline, 2: Online
export type AppTab = 'table' | 'flashcard' | 'quiz';
export type QuizMode = 'hanzi-to-meaning' | 'audio-to-hanzi' | 'meaning-to-hanzi' | 'mix';
