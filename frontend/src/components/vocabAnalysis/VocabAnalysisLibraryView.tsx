import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from '@mui/material';
import {
  AuthUser,
  Lesson,
  VocabAnalysisFolder,
  VocabAnalysisSet,
  VocabAnalysisSetDetail,
  VocabAnalysisSource,
} from '../../types';
import {
  analyzeVocabAnalysisSet,
  deleteVocabAnalysisFolder,
  deleteVocabAnalysisSet,
  fetchVocabAnalysisLibrary,
  fetchVocabAnalysisSet,
  saveVocabAnalysisFolder,
  saveVocabAnalysisSet,
} from '../../utils/apiClient';
import { AppButton } from '../../ui/AppButton';
import { AppDialog } from '../../ui/AppDialog';
import { AppTextField } from '../../ui/AppTextField';
import { VocabAnalysisCard } from './VocabAnalysisCard';
import { VocabAnalysisSetEditorModal } from './VocabAnalysisSetEditorModal';

/** Số từ tối đa mỗi lượt gọi AI, khớp backend (MAX_VOCAB_ANALYSIS_ITEMS). */
export const VOCAB_ANALYSIS_BATCH_SIZE = 20;

interface VocabAnalysisLibraryViewProps {
  user: AuthUser | null;
  /** Các bài user xem được (của mình + được chia sẻ); editor chỉ lấy bài vocab. */
  lessons: Lesson[];
  onRequestLogin: () => void;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function sourcesSignature(sources: VocabAnalysisSource[]): string {
  return [...sources]
    .map(
      (source) =>
        `${source.ownerId}:${source.lessonId}:${[...(source.itemIds || [])]
          .sort((a, b) => a - b)
          .join(',')}`
    )
    .sort()
    .join('|');
}

function toSetMetadata(detail: VocabAnalysisSetDetail): VocabAnalysisSet {
  return {
    id: detail.id,
    folderId: detail.folderId,
    name: detail.name,
    model: detail.model,
    sources: detail.sources,
    sourceRefs: detail.sourceRefs,
    wordCount: detail.wordCount,
    analyzedCount: detail.analyzedCount,
    generatedModel: detail.generatedModel,
    ...(detail.generatedAt ? { generatedAt: detail.generatedAt } : {}),
    createdAt: detail.createdAt,
    ...(detail.updatedAt ? { updatedAt: detail.updatedAt } : {}),
  };
}

function sourceNamesOf(set: VocabAnalysisSet): string[] {
  return (set.sourceRefs || [])
    .map((ref) => (ref.lessonName || '').trim())
    .filter(Boolean);
}

function sourceSummary(set: VocabAnalysisSet): string {
  const names = sourceNamesOf(set);
  if (names.length === 0) return `${set.sources.length} bài học nguồn`;
  if (names.length <= 2) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} +${names.length - 2} bài`;
}

function formatDateTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('vi-VN');
}

const VocabAnalysisSetWidget: React.FC<{
  set: VocabAnalysisSet;
  onOpen: (set: VocabAnalysisSet) => void;
  onEdit: (set: VocabAnalysisSet) => void;
  onDelete: (set: VocabAnalysisSet) => void;
}> = ({ set, onOpen, onEdit, onDelete }) => {
  const total = set.wordCount;
  const done = Math.min(set.analyzedCount, total);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const remaining = Math.max(0, total - done);
  const statusText =
    total > 0 && remaining === 0
      ? '✅ Đã phân tích đủ — bấm để xem kết quả'
      : done > 0
        ? `⏳ Còn ${remaining} từ chưa phân tích — bấm để xem/tiếp tục`
        : '⏳ Chưa phân tích — bấm để mở và phân tích';
  return (
    <div className="vocab-analysis-set-card">
      <button
        type="button"
        className="my-lesson-widget"
        onClick={() => onOpen(set)}
        title={`Mở bài phân tích "${set.name}"`}
      >
        <span className="my-lesson-widget-head">
          <span className="lesson-widget-icon" aria-hidden="true">
            🔍
          </span>
          <span className="my-lesson-widget-heading">
            <span className="lesson-widget-title">{set.name}</span>
            <span className="lesson-widget-meta">
              <strong>{set.wordCount}</strong> từ • Đã phân tích{' '}
              <strong>
                {done}/{total}
              </strong>
            </span>
          </span>
          <span className="lesson-widget-arrow" aria-hidden="true">
            ›
          </span>
        </span>
        <span className="vocab-analysis-set-sources" title={sourceNamesOf(set).join(', ')}>
          📚 {sourceSummary(set)}
        </span>
        {(set.generatedModel || set.model) && (
          <span className="vocab-analysis-set-model">
            🤖 {set.generatedModel || set.model}
          </span>
        )}
        <span className="vocab-analysis-set-progress" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </span>
        <span className="my-lesson-widget-author">{statusText}</span>
      </button>
      <div className="vocab-analysis-set-actions">
        <button
          type="button"
          className="vocab-analysis-set-action-btn"
          onClick={() => onEdit(set)}
        >
          ✏️ Sửa
        </button>
        <button
          type="button"
          className="vocab-analysis-set-action-btn danger"
          onClick={() => onDelete(set)}
        >
          🗑️ Xóa
        </button>
      </div>
    </div>
  );
};

/**
 * Thư viện Phân tích từ vựng độc lập: folder → bài phân tích (tên, model AI,
 * snapshot từ đã chọn từ một/nhiều bài vocab). Kết quả AI được lưu DB, mở lại
 * hiển thị ngay không gọi AI; có Phân tích tiếp / Phân tích lại theo lô 20 từ.
 */
export const VocabAnalysisLibraryView: React.FC<VocabAnalysisLibraryViewProps> = ({
  user,
  lessons,
  onRequestLogin,
}) => {
  const userId = user?.id || '';
  const [folders, setFolders] = useState<VocabAnalysisFolder[]>([]);
  const [sets, setSets] = useState<VocabAnalysisSet[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);

  const [folderModal, setFolderModal] = useState<{
    open: boolean;
    folder: VocabAnalysisFolder | null;
  }>({ open: false, folder: null });
  const [folderName, setFolderName] = useState('');
  const [folderModalError, setFolderModalError] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);

  const [deleteFolderTarget, setDeleteFolderTarget] = useState<VocabAnalysisFolder | null>(
    null
  );
  const [deleteSetTarget, setDeleteSetTarget] = useState<VocabAnalysisSet | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const [setEditor, setSetEditor] = useState<{
    open: boolean;
    folderId: string | null;
    initial: VocabAnalysisSet | null;
  }>({ open: false, folderId: null, initial: null });

  // Chi tiết bài phân tích đang mở (snapshot kết quả đã lưu).
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
  const [detail, setDetail] = useState<VocabAnalysisSetDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [analysisError, setAnalysisError] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const analyzingRef = useRef(false);
  const detailSeqRef = useRef(0);

  const upsertSetMetadata = useCallback((saved: VocabAnalysisSetDetail) => {
    const meta = toSetMetadata(saved);
    setSets((prev) =>
      prev.some((set) => set.id === meta.id)
        ? prev.map((set) => (set.id === meta.id ? meta : set))
        : [...prev, meta]
    );
  }, []);

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchVocabAnalysisLibrary();
      setFolders(data.folders);
      setSets(data.sets);
      setError('');
    } catch (err) {
      setFolders([]);
      setSets([]);
      setError(errorMessage(err, 'Không tải được thư viện phân tích từ vựng.'));
    } finally {
      setLoading(false);
    }
  }, []);

  // Đổi tài khoản / đăng xuất: xoá sạch trạng thái thư viện và chi tiết đang mở.
  useEffect(() => {
    detailSeqRef.current += 1;
    analyzingRef.current = false;
    setActiveFolderId(null);
    setSelectedSetId(null);
    setDetail(null);
    setDetailLoading(false);
    setDetailError('');
    setAnalysisError('');
    setAnalyzing(false);
    setProgress(null);
    setFolders([]);
    setSets([]);
    setActionError('');
    setFolderModal({ open: false, folder: null });
    setDeleteFolderTarget(null);
    setDeleteSetTarget(null);
    setSetEditor({ open: false, folderId: null, initial: null });
    if (!userId) {
      setLoading(false);
      setError('');
      return;
    }
    void loadLibrary();
  }, [userId, loadLibrary]);

  const activeFolder = useMemo(
    () =>
      activeFolderId
        ? folders.find((folder) => folder.id === activeFolderId) || null
        : null,
    [folders, activeFolderId]
  );

  const setsByFolder = useMemo(() => {
    const map = new Map<string, VocabAnalysisSet[]>();
    for (const set of sets) {
      if (!set.folderId) continue;
      const list = map.get(set.folderId) || [];
      list.push(set);
      map.set(set.folderId, list);
    }
    return map;
  }, [sets]);

  const uncategorizedSets = useMemo(() => sets.filter((set) => !set.folderId), [sets]);

  const openCreateFolder = () => {
    setFolderName('');
    setFolderModalError('');
    setFolderModal({ open: true, folder: null });
  };

  const openRenameFolder = (folder: VocabAnalysisFolder) => {
    setFolderName(folder.name);
    setFolderModalError('');
    setFolderModal({ open: true, folder });
  };

  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (folderBusy) return;
    const name = folderName.trim();
    if (!name) {
      setFolderModalError('Vui lòng nhập tên folder phân tích.');
      return;
    }
    setFolderBusy(true);
    setFolderModalError('');
    try {
      const target = folderModal.folder;
      const saved = await saveVocabAnalysisFolder({
        ...(target ? { id: target.id } : {}),
        name,
      });
      setFolders((prev) =>
        target ? prev.map((folder) => (folder.id === saved.id ? saved : folder)) : [...prev, saved]
      );
      setFolderModal({ open: false, folder: null });
    } catch (err) {
      setFolderModalError(errorMessage(err, 'Không lưu được folder phân tích.'));
    } finally {
      setFolderBusy(false);
    }
  };

  const handleDeleteFolder = async () => {
    if (!deleteFolderTarget || busyAction) return;
    setBusyAction(true);
    setActionError('');
    try {
      const target = deleteFolderTarget;
      await deleteVocabAnalysisFolder(target.id);
      setFolders((prev) => prev.filter((folder) => folder.id !== target.id));
      setSets((prev) =>
        prev.map((set) => (set.folderId === target.id ? { ...set, folderId: null } : set))
      );
      if (activeFolderId === target.id) setActiveFolderId(null);
      setDeleteFolderTarget(null);
    } catch (err) {
      setActionError(errorMessage(err, 'Không xóa được folder phân tích.'));
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteSet = async () => {
    if (!deleteSetTarget || busyAction) return;
    setBusyAction(true);
    setActionError('');
    try {
      const target = deleteSetTarget;
      await deleteVocabAnalysisSet(target.id);
      setSets((prev) => prev.filter((set) => set.id !== target.id));
      if (selectedSetId === target.id) {
        detailSeqRef.current += 1;
        setSelectedSetId(null);
        setDetail(null);
        setDetailError('');
        setAnalysisError('');
        setDetailLoading(false);
        setProgress(null);
      }
      setDeleteSetTarget(null);
    } catch (err) {
      setActionError(errorMessage(err, 'Không xóa được bài phân tích.'));
    } finally {
      setBusyAction(false);
    }
  };

  const runAnalysis = useCallback(
    async (base: VocabAnalysisSetDetail, indexes: number[], reset: boolean) => {
      if (indexes.length === 0 || analyzingRef.current) return;
      analyzingRef.current = true;
      setAnalyzing(true);
      setAnalysisError('');
      setProgress({ done: 0, total: indexes.length });
      let current = base;
      try {
        for (let start = 0; start < indexes.length; start += VOCAB_ANALYSIS_BATCH_SIZE) {
          const batch = indexes.slice(start, start + VOCAB_ANALYSIS_BATCH_SIZE);
          const saved = await analyzeVocabAnalysisSet(current.id, batch, reset);
          current = saved;
          setDetail(saved);
          upsertSetMetadata(saved);
          setProgress({
            done: Math.min(start + batch.length, indexes.length),
            total: indexes.length,
          });
        }
      } catch (err) {
        setAnalysisError(
          errorMessage(
            err,
            'Không phân tích được từ vựng lúc này. Thử lại sau ít phút.'
          )
        );
      } finally {
        analyzingRef.current = false;
        setAnalyzing(false);
        setProgress(null);
      }
    },
    [upsertSetMetadata]
  );

  const openSet = useCallback(
    async (set: VocabAnalysisSet) => {
      detailSeqRef.current += 1;
      const seq = detailSeqRef.current;
      analyzingRef.current = false;
      setSelectedSetId(set.id);
      setDetail(null);
      setDetailLoading(true);
      setDetailError('');
      setAnalysisError('');
      setAnalyzing(false);
      setProgress(null);
      try {
        const full = await fetchVocabAnalysisSet(set.id);
        if (seq !== detailSeqRef.current) return;
        setDetail(full);
        upsertSetMetadata(full);
      } catch (err) {
        if (seq !== detailSeqRef.current) return;
        setDetailError(errorMessage(err, 'Không tải được bài phân tích.'));
      } finally {
        if (seq === detailSeqRef.current) setDetailLoading(false);
      }
    },
    [upsertSetMetadata]
  );

  const closeDetail = useCallback(() => {
    if (analyzingRef.current) return;
    detailSeqRef.current += 1;
    setSelectedSetId(null);
    setDetail(null);
    setDetailError('');
    setAnalysisError('');
    setDetailLoading(false);
    setProgress(null);
  }, []);

  const handleSaveSet = useCallback(
    async (input: {
      id?: string;
      folderId: string | null;
      name: string;
      model: string;
      sources: VocabAnalysisSource[];
    }): Promise<VocabAnalysisSetDetail> => {
      const editorInitial = setEditor.initial;
      const saved = await saveVocabAnalysisSet(input);
      setActionError('');
      upsertSetMetadata(saved);
      const selectionChanged =
        !editorInitial ||
        sourcesSignature(input.sources) !== sourcesSignature(editorInitial.sources);
      if (selectionChanged) {
        detailSeqRef.current += 1;
        setSelectedSetId(saved.id);
        setDetail(saved);
        setDetailLoading(false);
        setDetailError('');
        setAnalysisError('');
        setProgress(null);
        const missing = saved.entries
          .map((entry, index) => (entry.analysis ? -1 : index))
          .filter((index) => index >= 0);
        if (missing.length > 0) void runAnalysis(saved, missing, false);
      } else if (selectedSetId === saved.id) {
        setDetail(saved);
      }
      return saved;
    },
    [setEditor.initial, selectedSetId, upsertSetMetadata, runAnalysis]
  );

  if (!user) {
    return (
      <section className="vocab-analysis-view">
        <div className="home-hero">
          <div>
            <h1>🔍 Phân tích từ vựng</h1>
            <p className="subtitle">
              Tạo folder và bài phân tích từ vựng từ một hoặc nhiều bài học, AI phân tích cấu
              tạo từng từ và gợi ý từ tương đồng; kết quả được lưu lại để mở xem bất cứ lúc
              nào.
            </p>
          </div>
        </div>
        <div className="empty-state-card">
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>
            Đăng nhập để dùng Phân tích từ vựng
          </h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            Bạn cần đăng nhập để tạo folder, chọn từ vựng từ các bài học và lưu kết quả phân
            tích vào thư viện.
          </p>
          <AppButton type="button" className="btn btn-primary" onClick={onRequestLogin}>
            👤 Đăng nhập
          </AppButton>
        </div>
      </section>
    );
  }

  const folderOptions = folders;
  const openCreateSet = (folderId: string | null) =>
    setSetEditor({ open: true, folderId, initial: null });
  const openEditSet = (set: VocabAnalysisSet) =>
    setSetEditor({ open: true, folderId: set.folderId, initial: set });

  const renderSetGrid = (list: VocabAnalysisSet[]) => (
    <div className="vocab-analysis-set-grid">
      {list.map((set) => (
        <VocabAnalysisSetWidget
          key={set.id}
          set={set}
          onOpen={(item) => void openSet(item)}
          onEdit={openEditSet}
          onDelete={(item) => setDeleteSetTarget(item)}
        />
      ))}
    </div>
  );

  const missingIndexes = detail
    ? detail.entries
        .map((entry, index) => (entry.analysis ? -1 : index))
        .filter((index) => index >= 0)
    : [];
  const allIndexes = detail ? detail.entries.map((_, index) => index) : [];
  const detailFolder = detail?.folderId
    ? folders.find((folder) => folder.id === detail.folderId) || null
    : null;
  const detailSourceNames = detail ? sourceNamesOf(detail) : [];
  const detailAnalyzed = detail ? detail.analyzedCount : 0;
  const detailTotal = detail ? detail.wordCount : 0;

  const renderDetail = () => (
    <>
      {detailLoading && (
        <div className="empty-state-card">⏳ Đang tải bài phân tích…</div>
      )}
      {!detailLoading && !detail && (
        <>
          <div className="home-hero">
            <div>
              <button type="button" className="vocab-analysis-back-link" onClick={closeDetail}>
                ← Thư viện phân tích từ vựng
              </button>
              <h1>🔍 Bài phân tích</h1>
            </div>
          </div>
          {detailError && (
            <Alert severity="error" onClose={() => setDetailError('')}>
              {detailError}
            </Alert>
          )}
        </>
      )}
      {!detailLoading && detail && (
        <>
          <div className="home-hero">
            <div>
              <button
                type="button"
                className="vocab-analysis-back-link"
                onClick={closeDetail}
                disabled={analyzing}
              >
                {detailFolder
                  ? `← Folder ${detailFolder.name}`
                  : '← Thư viện phân tích từ vựng'}
              </button>
              <h1>🔍 {detail.name}</h1>
              <p className="subtitle">
                {detailTotal} từ • Đã phân tích {detailAnalyzed}/{detailTotal} từ
                {detail.generatedModel || detail.model
                  ? ` • 🤖 ${detail.generatedModel || detail.model}`
                  : ''}
                {detail.generatedAt
                  ? ` • Cập nhật ${formatDateTime(detail.generatedAt)}`
                  : ''}
              </p>
              <p className="subtitle">
                📚 Nguồn:{' '}
                {detailSourceNames.length > 0
                  ? detailSourceNames.join(', ')
                  : `${detail.sources.length} bài học`}
              </p>
            </div>
            <div className="my-lessons-actions">
              {missingIndexes.length > 0 ? (
                <AppButton
                  type="button"
                  className="btn btn-primary"
                  disabled={analyzing}
                  onClick={() => void runAnalysis(detail, missingIndexes, false)}
                >
                  {analyzing
                    ? '⏳ Đang phân tích…'
                    : detailAnalyzed > 0
                      ? `✨ Phân tích tiếp ${missingIndexes.length} từ`
                      : `✨ Phân tích cả bài (${missingIndexes.length} từ)`}
                </AppButton>
              ) : null}
              {detailAnalyzed > 0 && (
                <AppButton
                  type="button"
                  className={missingIndexes.length > 0 ? 'btn' : 'btn btn-primary'}
                  disabled={analyzing}
                  onClick={() => void runAnalysis(detail, allIndexes, true)}
                >
                  {analyzing ? '⏳ Đang phân tích…' : '🔄 Phân tích lại'}
                </AppButton>
              )}
              <AppButton
                type="button"
                className="btn"
                disabled={analyzing}
                onClick={() => openEditSet(detail)}
              >
                ✏️ Sửa
              </AppButton>
              <AppButton
                type="button"
                className="btn btn-danger"
                disabled={analyzing}
                onClick={() => setDeleteSetTarget(detail)}
              >
                🗑️ Xóa
              </AppButton>
            </div>
          </div>

          {actionError && (
            <div className="auth-message error" role="alert">
              {actionError}
            </div>
          )}

          {analyzing && progress && (
            <p className="vocab-analysis-progress" role="status">
              Đang phân tích {progress.done} / {progress.total} từ… (lưu dần vào thư viện)
            </p>
          )}
          {analysisError && (
            <Alert severity="error" onClose={() => setAnalysisError('')}>
              {analysisError}
            </Alert>
          )}
          {!analyzing && !analysisError && detailTotal > 0 && detailAnalyzed < detailTotal && (
            <p className="vocab-analysis-count">
              Còn {detailTotal - detailAnalyzed} từ chưa có kết quả. Bấm “Phân tích tiếp” để AI
              phân tích nốt; kết quả đã có được giữ nguyên.
            </p>
          )}

          <div className="vocab-analysis-grid">
            {detail.entries.map((entry, index) => (
              <VocabAnalysisCard key={`${index}-${entry.hanzi}`} entry={entry} />
            ))}
          </div>
        </>
      )}
    </>
  );

  const renderFolderView = () => {
    if (!activeFolder) return null;
    const folderSets = setsByFolder.get(activeFolder.id) || [];
    return (
      <>
        <div className="home-hero">
          <div>
            <button
              type="button"
              className="vocab-analysis-back-link"
              onClick={() => setActiveFolderId(null)}
            >
              ← Thư viện phân tích từ vựng
            </button>
            <h1>📁 {activeFolder.name}</h1>
            <p className="subtitle">
              {folderSets.length} bài phân tích trong folder này. Bấm một bài để xem kết quả đã
              lưu (không gọi lại AI).
            </p>
          </div>
          <div className="my-lessons-actions">
            <AppButton
              type="button"
              className="btn btn-primary"
              onClick={() => openCreateSet(activeFolder.id)}
            >
              ➕ Tạo bài phân tích
            </AppButton>
            <AppButton
              type="button"
              className="btn"
              onClick={() => openRenameFolder(activeFolder)}
            >
              ✏️ Đổi tên
            </AppButton>
            <AppButton
              type="button"
              className="btn btn-danger"
              onClick={() => setDeleteFolderTarget(activeFolder)}
            >
              🗑️ Xóa folder
            </AppButton>
          </div>
        </div>

        {actionError && (
          <div className="auth-message error" role="alert">
            {actionError}
          </div>
        )}
        {error && (
          <div className="info-banner warn">
            <span>
              ⚠️ Không tải được thư viện phân tích: {error}. Nếu đây là lần đầu dùng, hãy chạy
              file <code>supabase-vocab-analysis-library.sql</code> trong Supabase SQL Editor.
            </span>
          </div>
        )}

        {folderSets.length > 0 ? (
          renderSetGrid(folderSets)
        ) : (
          <div className="empty-state-card">
            <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Folder trống</h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
              Tạo bài phân tích trong folder này để chọn từ vựng từ một hoặc nhiều bài học và
              lưu kết quả AI vào thư viện.
            </p>
            <AppButton
              type="button"
              className="btn btn-primary"
              onClick={() => openCreateSet(activeFolder.id)}
            >
              ➕ Tạo bài phân tích
            </AppButton>
          </div>
        )}
      </>
    );
  };

  const renderLibraryRoot = () => (
    <>
      <div className="home-hero">
        <div>
          <h1>🔍 Phân tích từ vựng</h1>
          <p className="subtitle">
            {folders.length > 0 || sets.length > 0
              ? `Bạn có ${folders.length} folder và ${sets.length} bài phân tích. Tạo folder → tạo bài phân tích → chọn từ từ một hoặc nhiều bài từ vựng; AI phân tích cấu tạo và từ tương đồng, kết quả được lưu vào cơ sở dữ liệu để mở xem lại bất cứ lúc nào.`
              : 'Tạo folder và bài phân tích từ vựng: chọn từ từ một hoặc nhiều bài học từ vựng, chọn model AI; khi lưu, AI phân tích cấu tạo từng từ và gợi ý từ tương đồng, kết quả được lưu lại cho lần sau.'}
          </p>
        </div>
        <div className="my-lessons-actions">
          <AppButton
            type="button"
            className="btn btn-primary"
            onClick={() => openCreateSet(null)}
          >
            ➕ Tạo bài phân tích
          </AppButton>
          <AppButton type="button" className="btn" onClick={openCreateFolder}>
            📁 Tạo folder
          </AppButton>
        </div>
      </div>

      {actionError && (
        <div className="auth-message error" role="alert">
          {actionError}
        </div>
      )}
      {error && (
        <div className="info-banner warn">
          <span>
            ⚠️ Không tải được thư viện phân tích: {error}. Nếu đây là lần đầu dùng, hãy chạy file{' '}
            <code>supabase-vocab-analysis-library.sql</code> trong Supabase SQL Editor.
          </span>
        </div>
      )}

      {loading && folders.length === 0 && sets.length === 0 && (
        <p className="vocab-analysis-hint">⏳ Đang tải thư viện phân tích từ vựng…</p>
      )}

      {!error && !loading && folders.length === 0 && sets.length === 0 && (
        <div className="empty-state-card folder-empty-card">
          <div className="folder-empty-icon" aria-hidden="true">
            🔍
          </div>
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>
            Chưa có bài phân tích nào
          </h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            Tạo folder phân tích để sắp xếp, rồi tạo bài phân tích đầu tiên bên trong (hoặc tạo
            bài phân tích chưa xếp folder). Chọn từ vựng từ một hoặc nhiều bài học — AI sẽ phân
            tích và lưu kết quả.
          </p>
          <div
            style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}
          >
            <AppButton type="button" className="btn btn-primary" onClick={openCreateFolder}>
              📁 Tạo folder
            </AppButton>
            <AppButton
              type="button"
              className="btn"
              onClick={() => openCreateSet(null)}
            >
              ➕ Tạo bài phân tích
            </AppButton>
          </div>
        </div>
      )}

      {folders.length > 0 && (
        <section className="home-section">
          <div className="home-section-head">
            <h2>
              <span aria-hidden="true">📁</span> Folder phân tích
            </h2>
            <span className="home-section-count">{folders.length} folder</span>
          </div>
          <div className="folder-widget-grid">
            {folders.map((folder) => {
              const folderSets = setsByFolder.get(folder.id) || [];
              const samples = folderSets.slice(0, 2).map((set) => set.name);
              return (
                <button
                  key={folder.id}
                  type="button"
                  className="folder-widget"
                  onClick={() => setActiveFolderId(folder.id)}
                  title={`Mở folder "${folder.name}"`}
                >
                  <span className="folder-widget-icon" aria-hidden="true">
                    📁
                  </span>
                  <span className="folder-widget-body">
                    <span className="folder-widget-title">{folder.name}</span>
                    <span className="folder-widget-meta">
                      <strong>{folderSets.length}</strong> bài phân tích
                    </span>
                    {samples.length > 0 ? (
                      <span className="folder-widget-samples">
                        {samples.join(' • ')}
                        {folderSets.length > samples.length ? ' …' : ''}
                      </span>
                    ) : (
                      <span className="folder-widget-samples muted">Folder trống</span>
                    )}
                  </span>
                  <span className="lesson-widget-arrow" aria-hidden="true">
                    ›
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {uncategorizedSets.length > 0 && (
        <section className="home-section">
          <div className="home-section-head">
            <h2>
              <span aria-hidden="true">🔍</span> Bài phân tích chưa xếp folder
            </h2>
            <span className="home-section-count">{uncategorizedSets.length} bài phân tích</span>
          </div>
          {renderSetGrid(uncategorizedSets)}
        </section>
      )}
    </>
  );

  return (
    <section className="vocab-analysis-view">
      {selectedSetId ? renderDetail() : activeFolder ? renderFolderView() : renderLibraryRoot()}

      <AppDialog
        open={folderModal.open}
        onClose={() => {
          if (!folderBusy) setFolderModal({ open: false, folder: null });
        }}
        width={420}
        role="dialog"
        labelledBy="vocab-analysis-folder-modal-title"
      >
        <div className="modal-header">
          <h2
            id="vocab-analysis-folder-modal-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            {folderModal.folder ? '✏️ Đổi tên folder phân tích' : '📁 Tạo folder phân tích'}
          </h2>
          <button
            type="button"
            className="modal-close-btn"
            onClick={() => {
              if (!folderBusy) setFolderModal({ open: false, folder: null });
            }}
            title="Đóng"
            disabled={folderBusy}
          >
            ✕
          </button>
        </div>
        <form className="modal-body" onSubmit={handleSaveFolder}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label className="auth-label" htmlFor="vocab-analysis-folder-name">
              Tên folder phân tích
            </label>
            <AppTextField
              id="vocab-analysis-folder-name"
              fullWidth
              type="text"
              value={folderName}
              disabled={folderBusy}
              placeholder="vd: HSK2 — Từ ghép"
              slotProps={{ htmlInput: { maxLength: 80 } }}
              onChange={(e) => {
                setFolderName(e.target.value);
                if (folderModalError) setFolderModalError('');
              }}
            />
            {folderModalError && (
              <div className="auth-message error" role="alert">
                {folderModalError}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <AppButton
                type="button"
                className="btn"
                onClick={() => setFolderModal({ open: false, folder: null })}
                disabled={folderBusy}
              >
                Hủy
              </AppButton>
              <AppButton type="submit" className="btn btn-primary" disabled={folderBusy}>
                {folderBusy
                  ? '⏳ Đang lưu…'
                  : folderModal.folder
                    ? '💾 Lưu tên'
                    : '➕ Tạo folder'}
              </AppButton>
            </div>
          </div>
        </form>
      </AppDialog>

      <AppDialog
        open={Boolean(deleteFolderTarget)}
        onClose={() => {
          if (!busyAction) setDeleteFolderTarget(null);
        }}
        width={420}
        role="dialog"
        labelledBy="vocab-analysis-folder-delete-title"
      >
        <div className="modal-header">
          <h2
            id="vocab-analysis-folder-delete-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            🗑️ Xóa folder phân tích
          </h2>
        </div>
        <div className="modal-body">
          <p style={{ marginBottom: 14 }}>
            Xóa folder “{deleteFolderTarget?.name}”? Các bài phân tích bên trong{' '}
            <strong>không bị xóa</strong> — chúng sẽ chuyển về mục “Bài phân tích chưa xếp
            folder”.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <AppButton
              type="button"
              className="btn"
              onClick={() => setDeleteFolderTarget(null)}
              disabled={busyAction}
            >
              Hủy
            </AppButton>
            <AppButton
              type="button"
              className="btn btn-danger-solid"
              onClick={handleDeleteFolder}
              disabled={busyAction}
            >
              {busyAction ? '⏳ Đang xóa…' : '🗑️ Xóa folder'}
            </AppButton>
          </div>
        </div>
      </AppDialog>

      <AppDialog
        open={Boolean(deleteSetTarget)}
        onClose={() => {
          if (!busyAction) setDeleteSetTarget(null);
        }}
        width={420}
        role="dialog"
        labelledBy="vocab-analysis-set-delete-title"
      >
        <div className="modal-header">
          <h2
            id="vocab-analysis-set-delete-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            🗑️ Xóa bài phân tích
          </h2>
        </div>
        <div className="modal-body">
          <p style={{ marginBottom: 14 }}>
            Xóa bài phân tích “{deleteSetTarget?.name}” cùng toàn bộ kết quả AI đã lưu? Hành
            động này không hoàn tác được.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <AppButton
              type="button"
              className="btn"
              onClick={() => setDeleteSetTarget(null)}
              disabled={busyAction}
            >
              Hủy
            </AppButton>
            <AppButton
              type="button"
              className="btn btn-danger-solid"
              onClick={handleDeleteSet}
              disabled={busyAction}
            >
              {busyAction ? '⏳ Đang xóa…' : '🗑️ Xóa bài phân tích'}
            </AppButton>
          </div>
        </div>
      </AppDialog>

      <VocabAnalysisSetEditorModal
        open={setEditor.open}
        folderId={setEditor.folderId}
        folders={folderOptions}
        lessons={lessons}
        initial={setEditor.initial}
        onCancel={() => setSetEditor({ open: false, folderId: null, initial: null })}
        onSave={handleSaveSet}
      />
    </section>
  );
};
