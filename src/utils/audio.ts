import { AudioMode } from '../types';

let currentAudioObj: HTMLAudioElement | null = null;
let speakTimer: number | null = null;

export const AUDIO_MODES = ['Google (Chuẩn)', 'Youdao (Từ điển)', 'Offline (Hệ thống)'] as const;

function pickBestMandarinVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const cnVoices = voices.filter((v) => {
    const lang = v.lang.toLowerCase().replace('_', '-');
    return lang === 'zh-cn' || lang.startsWith('zh-hans');
  });

  const preferredNames = ['tingting', 'xiaoxiao', 'yunxi', 'google 普通话', 'microsoft'];
  for (const kw of preferredNames) {
    const match = cnVoices.find((v) => v.name.toLowerCase().includes(kw));
    if (match) return match;
  }

  if (cnVoices.length > 0) return cnVoices[0];

  const twVoice = voices.find((v) => v.lang.toLowerCase().replace('_', '-') === 'zh-tw');
  if (twVoice) return twVoice;

  return voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
}

export function playChineseAudio(
  text: string,
  options: {
    speechRate: number;
    audioMode: AudioMode;
    overrideRate?: number;
    onStart?: () => void;
    onEnd?: () => void;
  }
) {
  const { speechRate, audioMode, overrideRate, onStart, onEnd } = options;
  const rate = overrideRate ?? speechRate;
  const cleanText = text.trim();
  if (!cleanText) {
    onEnd?.();
    return;
  }

  if (speakTimer !== null) {
    window.clearTimeout(speakTimer);
    speakTimer = null;
  }
  if (currentAudioObj) {
    currentAudioObj.onended = null;
    currentAudioObj.onerror = null;
    currentAudioObj.pause();
    currentAudioObj.currentTime = 0;
    currentAudioObj = null;
  }

  const speakOffline = () => {
    if (!('speechSynthesis' in window)) {
      onEnd?.();
      return false;
    }

    const doSpeak = () => {
      const utter = new SpeechSynthesisUtterance(cleanText);
      utter.lang = 'zh-CN';
      utter.rate = rate;

      const voices = window.speechSynthesis.getVoices();
      const zhVoice = pickBestMandarinVoice(voices);
      if (zhVoice) utter.voice = zhVoice;

      utter.onstart = () => onStart?.();
      utter.onend = () => onEnd?.();
      utter.onerror = () => onEnd?.();

      window.speechSynthesis.speak(utter);
    };

    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      speakTimer = window.setTimeout(doSpeak, 50);
    } else {
      doSpeak();
    }
    return true;
  };

  const googleUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=zh-CN&client=tw-ob&q=${encodeURIComponent(cleanText)}`;
  const youdaoUrl = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(cleanText)}&le=zh`;

  const playUrls = (urls: string[]) => {
    if ('speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
      window.speechSynthesis.cancel();
    }

    const tryUrl = (idx: number) => {
      if (idx >= urls.length) {
        onEnd?.();
        speakOffline();
        return;
      }

      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = urls[idx];
      audio.playbackRate = rate;
      currentAudioObj = audio;

      let started = false;
      audio.onplaying = () => {
        if (!started) {
          started = true;
          onStart?.();
        }
      };
      audio.onended = () => {
        currentAudioObj = null;
        onEnd?.();
      };
      audio.onerror = () => {
        if (currentAudioObj === audio) currentAudioObj = null;
        tryUrl(idx + 1);
      };

      audio.play().catch(() => {
        if (currentAudioObj === audio) currentAudioObj = null;
        tryUrl(idx + 1);
      });
    };

    tryUrl(0);
  };

  if (audioMode === 2) {
    speakOffline();
  } else if (audioMode === 1) {
    playUrls([youdaoUrl, googleUrl]);
  } else {
    // Default (0): Google TTS first (crisp neutral tones like gē ge), Youdao fallback, Offline fallback
    playUrls([googleUrl, youdaoUrl]);
  }
}
