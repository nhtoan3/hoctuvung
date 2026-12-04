import React, { useEffect, useRef, useState, useCallback } from 'react';
import HanziWriter from 'hanzi-writer';
import { VocabItem } from '../types';
import { RadicalsDisplay } from './RadicalsDisplay';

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

export const StrokeOrderModal: React.FC<StrokeOrderModalProps> = ({
  item,
  onClose,
  onPlayAudio,
}) => {
  const [chars, setChars] = useState<string[]>([]);
  const [activeCharIdx, setActiveCharIdx] = useState(0);
  const [charData, setCharData] = useState<CharStrokeData | null>(null);
  const [manualStep, setManualStep] = useState(0);
  const [animSpeed, setAnimSpeed] = useState(1.0);
  const [quizActive, setQuizActive] = useState(false);
  const [highlightRadical, setHighlightRadical] = useState(true);
  const [statusText, setStatusText] = useState('Đang tải dữ liệu nét viết...');
  const [offlineMode, setOfflineMode] = useState(false);

  const tianzigeRef = useRef<HTMLDivElement | null>(null);
  const hwInstanceRef = useRef<HanziWriter | null>(null);
  const sequencePlayingRef = useRef(false);

  const loadCharacter = useCallback(
    (char: string, speed: number, useRadicalColor: boolean, onAnimFinish?: () => void) => {
      const target = tianzigeRef.current;
      if (!target) return;
      target.innerHTML = '';
      hwInstanceRef.current = null;
      setCharData(null);
      setManualStep(0);
      setQuizActive(false);
      setOfflineMode(false);
      setStatusText(`Đang tải nét viết chữ "${char}"...`);

      customCharDataLoader(
        char,
        (data) => {
          setCharData(data);
          const totalStrokes = data.strokes.length;
          setManualStep(totalStrokes);

          if (!tianzigeRef.current) return;
          tianzigeRef.current.innerHTML = '';

          const writerOpts: Parameters<typeof HanziWriter.create>[2] = {
            width: 206,
            height: 206,
            padding: 12,
            showOutline: true,
            showCharacter: false,
            strokeAnimationSpeed: speed,
            delayBetweenStrokes: 300,
            strokeColor: '#1C2833',
            outlineColor: '#DCE3E6',
            drawingColor: '#316A70',
            drawingWidth: 6,
            charDataLoader: (_c, onLoad) => onLoad(data),
          };
          if (useRadicalColor) {
            writerOpts.radicalColor = '#316A70';
          }

          const writer = HanziWriter.create(tianzigeRef.current, char, writerOpts);
          hwInstanceRef.current = writer;

          setStatusText(`Đang mô phỏng chữ "${char}" (${totalStrokes} nét)...`);
          writer.animateCharacter({
            onComplete: () => {
              setStatusText(
                `Hoàn thành (${totalStrokes} nét) — Bấm từng ô nét bên phải hoặc "Tự tập viết"`
              );
              onAnimFinish?.();
            },
          });
        },
        () => {
          setOfflineMode(true);
          setStatusText('Chế độ offline: Kết nối Internet để xem mô phỏng nét động');
        }
      );
    },
    []
  );

  useEffect(() => {
    if (!item) {
      sequencePlayingRef.current = false;
      return;
    }
    const extracted = Array.from(item.hanzi).filter((ch) => /[\u4e00-\u9fff]/.test(ch));
    const list = extracted.length > 0 ? extracted : Array.from(item.hanzi);
    setChars(list);
    setActiveCharIdx(0);
    sequencePlayingRef.current = false;
    if (list[0]) {
      loadCharacter(list[0], animSpeed, highlightRadical);
    }
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps

  const showSpecificStroke = useCallback(
    (targetStep: number) => {
      if (!charData || !tianzigeRef.current) return;
      setQuizActive(false);
      const total = charData.strokes.length;
      const clamped = Math.max(1, Math.min(total, targetStep));
      setManualStep(clamped);
      hwInstanceRef.current = null;

      const radSet = new Set(highlightRadical ? charData.radStrokes || [] : []);
      const size = 206;
      const transformStr = getSvgTransformForSize(size, 12);

      let pathsHtml = '';
      for (let i = 0; i < total; i++) {
        pathsHtml += `<path d="${charData.strokes[i]}" fill="#E5EBEB"></path>`;
      }
      for (let i = 0; i < clamped; i++) {
        const isNewest = i === clamped - 1;
        let fill = '#1C2833';
        if (isNewest) fill = '#C0392B';
        else if (radSet.has(i)) fill = '#316A70';
        pathsHtml += `<path d="${charData.strokes[i]}" fill="${fill}"></path>`;
      }
      const startPt = charData.medians?.[clamped - 1]?.[0];
      if (startPt) {
        pathsHtml += `<circle cx="${startPt[0]}" cy="${startPt[1]}" r="34" fill="#27AE60" stroke="#FFFFFF" stroke-width="14"></circle>`;
      }

      tianzigeRef.current.innerHTML = `
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
          <g transform="${transformStr}">${pathsHtml}</g>
        </svg>
      `;
      setStatusText(`Nét ${clamped} / ${total} (Chấm xanh = điểm đặt bút)`);
    },
    [charData, highlightRadical]
  );

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' && charData) {
        e.preventDefault();
        const next = manualStep < charData.strokes.length ? manualStep + 1 : 1;
        showSpecificStroke(next);
      } else if (e.key === 'ArrowLeft' && charData) {
        e.preventDefault();
        const prev = manualStep > 1 ? manualStep - 1 : 1;
        showSpecificStroke(prev);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, charData, manualStep, onClose, showSpecificStroke]);

  if (!item) return null;

  const activeChar = chars[activeCharIdx] || item.hanzi[0] || '';

  const playFullWordSequence = (idx = 0) => {
    if (idx >= chars.length) {
      sequencePlayingRef.current = false;
      return;
    }
    sequencePlayingRef.current = true;
    setActiveCharIdx(idx);
    loadCharacter(chars[idx], animSpeed, highlightRadical, () => {
      if (sequencePlayingRef.current && idx + 1 < chars.length) {
        setTimeout(() => {
          if (sequencePlayingRef.current) playFullWordSequence(idx + 1);
        }, 450);
      } else {
        sequencePlayingRef.current = false;
      }
    });
  };

  const handlePractice = () => {
    if (!activeChar || !charData || !tianzigeRef.current) return;
    sequencePlayingRef.current = false;
    setQuizActive(true);
    tianzigeRef.current.innerHTML = '';

    const writer = HanziWriter.create(tianzigeRef.current, activeChar, {
      width: 206,
      height: 206,
      padding: 12,
      showOutline: true,
      showCharacter: false,
      strokeColor: '#316A70',
      outlineColor: '#DCE3E6',
      drawingColor: '#C0392B',
      drawingWidth: 7,
      showHintAfterMisses: 2,
      charDataLoader: (_c, onLoad) => onLoad(charData),
    });
    hwInstanceRef.current = writer;

    setStatusText(`✍️ Dùng chuột/ngón tay viết nét 1 / ${charData.strokes.length}`);
    writer.quiz({
      onCorrectStroke: (strokeData) => {
        const nextNum = strokeData.strokeNum + 2;
        const total = charData.strokes.length;
        if (nextNum <= total) {
          setStatusText(`✅ Đúng! Viết tiếp nét ${nextNum} / ${total}`);
        }
      },
      onMistake: () => {
        setStatusText('❌ Sai thứ tự hoặc hướng nét — Thử lại nét này nhé!');
      },
      onComplete: (summaryData) => {
        setStatusText(`🎉 Hoàn thành chữ "${activeChar}"! (Sai ${summaryData.totalMistakes} lần)`);
      },
    });
  };

  const stepTransform = getSvgTransformForSize(54, 5);
  const radSet = new Set(highlightRadical && charData ? charData.radStrokes || [] : []);

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" role="dialog" aria-modal="true">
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
              <span className="char-selector-label">Chữ Hán:</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {chars.map((ch, idx) => (
                  <button
                    key={idx}
                    className={`char-tab hanzi-font ${idx === activeCharIdx ? 'active' : ''}`}
                    onClick={() => {
                      sequencePlayingRef.current = false;
                      setActiveCharIdx(idx);
                      loadCharacter(ch, animSpeed, highlightRadical);
                    }}
                  >
                    {chars.length > 1 ? `${idx + 1}. ${ch}` : ch}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {chars.length > 1 && (
                <button className="btn" onClick={() => playFullWordSequence(0)}>
                  ▶️ Viết cả từ
                </button>
              )}
              <button
                className={`btn ${highlightRadical ? 'active' : ''}`}
                onClick={() => {
                  const next = !highlightRadical;
                  setHighlightRadical(next);
                  if (charData) {
                    showSpecificStroke(manualStep || charData.strokes.length);
                  }
                }}
                title="Tô màu phân biệt nét thuộc bộ thủ"
              >
                🎨 Tô màu bộ thủ
              </button>
            </div>
          </div>

          <div className="stroke-workspace">
            <div className="animator-panel">
              <div className="tianzige-box" ref={tianzigeRef}>
                {offlineMode && (
                  <div
                    className="hanzi-font"
                    style={{ fontSize: '7.5rem', fontWeight: 700, color: '#316A70', lineHeight: 1 }}
                  >
                    {activeChar}
                  </div>
                )}
              </div>
              <div className="stroke-status-text">{statusText}</div>

              <div className="animator-controls">
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    sequencePlayingRef.current = false;
                    loadCharacter(activeChar, animSpeed, highlightRadical);
                  }}
                >
                  ▶️ Viết lại
                </button>
                <button
                  className={`btn ${animSpeed !== 1.0 ? 'active' : ''}`}
                  onClick={() => {
                    const nextSpeed = animSpeed === 1.0 ? 0.5 : 1.0;
                    setAnimSpeed(nextSpeed);
                    if (!quizActive) loadCharacter(activeChar, nextSpeed, highlightRadical);
                  }}
                >
                  🐢 Tốc độ: {animSpeed === 1.0 ? '1.0x' : '0.5x'}
                </button>
                <button
                  className="btn"
                  disabled={!charData}
                  onClick={() => {
                    sequencePlayingRef.current = false;
                    showSpecificStroke(manualStep > 1 ? manualStep - 1 : 1);
                  }}
                >
                  ⬅️ Nét trước
                </button>
                <button
                  className="btn"
                  disabled={!charData}
                  onClick={() => {
                    if (!charData) return;
                    sequencePlayingRef.current = false;
                    const total = charData.strokes.length;
                    showSpecificStroke(manualStep < total ? manualStep + 1 : 1);
                  }}
                >
                  Nét tiếp ➡️
                </button>
                <button
                  className={`btn btn-full ${quizActive ? 'active' : ''}`}
                  disabled={!charData}
                  onClick={handlePractice}
                >
                  ✍️ Tự tập viết trên ô chữ Điền
                </button>
              </div>
            </div>

            <div className="sequence-panel">
              <div className="sequence-header">
                <span className="sequence-title">
                  {offlineMode
                    ? `Quy tắc bút thuận cơ bản (${activeChar})`
                    : `Thứ tự từng nét chữ: ${activeChar}`}
                </span>
                <span className="stroke-count-badge">
                  {offlineMode ? 'Offline' : `${charData?.strokes.length || 0} nét`}
                </span>
              </div>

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

              <div className="stroke-steps-grid">
                {offlineMode ? (
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      fontSize: '0.85rem',
                      color: '#2C3E50',
                      lineHeight: 1.65,
                      padding: 6,
                    }}
                  >
                    <p>
                      <strong>7 quy tắc bút thuận chữ Hán chuẩn:</strong>
                    </p>
                    <p>1. Ngang trước sổ sau (十, 大) • 2. Phẩy trước mác sau (人, 个)</p>
                    <p>3. Trên trước dưới sau (家, 岁) • 4. Trái trước phải sau (他, 好)</p>
                    <p>5. Ngoài trước trong sau (同, 月) • 6. Vào trước đóng sau (口, 日)</p>
                    <p>7. Giữa trước hai bên sau (小, 少)</p>
                  </div>
                ) : (
                  charData?.strokes.map((_, stepIdx) => {
                    const startPt = charData.medians?.[stepIdx]?.[0];
                    return (
                      <div
                        key={stepIdx}
                        className={`step-card ${manualStep === stepIdx + 1 && !quizActive ? 'active-step' : ''}`}
                        title={`Bấm để xem nét ${stepIdx + 1} & điểm đặt bút`}
                        onClick={() => {
                          sequencePlayingRef.current = false;
                          showSpecificStroke(stepIdx + 1);
                        }}
                      >
                        <svg className="step-mini-grid" viewBox="0 0 54 54">
                          <g transform={stepTransform}>
                            {charData.strokes.slice(0, stepIdx + 1).map((d, i) => {
                              const isCurrent = i === stepIdx;
                              let fill = '#1C2833';
                              if (isCurrent) fill = '#C0392B';
                              else if (radSet.has(i)) fill = '#316A70';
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
                  })
                )}
              </div>

              <div className="radical-info-bar">
                <strong>Bộ thủ cấu tạo:</strong> <RadicalsDisplay radicals={item.radicals} />
              </div>
              <div className="standard-note">
                Chuẩn bút thuận Hán giản thể hiện hành (GB13000.1 / Make Me a Hanzi). Bấm vào từng ô
                bên trên để soi điểm đặt bút của từng nét.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
