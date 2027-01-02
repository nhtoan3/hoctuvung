import React from 'react';
import { Tooltip } from '@mui/material';
import { VocabWordAnalysis } from '../../types';
import { RadicalsDisplay } from '../RadicalsDisplay';

const MAX_VISIBLE_SIMILAR = 3;

interface VocabAnalysisCardProps {
  /** Một từ trong bài kèm kết quả AI (analysis null = chưa phân tích). */
  entry: {
    hanzi: string;
    pinyin: string;
    meaning: string;
    analysis: VocabWordAnalysis | null;
  };
}

/**
 * Thẻ kết quả phân tích một từ: chữ Hán + pinyin + nghĩa, cấu tạo từng phần,
 * bộ thủ, giải thích và tối đa 3 từ tương đồng (+ "..." tooltip cho phần còn lại).
 */
export const VocabAnalysisCard: React.FC<VocabAnalysisCardProps> = ({ entry }) => {
  const { hanzi, pinyin, meaning, analysis } = entry;
  const radicals = analysis?.radicals || '';
  const similarList = analysis?.similar ?? [];
  const visibleSimilar = similarList.slice(0, MAX_VISIBLE_SIMILAR);
  const hiddenSimilar = similarList.slice(MAX_VISIBLE_SIMILAR);

  const hiddenTooltipContent =
    hiddenSimilar.length > 0 ? (
      <div className="vocab-analysis-similar-tooltip">
        <div className="vocab-analysis-similar-tooltip-title">
          Từ liên quan khác ({hiddenSimilar.length})
        </div>
        <ul className="vocab-analysis-similar-tooltip-list">
          {hiddenSimilar.map((item, idx) => {
            const meta = [item.pinyin, item.meaning].filter(Boolean).join(' · ');
            return (
              <li
                className="vocab-analysis-similar-tooltip-item"
                key={`${idx}-${item.hanzi}`}
              >
                <span className="vocab-analysis-similar-tooltip-hanzi">{item.hanzi}</span>
                {meta && (
                  <span className="vocab-analysis-similar-tooltip-meta"> · {meta}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    ) : null;

  return (
    <article className="vocab-analysis-card">
      <header className="vocab-analysis-card-head">
        <div className="vocab-analysis-word">
          <span className="vocab-analysis-hanzi">{hanzi}</span>
          {pinyin && <span className="vocab-analysis-pinyin">{pinyin}</span>}
        </div>
        {meaning && <div className="vocab-analysis-meaning">{meaning}</div>}
      </header>

      {analysis ? (
        <>
          {analysis.parts.length > 0 && (
            <div className="vocab-analysis-section">
              <span className="vocab-analysis-section-label">🧩 Cấu tạo</span>
              <div className="vocab-analysis-parts-list">
                {analysis.parts.map((part, index) => (
                  <span className="vocab-analysis-part" key={`${index}-${part.text}`}>
                    <span className="vocab-analysis-part-text">{part.text}</span>
                    {part.pinyin && (
                      <span className="vocab-analysis-part-pinyin">{part.pinyin}</span>
                    )}
                    {part.meaning && (
                      <span className="vocab-analysis-part-meaning">{part.meaning}</span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="vocab-analysis-section">
            <span className="vocab-analysis-section-label">🧱 Bộ Thủ</span>
            <div className="vocab-analysis-radicals">
              <RadicalsDisplay radicals={radicals} />
            </div>
          </div>

          {analysis.explanation && (
            <p className="vocab-analysis-explanation">{analysis.explanation}</p>
          )}

          {similarList.length > 0 && (
            <div className="vocab-analysis-section">
              <span className="vocab-analysis-section-label">🔗 Tương đồng</span>
              <ul className="vocab-analysis-similar-list">
                {visibleSimilar.map((similar, index) => (
                  <li
                    className="vocab-analysis-similar-item"
                    key={`${index}-${similar.hanzi}`}
                  >
                    <span className="vocab-analysis-similar-head">
                      <span className="vocab-analysis-similar-word">{similar.hanzi}</span>
                    </span>
                    {(similar.pinyin || similar.meaning) && (
                      <span className="vocab-analysis-similar-meta">
                        {[similar.pinyin, similar.meaning].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    {similar.reason && (
                      <span className="vocab-analysis-similar-reason">{similar.reason}</span>
                    )}
                  </li>
                ))}
              </ul>
              {hiddenSimilar.length > 0 && hiddenTooltipContent && (
                <div className="vocab-analysis-similar-more-wrap">
                  <Tooltip
                    title={hiddenTooltipContent}
                    arrow
                    placement="top-start"
                    enterTouchDelay={0}
                    leaveTouchDelay={4000}
                    slotProps={{
                      tooltip: {
                        sx: {
                          bgcolor: 'var(--surface)',
                          color: 'var(--text)',
                          border: '1px solid var(--border)',
                          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.16)',
                          maxWidth: 'min(340px, calc(100vw - 32px))',
                          p: 1.25,
                        },
                      },
                      arrow: {
                        sx: {
                          color: 'var(--surface)',
                          '&::before': {
                            border: '1px solid var(--border)',
                          },
                        },
                      },
                    }}
                  >
                    <button
                      type="button"
                      className="vocab-analysis-similar-more"
                      aria-label={`Xem thêm ${hiddenSimilar.length} từ liên quan`}
                    >
                      ...
                    </button>
                  </Tooltip>
                </div>
              )}
            </div>
          )}

          {analysis.parts.length === 0 &&
            !radicals &&
            !analysis.explanation &&
            similarList.length === 0 && (
              <p className="vocab-analysis-pending">
                Chưa có kết quả phân tích cho từ này. Thử phân tích lại.
              </p>
            )}
        </>
      ) : (
        <p className="vocab-analysis-pending">
          Chưa phân tích — bấm “Phân tích tiếp” hoặc “Phân tích lại” phía trên để AI phân tích
          từ này.
        </p>
      )}
    </article>
  );
};
