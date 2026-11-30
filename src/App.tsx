import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AppTab, AudioMode, Lesson, ParsedVocabRow, VocabItem, VocabStatus } from './types';
import { DEFAULT_LESSONS } from './data/defaultLessons';
import { AUDIO_MODES, playChineseAudio } from './utils/audio';
import { TableView } from './components/TableView';
import { FlashcardView } from './components/FlashcardView';
import { QuizView } from './components/QuizView';
import { StrokeOrderModal } from './components/StrokeOrderModal';
import { ImportModal } from './components/ImportModal';
import { SupabaseModal } from './components/SupabaseModal';
import {
  deleteLessonFromSupabase,
  fetchLessonsFromSupabase,
  getSupabaseClient,
  syncAllLessonsToSupabase,
  upsertLessonToSupabase,
} from './utils/supabaseClient';

const LESSONS_STORAGE_KEY = 'tuvung_app_lessons_v1';
const ACTIVE_LESSON_KEY = 'tuvung_app_active_lesson_v1';

function loadInitialLessons(): Lesson[] {
  try {
    const raw = localStorage.getItem(LESSONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_LESSONS;
}

export function App() {
  const [lessons, setLessons] = useState<Lesson[]>(loadInitialLessons);
  const [activeLessonId, setActiveLessonId] = useState<string>(() => {
    const saved = localStorage.getItem(ACTIVE_LESSON_KEY);
    const initial = loadInitialLessons();
    if (saved && initial.some((l) => l.id === saved)) return saved;
    return initial[0]?.id || '';
  });

  const [currentTab, setCurrentTab] = useState<AppTab>('table');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [audioMode, setAudioMode] = useState<AudioMode>(0);
  const [speakingId, setSpeakingId] = useState<number | null>(null);

  const [strokeModalItem, setStrokeModalItem] = useState<VocabItem | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [supabaseModalOpen, setSupabaseModalOpen] = useState(false);
  const [supabaseConnected, setSupabaseConnected] = useState<boolean>(() => Boolean(getSupabaseClient()));
  const [syncError, setSyncError] = useState<string>('');
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const reportSyncError = useCallback((err: unknown) => {
    let msg = '';
    if (err instanceof Error) {
      msg = err.message;
    } else if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      msg = [e.message, e.details, e.hint, e.code ? `(code: ${e.code})` : '']
        .filter(Boolean)
        .join(' — ') || JSON.stringify(err);
    } else {
      msg = String(err);
    }
    setSyncError(`Lỗi đồng bộ Supabase: ${msg}`);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LESSONS_STORAGE_KEY, JSON.stringify(lessons));
    } catch {
      // ignore
    }
  }, [lessons]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_LESSON_KEY, activeLessonId);
    } catch {
      // ignore
    }
  }, [activeLessonId]);

  useEffect(() => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = () => {};
    }
  }, []);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    fetchLessonsFromSupabase()
      .then((cloudLessons) => {
        if (cloudLessons.length > 0) {
          setLessons(cloudLessons);
          setActiveLessonId((prev) =>
            cloudLessons.some((l) => l.id === prev) ? prev : cloudLessons[0].id
          );
        } else {
          syncAllLessonsToSupabase(lessons).catch(reportSyncError);
        }
        setSupabaseConnected(true);
        setSyncError('');
      })
      .catch((err) => {
        setSupabaseConnected(false);
        reportSyncError(err);
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const activeLesson = lessons.find((l) => l.id === activeLessonId) || lessons[0];
  const items = activeLesson?.items || [];

  const total = items.length;
  const learned = items.filter((i) => i.status === 2).length;
  const reviewing = items.filter((i) => i.status === 1).length;
  const learnedPct = total > 0 ? Math.round((learned / total) * 100) : 0;

  const handlePlayAudio = useCallback(
    (text: string, overrideRate?: number, itemId?: number) => {
      playChineseAudio(text, {
        speechRate,
        audioMode,
        overrideRate,
        onStart: () => {
          if (itemId !== undefined) setSpeakingId(itemId);
        },
        onEnd: () => {
          setSpeakingId(null);
        },
      });
    },
    [speechRate, audioMode]
  );

  const updateActiveLessonItems = useCallback(
    (updater: (prev: VocabItem[]) => VocabItem[]) => {
      setLessons((prev) =>
        prev.map((lesson) => {
          if (lesson.id !== activeLesson.id) return lesson;
          const updated = { ...lesson, items: updater(lesson.items) };
          upsertLessonToSupabase(updated)
            .then(() => setSyncError(''))
            .catch(reportSyncError);
          return updated;
        })
      );
    },
    [activeLesson?.id]
  );

  const handleCycleStatus = useCallback(
    (id: number) => {
      updateActiveLessonItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: ((item.status + 1) % 3) as VocabStatus } : item
        )
      );
    },
    [updateActiveLessonItems]
  );

  const handleSetStatus = useCallback(
    (id: number, status: VocabStatus) => {
      updateActiveLessonItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status } : item))
      );
    },
    [updateActiveLessonItems]
  );

  const handleDeleteWord = useCallback(
    (id: number) => {
      updateActiveLessonItems((prev) => prev.filter((item) => item.id !== id));
    },
    [updateActiveLessonItems]
  );

  const handleSaveImportedRows = (rows: ParsedVocabRow[], mode: 'append' | 'replace') => {
    updateActiveLessonItems((prev) => {
      const base = mode === 'replace' ? [] : prev;
      let nextId = base.reduce((max, item) => Math.max(max, item.id), 0) + 1;
      const newItems: VocabItem[] = rows.map((r) => ({
        id: nextId++,
        hanzi: r.hanzi,
        pinyin: r.pinyin,
        meaning: r.meaning,
        radicals: r.radicals,
        status: 0,
      }));
      return [...base, ...newItems];
    });
  };

  const handleCreateLesson = () => {
    const name = window.prompt('Nhập tên bài học mới (vd: Bài 5 - Mua sắm):');
    if (!name || !name.trim()) return;
    const newLesson: Lesson = {
      id: `lesson-${Date.now()}`,
      name: name.trim(),
      createdAt: Date.now(),
      items: [],
    };
    setLessons((prev) => [...prev, newLesson]);
    setActiveLessonId(newLesson.id);
    setCurrentTab('table');
    setImportModalOpen(true);
    upsertLessonToSupabase(newLesson)
      .then(() => setSyncError(''))
      .catch(reportSyncError);
  };

  const handleRenameLesson = () => {
    if (!activeLesson) return;
    const name = window.prompt('Đổi tên bài học:', activeLesson.name);
    if (!name || !name.trim()) return;
    setLessons((prev) =>
      prev.map((l) => {
        if (l.id !== activeLesson.id) return l;
        const updated = { ...l, name: name.trim() };
        upsertLessonToSupabase(updated)
          .then(() => setSyncError(''))
          .catch(reportSyncError);
        return updated;
      })
    );
  };

  const handleDeleteLesson = () => {
    if (!activeLesson) return;
    if (lessons.length <= 1) {
      if (window.confirm(`Xóa toàn bộ từ vựng trong "${activeLesson.name}"?`)) {
        updateActiveLessonItems(() => []);
      }
      return;
    }
    if (window.confirm(`Bạn có chắc muốn xóa bài "${activeLesson.name}"?`)) {
      const deletedId = activeLesson.id;
      const remaining = lessons.filter((l) => l.id !== deletedId);
      setLessons(remaining);
      setActiveLessonId(remaining[0].id);
      deleteLessonFromSupabase(deletedId)
        .then(() => setSyncError(''))
        .catch(reportSyncError);
    }
  };

  const handleExportBackup = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      lessons,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tu-vung-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const importedLessons: Lesson[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.lessons)
          ? data.lessons
          : [];

      if (
        importedLessons.length === 0 ||
        !importedLessons.every((l) => typeof l.name === 'string' && Array.isArray(l.items))
      ) {
        alert('File backup không đúng định dạng.');
        return;
      }

      const replaceAll = window.confirm(
        `Tìm thấy ${importedLessons.length} bài học trong file backup.\n\nBấm OK để THAY THẾ toàn bộ danh sách hiện tại.\nBấm Cancel để GỘP THÊM vào danh sách hiện tại.`
      );

      if (replaceAll) {
        setLessons(importedLessons);
        setActiveLessonId(importedLessons[0].id);
      } else {
        const stamped = importedLessons.map((l, idx) => ({
          ...l,
          id: `lesson-${Date.now()}-${idx}`,
        }));
        setLessons((prev) => [...prev, ...stamped]);
        setActiveLessonId(stamped[0].id);
      }
    } catch {
      alert('Không thể đọc file JSON backup. Vui lòng kiểm tra lại file.');
    }
  };

  return (
    <div className="container">
      {/* App Brand Bar */}
      <div className="brand-bar">
        <div className="brand-logo" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="40" height="40">
            <rect width="64" height="64" rx="14" fill="#234E52" />
            <rect
              x="4"
              y="4"
              width="56"
              height="56"
              rx="10"
              fill="none"
              stroke="rgba(255,255,255,0.25)"
              strokeWidth="1.5"
            />
            <line
              x1="32"
              y1="6"
              x2="32"
              y2="58"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <line
              x1="6"
              y1="32"
              x2="58"
              y2="32"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <text
              x="32"
              y="44"
              textAnchor="middle"
              fontSize="34"
              fontWeight="700"
              fill="#FFFFFF"
              fontFamily="PingFang SC, Microsoft YaHei, sans-serif"
            >
              文
            </text>
          </svg>
        </div>
        <div className="brand-text">
          <div className="brand-title">Từ vựng tiếng Trung</div>
          <div className="brand-sub">Học theo bài • Bút thuận • Flashcard • Trắc nghiệm</div>
        </div>
      </div>

      {/* Lesson Selector Bar */}
      <div className="lesson-bar">
        <div className="lesson-bar-left">
          <span className="lesson-label">📚 Bài học:</span>
          <select
            className="lesson-select"
            value={activeLesson?.id || ''}
            onChange={(e) => setActiveLessonId(e.target.value)}
          >
            {lessons.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.items.length} từ)
              </option>
            ))}
          </select>
          <button className="btn" onClick={handleCreateLesson}>
            ➕ Tạo bài mới
          </button>
          <button className="btn" onClick={handleRenameLesson} title="Đổi tên bài học">
            ✏️ Đổi tên
          </button>
          <button className="btn btn-danger" onClick={handleDeleteLesson} title="Xóa bài học">
            🗑️ Xóa bài
          </button>
        </div>

        <div className="lesson-bar-right">
          <button
            className={`btn ${supabaseConnected ? 'active' : ''}`}
            onClick={() => setSupabaseModalOpen(true)}
            title="Cấu hình đồng bộ dữ liệu online với Supabase"
          >
            {supabaseConnected ? '☁️ Supabase: Đã kết nối' : '☁️ Kết nối Supabase'}
          </button>
          <button
            className="btn"
            onClick={handleExportBackup}
            title="Tải toàn bộ bài học thành file .json để lưu trữ hoặc chuyển máy"
          >
            💾 Xuất Backup
          </button>
          <button
            className="btn"
            onClick={() => backupInputRef.current?.click()}
            title="Khôi phục bài học từ file .json backup"
          >
            📂 Nhập Backup
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportBackup(f);
              e.target.value = '';
            }}
          />
          <button className="btn btn-primary" onClick={() => setImportModalOpen(true)}>
            📥 Thêm / Import Excel, Word, Nhập tay
          </button>
        </div>
      </div>

      {syncError && (
        <div
          style={{
            marginBottom: 12,
            padding: '10px 14px',
            background: 'var(--red-bg)',
            color: 'var(--red-text)',
            border: '1px solid var(--red-border)',
            borderRadius: 8,
            fontSize: '0.86rem',
            fontWeight: 600,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>⚠️ {syncError}</span>
          <button className="btn" onClick={() => setSyncError('')}>
            Đóng
          </button>
        </div>
      )}

      {/* Main Header */}
      <header>
        <div className="header-top">
          <div>
            <h1>{activeLesson?.name || 'Từ vựng Tiếng Trung'}</h1>
            <p className="subtitle">
              Bảng tra cứu bộ thủ & bút thuận chuẩn Hán giản thể • Flashcard • Kiểm tra trắc nghiệm
              3 kỹ năng
            </p>
          </div>
          <div className="header-right">
            <div className="global-audio-controls">
              <button
                className={`btn ${speechRate !== 1.0 ? 'active' : ''}`}
                title="Chuyển tốc độ đọc"
                onClick={() => setSpeechRate((r) => (r === 1.0 ? 0.75 : 1.0))}
              >
                Tốc độ: {speechRate === 1.0 ? '1.0x' : '0.75x'}
              </button>
              <button
                className="btn"
                title="Chọn nguồn giọng đọc"
                onClick={() => setAudioMode((m) => ((m + 1) % 3) as AudioMode)}
              >
                Nguồn: {AUDIO_MODES[audioMode]}
              </button>
            </div>
            <div className="progress-box">
              <div className="progress-stats">
                <span>
                  Đã thuộc: {learned} / {total} ({learnedPct}%)
                </span>
                <span>Đang ôn: {reviewing}</span>
              </div>
              <div className="progress-bar-bg">
                <div
                  className="bar-learned"
                  style={{ width: `${total > 0 ? (learned / total) * 100 : 0}%` }}
                />
                <div
                  className="bar-reviewing"
                  style={{ width: `${total > 0 ? (reviewing / total) * 100 : 0}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <nav className="nav-tabs">
          <button
            className={`tab-btn ${currentTab === 'table' ? 'active' : ''}`}
            onClick={() => setCurrentTab('table')}
          >
            📋 Bảng từ vựng ({total})
          </button>
          <button
            className={`tab-btn ${currentTab === 'flashcard' ? 'active' : ''}`}
            onClick={() => setCurrentTab('flashcard')}
          >
            🗂️ Flashcard
          </button>
          <button
            className={`tab-btn ${currentTab === 'quiz' ? 'active' : ''}`}
            onClick={() => setCurrentTab('quiz')}
          >
            🎯 Kiểm tra trắc nghiệm
          </button>
        </nav>
      </header>

      {/* Active View */}
      {currentTab === 'table' && (
        <TableView
          items={items}
          speakingId={speakingId}
          onPlayAudio={(item) => handlePlayAudio(item.hanzi, undefined, item.id)}
          onOpenStroke={(item) => setStrokeModalItem(item)}
          onCycleStatus={handleCycleStatus}
          onDeleteWord={handleDeleteWord}
          onOpenImport={() => setImportModalOpen(true)}
        />
      )}

      {currentTab === 'flashcard' && (
        <FlashcardView
          items={items}
          onPlayAudio={(text) => handlePlayAudio(text)}
          onOpenStroke={(item) => setStrokeModalItem(item)}
          onSetStatus={handleSetStatus}
        />
      )}

      {currentTab === 'quiz' && (
        <QuizView
          items={items}
          onPlayAudio={(text, overrideRate) => handlePlayAudio(text, overrideRate)}
          onOpenStroke={(item) => setStrokeModalItem(item)}
          onSetStatus={handleSetStatus}
        />
      )}

      {/* Stroke Order Modal */}
      <StrokeOrderModal
        item={strokeModalItem}
        onClose={() => setStrokeModalItem(null)}
        onPlayAudio={(text) => handlePlayAudio(text)}
      />

      {/* Import / Add Vocabulary Modal */}
      <ImportModal
        isOpen={importModalOpen}
        lessonName={activeLesson?.name || ''}
        onClose={() => setImportModalOpen(false)}
        onSaveRows={handleSaveImportedRows}
      />

      {/* Supabase Sync Modal */}
      <SupabaseModal
        isOpen={supabaseModalOpen}
        currentLessons={lessons}
        onClose={() => setSupabaseModalOpen(false)}
        onLoadedFromCloud={(cloudLessons) => {
          setLessons(cloudLessons);
          if (cloudLessons[0]) setActiveLessonId(cloudLessons[0].id);
        }}
        onStatusChange={() => setSupabaseConnected(Boolean(getSupabaseClient()))}
      />
    </div>
  );
}

export default App;
