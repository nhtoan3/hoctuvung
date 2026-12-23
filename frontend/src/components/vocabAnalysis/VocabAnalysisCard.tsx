import React from 'react';
import { VocabWordAnalysis } from '../../types';
import { RadicalsDisplay } from '../RadicalsDisplay';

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
 * bộ thủ, giải thích và các từ tương đồng (badge Trong bài / Liên quan).
 */
export const VocabAnalysisCard: React.FC<VocabAnalysisCardProps> = ({ entry }) => {
  const { hanzi, pinyin, meaning, analysis } = entry;
  const radicals = analysis?.radicals || '';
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

          {analysis.similar.length > 0 && (
            <div className="vocab-analysis-section">
              <span className="vocab-analysis-section-label">🔗 Tương đồng</span>
              <ul className="vocab-analysis-similar-list">
                {analysis.similar.map((similar, index) => (
                  <li
                    className={`vocab-analysis-similar-item ${
                      similar.inLesson ? 'in-lesson' : ''
                    }`}
                    key={`${index}-${similar.hanzi}`}
                  >
                    <span className="vocab-analysis-similar-head">
                      <span className="vocab-analysis-similar-word">{similar.hanzi}</span>
                      <span
                        className={`vocab-analysis-badge ${similar.inLesson ? 'in-lesson' : ''}`}
                      >
                        {similar.inLesson ? 'Trong bài' : 'Liên quan'}
                      </span>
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
            </div>
          )}

          {analysis.parts.length === 0 &&
            !radicals &&
            !analysis.explanation &&
            analysis.similar.length === 0 && (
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
