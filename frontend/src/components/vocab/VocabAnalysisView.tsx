import React, { useCallback, useMemo, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import {
  loadStoredReadingModel,
  ReadingModelSelect,
  resolveValidReadingModel,
  saveStoredReadingModel,
  useReadingModels,
} from '../reading/ReadingModelSelect';
import { analyzeLessonVocabWords } from '../../utils/apiClient';
import { VocabAnalysisSession, VocabItem, VocabWordAnalysis } from '../../types';

/** Số từ tối đa mỗi lần gọi API, khớp backend (MAX_VOCAB_ANALYSIS_ITEMS). */
export const VOCAB_ANALYSIS_BATCH_SIZE = 20;

interface VocabAnalysisViewProps {
  items: VocabItem[];
  ownerId: string;
  lessonId: string;
  /** Chỉ người đã đăng nhập mới gọi được AI. */
  canAnalyze: boolean;
  onRequestLogin: () => void;
  /** Kết quả phân tích trong phiên (App giữ theo bài, không lưu DB/localStorage). */
  session?: VocabAnalysisSession;
  onSessionChange: (session: VocabAnalysisSession) => void;
}

const EMPTY_RESULTS: Record<number, VocabWordAnalysis> = {};

function itemsSignature(items: VocabItem[]): string {
  return items.map((item) => `${item.id}:${item.hanzi}:${item.meaning}`).join('|');
}

export const VocabAnalysisView: React.FC<VocabAnalysisViewProps> = ({
  items,
  ownerId,
  lessonId,
  canAnalyze,
  onRequestLogin,
  session,
  onSessionChange,
}) => {
  // Dùng chung lựa chọn model AI với Luyện đọc/Quiz (tuvung_reading_model_v1).
  const [storedModel, setStoredModel] = useState(loadStoredReadingModel);
  const { models: readingModels, defaultModel } = useReadingModels(canAnalyze);
  const analysisModel = resolveValidReadingModel(storedModel, readingModels);
  const handleModelChange = useCallback((nextModel: string) => {
    setStoredModel(nextModel);
    saveStoredReadingModel(nextModel);
  }, []);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const signature = useMemo(() => itemsSignature(items), [items]);
  const validSession = session && session.signature === signature ? session : undefined;
  const results = validSession?.results ?? EMPTY_RESULTS;
  const analyzedCount = items.filter((item) => Boolean(results[item.id])).length;
  const missingItems = items.filter((item) => !results[item.id] && item.hanzi.trim());

  const runAnalysis = useCallback(
    async (targetItems: VocabItem[], reset: boolean) => {
      if (!canAnalyze || busy || targetItems.length === 0) return;
      setBusy(true);
      setError('');
      let merged: Record<number, VocabWordAnalysis> = reset ? {} : { ...results };
      if (reset) {
        onSessionChange({ signature, results: merged, model: validSession?.model || '' });
      }
      let usedModel = validSession?.model || '';
      try {
        for (let i = 0; i < targetItems.length; i += VOCAB_ANALYSIS_BATCH_SIZE) {
          const batch = targetItems.slice(i, i + VOCAB_ANALYSIS_BATCH_SIZE);
          setProgress({ done: i, total: targetItems.length });
          const response = await analyzeLessonVocabWords(
            ownerId,
            lessonId,
            batch.map((item) => item.id),
            analysisModel || undefined
          );
          const batchResults = response.results || [];
          batch.forEach((item, index) => {
            const result = batchResults[index];
            if (result) merged = { ...merged, [item.id]: { ...result, hanzi: item.hanzi } };
          });
          usedModel = response.model || usedModel;
          onSessionChange({ signature, results: merged, model: usedModel });
          setProgress({
            done: Math.min(i + batch.length, targetItems.length),
            total: targetItems.length,
          });
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Không phân tích được từ vựng lúc này. Thử lại sau ít phút.'
        );
      } finally {
        setBusy(false);
        setProgress(null);
      }
    },
    [
      analysisModel,
      busy,
      canAnalyze,
      lessonId,
      onSessionChange,
      ownerId,
      results,
      signature,
      validSession?.model,
    ]
  );

  const handleAnalyzeMissing = () => {
    if (missingItems.length > 0) void runAnalysis(missingItems, false);
  };

  const handleAnalyzeAll = () => {
    if (items.length > 0) void runAnalysis(items, true);
  };

  const hasResults = analyzedCount > 0;

  return (
    <section className="vocab-analysis-view">
      <div className="toolbar-card vocab-analysis-toolbar">
        <div className="vocab-analysis-head">
          <h3>🔍 Phân tích từ vựng</h3>
          <p className="vocab-analysis-hint">
            AI phân tích cấu tạo từng từ (từ ghép từ những chữ/từ nào, nghĩa từng phần) và
            gợi ý các từ tương đồng (chung chữ Hán, ưu tiên từ trong bài). Model AI do bạn
            chọn; kết quả chỉ giữ trong phiên làm việc hiện tại.
          </p>
        </div>

        {items.length === 0 ? (
          <p className="reading-empty">Bài học chưa có từ vựng. Hãy thêm từ trước khi phân tích.</p>
        ) : !canAnalyze ? (
          <div className="vocab-analysis-login">
            <p className="vocab-analysis-hint">
              Đăng nhập để dùng AI phân tích cấu tạo và từ tương đồng cho bài học này.
            </p>
            <AppButton className="btn btn-primary" type="button" onClick={onRequestLogin}>
              👤 Đăng nhập
            </AppButton>
          </div>
        ) : (
          <div className="vocab-analysis-controls">
            <ReadingModelSelect
              value={analysisModel}
              onChange={handleModelChange}
              models={readingModels}
              defaultModel={defaultModel}
              disabled={busy}
              ariaLabel="Chọn model AI phân tích từ vựng"
            />
            <div className="vocab-analysis-actions">
              {missingItems.length > 0 ? (
                <AppButton
                  className="btn btn-primary"
                  type="button"
                  disabled={busy}
                  onClick={handleAnalyzeMissing}
                >
                  {busy
                    ? '⏳ Đang phân tích…'
                    : analyzedCount > 0
                      ? `✨ Phân tích tiếp ${missingItems.length} từ còn lại`
                      : `✨ Phân tích cả bài (${items.length} từ)`}
                </AppButton>
              ) : (
                <AppButton
                  className="btn btn-primary"
                  type="button"
                  disabled={busy || items.length === 0}
                  onClick={handleAnalyzeAll}
                >
                  {busy ? '⏳ Đang phân tích…' : '🔄 Phân tích lại'}
                </AppButton>
              )}
              {hasResults && missingItems.length > 0 && (
                <AppButton
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={handleAnalyzeAll}
                >
                  🔄 Phân tích lại cả bài
                </AppButton>
              )}
            </div>
            {busy && progress && (
              <p className="vocab-analysis-progress" role="status">
                Đang phân tích {progress.done} / {progress.total} từ…
              </p>
            )}
            {!busy && hasResults && (
              <p className="vocab-analysis-count">
                Đã phân tích {analyzedCount} / {items.length} từ
                {validSession?.model ? (
                  <>
                    {' '}
                    · 🤖 Phân tích bằng <strong>{validSession.model}</strong>
                  </>
                ) : null}
              </p>
            )}
            {error && (
              <Alert severity="error" className="vocab-analysis-error" onClose={() => setError('')}>
                {error}
              </Alert>
            )}
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="vocab-analysis-grid">
          {items.map((item) => {
            const analysis = results[item.id];
            return (
              <article className="vocab-analysis-card" key={item.id}>
                <header className="vocab-analysis-card-head">
                  <div className="vocab-analysis-word">
                    <span className="vocab-analysis-hanzi">{item.hanzi}</span>
                    {item.pinyin && (
                      <span className="vocab-analysis-pinyin">{item.pinyin}</span>
                    )}
                  </div>
                  {item.meaning && (
                    <div className="vocab-analysis-meaning">{item.meaning}</div>
                  )}
                </header>

                {analysis ? (
                  <>
                    {analysis.parts.length > 0 && (
                      <div className="vocab-analysis-section">
                        <span className="vocab-analysis-section-label">🧩 Cấu tạo</span>
                        <div className="vocab-analysis-parts-list">
                          {analysis.parts.map((part, index) => (
                            <span
                              className="vocab-analysis-part"
                              key={`${index}-${part.text}`}
                            >
                              <span className="vocab-analysis-part-text">{part.text}</span>
                              {part.pinyin && (
                                <span className="vocab-analysis-part-pinyin">
                                  {part.pinyin}
                                </span>
                              )}
                              {part.meaning && (
                                <span className="vocab-analysis-part-meaning">
                                  {part.meaning}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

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
                                <span className="vocab-analysis-similar-word">
                                  {similar.hanzi}
                                </span>
                                <span
                                  className={`vocab-analysis-badge ${
                                    similar.inLesson ? 'in-lesson' : ''
                                  }`}
                                >
                                  {similar.inLesson ? 'Trong bài' : 'Liên quan'}
                                </span>
                              </span>
                              {(similar.pinyin || similar.meaning) && (
                                <span className="vocab-analysis-similar-meta">
                                  {[similar.pinyin, similar.meaning]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              )}
                              {similar.reason && (
                                <span className="vocab-analysis-similar-reason">
                                  {similar.reason}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {analysis.parts.length === 0 &&
                      !analysis.explanation &&
                      analysis.similar.length === 0 && (
                        <p className="vocab-analysis-pending">
                          Chưa có kết quả phân tích cho từ này. Thử phân tích lại.
                        </p>
                      )}
                  </>
                ) : (
                  <p className="vocab-analysis-pending">
                    Chưa phân tích — bấm nút phía trên để AI phân tích từ này.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
