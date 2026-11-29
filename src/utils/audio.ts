import { AudioMode } from '../types';

let currentAudioObj: HTMLAudioElement | null = null;

export const AUDIO_MODES = ['Tự động', 'Offline (Hệ thống)', 'Online (Từ điển)'] as const;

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

  const speakOffline = () => {
    if (!('speechSynthesis' in window)) {
      onEnd?.();
      return false;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = rate;

    const voices = window.speechSynthesis.getVoices();
    const zhVoice =
      voices.find((v) => v.lang.includes('zh-CN') || v.lang.includes('zh_CN')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
    if (zhVoice) utter.voice = zhVoice;

    utter.onstart = () => onStart?.();
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();

    window.speechSynthesis.speak(utter);
    return true;
  };

  const speakOnline = (fallbackToOffline = true) => {
    if (currentAudioObj) {
      currentAudioObj.pause();
      currentAudioObj = null;
    }
    onStart?.();

    const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&le=zh`;
    const audio = new Audio(url);
    audio.playbackRate = rate;
    currentAudioObj = audio;

    audio.onended = () => onEnd?.();
    audio.onerror = () => {
      onEnd?.();
      if (fallbackToOffline) speakOffline();
    };

    audio.play().catch(() => {
      onEnd?.();
      if (fallbackToOffline) speakOffline();
    });
  };

  if (audioMode === 2) {
    speakOnline(true);
  } else if (audioMode === 1) {
    speakOffline();
  } else {
    const voices = 'speechSynthesis' in window ? window.speechSynthesis.getVoices() : [];
    const hasZhVoice = voices.some((v) => v.lang.toLowerCase().startsWith('zh'));
    if (hasZhVoice) {
      speakOffline();
    } else {
      speakOnline(true);
    }
  }
}
