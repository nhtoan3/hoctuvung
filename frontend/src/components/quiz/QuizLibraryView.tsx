import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthUser, QuizFolder, QuizQuestionType, QuizSet } from '../../types';
import {
  deleteQuizFolder,
  deleteQuizSet,
  fetchQuizLibrary,
  saveQuizFolder,
  saveQuizSet,
} from '../../utils/apiClient';
import { AppButton } from '../../ui/AppButton';
import { AppDialog } from '../../ui/AppDialog';
import { AppTextField } from '../../ui/AppTextField';
import { QuizSetEditorModal, quizTypeShortLabel } from './QuizSetEditorModal';
import { PageHeader } from '../PageHeader';

interface QuizLibraryViewProps {
  user: AuthUser;
  /** Đang tạo lượt làm cho một bài quiz (do màn cha xử lý). */
  busyStarting: boolean;
  onStartSet: (set: QuizSet) => void;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

const QuizSetWidget: React.FC<{
  set: QuizSet;
  busyStarting: boolean;
  onStart: (set: QuizSet) => void;
  onEdit: (set: QuizSet) => void;
  onDelete: (set: QuizSet) => void;
}> = ({ set, busyStarting, onStart, onEdit, onDelete }) => {
  return (
    <div className="quiz-set-card">
      <button
        type="button"
        className="my-lesson-widget"
        disabled={busyStarting}
        onClick={() => onStart(set)}
        title={`Bắt đầu làm bài quiz "${set.name}"`}
      >
        <span className="my-lesson-widget-head">
          <span className="lesson-widget-icon" aria-hidden="true">
            🎯
          </span>
          <span className="my-lesson-widget-heading">
            <span className="lesson-widget-title">{set.name}</span>
            <span className="lesson-widget-meta">
              <strong>{set.questionCount}</strong> câu
              {set.types.includes('reading') ? ' + 1 đoạn đọc hiểu' : ''}
              {set.types.length > 1 ? ` • ${set.types.length} dạng` : ''}
            </span>
          </span>
          <span className="lesson-widget-arrow" aria-hidden="true">
            ›
          </span>
        </span>

        <span className="quiz-set-types">
          {set.types.map((type) => (
            <span className="quiz-set-type-badge" key={type}>
              {quizTypeShortLabel(type)}
            </span>
          ))}
        </span>

        <span className="my-lesson-widget-author">
          {set.hasQuestions ? (
            <>
              <span aria-hidden="true">▶</span> Bấm để làm{set.model ? ` • 🤖 ${set.model}` : ''}
            </>
          ) : (
            <>⏳ Chưa soạn câu hỏi — bấm để AI soạn lần đầu</>
          )}
        </span>
      </button>
      <div className="quiz-set-card-actions">
        <button type="button" className="quiz-set-action-btn" onClick={() => onEdit(set)}>
          ✏️ Sửa
        </button>
        <button
          type="button"
          className="quiz-set-action-btn danger"
          onClick={() => onDelete(set)}
        >
          🗑️ Xóa
        </button>
      </div>
    </div>
  );
};

/**
 * Thư viện quiz tổng hợp kiểu "Bài học của tôi": folder quiz + bài quiz đã
 * soạn sẵn bộ câu hỏi (cấu hình + snapshot lưu trong bảng quiz_sets). Bấm bài
 * quiz sẽ tạo một lượt làm mới từ bộ câu hỏi đã lưu ở màn hình cha.
 */
export const QuizLibraryView: React.FC<QuizLibraryViewProps> = ({
  user,
  busyStarting,
  onStartSet,
}) => {
  const [folders, setFolders] = useState<QuizFolder[]>([]);
  const [sets, setSets] = useState<QuizSet[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);

  const [folderModal, setFolderModal] = useState<{
    open: boolean;
    folder: QuizFolder | null;
  }>({ open: false, folder: null });
  const [folderName, setFolderName] = useState('');
  const [folderModalError, setFolderModalError] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);

  const [deleteFolderTarget, setDeleteFolderTarget] = useState<QuizFolder | null>(null);
  const [deleteSetTarget, setDeleteSetTarget] = useState<QuizSet | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const [setEditor, setSetEditor] = useState<{
    open: boolean;
    folderId: string | null;
    initial: QuizSet | null;
  }>({ open: false, folderId: null, initial: null });

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchQuizLibrary();
      setFolders(data.folders);
      setSets(data.sets);
      setError('');
    } catch (err) {
      setFolders([]);
      setSets([]);
      setError(errorMessage(err, 'Không tải được thư viện quiz.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary, user.id]);

  const activeFolder = useMemo(
    () => (activeFolderId ? folders.find((folder) => folder.id === activeFolderId) || null : null),
    [folders, activeFolderId]
  );

  const setsByFolder = useMemo(() => {
    const map = new Map<string, QuizSet[]>();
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

  const openRenameFolder = (folder: QuizFolder) => {
    setFolderName(folder.name);
    setFolderModalError('');
    setFolderModal({ open: true, folder });
  };

  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (folderBusy) return;
    const name = folderName.trim();
    if (!name) {
      setFolderModalError('Vui lòng nhập tên folder quiz.');
      return;
    }
    setFolderBusy(true);
    setFolderModalError('');
    try {
      const target = folderModal.folder;
      const saved = await saveQuizFolder({ ...(target ? { id: target.id } : {}), name });
      setFolders((prev) =>
        target ? prev.map((folder) => (folder.id === saved.id ? saved : folder)) : [...prev, saved]
      );
      setFolderModal({ open: false, folder: null });
    } catch (err) {
      setFolderModalError(errorMessage(err, 'Không lưu được folder quiz.'));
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
      await deleteQuizFolder(target.id);
      setFolders((prev) => prev.filter((folder) => folder.id !== target.id));
      setSets((prev) =>
        prev.map((set) =>
          set.folderId === target.id ? { ...set, folderId: null } : set
        )
      );
      if (activeFolderId === target.id) setActiveFolderId(null);
      setDeleteFolderTarget(null);
    } catch (err) {
      setActionError(errorMessage(err, 'Không xóa được folder quiz.'));
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveSet = async (input: {
    id?: string;
    folderId: string | null;
    name: string;
    types: QuizQuestionType[];
    questionCount: number;
    model: string;
  }) => {
    const saved = await saveQuizSet(input);
    setSets((prev) => {
      const exists = prev.some((set) => set.id === saved.id);
      return exists ? prev.map((set) => (set.id === saved.id ? saved : set)) : [...prev, saved];
    });
    setActionError('');
  };

  const handleDeleteSet = async () => {
    if (!deleteSetTarget || busyAction) return;
    setBusyAction(true);
    setActionError('');
    try {
      const target = deleteSetTarget;
      await deleteQuizSet(target.id);
      setSets((prev) => prev.filter((set) => set.id !== target.id));
      setDeleteSetTarget(null);
    } catch (err) {
      setActionError(errorMessage(err, 'Không xóa được bài quiz.'));
    } finally {
      setBusyAction(false);
    }
  };

  const renderSetGrid = (list: QuizSet[]) => (
    <div className="quiz-set-grid">
      {list.map((set) => (
        <QuizSetWidget
          key={set.id}
          set={set}
          busyStarting={busyStarting}
          onStart={onStartSet}
          onEdit={(item) => setSetEditor({ open: true, folderId: item.folderId, initial: item })}
          onDelete={(item) => setDeleteSetTarget(item)}
        />
      ))}
    </div>
  );

  return (
    <div className="my-lessons-view">
      {activeFolder ? (
        <>
          <div className="quiz-folder-head">
            <button
              type="button"
              className="quiz-back-link"
              onClick={() => setActiveFolderId(null)}
            >
              ← Thư viện quiz
            </button>
            <PageHeader
              className="home-hero"
              title={
                <>
                  <span aria-hidden="true">📁</span> {activeFolder.name}
                </>
              }
              subtitle={`${(setsByFolder.get(activeFolder.id) || []).length} bài quiz trong folder này. Bấm một bài quiz để làm ngay.`}
              actions={
                <div className="my-lessons-actions">
                  <AppButton
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      setSetEditor({ open: true, folderId: activeFolder.id, initial: null })
                    }
                  >
                    ➕ Tạo bài quiz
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
              }
            />
          </div>

          {actionError && (
            <div className="auth-message error" role="alert">
              {actionError}
            </div>
          )}
          {error && (
            <div className="info-banner warn">
              <span>
                ⚠️ Không tải được thư viện quiz: {error}. Nếu đây là lần đầu dùng folder/bài quiz, hãy
                chạy các file <code>supabase-quiz-library.sql</code> và{' '}
                <code>supabase-quiz-set-questions.sql</code> trong Supabase SQL Editor.
              </span>
            </div>
          )}

          {(setsByFolder.get(activeFolder.id) || []).length > 0 ? (
            renderSetGrid(setsByFolder.get(activeFolder.id) || [])
          ) : (
            <div className="empty-state-card">
              <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Folder trống</h2>
              <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
                Tạo bài quiz trong folder này để chọn các dạng câu hỏi; AI sẽ soạn sẵn câu hỏi khi
                bạn lưu để lần sau bấm vào làm ngay.
              </p>
              <AppButton
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  setSetEditor({ open: true, folderId: activeFolder.id, initial: null })
                }
              >
                ➕ Tạo bài quiz
              </AppButton>
            </div>
          )}
        </>
      ) : (
        <>
          <PageHeader
            className="home-hero"
            title="🎯 Quiz tổng hợp"
            subtitle={
              folders.length > 0 || sets.length > 0
                ? `Bạn có ${folders.length} folder và ${sets.length} bài quiz. Tạo folder → tạo bài quiz → chọn dạng câu hỏi, bấm lưu để AI soạn sẵn câu hỏi; lần sau chỉ cần bấm vào bài quiz để làm.`
                : 'Tạo folder quiz và các bài quiz: chọn dạng câu hỏi (trắc nghiệm, sắp xếp câu, đoạn văn đọc hiểu, tự luận dịch Hán ↔ Nghĩa), số câu và model AI. Khi lưu, AI soạn sẵn toàn bộ câu hỏi và lưu lại để lần sau bấm vào là làm được ngay.'
            }
            actions={
              <div className="my-lessons-actions">
                <AppButton
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setSetEditor({ open: true, folderId: null, initial: null })}
                >
                  ➕ Tạo bài quiz
                </AppButton>
                <AppButton type="button" className="btn" onClick={openCreateFolder}>
                  📁 Tạo folder
                </AppButton>
              </div>
            }
          />

          {actionError && (
            <div className="auth-message error" role="alert">
              {actionError}
            </div>
          )}
          {error && (
            <div className="info-banner warn">
              <span>
                ⚠️ Không tải được thư viện quiz: {error}. Nếu đây là lần đầu dùng folder/bài quiz, hãy
                chạy các file <code>supabase-quiz-library.sql</code> và{' '}
                <code>supabase-quiz-set-questions.sql</code> trong Supabase SQL Editor.
              </span>
            </div>
          )}

          {loading && folders.length === 0 && sets.length === 0 && (
            <p className="quiz-hint">⏳ Đang tải thư viện quiz…</p>
          )}

          {!error && !loading && folders.length === 0 && sets.length === 0 && (
            <div className="empty-state-card folder-empty-card">
              <div className="folder-empty-icon" aria-hidden="true">
                🎯
              </div>
              <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Chưa có bài quiz nào</h2>
              <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
                Tạo folder quiz để sắp xếp, rồi tạo bài quiz đầu tiên bên trong (hoặc tạo bài quiz
                chưa xếp folder). AI sẽ soạn sẵn câu hỏi khi bạn lưu bài quiz.
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <AppButton type="button" className="btn btn-primary" onClick={openCreateFolder}>
                  📁 Tạo folder
                </AppButton>
                <AppButton
                  type="button"
                  className="btn"
                  onClick={() => setSetEditor({ open: true, folderId: null, initial: null })}
                >
                  ➕ Tạo bài quiz
                </AppButton>
              </div>
            </div>
          )}

          {folders.length > 0 && (
            <section className="home-section">
              <div className="home-section-head">
                <h2>
                  <span aria-hidden="true">📁</span> Folder quiz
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
                          <strong>{folderSets.length}</strong> bài quiz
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
                  <span aria-hidden="true">🎯</span> Bài quiz chưa xếp folder
                </h2>
                <span className="home-section-count">{uncategorizedSets.length} bài quiz</span>
              </div>
              {renderSetGrid(uncategorizedSets)}
            </section>
          )}
        </>
      )}

      <AppDialog
        open={folderModal.open}
        onClose={() => {
          if (!folderBusy) setFolderModal({ open: false, folder: null });
        }}
        width={420}
        role="dialog"
        labelledBy="quiz-folder-modal-title"
      >
        <div className="modal-header">
          <h2
            id="quiz-folder-modal-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            {folderModal.folder ? '✏️ Đổi tên folder quiz' : '📁 Tạo folder quiz'}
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
            <label className="auth-label" htmlFor="quiz-folder-name">
              Tên folder quiz
            </label>
            <AppTextField
              id="quiz-folder-name"
              fullWidth
              type="text"
              value={folderName}
              disabled={folderBusy}
              placeholder="vd: Ôn tập cuối tuần"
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
                {folderBusy ? '⏳ Đang lưu…' : folderModal.folder ? '💾 Lưu tên' : '➕ Tạo folder'}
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
        labelledBy="quiz-folder-delete-title"
      >
        <div className="modal-header">
          <h2
            id="quiz-folder-delete-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            🗑️ Xóa folder quiz
          </h2>
        </div>
        <div className="modal-body">
          <p style={{ marginBottom: 14 }}>
            Xóa folder “{deleteFolderTarget?.name}”? Các bài quiz bên trong <strong>không bị xóa</strong>{' '}
            — chúng sẽ chuyển về mục “Bài quiz chưa xếp folder”.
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
        labelledBy="quiz-set-delete-title"
      >
        <div className="modal-header">
          <h2
            id="quiz-set-delete-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            🗑️ Xóa bài quiz
          </h2>
        </div>
        <div className="modal-body">
          <p style={{ marginBottom: 14 }}>
            Xóa bài quiz “{deleteSetTarget?.name}”? Lịch sử các lượt đã làm vẫn được giữ nguyên.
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
              {busyAction ? '⏳ Đang xóa…' : '🗑️ Xóa bài quiz'}
            </AppButton>
          </div>
        </div>
      </AppDialog>

      <QuizSetEditorModal
        open={setEditor.open}
        folderId={setEditor.folderId}
        folderName={
          setEditor.folderId
            ? folders.find((folder) => folder.id === setEditor.folderId)?.name
            : undefined
        }
        initial={setEditor.initial}
        onCancel={() => setSetEditor({ open: false, folderId: null, initial: null })}
        onSave={handleSaveSet}
      />
    </div>
  );
};
