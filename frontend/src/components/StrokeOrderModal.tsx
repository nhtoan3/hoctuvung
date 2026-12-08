import React, { useEffect, useRef, useState, useCallback } from 'react';
import HanziWriter from 'hanzi-writer';
import { VocabItem } from '../types';
import { RadicalsDisplay } from './RadicalsDisplay';
import { AppButton } from '../ui/AppButton';

interface StrokeOrderModalProps {
  item: VocabItem | null;
  onClose: () => void;
  onPlayAudio: (text: string) => void;
}

interface CharStrokeData {
  strokes: string[];
  medians: number[][][];
  radStrokes?: number[];
}

type CardMode = 'animate' | 'manual' | 'quiz';

const CHAR_SIZE = 200;
/** Các mức tốc độ mô phỏng, mặc định 0.75. */
const SPEED_STEPS = [0.75, 1, 0.5];

function nextSpeed(current: number): number {
  const index = SPEED_STEPS.indexOf(current);
  return SPEED_STEPS[(index + 1) % SPEED_STEPS.length];
}

function formatSpeed(value: number): string {
  return value === 1 ? '1.0x' : `${value}x`;
}

const STROKE_COLORS = {
  done: '#1C2833',
  current: '#C0392B',
  radical: '#316A70',
  outline: '#E5EBEB',
};

const charDataCache: Record<string, CharStrokeData> = {};

function customCharDataLoader(
  char: string,
  onComplete: (data: CharStrokeData) => void,
  onError: (err: Error) => void
) {
  if (charDataCache[char]) {
    onComplete(charDataCache[char]);
    return;
  }
  const urls = [
    `https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0/${encodeURIComponent(char)}.json`,
    `https://unpkg.com/hanzi-writer-data@2.0/${encodeURIComponent(char)}.json`,
  ];

  const tryFetch = (idx: number) => {
    if (idx >= urls.length) {
      onError(new Error('Offline or char data unavailable'));
      return;
    }
    fetch(urls[idx])
      .then((res) => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then((data: CharStrokeData) => {
        charDataCache[char] = data;
        onComplete(data);
      })
      .catch(() => tryFetch(idx + 1));
  };
  tryFetch(0);
}

function getSvgTransformForSize(size: number, pad: number): string {
  if (typeof HanziWriter.getScalingTransform === 'function') {
    return HanziWriter.getScalingTransform(size, size, pad).transform;
  }
  const scale = (size - 2 * pad) / 1024;
  const yOffset = size - pad - 124 * scale;
  return `translate(${pad}, ${yOffset}) scale(${scale}, -${scale})`;
}

interface StrokeCharCardProps {
  char: string;
  index: number;
  speed: number;
  highlightRadical: boolean;
  replayToken: number;
  loop: boolean;
}

/** Một ô chữ Điền cho một chữ Hán, tự tải dữ liệu nét và mô phỏng riêng. */
const StrokeCharCard: React.FC<StrokeCharCardProps> = ({
  char,
  index,
  speed,
  highlightRadical,
  replayToken,
  loop,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const writerRef = useRef<HanziWriter | null>(null);

  const [data, setData] = useState<CharStrokeData | null>(null);
  const [mode, setMode] = useState<CardMode>('animate');
  const [manualStep, setManualStep] = useState(0);
  const [offline, setOffline] = useState(false);
  const [status, setStatus] = useState('Đang tải dữ liệu nét viết...');
  const [playNonce, setPlayNonce] = useState(0);

  // Tải dữ liệu nét của chữ này (có cache dùng chung).
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setOffline(false);
    setMode('animate');
    setManualStep(0);
    setStatus(`Đang tải nét viết chữ "${char}"...`);

    customCharDataLoader(
      char,
      (loaded) => {
        if (cancelled) return;
        setData(loaded);
        setManualStep(loaded.strokes.length);
      },
      () => {
        if (cancelled) return;
        setOffline(true);
        setStatus('Offline: kết nối Internet để xem mô phỏng nét động');
      }
    );

    return () => {
      cancelled = true;
    };
  }, [char]);

  // Mô phỏng toàn bộ nét khi có dữ liệu, hoặc khi đổi tốc độ / phát lại.
  useEffect(() => {
    if (mode !== 'animate' || !data || !boxRef.current) return;
    const box = boxRef.current;
    box.innerHTML = '';

    const writerOpts: Parameters<typeof HanziWriter.create>[2] = {
      width: CHAR_SIZE,
      height: CHAR_SIZE,
      padding: 12,
      showOutline: true,
      showCharacter: false,
      strokeAnimationSpeed: speed,
      delayBetweenStrokes: 300,
      delayBetweenLoops: 700,
      strokeColor: STROKE_COLORS.done,
      outlineColor: '#DCE3E6',
      drawingColor: '#316A70',
      drawingWidth: 6,
      charDataLoader: (_c, onLoad) => onLoad(data),
    };
    if (highlightRadical) writerOpts.radicalColor = STROKE_COLORS.radical;

    const writer = HanziWriter.create(box, char, writerOpts);
    writerRef.current = writer;
    setManualStep(data.strokes.length);

    if (loop) {
      setStatus(`Đang mô phỏng chữ "${char}" (${data.strokes.length} nét) — lặp lại...`);
      writer.loopCharacterAnimation();
    } else {
      setStatus(`Đang mô phỏng chữ "${char}" (${data.strokes.length} nét)...`);
      writer.animateCharacter({
        onComplete: () => setStatus(`Hoàn thành (${data.strokes.length} nét)`),
      });
    }

    return () => {
      // Dừng vòng lặp của writer cũ trước khi tạo writer mới / đổi chế độ.
      writer.pauseAnimation();
    };
  }, [data, char, speed, highlightRadical, replayToken, playNonce, mode, loop]);

  const renderManualStep = useCallback(
    (targetStep: number) => {
      if (!data || !boxRef.current) return;
      writerRef.current?.cancelQuiz();
      setMode('manual');

      const total = data.strokes.length;
      const clamped = Math.max(1, Math.min(total, targetStep));
      setManualStep(clamped);

      const radSet = new Set(highlightRadical ? data.radStrokes || [] : []);
      const transform = getSvgTransformForSize(CHAR_SIZE, 12);

      let paths = '';
      for (let i = 0; i < total; i++) {
        paths += `<path d="${data.strokes[i]}" fill="${STROKE_COLORS.outline}"></path>`;
      }
      for (let i = 0; i < clamped; i++) {
        const isCurrent = i === clamped - 1;
        let fill = STROKE_COLORS.done;
        if (isCurrent) fill = STROKE_COLORS.current;
        else if (radSet.has(i)) fill = STROKE_COLORS.radical;
        paths += `<path d="${data.strokes[i]}" fill="${fill}"></path>`;
      }
      const start = data.medians?.[clamped - 1]?.[0];
      if (start) {
        paths += `<circle cx="${start[0]}" cy="${start[1]}" r="34" fill="#27AE60" stroke="#FFFFFF" stroke-width="14"></circle>`;
      }

      boxRef.current.innerHTML = `
        <svg width="${CHAR_SIZE}" height="${CHAR_SIZE}" viewBox="0 0 ${CHAR_SIZE} ${CHAR_SIZE}">
          <g transform="${transform}">${paths}</g>
        </svg>
      `;
      setStatus(`Nét ${clamped} / ${total} (chấm xanh = điểm đặt bút)`);
    },
    [data, highlightRadical]
  );

  // Đổi màu bộ thủ khi đang xem từng nét.
  useEffect(() => {
    if (mode === 'manual' && manualStep > 0) renderManualStep(manualStep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightRadical]);

  // Đổi tốc độ thì chạy lại mô phỏng, kể cả khi đang xem từng nét hoặc tập viết.
  const firstSpeedRef = useRef(true);
  useEffect(() => {
    if (firstSpeedRef.current) {
      firstSpeedRef.current = false;
      return;
    }
    setMode('animate');
  }, [speed]);

  // "Viết lại tất cả" cũng đưa các ô đang xem nét / tập viết về mô phỏng.
  const firstReplayRef = useRef(true);
  useEffect(() => {
    if (firstReplayRef.current) {
      firstReplayRef.current = false;
      return;
    }
    setMode('animate');
  }, [replayToken]);

  const handlePractice = () => {
    if (!data || !boxRef.current) return;
    writerRef.current?.cancelQuiz();
    setMode('quiz');
    boxRef.current.innerHTML = '';

    const writer = HanziWriter.create(boxRef.current, char, {
      width: CHAR_SIZE,
      height: CHAR_SIZE,
      padding: 12,
      showOutline: true,
      showCharacter: false,
      strokeColor: STROKE_COLORS.radical,
      outlineColor: '#DCE3E6',
      drawingColor: STROKE_COLORS.current,
      drawingWidth: 7,
      showHintAfterMisses: 2,
      charDataLoader: (_c, onLoad) => onLoad(data),
    });
    writerRef.current = writer;

    setStatus(`✍️ Viết nét 1 / ${data.strokes.length}`);
    writer.quiz({
      onCorrectStroke: (strokeData) => {
        const nextNum = strokeData.strokeNum + 2;
        const total = data.strokes.length;
        if (nextNum <= total) setStatus(`✅ Đúng! Viết tiếp nét ${nextNum} / ${total}`);
      },
      onMistake: () => setStatus('❌ Sai thứ tự hoặc hướng nét — thử lại nét này!'),
      onComplete: (summary) =>
        setStatus(`🎉 Hoàn thành chữ "${char}"! (sai ${summary.totalMistakes} lần)`),
    });
  };

  const radSet = new Set(highlightRadical && data ? data.radStrokes || [] : []);
  const stepTransform = getSvgTransformForSize(54, 5);

  return (
    <div className="stroke-char-card">
      <div className="stroke-char-head">
        <span className="stroke-char-index">Chữ {index + 1}</span>
        <span className="stroke-count-badge">
          {offline ? 'Offline' : data ? `${data.strokes.length} nét` : '…'}
        </span>
      </div>

      <div className="stroke-char-box">
        <div className="tianzige-box" ref={boxRef} />
        {offline && <span className="stroke-offline-glyph hanzi-font">{char}</span>}
      </div>

      <div className="stroke-status-text">{status}</div>

      <div className="stroke-char-actions">
        <AppButton
          className="btn btn-primary"
          onClick={() => {
            setMode('animate');
            setPlayNonce((n) => n + 1);
          }}
        >
          ▶️ Viết lại
        </AppButton>
        <AppButton
          className="btn"
          disabled={!data}
          onClick={() => renderManualStep(manualStep > 1 ? manualStep - 1 : 1)}
        >
          ⬅️ Nét trước
        </AppButton>
        <AppButton
          className="btn"
          disabled={!data}
          onClick={() =>
            data && renderManualStep(manualStep < data.strokes.length ? manualStep + 1 : 1)
          }
        >
          Nét tiếp ➡️
        </AppButton>
        <AppButton className="btn" disabled={!data} onClick={handlePractice}>
          ✍️ Tập viết
        </AppButton>
      </div>

      {data && (
        <div className="stroke-steps-strip">
          {data.strokes.map((_, stepIdx) => {
            const startPt = data.medians?.[stepIdx]?.[0];
            return (
              <div
                key={stepIdx}
                className={`step-card ${
                  mode === 'manual' && manualStep === stepIdx + 1 ? 'active-step' : ''
                }`}
                title={`Xem nét ${stepIdx + 1} & điểm đặt bút`}
                onClick={() => renderManualStep(stepIdx + 1)}
              >
                <svg className="step-mini-grid" viewBox="0 0 54 54">
                  <g transform={stepTransform}>
                    {data.strokes.slice(0, stepIdx + 1).map((d, i) => {
                      const isCurrent = i === stepIdx;
                      let fill = STROKE_COLORS.done;
                      if (isCurrent) fill = STROKE_COLORS.current;
                      else if (radSet.has(i)) fill = STROKE_COLORS.radical;
                      return <path key={i} d={d} fill={fill} />;
                    })}
                    {startPt && (
                      <circle
                        cx={startPt[0]}
                        cy={startPt[1]}
                        r={48}
                        fill="#27AE60"
                        stroke="#FFFFFF"
                        strokeWidth={14}
                      />
                    )}
                  </g>
                </svg>
                <span className="step-num">Nét {stepIdx + 1}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const StrokeOrderModal: React.FC<StrokeOrderModalProps> = ({
  item,
  onClose,
  onPlayAudio,
}) => {
  const [chars, setChars] = useState<string[]>([]);
  const [animSpeed, setAnimSpeed] = useState(0.75);
  const [highlightRadical, setHighlightRadical] = useState(true);
  const [loop, setLoop] = useState(true);
  const [replayToken, setReplayToken] = useState(0);

  useEffect(() => {
    if (!item) {
      setChars([]);
      return;
    }
    const extracted = Array.from(item.hanzi).filter((ch) => /[\u4e00-\u9fff]/.test(ch));
    setChars(extracted.length > 0 ? extracted : Array.from(item.hanzi));
    setReplayToken(0);
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, onClose]);

  if (!item) return null;

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: 1000 }}
      >
        <div className="modal-header">
          <div className="modal-word-info">
            <span className="modal-word-hanzi hanzi-font">{item.hanzi}</span>
            <span className="modal-word-pinyin">{item.pinyin}</span>
            <span className="modal-word-meaning">— {item.meaning}</span>
            <button className="audio-btn" onClick={() => onPlayAudio(item.hanzi)}>
              🔊 Nghe
            </button>
          </div>
          <button className="modal-close-btn" onClick={onClose} title="Đóng (Esc)">
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="char-selector-bar">
            <div className="char-selector-left">
              <span className="char-selector-label">Cả cụm:</span>
              <span className="stroke-phrase hanzi-font">{chars.join('')}</span>
              <span className="stroke-count-badge">{chars.length} chữ</span>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <AppButton className="btn" onClick={() => setReplayToken((t) => t + 1)}>
                ▶️ Viết lại tất cả
              </AppButton>
              <AppButton
                className={`btn ${animSpeed !== 0.75 ? 'active' : ''}`}
                onClick={() => setAnimSpeed((s) => nextSpeed(s))}
              >
                🐢 Tốc độ: {formatSpeed(animSpeed)}
              </AppButton>
              <AppButton
                className={`btn ${loop ? 'active' : ''}`}
                onClick={() => setLoop((v) => !v)}
                title="Lặp lại mô phỏng nét"
              >
                🔁 Lặp lại
              </AppButton>
              <AppButton
                className={`btn ${highlightRadical ? 'active' : ''}`}
                onClick={() => setHighlightRadical((v) => !v)}
                title="Tô màu phân biệt nét thuộc bộ thủ"
              >
                🎨 Tô màu bộ thủ
              </AppButton>
            </div>
          </div>

          <div className="stroke-all-grid">
            {chars.map((ch, idx) => (
              <StrokeCharCard
                key={`${ch}-${idx}`}
                char={ch}
                index={idx}
                speed={animSpeed}
                highlightRadical={highlightRadical}
                replayToken={replayToken}
                loop={loop}
              />
            ))}
          </div>

          <div className="stroke-footer">
            <div className="stroke-legend">
              <span>
                <i className="legend-dot" style={{ background: '#1C2833' }} />
                Nét đã viết
              </span>
              <span>
                <i className="legend-dot" style={{ background: '#C0392B' }} />
                Nét đang viết
              </span>
              <span>
                <i className="legend-circle" />
                Điểm đặt bút
              </span>
            </div>

            <div className="radical-info-bar">
              <strong>Bộ thủ cấu tạo:</strong> <RadicalsDisplay radicals={item.radicals} />
            </div>
            <div className="standard-note">
              Chuẩn bút thuận Hán giản thể hiện hành (GB13000.1 / Make Me a Hanzi). Bấm vào từng ô
              nét để soi điểm đặt bút; bấm "Tập viết" để tự viết trên ô chữ Điền.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
