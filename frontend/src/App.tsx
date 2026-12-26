import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AppTab,
  AudioMode,
  DialogueContent,
  DialogueQuestion,
  EMPTY_GRAMMAR_DOC,
  GrammarDoc,
  Lesson,
  LessonFolder,
  LessonKind,
  LessonRef,
  ParsedVocabRow,
  ReadingGenerateSource,
  ReadingPassage,
  VocabItem,
  VocabStatus,
} from './types';
import { AUDIO_MODES, playChineseAudio } from './utils/audio';
import { detectRadicals } from './utils/chineseHelpers';
import { TableView, type RadicalRefreshSummary } from './components/TableView';
import { FlashcardView } from './components/FlashcardView';
import { QuizView } from './components/QuizView';
import { ReadingView } from './components/reading/ReadingView';
import { VocabAnalysisView } from './components/vocabAnalysis/VocabAnalysisView';
import { PassageReader } from './components/reading/PassageReader';
import { ReadingPassageOptionsDialog } from './components/reading/ReadingPassageOptionsDialog';
import { QuizSessionView } from './components/quiz/QuizSessionView';
import { StrokeOrderModal } from './components/StrokeOrderModal';
import { ImportModal } from './components/ImportModal';
import { LoadingOverlay } from './components/LoadingOverlay';
import { AdminManager } from './components/AdminManager';
import { AppHeader } from './components/AppHeader';
import { AuthModal } from './components/AuthModal';
import { AiChatPanel } from './components/chat/AiChatPanel';
import { ShareModal } from './components/ShareModal';
import { AppView, LeftLessonMenu } from './components/LeftLessonMenu';
import { HomeView } from './components/HomeView';
import { MyLessonsView } from './components/MyLessonsView';
import { FolderDetailView } from './components/FolderDetailView';
import { PageNav, BreadcrumbItem } from './components/PageNav';
import { LessonDropdown } from './components/LessonDropdown';
import { TextPromptModal } from './components/TextPromptModal';
import { CreateLessonModal, CreateLessonKind } from './components/CreateLessonModal';
import { ConfirmModal, ConfirmResult } from './components/ConfirmModal';
import { MixedQuizLessonSelector } from './components/MixedQuizLessonSelector';
import { DialogueView } from './components/dialogue/DialogueView';
import { DialogueEditor } from './components/dialogue/DialogueEditor';
import { DialogueQuizView } from './components/dialogue/DialogueQuizView';
import { QuestionBuilder } from './components/dialogue/QuestionBuilder';
import { GrammarDocPreview } from './components/grammar/GrammarDocPreview';
import { grammarDocToPlainText, isGrammarDocEmpty } from './utils/grammarDocText';
import { SearchResultsView } from './components/search/SearchResultsView';
import { useAuth } from './auth/AuthProvider';
import {
  addLessonFolderItems,
  analyzeVocabWords,
  deleteLesson,
  deleteLessonFolder,
  deleteReadingPassage,
  fetchLessonFolders,
  fetchMyReadingPassages,
  fetchReadingPassage,
  fetchOwnLessons,
  fetchPublicLessons,
  fetchPublicReadingPassages,
  fetchSharedLessons,
  generateQuizReadingPassage,
  removeLessonFolderItem,
  removeReadingPassageFolderItem,
  saveLessonFolder,
  syncAllLessons,
  updateLessonSharing,
  updateReadingPassageSharing,
  upsertLesson,
  VOCAB_ANALYZE_BATCH_SIZE,
} from './utils/apiClient';
import {
  isLegacyMigrated,
  loadActiveKey,
  loadLegacyLessons,
  markLegacyMigrated,
  clearLegacyLessons,
  purgeCachedLessons,
  saveActiveKey,
} from './utils/lessonStorage';
import { ensureRadicalsLoaded } from './utils/radicalLibrary';
import { exportLessonExcel, exportLessonTxt } from './utils/lessonExport';
import { loadLeftMenuCollapsed, saveLeftMenuCollapsed } from './utils/uiPrefs';
import { appPaths, parseAppRoute } from './routing';
import {
  buildLessonMap,
  buildPassageMap,
  lessonRefKey,
  resolveFolderLessons,
  resolveFolderPassages,
} from './utils/folderHelpers';
import { AppButton } from './ui/AppButton';
import { AppDialog } from './ui/AppDialog';

/** CKEditor chỉ được tải khi chủ bài bấm ✏️ Sửa (chunk riêng, không kéo vào bundle chính). */
const GrammarEditor = React.lazy(() =>
  import('./components/grammar/GrammarEditor').then((m) => ({ default: m.GrammarEditor }))
);

function lessonKey(lesson: Lesson): string {
  return `${lesson.ownerId || 'unknown'}:${lesson.id}`;
}

/** Tab mặc định khi mở/đổi sang một bài theo loại bài. */
function defaultTabForKind(kind?: LessonKind): AppTab {
  if (kind === 'dialogue') return 'dialogue';
  if (kind === 'note') return 'note';
  return 'table';
}

/** Nhãn chia sẻ hiển thị trong danh sách bài của tôi. */
function lessonShareLabel(lesson: Lesson): string {
  if (lesson.isPublic) return ' • công khai';
  const count = lesson.sharedWith?.length ?? 0;
  return count > 0 ? ` • chia sẻ ${count}` : '';
}

function normalizeItems(raw: VocabItem[]): VocabItem[] {
  return (Array.isArray(raw) ? raw : []).map((item, idx) => ({
    id: idx + 1,
    hanzi: item.hanzi || '',
    pinyin: item.pinyin || '',
    meaning: item.meaning || '',
    radicals: item.radicals || detectRadicals(item.hanzi || ''),
    status: (item.status === 1 || item.status === 2 ? item.status : 0) as VocabStatus,
  }));
}

/** Tách query `q` từ đường dẫn `/search?q=...` (cho lớp modal tìm kiếm bên dưới). */
function searchQueryFromPath(path: string): string {
  const qIndex = path.indexOf('?');
  if (qIndex < 0) return '';
  return (new URLSearchParams(path.slice(qIndex + 1)).get('q') || '').trim();
}

export function App() {
  const { user, loading: authLoading, configured, isAdmin, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // URL là nguồn sự thật cho màn hình đang mở.
  const route = useMemo(
    () => parseAppRoute(location.pathname, location.search),
    [location.pathname, location.search]
  );
  const view: AppView =
    route.name === 'admin'
      ? 'admin'
      : route.name === 'reading'
        ? 'reading'
        : route.name === 'quiz'
          ? 'quiz'
          : route.name === 'search'
            ? 'search'
            : route.name === 'library'
              ? 'detail'
              : route.name === 'home' || route.name === 'unknown'
                ? 'home'
                : 'lessons';
  const myLessonsGrid = route.name === 'lessons' || route.name === 'folder';
  const activeFolderId =
    route.name === 'folder'
      ? route.folderId
      : route.name === 'lesson' && route.folderId
        ? route.folderId
        : null;
  const routeLessonKey =
    route.name === 'lesson' || route.name === 'library'
      ? `${route.ownerId}:${route.lessonId}`
      : null;
  /** Đoạn văn đang mở ở màn hình riêng (/reading/:passageId), nếu có. */
  const routePassageId = route.name === 'reading' ? route.passageId : null;
  /** Đoạn văn + trang trước được truyền tạm qua router state khi vừa mở/tạo xong. */
  const routePassageState = useMemo(() => {
    const state = location.state as { passage?: ReadingPassage; from?: string } | null;
    const passage =
      state?.passage && routePassageId && state.passage.id === routePassageId
        ? state.passage
        : null;
    const from =
      typeof state?.from === 'string' &&
      state.from.startsWith('/') &&
      !state.from.startsWith('/reading/')
        ? state.from
        : null;
    return { passage, from };
  }, [location.state, routePassageId]);

  /** Đường dẫn trước đó (router state.from) khi mở modal chi tiết từ tìm kiếm/chỗ khác. */
  const routeFrom = useMemo(() => {
    const state = location.state as { from?: unknown } | null;
    const from = state?.from;
    if (typeof from !== 'string') return null;
    if (!from.startsWith('/') || from.startsWith('//') || from.startsWith('/reading/')) {
      return null;
    }
    return from;
  }, [location.state]);

  const [ownLessons, setOwnLessons] = useState<Lesson[]>([]);
  const [sharedLessons, setSharedLessons] = useState<Lesson[]>([]);
  const [publicLessons, setPublicLessons] = useState<Lesson[]>([]);
  const [folders, setFolders] = useState<LessonFolder[]>([]);
  const [foldersError, setFoldersError] = useState('');
  const [folderPrompt, setFolderPrompt] = useState<{
    mode: 'create' | 'rename';
    folderId?: string;
    initial: string;
  } | null>(null);
  const [activeKey, setActiveKey] = useState<string>('');
  const [loadingLessons, setLoadingLessons] = useState(true);
  /** Trang nền gần nhất (Home / Bài học của tôi) để modal admin/quiz/search đóng về đúng chỗ. */
  const [lastBasePath, setLastBasePath] = useState<string>(appPaths.home);
  /** Editor/bản nháp trong modal chi tiết bài có thay đổi chưa lưu hay không. */
  const [editorDirty, setEditorDirty] = useState(false);

  const [currentTab, setCurrentTab] = useState<AppTab>('table');
  /** Tab Câu hỏi của bài hội thoại: chủ bài chuyển giữa làm bài và soạn. */
  const [questionEditMode, setQuestionEditMode] = useState(false);
  /** Bài Ngữ pháp: mặc định preview; chỉ mở CKEditor khi bấm ✏️ Sửa. */
  const [noteEditing, setNoteEditing] = useState(false);
  /** Tăng mỗi lần mở Sửa để remount CKEditor với doc mới nhất. */
  const [noteEditSeq, setNoteEditSeq] = useState(0);
  /** Hiện chip "✓ Đã lưu" ở preview ngay sau khi Lưu thành công. */
  const [noteJustSaved, setNoteJustSaved] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [audioMode, setAudioMode] = useState<AudioMode>(0);
  const [speakingId, setSpeakingId] = useState<number | null>(null);

  const [strokeModalItem, setStrokeModalItem] = useState<VocabItem | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  /** Đoạn văn luyện đọc: danh sách của tôi, công khai, đoạn đang mở ở route riêng/đang chia sẻ. */
  const [myPassages, setMyPassages] = useState<ReadingPassage[]>([]);
  const [publicPassages, setPublicPassages] = useState<ReadingPassage[]>([]);
  const [routePassage, setRoutePassage] = useState<ReadingPassage | null>(null);
  const [routePassageLoading, setRoutePassageLoading] = useState(false);
  const [routePassageError, setRoutePassageError] = useState('');
  const [passageShareTarget, setPassageShareTarget] = useState<ReadingPassage | null>(null);
  const [leftMenuOpen, setLeftMenuOpen] = useState(false);
  const [leftMenuCollapsed, setLeftMenuCollapsed] = useState<boolean>(() =>
    loadLeftMenuCollapsed()
  );
  const [mixedQuizOpen, setMixedQuizOpen] = useState(false);
  const [mixedQuizItems, setMixedQuizItems] = useState<VocabItem[]>([]);
  const [mixedQuizLessonNames, setMixedQuizLessonNames] = useState<string[]>([]);
  /** Đổi tên bài đang mở (tạo bài mới dùng CreateLessonModal riêng). */
  const [lessonPrompt, setLessonPrompt] = useState<{ initial: string } | null>(null);
  /** Popup tạo bài mới (gồm tên + loại bài học). */
  const [createLessonOpen, setCreateLessonOpen] = useState(false);
  /** Folder sẽ nhận bài học mới tạo (null = không xếp folder). */
  const [pendingFolderId, setPendingFolderId] = useState<string | null>(null);
  /** Bước 2 khi tạo Đoạn văn: popup chọn model + bài nguồn; folder đích giữ riêng vì popup Tạo bài đóng trước. */
  const [readingOptionsOpen, setReadingOptionsOpen] = useState(false);
  const [readingOptionsFolderId, setReadingOptionsFolderId] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string>('');
  const [lessonLoading, setLessonLoading] = useState(false);
  const lessonLoadingTimer = useRef<number | null>(null);
  // Đổi bài / đăng xuất: thoát chế độ sửa ngữ pháp, bỏ thay đổi chưa lưu.
  useEffect(() => {
    setNoteEditing(false);
    setNoteJustSaved(false);
  }, [activeKey]);
  /** Khung nội dung bài học — cuộn về đầu khung này khi đổi bài. */
  const lessonStageRef = useRef<HTMLDivElement | null>(null);

  interface DialogOptions {
    title: string;
    message?: string;
    confirmLabel?: string;
    thirdLabel?: string;
    cancelLabel?: string | null;
    danger?: boolean;
  }
  const [dialog, setDialog] = useState<DialogOptions | null>(null);
  const dialogResolveRef = useRef<((result: ConfirmResult) => void) | null>(null);

  const ownLessonsRef = useRef<Lesson[]>([]);  const migrationRef = useRef<string | null>(null);
  /** Bài đang mở lần trước, để đặt tab mặc định khi chuyển bài. */
  const lastActiveLessonKeyRef = useRef<string>('');

  /** Mở hộp thoại và chờ người dùng chọn (thay cho window.confirm). */
  const requestDialog = useCallback(
    (options: DialogOptions) =>
      new Promise<ConfirmResult>((resolve) => {
        dialogResolveRef.current = resolve;
        setDialog(options);
      }),
    []
  );

  const finishDialog = useCallback((result: ConfirmResult) => {
    const resolve = dialogResolveRef.current;
    dialogResolveRef.current = null;
    setDialog(null);
    resolve?.(result);
  }, []);

  const closeFolderModal = useCallback(() => {
    navigate(routeFrom || appPaths.lessons);
    setLeftMenuOpen(false);
  }, [navigate, routeFrom]);

  /** Đóng modal chi tiết bài học: hỏi trước nếu editor có dữ liệu chưa lưu. */
  const requestCloseLessonModal = useCallback(async () => {
    if (editorDirty) {
      const choice = await requestDialog({
        title: 'Bỏ thay đổi chưa lưu?',
        message: 'Nội dung đang soạn sẽ không được lưu.',
        confirmLabel: 'Bỏ thay đổi',
        cancelLabel: 'Ở lại',
        danger: true,
      });
      if (choice !== 'confirm') return;
    }
    setNoteEditing(false);
    setQuestionEditMode(false);
    setEditorDirty(false);
    const target =
      route.name === 'library'
        ? routeFrom || appPaths.home
        : routeFrom || (activeFolderId ? appPaths.folder(activeFolderId) : appPaths.lessons);
    navigate(target);
    setLeftMenuOpen(false);
  }, [editorDirty, requestDialog, routeFrom, route.name, activeFolderId, navigate]);

  const closeReadingModal = useCallback(() => {
    navigate(routeFrom || appPaths.home);
    setLeftMenuOpen(false);
  }, [navigate, routeFrom]);

  const closeBaseModal = useCallback(() => {
    navigate(lastBasePath || appPaths.home);
    setLeftMenuOpen(false);
  }, [navigate, lastBasePath]);

  const reportSyncError = useCallback((err: unknown) => {
    let msg = '';
    if (err instanceof Error) {
      msg = err.message;
    } else if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      msg =
        [e.message, e.details, e.hint, e.code ? `(code: ${e.code})` : '']
          .filter(Boolean)
          .join(' — ') || JSON.stringify(err);
    } else {
      msg = String(err);
    }
    setSyncError(`Lỗi máy chủ API: ${msg}`);
  }, []);

  // Ghi nhớ trạng thái thu gọn sidebar giữa các lần vào.
  useEffect(() => {
    saveLeftMenuCollapsed(leftMenuCollapsed);
  }, [leftMenuCollapsed]);

  // Khi chuyển từ mobile/tablet sang desktop thì đóng drawer để sidebar cố định.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => {
      if (mq.matches) setLeftMenuOpen(false);
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // URL quyết định bài đang mở (hỗ trợ vào thẳng link / tải lại trang).
  useEffect(() => {
    if (routeLessonKey) setActiveKey(routeLessonKey);
  }, [routeLessonKey, loadingLessons]);

  // Ghi nhớ trang nền gần nhất cho các modal không có nền riêng (admin/quiz/search).
  useEffect(() => {
    if (route.name === 'home') setLastBasePath(appPaths.home);
    else if (route.name === 'lessons') setLastBasePath(appPaths.lessons);
  }, [route.name]);

  // Đổi bài / đổi tab / thoát chế độ soạn: bỏ cờ dirty của editor.
  useEffect(() => {
    setEditorDirty(false);
  }, [activeKey, currentTab, noteEditing, questionEditMode]);

  // Route lạ hoặc không đủ quyền thì quay về trang chủ.
  useEffect(() => {
    if (route.name === 'unknown') {
      navigate('/', { replace: true });
      return;
    }
    if (route.name === 'admin' && !authLoading && (!user || !isAdmin)) {
      navigate('/', { replace: true });
    }
  }, [route.name, authLoading, user, isAdmin, navigate]);

  // Tải thư viện bộ thủ một lần để phân tích từ vựng có tên + nghĩa.
  useEffect(() => {
    ensureRadicalsLoaded();
  }, []);

  // Tải bài public + bài riêng của user. Khách chỉ nhận bài public.
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;

    const load = async () => {
      setLoadingLessons(true);
      setSyncError('');
      setSharedLessons([]);

      if (!configured) {
        if (!cancelled) {
          ownLessonsRef.current = [];
          setOwnLessons([]);
          setSharedLessons([]);
          setPublicLessons([]);
          setFolders([]);
          setFoldersError('');
          setLoadingLessons(false);
        }
        return;
      }

      try {
        const pub = await fetchPublicLessons();
        if (!cancelled) setPublicLessons(pub);
      } catch (err) {
        if (!cancelled) {
          setPublicLessons([]);
          reportSyncError(err);
        }
      }

      if (!user) {
        if (!cancelled) {
          ownLessonsRef.current = [];
          setOwnLessons([]);
          setSharedLessons([]);
          setFolders([]);
          setFoldersError('');
          setLoadingLessons(false);
        }
        return;
      }

      try {
        let own = await fetchOwnLessons();
        if (cancelled) return;

        // Nhập dữ liệu localStorage của phiên bản trước khi có đăng nhập.
        // Chỉ hỏi một lần cho mỗi trình duyệt; nếu lỗi vẫn đánh dấu để không hỏi lại.
        if (migrationRef.current !== user.id && !isLegacyMigrated(user.id)) {
          migrationRef.current = user.id;
          const legacy = loadLegacyLessons();
          if (legacy && legacy.length > 0) {
            const shouldImport = await requestDialog({
              title: 'Nhập dữ liệu từ phiên bản trước?',
              message: `Tìm thấy ${legacy.length} bài học lưu trên máy từ phiên bản trước.\n\nNhập vào tài khoản này?`,
              confirmLabel: 'Nhập vào tài khoản',
              cancelLabel: 'Bỏ qua',
            });
            if (shouldImport === 'confirm') {
              // Bỏ qua bài đã có cùng tên trong tài khoản để không tạo bản trùng.
              const existingNames = new Set(own.map((lesson) => lesson.name.trim()));
              const fresh = legacy.filter((lesson) => {
                const name = (lesson.name || '').trim();
                return name !== '' && !existingNames.has(name);
              });
              const imported: Lesson[] = fresh.map((lesson, idx) => ({
                id: `legacy-${Date.now()}-${idx}`,
                name: lesson.name.trim(),
                createdAt: Number(lesson.createdAt) || Date.now(),
                ownerId: user.id,
                isPublic: false,
                items: normalizeItems(lesson.items),
              }));
              try {
                if (imported.length > 0) {
                  await syncAllLessons(imported);
                  own = [...own, ...imported];
                }
                markLegacyMigrated(user.id, 'imported');
                clearLegacyLessons();
              } catch (err) {
                // Đánh dấu đã xử lý để lần đăng nhập sau không hỏi lại.
                markLegacyMigrated(user.id, 'skipped');
                throw err;
              }
            } else {
              markLegacyMigrated(user.id, 'skipped');
            }
          }
        }

        if (cancelled) return;
        ownLessonsRef.current = own;
        setOwnLessons(own);

        // Bài của người khác được chia sẻ riêng cho tài khoản này.
        try {
          const shared = await fetchSharedLessons();
          if (!cancelled) setSharedLessons(shared);
        } catch (err) {
          if (!cancelled) {
            setSharedLessons([]);
            reportSyncError(err);
          }
        }

        // Folder lưu trữ bài học (tách khỏi lesson để không chặn màn hình chính).
        try {
          const folderList = await fetchLessonFolders();
          if (!cancelled) {
            setFolders(folderList);
            setFoldersError('');
          }
        } catch (err) {
          if (!cancelled) {
            setFolders([]);
            setFoldersError(err instanceof Error ? err.message : String(err));
          }
        }
      } catch (err) {
        if (!cancelled) reportSyncError(err);
      } finally {
        if (!cancelled) setLoadingLessons(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [authLoading, configured, user?.id, reportSyncError, requestDialog]);

  // Bài học chỉ nằm trên Supabase; dọn các bản cache localStorage còn sót lại.
  useEffect(() => {
    purgeCachedLessons();
  }, []);

  // Vòng quay ngắn khi người dùng chọn bài khác.
  useEffect(
    () => () => {
      if (lessonLoadingTimer.current) window.clearTimeout(lessonLoadingTimer.current);
    },
    []
  );

  const handleSelectLesson = useCallback(
    (lesson: Lesson) => {
      const key = lessonKey(lesson);
      if (!key || key === activeKey) return;
      setActiveKey(key);
      navigate(
        appPaths.lesson(lesson.ownerId || '', lesson.id, activeFolderId ?? undefined)
      );
      // Đổi bài thì rời khỏi phiên trộn để tránh hiển thị đề cũ.
      if (currentTab === 'mixedQuiz') setCurrentTab('table');
      // Mở đúng tab gốc theo loại bài: ngữ pháp → ghi chú, hội thoại → hội thoại, còn lại → bảng từ.
      if (lesson.kind === 'note') setCurrentTab('note');
      else if (lesson.kind === 'dialogue') setCurrentTab('dialogue');
      else if (
        currentTab === 'note' ||
        currentTab === 'dialogue' ||
        currentTab === 'dialogueEdit' ||
        currentTab === 'dialogueQuestions'
      )
        setCurrentTab('table');
      setLessonLoading(true);
      if (lessonLoadingTimer.current) window.clearTimeout(lessonLoadingTimer.current);
      lessonLoadingTimer.current = window.setTimeout(() => setLessonLoading(false), 700);
    },
    [activeKey, activeFolderId, currentTab, navigate]
  );

  /** Mở folder lưu trữ bài học trong "Bài học của tôi". */
  const handleOpenFolder = useCallback(
    (folder: LessonFolder) => {
      navigate(appPaths.folder(folder.id));
      setLeftMenuOpen(false);
    },
    [navigate]
  );

  const handleCreateFolder = useCallback(() => {
    if (!user) return;
    setFolderPrompt({ mode: 'create', initial: '' });
  }, [user]);

  const handleRenameFolder = useCallback(() => {
    if (!user || !activeFolderId) return;
    const folder = folders.find((item) => item.id === activeFolderId);
    if (!folder) return;
    setFolderPrompt({ mode: 'rename', folderId: folder.id, initial: folder.name });
  }, [user, activeFolderId, folders]);

  const handleSubmitFolderName = async (name: string) => {
    const prompt = folderPrompt;
    setFolderPrompt(null);
    if (!user || !prompt) return;

    try {
      if (prompt.mode === 'create') {
        const folder = await saveLessonFolder({ name });
        setFolders((prev) => [...prev, folder]);
        setFoldersError('');
        navigate(appPaths.folder(folder.id));
      } else if (prompt.folderId) {
        const updated = await saveLessonFolder({ id: prompt.folderId, name });
        setFolders((prev) =>
          prev.map((folder) =>
            folder.id === updated.id ? { ...folder, name: updated.name } : folder
          )
        );
      }
    } catch (err) {
      reportSyncError(err);
    }
  };

  const handleDeleteFolder = async (folder: LessonFolder) => {
    const choice = await requestDialog({
      title: 'Xóa folder?',
      message: `Bạn có chắc muốn xóa folder "${folder.name}"?\nCác bài học bên trong vẫn được giữ lại và chuyển về mục "chưa xếp folder".`,
      confirmLabel: 'Xóa folder',
      danger: true,
    });
    if (choice !== 'confirm') return;

    try {
      await deleteLessonFolder(folder.id);
      setFolders((prev) => prev.filter((item) => item.id !== folder.id));
      if (activeFolderId === folder.id) navigate(appPaths.lessons, { replace: true });
    } catch (err) {
      reportSyncError(err);
    }
  };

  const handleAddFolderLessons = async (folderId: string, refs: LessonRef[]) => {
    try {
      const next = await addLessonFolderItems(folderId, refs);
      setFolders(next);
      setFoldersError('');
    } catch (err) {
      reportSyncError(err);
    }
  };

  const handleRemoveFolderLesson = async (folderId: string, item: LessonRef) => {
    try {
      const next = await removeLessonFolderItem(folderId, item);
      setFolders(next);
    } catch (err) {
      reportSyncError(err);
    }
  };

  const handleRemoveFolderPassage = async (folderId: string, passageId: string) => {
    try {
      const next = await removeReadingPassageFolderItem(folderId, passageId);
      setFolders(next);
    } catch (err) {
      reportSyncError(err);
    }
  };

  /** Mở một bài từ widget trang chủ: xem danh sách từ ở chế độ chỉ đọc. */
  const handleOpenHomeLesson = useCallback(
    (lesson: Lesson) => {
      setActiveKey(lessonKey(lesson));
      setCurrentTab(defaultTabForKind(lesson.kind));
      navigate(appPaths.library(lesson.ownerId || '', lesson.id));
      setLeftMenuOpen(false);
    },
    [navigate]
  );

  /** Mở chi tiết một bài trong "Bài học của tôi" từ widget danh sách. */
  const handleOpenMyLesson = useCallback(
    (lesson: Lesson) => {
      setActiveKey(lessonKey(lesson));
      setCurrentTab(defaultTabForKind(lesson.kind));
      navigate(
        appPaths.lesson(lesson.ownerId || '', lesson.id, activeFolderId ?? undefined)
      );
      setLeftMenuOpen(false);
    },
    [activeFolderId, navigate]
  );

  const handleGoHome = useCallback(() => {
    navigate(appPaths.home);
    setLeftMenuOpen(false);
  }, [navigate]);

  const handleGoMyLessons = useCallback(() => {
    setLeftMenuOpen(false);
    navigate(appPaths.lessons);
    if (!user) {
      setActiveKey('');
      return;
    }
    const own = ownLessonsRef.current;
    if (!own.some((lesson) => lessonKey(lesson) === activeKey)) {
      setActiveKey(own[0] ? lessonKey(own[0]) : '');
    }
  }, [user, activeKey, navigate]);

  const handleGoAdmin = useCallback(() => {
    setLeftMenuOpen(false);
    navigate(appPaths.admin);
  }, [navigate]);

  const handleGoQuiz = useCallback(() => {
    setLeftMenuOpen(false);
    navigate(appPaths.quiz);
  }, [navigate]);

  const handleOpenMixedQuiz = useCallback(() => {
    if (!user) return;
    const own = ownLessonsRef.current.filter((l) => (l.items?.length ?? 0) > 0);
    if (own.length === 0) return;
    setMixedQuizOpen(true);
  }, [user]);

  const handleStartMixedQuiz = useCallback((selectedLessons: Lesson[]) => {
    // Gộp tất cả từ từ các bài được chọn, reset id để tránh trùng
    const combinedItems: VocabItem[] = [];
    const lessonNames: string[] = [];
    let nextId = 1;
    for (const lesson of selectedLessons) {
      if (lesson.items?.length) {
        lessonNames.push(lesson.name);
        for (const item of lesson.items) {
          combinedItems.push({
            ...item,
            id: nextId++,
          });
        }
      }
    }
    // Trộn ngẫu nhiên
    for (let i = combinedItems.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [combinedItems[i], combinedItems[j]] = [combinedItems[j], combinedItems[i]];
    }
    setMixedQuizItems(combinedItems);
    setMixedQuizLessonNames(lessonNames);
    setMixedQuizOpen(false);
    // Tab riêng để QuizView dùng danh sách từ đã trộn thay vì từ của bài đang mở.
    setCurrentTab('mixedQuiz');
  }, []);

  const allLessons = useMemo(() => {
    const seen = new Set<string>();
    return [...ownLessons, ...sharedLessons, ...publicLessons].filter((lesson) => {
      const key = lessonKey(lesson);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [ownLessons, sharedLessons, publicLessons]);

  // Bài user có thể đưa vào folder: bài của mình + bài được chia sẻ.
  const folderLessonsPool = useMemo(() => {
    const seen = new Set<string>();
    return [...ownLessons, ...sharedLessons].filter((lesson) => {
      const key = lessonKey(lesson);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [ownLessons, sharedLessons]);

  const folderLessonMap = useMemo(
    () => buildLessonMap(folderLessonsPool),
    [folderLessonsPool]
  );

  const activeFolder = useMemo(
    () => (activeFolderId ? folders.find((folder) => folder.id === activeFolderId) || null : null),
    [activeFolderId, folders]
  );

  const activeFolderLessons = useMemo(
    () => (activeFolder ? resolveFolderLessons(activeFolder, folderLessonMap) : []),
    [activeFolder, folderLessonMap]
  );

  const lessonBarLessons = useMemo(
    () => (activeFolderId ? activeFolderLessons : ownLessons),
    [activeFolderId, activeFolderLessons, ownLessons]
  );

  const uncategorizedLessons = useMemo(() => {
    const inFolder = new Set<string>();
    for (const folder of folders) {
      for (const item of folder.items) {
        inFolder.add(lessonRefKey(item.ownerId, item.lessonId));
      }
    }
    return ownLessons.filter((lesson) => !inFolder.has(lessonRefKey(lesson.ownerId, lesson.id)));
  }, [ownLessons, folders]);

  // Trang chủ cần thấy cả bài công khai của chính mình (API public loại bài của
  // user đang đăng nhập). Bài của mình lấy từ ownLessons để cập nhật ngay khi
  // bật/tắt chia sẻ mà không phải tải lại trang.
  const homePublicLessons = useMemo(() => {
    const seen = new Set(publicLessons.map((lesson) => lessonKey(lesson)));
    const ownPublic = ownLessons
      .filter((lesson) => lesson.isPublic)
      .map((lesson) => ({
        ...lesson,
        items: lesson.items.map((item) => ({ ...item, status: 0 as VocabStatus })),
        authorName: user?.username || lesson.authorName || '',
      }))
      .filter((lesson) => !seen.has(lessonKey(lesson)));
    return [...publicLessons, ...ownPublic];
  }, [ownLessons, publicLessons, user?.username]);

  // "Bài học của tôi" xét bài của mình + bài được chia sẻ (vì folder có thể
  // chứa bài được chia sẻ); các màn hình khác xét toàn bộ bài công khai.
  const lessonPool = view === 'lessons' ? folderLessonsPool : allLessons;
  // Route chi tiết chỉ mở đúng bài trên URL; không có trong pool thì báo lỗi trong modal.
  const activeLesson = routeLessonKey
    ? lessonPool.find((lesson) => lessonKey(lesson) === routeLessonKey) || null
    : lessonPool.find((lesson) => lessonKey(lesson) === activeKey) || lessonPool[0];
  const items = activeLesson?.items || [];
  const dialogueTurns = activeLesson?.dialogue?.turns.length ?? 0;
  const dialogueQuestions = activeLesson?.dialogue?.questions.length ?? 0;
  const isOwner = Boolean(user && activeLesson?.ownerId === user.id);
  // Màn hình chi tiết (mở từ widget Trang chủ) luôn ở chế độ chỉ đọc.
  const canEdit = Boolean(user && isOwner && view === 'lessons');
  const scope = user?.id ?? 'guest';

  // ===== Lớp modal theo route: trang nền (Home / Bài học của tôi) + modal =====
  const routeFromSearch = Boolean(routeFrom && routeFrom.startsWith('/search'));
  const basePath =
    route.name === 'home'
      ? appPaths.home
      : route.name === 'lessons'
        ? appPaths.lessons
        : routeFromSearch
          ? lastBasePath
          : route.name === 'folder' || route.name === 'lesson'
            ? appPaths.lessons
            : route.name === 'library' || route.name === 'reading'
              ? routeFrom && routeFrom.startsWith('/lessons')
                ? appPaths.lessons
                : appPaths.home
              : lastBasePath;
  const baseView: 'home' | 'lessons' = basePath === appPaths.lessons ? 'lessons' : 'home';
  const lessonModalOpen = route.name === 'lesson' || route.name === 'library';
  const lessonModalEditable = route.name === 'lesson';
  const searchRouteQuery = route.name === 'search' ? route.query : null;
  const searchUnderlayQuery =
    route.name !== 'search' && routeFromSearch && routeFrom
      ? searchQueryFromPath(routeFrom)
      : null;
  const searchModalOpen = searchRouteQuery !== null || searchUnderlayQuery !== null;
  const searchModalQuery = searchRouteQuery ?? searchUnderlayQuery ?? '';

  // Đảm bảo tab đang mở hợp với loại bài (tránh tab sai giữa note / dialogue / vocab).
  useEffect(() => {
    if (!activeLesson) return;
    if (activeLesson.kind === 'note') {
      if (currentTab !== 'note') setCurrentTab('note');
    } else if (activeLesson.kind === 'dialogue') {
      if (
        currentTab === 'flashcard' ||
        currentTab === 'quiz' ||
        currentTab === 'mixedQuiz' ||
        currentTab === 'note' ||
        currentTab === 'analysis'
      ) {
        setCurrentTab('dialogue');
      }
    } else if (
      currentTab === 'note' ||
      currentTab === 'dialogue' ||
      currentTab === 'dialogueEdit' ||
      currentTab === 'dialogueQuestions'
    ) {
      setCurrentTab('table');
    }
  }, [activeLesson, currentTab]);

  // Chuyển sang bài khác thì mở tab mặc định theo loại bài và cuộn về đầu
  // khung nội dung (tránh giữ vị trí cuộn của bảng bài cũ đè lên bài mới).
  // `scroll-padding-top` trên html đã chừa chiều cao header sticky.
  useEffect(() => {
    if (!activeLesson) return;
    const key = lessonKey(activeLesson);
    const prevKey = lastActiveLessonKeyRef.current;
    if (prevKey === key) return;
    lastActiveLessonKeyRef.current = key;
    setQuestionEditMode(false);
    setCurrentTab(defaultTabForKind(activeLesson.kind));
    // Bỏ qua lần tải đầu (prevKey rỗng) để không nhảy vị trí khi mở trang.
    if (prevKey) lessonStageRef.current?.scrollIntoView({ block: 'start' });
  }, [activeLesson]);

  /** Trang quay lại từ màn hình đoạn văn: ưu tiên trang vừa mở, không thì theo chủ đoạn. */
  const passageBackTo =
    routePassageState.from ||
    (routePassage && user && routePassage.userId === user.id
      ? appPaths.lessons
      : appPaths.home);

  // Mở màn hình đoạn văn riêng thì cuộn lên đầu trang.
  useEffect(() => {
    if (routePassageId) window.scrollTo({ top: 0 });
  }, [routePassageId]);

  // Breadcrumb + nút quay lại dùng chung, đặt ở đầu vùng nội dung.
  const pageNav = useMemo<{
    items: BreadcrumbItem[];
    backTo?: string;
    backLabel?: string;
  } | null>(() => {
    const home: BreadcrumbItem = { label: 'Trang chủ', to: appPaths.home };
    const myLessons: BreadcrumbItem = { label: 'Bài học của tôi', to: appPaths.lessons };
    const folderName = activeFolder?.name || 'Folder';
    const lessonName = activeLesson?.name || 'Bài học';

    switch (route.name) {
      case 'home':
      case 'unknown':
        return null;
      case 'lessons':
        return {
          items: [home, { label: 'Bài học của tôi' }],
          backTo: appPaths.home,
          backLabel: 'Trang chủ',
        };
      case 'folder':
        return {
          items: [home, myLessons, { label: folderName }],
          backTo: appPaths.lessons,
          backLabel: 'Bài học của tôi',
        };
      case 'lesson':
        if (activeFolderId) {
          return {
            items: [
              home,
              myLessons,
              { label: folderName, to: appPaths.folder(activeFolderId) },
              { label: lessonName },
            ],
            backTo: appPaths.folder(activeFolderId),
            backLabel: 'Quay lại folder',
          };
        }
        return {
          items: [home, myLessons, { label: lessonName }],
          backTo: appPaths.lessons,
          backLabel: 'Bài học của tôi',
        };
      case 'library':
        return {
          items: [home, { label: lessonName }],
          backTo: appPaths.home,
          backLabel: 'Trang chủ',
        };
      case 'quiz':
        return {
          items: [home, myLessons, { label: 'Quiz tổng hợp' }],
          backTo: appPaths.lessons,
          backLabel: 'Bài học của tôi',
        };
      case 'search':
        return {
          items: [home, { label: 'Tìm kiếm' }],
          backTo: appPaths.home,
          backLabel: 'Trang chủ',
        };
      case 'admin':
        return {
          items: [home, { label: 'Quản lý hệ thống' }],
          backTo: appPaths.home,
          backLabel: 'Trang chủ',
        };
      case 'reading': {
        const passageTitle = routePassage?.title || 'Đoạn văn luyện đọc';
        const backToHome = passageBackTo === appPaths.home;
        // Mở từ trong folder: breadcrumb thêm tên folder, nút quay lại về folder.
        const folderMatch = passageBackTo.match(/^\/lessons\/folders\/([^/]+)/);
        if (folderMatch) {
          let backFolderId = folderMatch[1];
          try {
            backFolderId = decodeURIComponent(folderMatch[1]);
          } catch {
            // giữ nguyên id thô nếu không giải mã được
          }
          const backFolderName =
            folders.find((folder) => folder.id === backFolderId)?.name || 'Folder';
          return {
            items: [
              home,
              myLessons,
              { label: backFolderName, to: passageBackTo },
              { label: passageTitle },
            ],
            backTo: passageBackTo,
            backLabel: 'Quay lại folder',
          };
        }
        return {
          items: backToHome
            ? [home, { label: passageTitle }]
            : [home, myLessons, { label: passageTitle }],
          backTo: passageBackTo,
          backLabel:
            passageBackTo === appPaths.home
              ? 'Trang chủ'
              : passageBackTo === appPaths.lessons
                ? 'Bài học của tôi'
                : 'Quay lại',
        };
      }
      default:
        return null;
    }
  }, [route.name, activeFolder, activeFolderId, activeLesson, routePassage, passageBackTo, folders]);

  // Khôi phục bài đang chọn theo từng tài khoản / khách (trừ khi URL chỉ định bài).
  useEffect(() => {
    if (routeLessonKey) return;
    const saved = loadActiveKey(scope);
    if (saved) setActiveKey(saved);
  }, [scope, routeLessonKey]);

  // Đảm bảo activeKey luôn trỏ tới bài đang mở trên URL, hoặc bài còn tồn
  // tại trong ngữ cảnh đang xem.
  useEffect(() => {
    const pool = view === 'lessons' ? folderLessonsPool : allLessons;
    if (pool.length === 0) {
      if (activeKey) setActiveKey('');
      return;
    }
    if (routeLessonKey) {
      if (pool.some((lesson) => lessonKey(lesson) === routeLessonKey)) {
        if (activeKey !== routeLessonKey) setActiveKey(routeLessonKey);
        return;
      }
    }
    if (!pool.some((lesson) => lessonKey(lesson) === activeKey)) {
      setActiveKey(lessonKey(pool[0]));
    }
  }, [view, folderLessonsPool, allLessons, activeKey, routeLessonKey]);

  useEffect(() => {
    if (activeKey && allLessons.some((lesson) => lessonKey(lesson) === activeKey)) {
      saveActiveKey(scope, activeKey);
    }
  }, [activeKey, scope, allLessons]);

  const total = items.length;
  const learned = items.filter((item) => item.status === 2).length;
  const reviewing = items.filter((item) => item.status === 1).length;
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

  const updateOwnLesson = useCallback(
    (lessonId: string, updater: (lesson: Lesson) => Lesson) => {
      if (!user) return;
      const current = ownLessonsRef.current;
      const next = current.map((lesson) =>
        lesson.id === lessonId && lesson.ownerId === user.id ? updater(lesson) : lesson
      );
      ownLessonsRef.current = next;
      setOwnLessons(next);

      const updated = next.find(
        (lesson) => lesson.id === lessonId && lesson.ownerId === user.id
      );
      if (updated) {
        upsertLesson(updated)
          .then(() => setSyncError(''))
          .catch(reportSyncError);
      }
    },
    [user, reportSyncError]
  );

  const updateActiveLessonItems = useCallback(
    (updater: (prev: VocabItem[]) => VocabItem[]) => {
      if (!user || !activeLesson || activeLesson.ownerId !== user.id) return;
      updateOwnLesson(activeLesson.id, (lesson) => ({
        ...lesson,
        items: updater(lesson.items),
      }));
    },
    [user, activeLesson, updateOwnLesson]
  );

  const handleSaveDialogue = useCallback(
    (dialogue: DialogueContent) => {
      if (!user || !activeLesson || activeLesson.ownerId !== user.id) return;
      updateOwnLesson(activeLesson.id, (lesson) => ({ ...lesson, dialogue }));
    },
    [user, activeLesson, updateOwnLesson]
  );

  const handleSaveNoteDoc = useCallback(
    (noteDoc: GrammarDoc) => {
      if (!user || !activeLesson || activeLesson.ownerId !== user.id) return;
      updateOwnLesson(activeLesson.id, (lesson) => ({
        ...lesson,
        noteDoc,
        // Cập nhật trích đoạn local; server vẫn tự sinh noteText từ noteDoc.
        noteText: grammarDocToPlainText(noteDoc),
      }));
    },
    [user, activeLesson, updateOwnLesson]
  );

  const handleSaveQuestions = useCallback(
    (questions: DialogueQuestion[]) => {
      if (!user || !activeLesson || activeLesson.ownerId !== user.id) return;
      updateOwnLesson(activeLesson.id, (lesson) => ({
        ...lesson,
        dialogue: {
          ...(lesson.dialogue || { turns: [], questions: [] }),
          questions,
        },
      }));
    },
    [user, activeLesson, updateOwnLesson]
  );

  const handleCycleStatus = useCallback(
    (id: number) => {
      updateActiveLessonItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, status: ((item.status + 1) % 3) as VocabStatus }
            : item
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

  const handleDeleteWords = useCallback(
    (ids: number[]) => {
      if (ids.length === 0) return;
      const remove = new Set(ids);
      updateActiveLessonItems((prev) => prev.filter((item) => !remove.has(item.id)));
    },
    [updateActiveLessonItems]
  );

  /**
   * Phân tích lại pinyin + bộ thủ cho toàn bộ từ trong bài đang mở bằng AI
   * (POST /api/vocab/analyze, cùng mẫu nút 🤖 trong ImportModal): chia batch
   * 100, dedupe theo chữ Hán + nghĩa, snapshot-guard từng trường để không đè
   * dòng user vừa tự sửa trong lúc chờ. Từ nào AI không xử lý được thì tính
   * lại bộ thủ bằng detectRadicals() local như nút cũ; hợp nhất + lưu bài
   * đúng 1 lần cuối qua updateActiveLessonItems/upsertLesson như cũ.
   */
  const handleRefreshAllRadicals = useCallback(
    async (
      onProgress?: (done: number, total: number) => void
    ): Promise<RadicalRefreshSummary> => {
      await ensureRadicalsLoaded().catch(() => undefined);
      const summary: RadicalRefreshSummary = {
        aiApplied: 0,
        localFallback: 0,
        failedBatches: 0,
        model: '',
      };
      const snapshotById = new Map<number, { pinyin: string; radicals: string }>();
      const uniqueWords: { hanzi: string; meaning: string }[] = [];
      const seen = new Set<string>();
      for (const item of activeLesson?.items ?? []) {
        if (!snapshotById.has(item.id)) {
          snapshotById.set(item.id, { pinyin: item.pinyin, radicals: item.radicals });
        }
        const hanzi = item.hanzi.trim();
        if (!hanzi) continue;
        const key = `${hanzi}\n${item.meaning.trim()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        uniqueWords.push({ hanzi, meaning: item.meaning.trim() });
      }

      const byKey = new Map<string, { pinyin: string; radicals: string }>();
      let doneCount = 0;
      let firstError: Error | null = null;
      onProgress?.(0, uniqueWords.length);
      for (let start = 0; start < uniqueWords.length; start += VOCAB_ANALYZE_BATCH_SIZE) {
        const batch = uniqueWords.slice(start, start + VOCAB_ANALYZE_BATCH_SIZE);
        try {
          const { results, model } = await analyzeVocabWords(batch);
          if (model) summary.model = model;
          batch.forEach((word, idx) => {
            const result = results[idx];
            if (result) byKey.set(`${word.hanzi}\n${word.meaning}`, result);
          });
        } catch (err) {
          summary.failedBatches += 1;
          if (!firstError) {
            firstError = err instanceof Error ? err : new Error('Không xác định');
          }
          doneCount += batch.length;
          onProgress?.(doneCount, uniqueWords.length);
          // Lỗi cấu hình máy chủ (chưa có GEMINI_API_KEY) thì các batch sau
          // cũng lỗi tương tự — dừng sớm để không gửi request vô ích.
          if (/GEMINI_API_KEY|chưa cấu hình/i.test(firstError.message)) break;
          continue;
        }
        doneCount += batch.length;
        onProgress?.(doneCount, uniqueWords.length);
      }
      if (firstError) summary.firstError = firstError.message;

      updateActiveLessonItems((prev) =>
        prev.map((item) => {
          const snapshot = snapshotById.get(item.id);
          if (!snapshot) return item; // Từ thêm vào trong lúc chờ AI: không đụng.
          const result = byKey.get(`${item.hanzi.trim()}\n${item.meaning.trim()}`);
          let pinyin = item.pinyin;
          let radicals = item.radicals;
          let appliedAi = false;
          if (result) {
            if (result.pinyin.trim() && item.pinyin === snapshot.pinyin) {
              pinyin = result.pinyin;
              appliedAi = true;
            }
            if (result.radicals.trim() && item.radicals === snapshot.radicals) {
              radicals = result.radicals;
              appliedAi = true;
            }
          }
          if (radicals === item.radicals && item.radicals === snapshot.radicals) {
            // AI không cho bộ thủ dùng được (hoặc chỉ áp được pinyin): tính
            // lại bộ thủ local như nút cũ, trừ khi user vừa tự sửa bộ thủ.
            radicals = detectRadicals(item.hanzi) || item.radicals;
            summary.localFallback += 1;
          }
          if (appliedAi) summary.aiApplied += 1;
          return { ...item, pinyin, radicals };
        })
      );
      return summary;
    },
    [activeLesson, updateActiveLessonItems]
  );

  const handleSaveImportedRows = (rows: ParsedVocabRow[], mode: 'append' | 'replace') => {
    if (!user || !activeLesson || activeLesson.ownerId !== user.id) return;
    updateActiveLessonItems((prev) => {
      const base = mode === 'replace' ? [] : prev;
      let nextId = base.reduce((max, item) => Math.max(max, item.id), 0) + 1;
      const newItems: VocabItem[] = rows.map((row) => ({
        id: nextId++,
        hanzi: row.hanzi,
        pinyin: row.pinyin,
        meaning: row.meaning,
        radicals: row.radicals,
        status: 0,
      }));
      return [...base, ...newItems];
    });
  };

  const handleCreateLesson = (folderId?: string) => {
    if (!user) return;
    setPendingFolderId(folderId ?? null);
    setCreateLessonOpen(true);
  };

  /** Đổi tên bài đang mở từ TextPromptModal. */
  const handleSubmitLessonName = (name: string) => {
    setLessonPrompt(null);
    if (!user) return;
    if (!activeLesson || activeLesson.ownerId !== user.id) return;
    updateOwnLesson(activeLesson.id, (lesson) => ({ ...lesson, name }));
  };

  /** Tạo bài từ vựng / hội thoại / ngữ pháp mới (đoạn văn đi đường sinh AI ở handleSubmitCreateLesson). */
  const handleCreateLessonWithKind = (name: string, kind: LessonKind, targetFolderId: string | null) => {
    if (!user) return;

    const newLesson: Lesson = {
      id: `lesson-${Date.now()}`,
      name,
      createdAt: Date.now(),
      items: [],
      kind,
      dialogue:
        kind === 'dialogue'
          ? { title: name, scenario: '', level: '', turns: [], questions: [] }
          : null,
      noteDoc: kind === 'note' ? EMPTY_GRAMMAR_DOC : undefined,
      noteText: kind === 'note' ? '' : undefined,
      ownerId: user.id,
      isPublic: false,
    };
    const next = [...ownLessonsRef.current, newLesson];
    ownLessonsRef.current = next;
    setOwnLessons(next);
    setActiveKey(lessonKey(newLesson));
    lastActiveLessonKeyRef.current = lessonKey(newLesson);
    setCurrentTab(
      kind === 'dialogue' ? 'dialogueEdit' : kind === 'note' ? 'note' : 'table'
    );
    navigate(
      appPaths.lesson(user.id, newLesson.id, targetFolderId ?? activeFolderId ?? undefined)
    );
    // Bài từ vựng mở luôn hộp nhập từ; bài hội thoại mở trình soạn hội thoại.
    if (kind === 'vocab') setImportModalOpen(true);

    upsertLesson(newLesson)
      .then(() => setSyncError(''))
      .catch(reportSyncError);

    // Tạo bài từ bên trong folder: thêm bài mới vào folder đó luôn.
    if (targetFolderId) {
      addLessonFolderItems(targetFolderId, [
        { ownerId: user.id, lessonId: newLesson.id },
      ])
        .then((list) => {
          setFolders(list);
          setFoldersError('');
        })
        .catch(reportSyncError);
    }
  };

  const handleRenameLesson = () => {
    if (!user || !activeLesson || activeLesson.ownerId !== user.id) return;
    setLessonPrompt({ initial: activeLesson.name });
  };

  const handleDeleteLesson = async () => {
    if (!user || !activeLesson || activeLesson.ownerId !== user.id) return;

    const choice = await requestDialog({
      title: 'Xóa bài học?',
      message: `Bạn có chắc muốn xóa bài "${activeLesson.name}"?\nHành động này không hoàn tác được.`,
      confirmLabel: 'Xóa bài',
      danger: true,
    });
    if (choice !== 'confirm') return;

    const remaining = ownLessonsRef.current.filter(
      (lesson) => lesson.id !== activeLesson.id
    );
    ownLessonsRef.current = remaining;
    setOwnLessons(remaining);
    setActiveKey(remaining[0] ? lessonKey(remaining[0]) : '');
    if (remaining.length === 0) {
      navigate(activeFolderId ? appPaths.folder(activeFolderId) : appPaths.lessons);
    } else {
      navigate(
        appPaths.lesson(user.id, remaining[0].id, activeFolderId ?? undefined)
      );
    }
    deleteLesson(activeLesson.id)
      .then(() => setSyncError(''))
      .catch(reportSyncError);
  };

  // Lưu chế độ chia sẻ: công khai (mọi người) hoặc danh sách tài khoản cụ thể.
  const handleSaveSharing = async (isPublic: boolean, sharedWith: string[]) => {
    if (!user || !activeLesson || activeLesson.ownerId !== user.id) return;
    await updateLessonSharing(activeLesson.id, isPublic, sharedWith);

    const next = ownLessonsRef.current.map((lesson) =>
      lesson.id === activeLesson.id ? { ...lesson, isPublic, sharedWith } : lesson
    );
    ownLessonsRef.current = next;
    setOwnLessons(next);
    setShareOpen(false);
    setSyncError('');
  };

  // ===== Đoạn văn luyện đọc: tải danh sách, mở, chia sẻ, xoá =====

  const refreshMyPassages = useCallback(async () => {
    if (!user) {
      setMyPassages([]);
      return;
    }
    try {
      setMyPassages(await fetchMyReadingPassages());
    } catch {
      // Lỗi tải danh sách đoạn: degrade thầm lặng (widget folder có thể đếm
      // thiếu đoạn) — không còn banner riêng trên "Bài học của tôi".
    }
  }, [user]);

  useEffect(() => {
    void refreshMyPassages();
  }, [refreshMyPassages]);

  const refreshPublicPassages = useCallback(async () => {
    try {
      setPublicPassages(await fetchPublicReadingPassages());
    } catch {
      setPublicPassages([]);
    }
  }, []);

  useEffect(() => {
    void refreshPublicPassages();
  }, [refreshPublicPassages, user?.id]);

  // Tải đoạn văn ở route riêng khi vào thẳng link / tải lại trang.
  // Vừa mở/tạo xong thì dùng object truyền qua router state (giữ generatedByModel);
  // có sẵn trong danh sách thì hiện tạm rồi tải bản mới nhất theo quyền xem hiện tại.
  useEffect(() => {
    if (!routePassageId) {
      setRoutePassage(null);
      setRoutePassageError('');
      setRoutePassageLoading(false);
      return;
    }
    if (routePassageState.passage) {
      setRoutePassage(routePassageState.passage);
      setRoutePassageError('');
      setRoutePassageLoading(false);
      return;
    }
    if (!configured || authLoading) {
      setRoutePassageLoading(true);
      return;
    }
    let cancelled = false;
    const cached =
      myPassages.find((passage) => passage.id === routePassageId) ||
      publicPassages.find((passage) => passage.id === routePassageId) ||
      null;
    setRoutePassage(cached);
    setRoutePassageLoading(!cached);
    setRoutePassageError('');
    fetchReadingPassage(routePassageId)
      .then((passage) => {
        if (cancelled) return;
        setRoutePassage(passage);
        setRoutePassageError('');
      })
      .catch((err) => {
        if (cancelled) return;
        setRoutePassageError(
          err instanceof Error ? err.message : 'Không tải được đoạn văn luyện đọc.'
        );
      })
      .finally(() => {
        if (!cancelled) setRoutePassageLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Chỉ tải lại khi đổi đoạn/đăng nhập; danh sách cache chỉ dùng làm ảnh hiển thị tạm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routePassageId, routePassageState.passage, configured, authLoading, user?.id]);

  // Mở đoạn văn ở modal; giữ trang trước (kèm query tìm kiếm) để đóng modal về đúng chỗ.
  const handleOpenPassage = useCallback(
    (passage: ReadingPassage) => {
      navigate(appPaths.readingPassage(passage.id), {
        state: { passage, from: location.pathname + location.search },
      });
      setLeftMenuOpen(false);
    },
    [navigate, location.pathname, location.search]
  );

  const handleSharePassage = useCallback((passage: ReadingPassage) => {
    setPassageShareTarget(passage);
  }, []);

  const handleSavePassageSharing = async (isPublic: boolean, sharedWith: string[]) => {
    if (!passageShareTarget) return;
    const targetId = passageShareTarget.id;
    await updateReadingPassageSharing(targetId, isPublic, sharedWith);
    setPassageShareTarget(null);
    await Promise.all([refreshMyPassages(), refreshPublicPassages()]);
    setRoutePassage((prev) =>
      prev && prev.id === targetId
        ? { ...prev, isPublic, sharedWith: isPublic ? [] : sharedWith }
        : prev
    );
  };

  const handleDeletePassage = async (passage: ReadingPassage) => {
    const choice = await requestDialog({
      title: '🗑️ Xoá đoạn văn?',
      message: `Xoá đoạn văn "${passage.title || 'Đoạn văn luyện đọc'}"? Thao tác không hoàn tác được.`,
      confirmLabel: 'Xoá',
      danger: true,
    });
    if (choice !== 'confirm') return;
    try {
      await deleteReadingPassage(passage.id);
      if (routePassageId === passage.id) {
        setRoutePassage(null);
        navigate(passageBackTo);
      }
      await Promise.all([refreshMyPassages(), refreshPublicPassages()]);
    } catch (err) {
      reportSyncError(err);
    }
  };

  /**
   * Submit popup "Tạo bài": Từ vựng/Hội thoại tạo bài trống như cũ; Đoạn văn sinh
   * đoạn dài từ toàn bộ kho từ của user (gắn vào folder đích nếu có), mở màn đọc.
   * Lỗi sinh đoạn được throw để modal hiện thông báo và giữ nguyên popup.
   */
  const handleSubmitCreateLesson = useCallback(
    async ({ name, kind }: { name: string; kind: CreateLessonKind }) => {
      if (!user) throw new Error('Bạn cần đăng nhập để tạo bài học.');
      const targetFolderId = pendingFolderId;

      if (kind === 'reading') {
        // Sinh đoạn văn ở bước 2: đóng popup Tạo bài, mở popup chọn model + bài nguồn.
        // folderId đích giữ ở readingOptionsFolderId vì onCancel của popup Tạo bài
        // (xóa pendingFolderId) chạy ngay sau khi hàm này resolve.
        setReadingOptionsFolderId(targetFolderId);
        setReadingOptionsOpen(true);
        setCreateLessonOpen(false);
        setPendingFolderId(null);
        return;
      }

      handleCreateLessonWithKind(name, kind, targetFolderId);
      setCreateLessonOpen(false);
      setPendingFolderId(null);
    },
    [user, pendingFolderId, refreshMyPassages, handleOpenPassage]
  );

  /**
   * Bước 2 của tạo Đoạn văn: sinh đoạn dài từ các bài đã chọn rồi mở màn hình đọc.
   * Lỗi throw để dialog giữ nguyên lựa chọn và hiện thông báo.
   */
  const handleConfirmReadingOptions = useCallback(
    async (input: { model: string; lessonRefs: LessonRef[] }) => {
      const data = await generateQuizReadingPassage(
        input.model || undefined,
        readingOptionsFolderId ?? undefined,
        input.lessonRefs
      );
      await refreshMyPassages();
      try {
        setFolders(await fetchLessonFolders());
        setFoldersError('');
      } catch {
        // Folder cũ vẫn dùng được; đoạn vừa tạo đã gắn vào folder đích ở backend (nếu chưa chạy SQL join thì đoạn chỉ xem qua tìm kiếm/tab Luyện đọc/link trực tiếp).
      }
      setReadingOptionsOpen(false);
      setReadingOptionsFolderId(null);
      handleOpenPassage(data.passage);
    },
    [readingOptionsFolderId, refreshMyPassages, handleOpenPassage]
  );

  const handleExportExcel = () => {
    if (!activeLesson) return;
    exportLessonExcel(activeLesson.name, activeLesson.items);
  };

  const handleExportTxt = () => {
    if (!activeLesson) return;
    exportLessonTxt(activeLesson.name, activeLesson.items);
  };

  const handleSignOut = async () => {
    const choice = await requestDialog({
      title: 'Đăng xuất?',
      message: 'Bạn sẽ quay về chế độ khách và chỉ xem được các bài học công khai.',
      confirmLabel: 'Đăng xuất',
    });
    if (choice !== 'confirm') return;

    try {
      await signOut();
      ownLessonsRef.current = [];
      setOwnLessons([]);
      setSharedLessons([]);
      setMyPassages([]);
      setPublicPassages([]);
      setRoutePassage(null);
      setRoutePassageError('');
      setPassageShareTarget(null);
      setFolders([]);
      setFoldersError('');
      setFolderPrompt(null);
      setPendingFolderId(null);
      setActiveKey('');
      setImportModalOpen(false);
      setShareOpen(false);
      setStrokeModalItem(null);
      setCurrentTab('table');
      navigate(appPaths.home);
      setLeftMenuOpen(false);
    } catch (err) {
      reportSyncError(err);
    }
  };

  const syncErrorBanner = syncError ? (
    <div className="sync-error-banner">
      <span>⚠️ {syncError}</span>
      <AppButton className="btn" onClick={() => setSyncError('')}>
        Đóng
      </AppButton>
    </div>
  ) : null;

  if (authLoading) {
    return (
      <div className="container">
        <div className="empty-state-card">Đang kiểm tra đăng nhập...</div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <AppHeader
        user={user}
        configured={configured}
        isAdmin={isAdmin}
        onOpenMenu={() => setLeftMenuOpen(true)}
        onSignIn={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      />

      <div className="app-body">
      <LeftLessonMenu
        view={
          view === 'reading'
            ? routePassage && user && routePassage.userId === user.id
              ? 'lessons'
              : 'home'
            : view
        }
        isOpen={leftMenuOpen}
        isCollapsed={leftMenuCollapsed}
        user={user}
        ownCount={ownLessons.length}
        sharedCount={sharedLessons.length}
        publicCount={homePublicLessons.length}
        onGoHome={handleGoHome}
        onGoMyLessons={handleGoMyLessons}
        onGoQuiz={handleGoQuiz}
        onGoAdmin={handleGoAdmin}
        onSignIn={() => {
          setLeftMenuOpen(false);
          setAuthModalOpen(true);
        }}
        onClose={() => setLeftMenuOpen(false)}
        onToggleCollapse={() => setLeftMenuCollapsed((prev) => !prev)}
      />
      {leftMenuOpen && (
        <div
          className="side-nav-backdrop"
          aria-hidden="true"
          onClick={() => setLeftMenuOpen(false)}
        />
      )}

      <main className="app-main">
        <div className="container">
      {pageNav && <PageNav {...pageNav} />}

      {!configured && (
        <div className="info-banner warn">
          <span>
            ⚠️ Không kết nối được máy chủ API hoặc backend chưa cấu hình Supabase. Kiểm tra
            biến môi trường <code>SUPABASE_URL</code> / <code>SUPABASE_ANON_KEY</code> trên Render.
          </span>
          <AppButton className="btn" onClick={() => window.location.reload()}>
            Thử lại
          </AppButton>
        </div>
      )}

      {/* Trang nền: Home hoặc Bài học của tôi luôn render phía sau lớp modal */}
      {loadingLessons ? (
        <div className="empty-state-card">Đang tải bài học...</div>
      ) : baseView === 'lessons' ? (
        <MyLessonsView
          user={user}
          folders={folders}
          availableLessons={folderLessonsPool}
          uncategorizedLessons={uncategorizedLessons}
          foldersError={foldersError}
          onOpenFolder={handleOpenFolder}
          onOpenLesson={handleOpenMyLesson}
          onCreateFolder={handleCreateFolder}
          onGoQuiz={handleGoQuiz}
          onSignIn={() => setAuthModalOpen(true)}
          readingPassages={myPassages}
        />
      ) : (
        <HomeView
          user={user}
          publicLessons={homePublicLessons}
          sharedLessons={sharedLessons}
          onOpenLesson={handleOpenHomeLesson}
          onGoMyLessons={handleGoMyLessons}
          onSignIn={() => setAuthModalOpen(true)}
          publicPassages={publicPassages}
          onOpenPassage={handleOpenPassage}
        />
      )}

      {syncErrorBanner}

      {/* ===== Lớp modal theo route ===== */}

      {/* Tìm kiếm: modal kết quả; khi mở chi tiết từ /search thì giữ lại làm lớp dưới */}
      {searchModalOpen && (
        <AppDialog
          open
          onClose={closeBaseModal}
          size="lg"
          role="dialog"
          labelledBy="search-modal-title"
        >
          <div className="modal-header">
            <h2
              id="search-modal-title"
              style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
            >
              🔍 Kết quả tìm kiếm
            </h2>
            <button
              className="modal-close-btn"
              onClick={closeBaseModal}
              aria-label="Đóng"
              title="Đóng"
              type="button"
            >
              ✕
            </button>
          </div>
          <div className="modal-body">
            <SearchResultsView query={searchModalQuery} />
          </div>
        </AppDialog>
      )}

      {/* Folder bài học */}
      {route.name === 'folder' && (
        <AppDialog
          open
          onClose={closeFolderModal}
          size="lg"
          role="dialog"
          labelledBy="folder-modal-title"
        >
          <div className="modal-header">
            <div className="lesson-modal-title">
              <h2
                id="folder-modal-title"
                className="lesson-modal-title-text"
                style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700, margin: 0 }}
              >
                📁 {activeFolder?.name || 'Folder'}
              </h2>
            </div>
            <button
              className="modal-close-btn"
              onClick={closeFolderModal}
              aria-label="Đóng"
              title="Đóng"
              type="button"
            >
              ✕
            </button>
          </div>
          <div className="modal-body">
            {syncErrorBanner}
            {activeFolder ? (
              <FolderDetailView
                user={user}
                folder={activeFolder}
                lessons={activeFolderLessons}
                passages={resolveFolderPassages(activeFolder, buildPassageMap(myPassages))}
                availableLessons={folderLessonsPool}
                folders={folders}
                onOpenLesson={handleOpenMyLesson}
                onOpenPassage={handleOpenPassage}
                onCreateLesson={() => handleCreateLesson(activeFolder.id)}
                onRename={handleRenameFolder}
                onDelete={() => handleDeleteFolder(activeFolder)}
                onAddLessons={(refs) => handleAddFolderLessons(activeFolder.id, refs)}
                onRemoveLesson={(item) => handleRemoveFolderLesson(activeFolder.id, item)}
                onRemovePassage={(passageId) =>
                  handleRemoveFolderPassage(activeFolder.id, passageId)
                }
              />
            ) : (
              <div className="empty-state-card">
                <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>
                  Không mở được folder
                </h2>
                <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
                  Folder không tồn tại hoặc bạn không có quyền xem folder này.
                </p>
                <AppButton className="btn btn-primary" onClick={closeFolderModal}>
                  Đóng
                </AppButton>
              </div>
            )}
          </div>
        </AppDialog>
      )}

      {/* Đoạn văn luyện đọc */}
      {route.name === 'reading' && (
        <AppDialog
          open
          onClose={closeReadingModal}
          size="lg"
          role="dialog"
          labelledBy="reading-modal-title"
        >
          <div className="modal-header">
            <div className="lesson-modal-title">
              <h2
                id="reading-modal-title"
                className="lesson-modal-title-text"
                style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700, margin: 0 }}
              >
                📖 {routePassage?.title || 'Đoạn văn luyện đọc'}
              </h2>
            </div>
            <button
              className="modal-close-btn"
              onClick={closeReadingModal}
              aria-label="Đóng"
              title="Đóng"
              type="button"
            >
              ✕
            </button>
          </div>
          <div className="modal-body">
            {syncErrorBanner}
            {routePassage ? (
              <PassageReader
                key={routePassage.id}
                passage={routePassage}
                onPlayAudio={(text) => handlePlayAudio(text)}
                isOwn={Boolean(user) && routePassage.userId === user!.id}
                onShare={handleSharePassage}
                onDelete={handleDeletePassage}
                canGrade={Boolean(user)}
                onRequestLogin={() => setAuthModalOpen(true)}
              />
            ) : (
              <div className="empty-state-card">
                <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>
                  {routePassageLoading ? 'Đang tải đoạn văn…' : 'Không mở được đoạn văn'}
                </h2>
                <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
                  {routePassageLoading
                    ? 'Đang tải đoạn văn luyện đọc…'
                    : routePassageError ||
                      'Đoạn văn không tồn tại hoặc bạn không có quyền xem đoạn văn này.'}
                </p>
                {!routePassageLoading && (
                  <AppButton className="btn btn-primary" onClick={closeReadingModal}>
                    Đóng
                  </AppButton>
                )}
              </div>
            )}
          </div>
        </AppDialog>
      )}

      {/* Quản lý hệ thống (chỉ admin) */}
      {route.name === 'admin' && user && isAdmin && (
        <AppDialog
          open
          onClose={closeBaseModal}
          size="xl"
          role="dialog"
          labelledBy="admin-modal-title"
        >
          <div className="modal-header">
            <h2
              id="admin-modal-title"
              style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
            >
              🛡️ Quản lý hệ thống
            </h2>
            <button
              className="modal-close-btn"
              onClick={closeBaseModal}
              aria-label="Đóng"
              title="Đóng"
              type="button"
            >
              ✕
            </button>
          </div>
          <div className="modal-body">
            {syncErrorBanner}
            <AdminManager user={user} onClose={closeBaseModal} />
          </div>
        </AppDialog>
      )}

      {/* Quiz tổng hợp */}
      {route.name === 'quiz' && (
        <AppDialog
          open
          onClose={closeBaseModal}
          size="full"
          role="dialog"
          labelledBy="quiz-modal-title"
        >
          <div className="modal-header">
            <h2
              id="quiz-modal-title"
              style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
            >
              🎯 Quiz tổng hợp
            </h2>
            <button
              className="modal-close-btn"
              onClick={closeBaseModal}
              aria-label="Đóng"
              title="Đóng"
              type="button"
            >
              ✕
            </button>
          </div>
          <div className="modal-body">
            {syncErrorBanner}
            <QuizSessionView
              user={user}
              onRequestLogin={() => setAuthModalOpen(true)}
              onPlayAudio={(text) => handlePlayAudio(text)}
            />
          </div>
        </AppDialog>
      )}

      {/* Chi tiết bài học (lesson/library) */}
      {lessonModalOpen && (
        <AppDialog
          open
          onClose={requestCloseLessonModal}
          size="xl"
          role="dialog"
          labelledBy="lesson-modal-title"
        >
          <div className="modal-header">
            <div className="lesson-modal-title">
              <span aria-hidden="true">
                {activeLesson?.kind === 'note'
                  ? '📝'
                  : activeLesson?.kind === 'dialogue'
                    ? '💬'
                    : '📚'}
              </span>
              <h2
                id="lesson-modal-title"
                className="lesson-modal-title-text"
                style={{ fontSize: '1.05rem', color: 'var(--primary)', fontWeight: 700, margin: 0 }}
              >
                {activeLesson?.name || 'Bài học'}
              </h2>
            </div>
            <button
              className="modal-close-btn"
              onClick={() => void requestCloseLessonModal()}
              aria-label="Đóng"
              title="Đóng"
              type="button"
            >
              ✕
            </button>
          </div>
          <div className="modal-body lesson-modal-body">
      {/* Lesson Bar — chỉ hiển thị trong màn hình chi tiết "Bài học của tôi" */}
      {view === 'lessons' && activeLesson && (
      <div className="lesson-bar">
        <div className="lesson-bar-left">
          <span className="lesson-label">📚 Bài học của tôi:</span>
          {lessonBarLessons.length > 0 ? (
            <LessonDropdown
              lessons={lessonBarLessons}
              activeKey={activeLesson ? lessonKey(activeLesson) : ''}
              onSelect={handleSelectLesson}
              formatMeta={(lesson) =>
                lesson.kind === 'dialogue'
                  ? `${lesson.dialogue?.turns.length ?? 0} lượt${lessonShareLabel(lesson)}`
                  : lesson.kind === 'note'
                    ? `Ngữ pháp${lessonShareLabel(lesson)}`
                    : `${lesson.items.length} từ${lessonShareLabel(lesson)}`
              }
            />
          ) : (
            <span className="lesson-empty">Chưa có bài học</span>
          )}

          {user && (
            <AppButton className="btn" onClick={() => handleCreateLesson()}>
              ➕ Tạo bài
            </AppButton>
          )}
          {canEdit && (
            <AppButton className="btn" onClick={handleRenameLesson} title="Đổi tên bài học">
              ✏️ Đổi tên
            </AppButton>
          )}
          {canEdit && (
            <AppButton
              className="btn btn-danger"
              onClick={handleDeleteLesson}
              title="Xóa bài học"
            >
              🗑️ Xóa bài
            </AppButton>
          )}
          {canEdit && activeLesson && (
            <AppButton
              className={`btn ${
                activeLesson.isPublic || (activeLesson.sharedWith?.length ?? 0) > 0
                  ? 'active'
                  : ''
              }`}
              onClick={() => setShareOpen(true)}
              title="Chia sẻ bài học"
            >
              🔗 Chia sẻ
            </AppButton>
          )}
        </div>

        <div className="lesson-bar-right">
          {canEdit && activeLesson?.kind !== 'note' && (
            <AppButton className="btn btn-primary" onClick={() => setImportModalOpen(true)}>
              📥 Import
            </AppButton>
          )}
        </div>
      </div>
      )}

      {!configured && (
        <div className="info-banner warn">
          <span>
            ⚠️ Không kết nối được máy chủ API hoặc backend chưa cấu hình Supabase. Kiểm tra
            biến môi trường <code>SUPABASE_URL</code> / <code>SUPABASE_ANON_KEY</code> trên Render.
          </span>
          <AppButton className="btn" onClick={() => window.location.reload()}>
            Thử lại
          </AppButton>
        </div>
      )}

      {configured && !user && view !== 'home' && view !== 'lessons' && view !== 'reading' && view !== 'quiz' && view !== 'search' && (
        <div className="info-banner">
          <span>
            👀 Bạn đang ở chế độ khách — chỉ xem được các bài học được chia sẻ công khai.
          </span>
          <AppButton className="btn btn-primary" onClick={() => setAuthModalOpen(true)}>
            Đăng nhập
          </AppButton>
        </div>
      )}

      {user &&
        activeLesson &&
        !canEdit &&
        view !== 'home' &&
        view !== 'admin' &&
        view !== 'reading' &&
        view !== 'quiz' &&
        !(view === 'lessons' && myLessonsGrid) && (
        <div className="info-banner">
          {activeLesson.isPublic
            ? '🌐 Đây là bài công khai của cộng đồng — bạn chỉ có thể xem và học, không sửa được.'
            : '👥 Bài này được chia sẻ với bạn — bạn chỉ có thể xem và học, không sửa được.'}
        </div>
      )}

      {syncError && (
        <div className="sync-error-banner">
          <span>⚠️ {syncError}</span>
          <AppButton className="btn" onClick={() => setSyncError('')}>
            Đóng
          </AppButton>
        </div>
      )}

      {loadingLessons ? (
        <div className="empty-state-card">Đang tải bài học...</div>
      ) : !activeLesson ? (
        <div className="empty-state-card">
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Không mở được bài học</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            Bài học không tồn tại hoặc bạn không có quyền xem bài học này.
          </p>
          <AppButton className="btn btn-primary" onClick={() => void requestCloseLessonModal()}>
            Đóng
          </AppButton>
        </div>
      ) : (
        <div className="lesson-content-stage" ref={lessonStageRef}>
          <LoadingOverlay show={lessonLoading} label="Đang tải bài học…" contained />
          <header>
            <div className="header-top">
              <div>
                <h1>{activeLesson.name}</h1>
                <p className="subtitle">
                  {activeLesson.kind === 'dialogue'
                    ? canEdit
                      ? 'Bài khoá hội thoại • Nghe từng lượt • Soạn nội dung và câu hỏi'
                      : activeLesson.isPublic
                        ? 'Bài hội thoại công khai • Chế độ chỉ đọc'
                        : 'Bài hội thoại được chia sẻ • Chế độ chỉ đọc'
                    : activeLesson.kind === 'note'
                      ? canEdit
                        ? 'Bài ngữ pháp • Bấm ✏️ Sửa để chỉnh sửa • Lưu thủ công'
                        : activeLesson.isPublic
                          ? 'Bài ngữ pháp công khai • Chế độ chỉ đọc'
                          : 'Bài ngữ pháp được chia sẻ • Chế độ chỉ đọc'
                      : canEdit
                        ? 'Bảng tra cứu bộ thủ & bút thuận chuẩn Hán giản thể • Flashcard • Kiểm tra trắc nghiệm 3 kỹ năng'
                        : activeLesson.isPublic
                          ? 'Bài công khai của cộng đồng • Chế độ chỉ đọc'
                          : 'Bài được chia sẻ với bạn • Chế độ chỉ đọc'}
                </p>
              </div>
              <div className="header-right">
                <div className="global-audio-controls">
                  <AppButton
                    className={`btn ${speechRate !== 1.0 ? 'active' : ''}`}
                    title="Chuyển tốc độ đọc"
                    onClick={() => setSpeechRate((r) => (r === 1.0 ? 0.75 : 1.0))}
                  >
                    Tốc độ: {speechRate === 1.0 ? '1.0x' : '0.75x'}
                  </AppButton>
                  <AppButton
                    className="btn"
                    title="Chọn nguồn giọng đọc"
                    onClick={() => setAudioMode((m) => ((m + 1) % 3) as AudioMode)}
                  >
                    Nguồn: {AUDIO_MODES[audioMode]}
                  </AppButton>
                </div>
                {canEdit &&
                (!activeLesson.kind || activeLesson.kind === 'vocab') ? (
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
                ) : canEdit && activeLesson.kind === 'dialogue' ? (
                  <span className="readonly-badge">
                    💬 {activeLesson.dialogue?.turns.length ?? 0} lượt hội thoại
                  </span>
                ) : canEdit && activeLesson.kind === 'note' ? (
                  <span className="readonly-badge">📝 Ngữ pháp</span>
                ) : (
                  <span className="readonly-badge">👀 Chỉ đọc</span>
                )}
              </div>
            </div>

            <nav className="nav-tabs">
              {activeLesson.kind === 'note' ? (
                <button
                  className={`tab-btn ${currentTab === 'note' ? 'active' : ''}`}
                  onClick={() => setCurrentTab('note')}
                >
                  📝 Ngữ pháp
                </button>
              ) : activeLesson.kind === 'dialogue' ? (
                <>
                  <button
                    className={`tab-btn ${currentTab === 'dialogue' ? 'active' : ''}`}
                    onClick={() => setCurrentTab('dialogue')}
                  >
                    💬 Hội thoại ({dialogueTurns})
                  </button>
                  {canEdit && (
                    <button
                      className={`tab-btn ${currentTab === 'dialogueEdit' ? 'active' : ''}`}
                      onClick={() => setCurrentTab('dialogueEdit')}
                    >
                      ✏️ Chỉnh sửa
                    </button>
                  )}
                  <button
                    className={`tab-btn ${currentTab === 'dialogueQuestions' ? 'active' : ''}`}
                    onClick={() => setCurrentTab('dialogueQuestions')}
                  >
                    ❓ Câu hỏi ({dialogueQuestions})
                  </button>
                  <button
                    className={`tab-btn ${currentTab === 'table' ? 'active' : ''}`}
                    onClick={() => setCurrentTab('table')}
                  >
                    📋 Từ vựng ({total})
                  </button>
                </>
              ) : (
                <>
                  <button
                    className={`tab-btn ${currentTab === 'table' ? 'active' : ''}`}
                    onClick={() => setCurrentTab('table')}
                  >
                    📋 Từ vựng ({total})
                  </button>
                  <button
                    className={`tab-btn ${currentTab === 'reading' ? 'active' : ''}`}
                    onClick={() => setCurrentTab('reading')}
                  >
                    📖 Luyện đọc
                  </button>
                  <button
                    className={`tab-btn ${currentTab === 'analysis' ? 'active' : ''}`}
                    onClick={() => setCurrentTab('analysis')}
                  >
                    🔍 Phân tích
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
                    🎯 Trắc nghiệm
                  </button>
                  {user && ownLessonsRef.current.some((l) => (l.items?.length ?? 0) > 0) && (
                    <button
                      className={`tab-btn ${currentTab === 'mixedQuiz' ? 'active' : ''}`}
                      onClick={handleOpenMixedQuiz}
                    >
                      🎲 Trộn
                    </button>
                  )}
                </>
              )}
            </nav>
          </header>

          {currentTab === 'note' && activeLesson.kind === 'note' && (
            canEdit && noteEditing ? (
              <React.Suspense
                fallback={
                  <div className="grammar-editor-loading">Đang tải trình soạn thảo…</div>
                }
              >
                <GrammarEditor
                  key={`${activeKey}:edit:${noteEditSeq}`}
                  doc={activeLesson.noteDoc}
                  readOnly={false}
                  onDirtyChange={setEditorDirty}
                  onChange={(next) => {
                    handleSaveNoteDoc(next);
                    setNoteEditing(false);
                    setNoteJustSaved(true);
                  }}
                  onCancel={() => setNoteEditing(false)}
                />
              </React.Suspense>
            ) : (
              <>
                {canEdit && (
                  <div className="grammar-preview-toolbar">
                    <AppButton
                      className="btn btn-primary"
                      type="button"
                      onClick={() => {
                        setNoteJustSaved(false);
                        setNoteEditSeq((n) => n + 1);
                        setNoteEditing(true);
                      }}
                    >
                      {isGrammarDocEmpty(activeLesson.noteDoc)
                        ? '✏️ Soạn nội dung'
                        : '✏️ Sửa'}
                    </AppButton>
                    {noteJustSaved && (
                      <span className="grammar-editor-saved" role="status">
                        ✓ Đã lưu
                      </span>
                    )}
                  </div>
                )}
                {isGrammarDocEmpty(activeLesson.noteDoc) ? (
                  <div className="grammar-editor-empty">Bài ngữ pháp chưa có nội dung.</div>
                ) : (
                  <GrammarDocPreview doc={activeLesson.noteDoc} />
                )}
              </>
            )
          )}

          {currentTab === 'dialogue' && activeLesson.kind === 'dialogue' && (
            <DialogueView
              content={activeLesson.dialogue || { turns: [], questions: [] }}
              onPlayAudio={(text) => handlePlayAudio(text)}
            />
          )}

          {currentTab === 'dialogueEdit' && canEdit && activeLesson.kind === 'dialogue' && (
            <DialogueEditor
              value={activeLesson.dialogue || { turns: [], questions: [] }}
              onChange={handleSaveDialogue}
              onDirtyChange={setEditorDirty}
              onPlayAudio={(text) => handlePlayAudio(text)}
            />
          )}

          {currentTab === 'dialogueQuestions' && activeLesson.kind === 'dialogue' && (
            <>
              {canEdit && (
                <div className="toolbar-card dialogue-question-toolbar">
                  <div className="toolbar-group">
                    <AppButton
                      className={`btn ${!questionEditMode ? 'active' : ''}`}
                      onClick={() => setQuestionEditMode(false)}
                    >
                      🎯 Làm bài
                    </AppButton>
                    <AppButton
                      className={`btn ${questionEditMode ? 'active' : ''}`}
                      onClick={() => setQuestionEditMode(true)}
                    >
                      ✏️ Soạn
                    </AppButton>
                  </div>
                </div>
              )}
              {canEdit && questionEditMode ? (
                <QuestionBuilder
                  value={activeLesson.dialogue?.questions || []}
                  onSave={handleSaveQuestions}
                  onDirtyChange={setEditorDirty}
                />
              ) : (
                <DialogueQuizView
                  questions={activeLesson.dialogue?.questions || []}
                  ownerId={activeLesson.ownerId || ''}
                  lessonId={activeLesson.id}
                  canSubmit={Boolean(user)}
                />
              )}
            </>
          )}

          {currentTab === 'table' && activeLesson.kind !== 'note' && (
            <TableView
              key={activeKey}
              items={items}
              speakingId={speakingId}
              onPlayAudio={(item) => handlePlayAudio(item.hanzi, undefined, item.id)}
              onOpenStroke={(item) => setStrokeModalItem(item)}
              onCycleStatus={handleCycleStatus}
              onDeleteWord={handleDeleteWord}
              onDeleteWords={handleDeleteWords}
              onRefreshAllRadicals={handleRefreshAllRadicals}
              onOpenImport={() => setImportModalOpen(true)}
              onExportExcel={handleExportExcel}
              onExportTxt={handleExportTxt}
              readOnly={!canEdit}
            />
          )}

          {currentTab === 'reading' && (!activeLesson.kind || activeLesson.kind === 'vocab') && (
            <ReadingView
              items={items}
              ownerId={activeLesson.ownerId || ''}
              lessonId={activeLesson.id}
              availableLessons={folderLessonsPool}
              canGenerate={Boolean(user)}
              currentUserId={user?.id}
              onPlayAudio={(text) => handlePlayAudio(text)}
              onRequestLogin={() => setAuthModalOpen(true)}
              onSharePassage={handleSharePassage}
              onOpenPassage={handleOpenPassage}
              onPassagesChanged={() => {
                void refreshMyPassages();
                void refreshPublicPassages();
              }}
            />
          )}

          {currentTab === 'analysis' && (!activeLesson.kind || activeLesson.kind === 'vocab') && (
            <VocabAnalysisView
              key={activeKey}
              ownerId={activeLesson.ownerId || ''}
              lessonId={activeLesson.id}
              canAnalyze={Boolean(user)}
              onRequestLogin={() => setAuthModalOpen(true)}
            />
          )}

          {currentTab === 'flashcard' && activeLesson.kind !== 'note' && (
            <FlashcardView
              key={activeKey}
              items={items}
              onPlayAudio={(text) => handlePlayAudio(text)}
              onOpenStroke={(item) => setStrokeModalItem(item)}
              onSetStatus={handleSetStatus}
              readOnly={!canEdit}
            />
          )}

          {currentTab === 'quiz' && activeLesson.kind !== 'note' && (
            <QuizView
              key={activeKey}
              items={items}
              onPlayAudio={(text, overrideRate) => handlePlayAudio(text, overrideRate)}
              onOpenStroke={(item) => setStrokeModalItem(item)}
              onSetStatus={handleSetStatus}
              readOnly={!canEdit}
            />
          )}

          {currentTab === 'mixedQuiz' && activeLesson.kind !== 'note' && mixedQuizItems.length > 0 && (
            <>
              <div className="mixed-quiz-banner">
                🎲 Đang trộn <strong>{mixedQuizItems.length}</strong> từ từ{' '}
                <strong>{mixedQuizLessonNames.length}</strong> bài
                {mixedQuizLessonNames.length > 0 && (
                  <span className="mixed-quiz-banner-names">
                    {' '}
                    — {mixedQuizLessonNames.join(', ')}
                  </span>
                )}
              </div>
              <QuizView
                key={mixedQuizLessonNames.join('|')}
                items={mixedQuizItems}
                onPlayAudio={(text, overrideRate) => handlePlayAudio(text, overrideRate)}
                onOpenStroke={(item) => setStrokeModalItem(item)}
                onSetStatus={handleSetStatus}
                readOnly={true}
              />
            </>
          )}

          {currentTab === 'mixedQuiz' && activeLesson.kind !== 'note' && mixedQuizItems.length === 0 && (
            <div className="empty-state-card" style={{ textAlign: 'center', padding: 40 }}>
              <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Chưa chọn bài học</h2>
              <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
                Bấm tab <strong>Trộn</strong> để chọn bài học.
              </p>
              <AppButton className="btn btn-primary" onClick={handleOpenMixedQuiz}>
                🎲 Chọn bài học
              </AppButton>
            </div>
          )}
        </div>
      )}
          </div>
        </AppDialog>
      )}

      {/* Stroke Order Modal */}
      <StrokeOrderModal
        item={strokeModalItem}
        onClose={() => setStrokeModalItem(null)}
        onPlayAudio={(text) => handlePlayAudio(text)}
      />

      {/* Import / Add Vocabulary Modal */}
      <ImportModal
        isOpen={importModalOpen && canEdit && activeLesson?.kind !== 'note'}
        lessonName={activeLesson?.name || ''}
        onClose={() => setImportModalOpen(false)}
        onSaveRows={handleSaveImportedRows}
      />

      {/* Auth Modal */}
      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      {/* Chat AI toàn cục: hội thoại chỉ trong phiên app */}
      <AiChatPanel user={user} onRequestLogin={() => setAuthModalOpen(true)} />

      {/* Chia sẻ bài học: mọi người hoặc theo tài khoản */}
      <ShareModal
        isOpen={shareOpen && canEdit && Boolean(activeLesson)}
        lessonName={activeLesson?.name || ''}
        initialPublic={Boolean(activeLesson?.isPublic)}
        initialSharedWith={activeLesson?.sharedWith || []}
        onClose={() => setShareOpen(false)}
        onSave={handleSaveSharing}
      />

      {/* Chia sẻ đoạn văn luyện đọc: công khai hoặc theo tài khoản */}
      <ShareModal
        isOpen={Boolean(passageShareTarget)}
        lessonName={passageShareTarget?.title || 'Đoạn văn luyện đọc'}
        initialPublic={Boolean(passageShareTarget?.isPublic)}
        initialSharedWith={passageShareTarget?.sharedWith || []}
        onClose={() => setPassageShareTarget(null)}
        onSave={handleSavePassageSharing}
      />

      {/* Chọn bài cho Kiểm tra trộn */}
      <MixedQuizLessonSelector
        isOpen={mixedQuizOpen}
        onClose={() => setMixedQuizOpen(false)}
        onStartQuiz={handleStartMixedQuiz}
        lessons={ownLessonsRef.current.filter((l) => (l.items?.length ?? 0) > 0)}
      />

      {/* Tạo bài mới: một popup gồm tên bài học + loại bài học (đoạn văn: tên disabled, AI tự đặt tên) */}
      <CreateLessonModal
        isOpen={createLessonOpen}
        folderName={folders.find((folder) => folder.id === pendingFolderId)?.name}
        onCancel={() => {
          setCreateLessonOpen(false);
          setPendingFolderId(null);
        }}
        onSubmit={handleSubmitCreateLesson}
      />

      {/* Bước 2 khi tạo Đoạn văn: chọn model AI + các bài nguồn (mặc định tất cả) */}
      <ReadingPassageOptionsDialog
        isOpen={readingOptionsOpen}
        lessons={ownLessons}
        userId={user?.id}
        onClose={() => {
          setReadingOptionsOpen(false);
          setReadingOptionsFolderId(null);
        }}
        onConfirm={handleConfirmReadingOptions}
      />

      {/* Đổi tên bài học (thay cho window.prompt) */}
      <TextPromptModal
        isOpen={lessonPrompt !== null}
        title="✏️ Đổi tên bài"
        description="Tên mới sẽ được cập nhật cho bài học đang mở."
        label="Tên bài học"
        initialValue={lessonPrompt?.initial || ''}
        placeholder="vd: Bài 5 - Mua sắm"
        confirmLabel="Đổi tên"
        onCancel={() => setLessonPrompt(null)}
        onSubmit={handleSubmitLessonName}
      />

      {/* Tạo / đổi tên folder lưu trữ bài học */}
      <TextPromptModal
        isOpen={folderPrompt !== null}
        title={folderPrompt?.mode === 'rename' ? '✏️ Đổi tên folder' : '📁 Tạo folder'}
        description={
          folderPrompt?.mode === 'rename'
            ? 'Tên mới sẽ được cập nhật cho folder đang mở.'
            : 'Folder dùng để nhóm các bài học, ví dụ HSK1, HSK2, Giao tiếp…'
        }
        label="Tên folder"
        initialValue={folderPrompt?.initial || ''}
        placeholder="vd: HSK1"
        confirmLabel={folderPrompt?.mode === 'rename' ? 'Đổi tên' : 'Tạo folder'}
        onCancel={() => setFolderPrompt(null)}
        onSubmit={handleSubmitFolderName}
      />

      {/* Hộp thoại xác nhận / thông báo (thay cho window.confirm / alert) */}
      <ConfirmModal
        isOpen={dialog !== null}
        title={dialog?.title || ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        thirdLabel={dialog?.thirdLabel}
        cancelLabel={dialog?.cancelLabel}
        danger={dialog?.danger}
        onConfirm={() => finishDialog('confirm')}
        onThird={() => finishDialog('third')}
        onCancel={() => finishDialog('cancel')}
      />
        </div>
      </main>
      </div>

      <footer className="app-footer">
        © {new Date().getFullYear()} Tuvung · Học từ vựng tiếng Trung
      </footer>
    </div>
  );
}

export default App;
