import React, { useCallback, useEffect, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import { ReadingModelSelect } from '../reading/ReadingModelSelect';
import { TablePagination } from '../TablePagination';
import {
  loadStoredReadingModel,
  resolveValidReadingModel,
  saveStoredReadingModel,
  useReadingModels,
} from '../reading/ReadingModelSelect';
import { LessonVocabAnalysis } from '../../types';
import {
  analyzeLessonVocabAnalysis,
  fetchLessonVocabAnalysis,
} from '../../utils/apiClient';
import { VocabAnalysisCard } from './VocabAnalysisCard';

interface VocabAnalysisViewProps {
  ownerId: string;
  lessonId: string;
  /** Chỉ người đã đăng nhập mới gọi được AI/lưu kết quả. */
  canAnalyze: boolean;
  onRequestLogin: () => void;
}

/** Số từ mỗi lượt gọi AI, khớp MAX_VOCAB_ANALYSIS_ITEMS phía backend. */
const ANALYSIS_BATCH_SIZE = 20;

/**
 * Tab Phân tích trong bài học từ vựng: AI phân tích toàn bộ từ của bài
 * (cấu tạo, bộ thủ, tương đồng), lưu snapshot theo bài để mở lại xem ngay.
 */
export const VocabAnalysisView: React.FC<VocabAnalysisViewProps> = ({
  ownerId,
  lessonId,
  canAnalyze,
  onRequestLogin,
}) => {
  const [detail, setDetail] = useState<LessonVocabAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Model AI dùng chung lựa chọn với Luyện đọc (chỉ lưu lựa chọn ở localStorage).
  const [storedModel, setStoredModel] = useState(loadStoredReadingModel);
  const { models: readingModels, defaultModel } = useReadingModels(canAnalyze);
  const readingModel = resolveValidReadingModel(storedModel, readingModels);
  const handleReadingModelChange = useCallback((model: string) => {
    setStoredModel(model);
    saveStoredReadingModel(model);
  }, []);

  // Tải snapshot đã lưu theo bài (không gọi AI).
  useEffect(() => {
    if (!canAnalyze) {
      setDetail(null);
      setLoading(false);
      setError('');
      setBusy(false);
      setProgress(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setProgress(null);
    fetchLessonVocabAnalysis(ownerId, lessonId)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((err) => {
        if (cancelled) return;
        setDetail(null);
        setError(
          err instanceof Error ? err.message : 'Không tải được kết quả phân tích từ vựng.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerId, lessonId, canAnalyze]);

  const runAnalysis = useCallback(
    async (mode: 'missing' | 'all') => {
      if (!canAnalyze || busy || !detail) return;
      const targets = detail.entries.filter((entry) =>
        mode === 'all' ? true : entry.analysis === null
      );
      if (targets.length === 0) return;

      const ids = targets.map((entry) => entry.itemId);
      setBusy(true);
      setError('');
      setProgress({ done: 0, total: ids.length });
      let processed = 0;
      try {
        for (let start = 0; start < ids.length; start += ANALYSIS_BATCH_SIZE) {
          const batch = ids.slice(start, start + ANALYSIS_BATCH_SIZE);
          const updated = await analyzeLessonVocabAnalysis({
            ownerId,
            lessonId,
            itemIds: batch,
            model: readingModel || undefined,
          });
          setDetail(updated);
          processed += batch.length;
          setProgress({ done: processed, total: ids.length });
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Không phân tích được từ vựng. Thử lại sau ít phút.'
        );
      } finally {
        setBusy(false);
        setProgress(null);
      }
    },
    [busy, canAnalyze, detail, lessonId, ownerId, readingModel]
  );

  const entries = detail?.entries ?? [];
  const total = detail?.wordCount ?? entries.length;
  const analyzed = detail?.analyzedCount ?? entries.filter((entry) => entry.analysis).length;
  const remaining = Math.max(0, total - analyzed);

  // Phân trang danh sách thẻ từ vựng (cùng cơ chế với TablePagination của các bảng).
  const showAll = pageSize <= 0;
  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(entries.length / pageSize));
  const currentPage = showAll ? 1 : Math.min(Math.max(1, page), totalPages);
  const pageStart = showAll ? 0 : (currentPage - 1) * pageSize;
  const pageEntries = showAll ? entries : entries.slice(pageStart, pageStart + pageSize);

  // Đổi bài / trạng thái đăng nhập thì về trang đầu.
  useEffect(() => {
    setPage(1);
  }, [ownerId, lessonId, canAnalyze]);

  // Số từ thay đổi (bài ngắn lại) có thể làm trang hiện tại vượt quá số trang.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  return (
    <section className="vocab-analysis-view">
      <div className="vocab-analysis-toolbar">
        <div className="vocab-analysis-head">
          <h3>🔍 Phân tích từ vựng bằng AI</h3>
          <p className="vocab-analysis-hint">
            AI phân tích toàn bộ từ vựng của bài: Cấu tạo từ, Bộ Thủ và Từ tương đồng. Kết quả
            được lưu theo bài để mở lại xem ngay.
          </p>
        </div>

        {!canAnalyze ? (
          <div className="vocab-analysis-login">
            <span className="vocab-analysis-hint">
              Đăng nhập để AI phân tích từ vựng của bài học này và lưu kết quả.
            </span>
            <AppButton type="button" className="btn btn-primary" onClick={onRequestLogin}>
              👤 Đăng nhập
            </AppButton>
          </div>
        ) : loading ? (
          <span className="vocab-analysis-hint">Đang tải kết quả phân tích…</span>
        ) : detail ? (
          <>
            <div className="vocab-analysis-controls">
              <div className="vocab-analysis-actions">
                {remaining > 0 ? (
                  <AppButton
                    type="button"
                    className="btn btn-primary"
                    onClick={() => runAnalysis('missing')}
                    disabled={busy || total === 0}
                  >
                    {analyzed === 0
                      ? `✨ Phân tích tất cả (${total} từ)`
                      : `✨ Phân tích tiếp (${remaining} từ còn lại)`}
                  </AppButton>
                ) : (
                  <AppButton
                    type="button"
                    className="btn btn-primary"
                    onClick={() => runAnalysis('all')}
                    disabled={busy || total === 0}
                  >
                    {`🔄 Phân tích lại (${total} từ)`}
                  </AppButton>
                )}
                {remaining > 0 && analyzed > 0 && (
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={() => runAnalysis('all')}
                    disabled={busy || total === 0}
                  >
                    🔄 Phân tích lại
                  </AppButton>
                )}
              </div>
              <ReadingModelSelect
                value={readingModel}
                onChange={handleReadingModelChange}
                models={readingModels}
                defaultModel={defaultModel}
                disabled={!canAnalyze || busy}
                ariaLabel="Chọn model AI phân tích từ vựng"
              />
              <div className="vocab-analysis-meta">
                <span className="vocab-analysis-count">
                  Đã phân tích {analyzed}/{total} từ
                </span>
                {detail.generatedModel && (
                  <span className="vocab-analysis-count">🤖 {detail.generatedModel}</span>
                )}
                {progress && (
                  <span className="vocab-analysis-progress" role="status">
                    Đang phân tích {progress.done}/{progress.total} từ…
                  </span>
                )}
              </div>
            </div>
          </>
        ) : null}
      </div>

      {canAnalyze && error && (
        <Alert severity="error" onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      {canAnalyze && !loading && detail && entries.length === 0 && (
        <p className="vocab-analysis-hint">
          Bài học chưa có từ vựng để phân tích. Hãy thêm từ ở tab Từ vựng trước.
        </p>
      )}

      {canAnalyze && entries.length > 0 && (
        <>
          <div className="vocab-analysis-grid">
            {pageEntries.map((entry) => (
              <VocabAnalysisCard key={entry.itemId} entry={entry} />
            ))}
          </div>
          <TablePagination
            page={currentPage}
            pageSize={pageSize}
            total={entries.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            pageSizeOptions={[5, 10, 15, 20, 0]}
            itemLabel="từ"
            pageSizeLabel="Số từ:"
            pageSizeAriaLabel="Số từ mỗi trang"
          />
        </>
      )}
    </section>
  );
};
