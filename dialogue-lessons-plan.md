# Plan: Bài học hội thoại (dialogue lessons), chấm điểm phát âm & câu hỏi

> Trạng thái: **Phase A + B đã code xong (hội thoại, bộ câu hỏi, chấm điểm máy). Phase C–E chưa làm.**
> Cập nhật: 2026-12-07.
> Phạm vi: mở rộng app từ "bài học = danh sách từ vựng" sang hỗ trợ thêm
> **bài học hội thoại** kèm chấm điểm phát âm, phân tích nội dung hội thoại
> (AI) và bộ câu hỏi do giáo viên/chủ bài định nghĩa, có chấm điểm.

---

## 1. Mục tiêu

1. User tạo được **bài học 2 loại**:
   - `vocab` — danh sách từ vựng (như hiện tại).
   - `dialogue` — một bài khoá hội thoại: nhiều lượt nói (turn), có thể có
     audio, pinyin, nghĩa; kèm danh sách từ vựng rút ra và bộ câu hỏi.
2. **Chấm điểm phát âm**: user bấm micro, đọc lại một lượt/câu; backend gọi
   dịch vụ nhận dạng + đánh giá phát âm, trả điểm 0–100 kèm chi tiết từng từ.
3. **Phân tích nội dung hội thoại**: backend gọi LLM để trích từ vựng, điểm
   ngữ pháp, tóm tắt, và **gợi ý câu hỏi** cho bài.
4. **Định nghĩa câu hỏi & chấm điểm**: chủ bài tự tạo câu hỏi (trắc nghiệm,
   đúng/sai, điền khuyết, sắp xếp, trả lời ngắn); user làm bài và nhận điểm.
   Câu trả lời ngắn được LLM chấm theo rubric, còn lại chấm máy.

**Không thay đổi** luồng từ vựng hiện có: Table / Flashcard / Quiz vẫn hoạt động
y nguyên với lesson `kind = 'vocab'`.

---

## 2. Quyết định thiết kế (đã chốt)

| Vấn đề | Quyết định |
|---|---|
| Lưu hội thoại ở đâu | Mở rộng bảng `lessons` (thêm `kind`, `dialogue`) thay vì bảng mới, để **tái dùng** folders/shares/admin reports |
| Kiểu dữ liệu hội thoại | `jsonb` (turns + vocab + questions) — linh hoạt, không cần migration mỗi lần thêm field |
| Chấm phát âm | **Azure Speech Pronunciation Assessment** (điểm accuracy/fluency/completeness/prosody). Dự phòng: Google STT + so khớp |
| Phân tích AI & chấm câu trả lời ngắn | LLM server-side (OpenAI/Anthropic/Gemini), key **chỉ ở backend** |
| Lưu lượt làm bài | Bảng `dialogue_attempts` (điểm + feedback), tách khỏi nội dung bài |
| Audio của user | Gửi thẳng lên backend → provider; **không lưu** mặc định. Tuỳ chọn lưu Supabase Storage sau |
| Chấm câu hỏi | Trắc nghiệm/đúng-sai/điền khuyết/sắp xếp: chấm máy (deterministic). Trả lời ngắn: LLM chấm + rubric |
| Quyền | Chủ bài sửa nội dung; user được chia sẻ chỉ làm bài & xem; guest chỉ xem bài public, không lưu điểm |

---

## 3. Kiến trúc tổng thể

```
┌────────────────────────── Frontend (React + Vite) ──────────────────────────┐
│ DialogueEditor · DialogueView · PronunciationTrainer · DialogueQuizView      │
│ DialogueAnalysisPanel · QuestionBuilder                                      │
│  └─ dùng audio.ts (TTS), apiClient.ts (fetch + Bearer token)                  │
└───────────────────────────────────┬─────────────────────────────────────────┘
                                    │ HTTPS /api
┌───────────────────────────────────▼─────────────────────────────────────────┐
│ Backend (Express + TS)                                                       │
│  routes.ts  ── /lessons (CRUD, kind=dialogue)                                │
│             ── /lessons/:id/analyze        (AI phân tích, gợi ý câu hỏi)     │
│             ── /lessons/:id/pronunciation  (audio → điểm phát âm)            │
│             ── /lessons/:id/attempts       (lưu/đọc lượt làm bài)            │
│  services: dialogueAi.ts · pronunciation.ts · grading.ts                     │
│  supabase.ts (RPC/CRUD) · auth.ts (token HMAC)                               │
└───────┬───────────────────────────────┬─────────────────────────────────────┘
        │                               │
┌───────▼────────┐            ┌─────────▼──────────────────────────────┐
│ Supabase        │            │ External providers (server-side only)  │
│ lessons(+kind,  │            │ · Azure Speech (pronunciation)        │
│  dialogue)      │            │ · LLM (OpenAI/Anthropic/Gemini)       │
│ dialogue_attempts│           │ · (TTS sẵn có: Google/Youdao/local)    │
└─────────────────┘            └────────────────────────────────────────┘
```

**Nguyên tắc:** frontend không bao giờ giữ key AI/Azure. Mọi audio và nội dung
gửi backend; backend kiểm tra token + quyền sở hữu trước khi gọi provider.

---

## 4. Mô hình dữ liệu

### 4.1. Mở rộng `public.lessons`

File mới: `supabase-dialogue-lessons.sql` (chạy sau `supabase-login-users.sql`).

```sql
alter table public.lessons
  add column if not exists kind text not null default 'vocab';

alter table public.lessons
  drop constraint if exists lessons_kind_check;
alter table public.lessons
  add constraint lessons_kind_check check (kind in ('vocab', 'dialogue'));

-- Nội dung hội thoại; null với bài từ vựng.
alter table public.lessons
  add column if not exists dialogue jsonb;
```

> `items` vẫn giữ nguyên: với bài `dialogue`, `items` chứa **danh sách từ vựng
> rút ra** (cùng cấu trúc `VocabItem`), nên báo cáo admin (`jsonb_array_length`)
> và các thống kê hiện có không cần sửa.

### 4.2. Cấu trúc `dialogue` (jsonb)

```jsonc
{
  "title": "Mua sắm ở chợ",
  "scenario": "Hai người mua táo ở chợ truyền thống",
  "level": "HSK2",
  "audioUrl": null,                // audio toàn bài (tuỳ chọn)
  "turns": [
    {
      "id": 1,
      "speaker": "A",               // nhãn người nói: A / B / Nhân viên...
      "hanzi": "你好！苹果多少钱一斤？",
      "pinyin": "nǐ hǎo! píngguǒ duōshǎo qián yì jīn?",
      "meaning": "Xin chào! Táo bao nhiêu tiền một cân?",
      "audioUrl": null              // audio riêng của lượt (tuỳ chọn)
    }
  ],
  "questions": [
    {
      "id": 1,
      "type": "single_choice",      // single_choice | multi_choice |
                                    // true_false | fill_blank |
                                    // ordering | short_answer
      "prompt": "Người mua hỏi giá loại quả gì?",
      "options": ["Táo", "Cam", "Chuối", "Nho"],
      "answer": [0],                // index đáp án đúng (mảng)
      "explanation": "Câu 1 nhắc '苹果' = táo.",
      "points": 10
    },
    {
      "id": 2,
      "type": "short_answer",
      "prompt": "Vì sao người bán giảm giá?",
      "answer": "Vì mua nhiều",
      "rubric": "Chấp nhận mọi câu nêu ý 'mua số lượng nhiều' hoặc 'mua 3 cân trở lên'.",
      "points": 20
    }
  ]
}
```

### 4.3. Bảng `dialogue_attempts`

```sql
create table if not exists public.dialogue_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.login_users(id) on delete cascade,
  owner_id uuid not null references public.login_users(id) on delete cascade,
  lesson_id text not null,
  kind text not null check (kind in ('pronunciation', 'questions')),
  score numeric(5,2),             -- 0..100
  payload jsonb not null default '{}'::jsonb,  -- câu trả lời / transcript
  detail jsonb not null default '{}'::jsonb,   -- feedback từng câu/từ
  created_at timestamptz not null default now(),
  foreign key (owner_id, lesson_id)
    references public.lessons (user_id, id) on delete cascade
);

create index if not exists dialogue_attempts_user_idx
  on public.dialogue_attempts (user_id, created_at desc);
create index if not exists dialogue_attempts_lesson_idx
  on public.dialogue_attempts (owner_id, lesson_id, created_at desc);
```

> RLS: bật RLS, nhưng vì thiết kế auth custom (anon key ở server), API là lớp
> kiểm soát chính. Grant cho `anon, authenticated` giống `lessons`, và backend
> luôn lọc theo `user_id` từ token.

---

## 5. Backend

### 5.1. Types (`backend/src/types.ts`)

```ts
export type LessonKind = 'vocab' | 'dialogue';

export interface DialogueTurn {
  id: number;
  speaker: string;
  hanzi: string;
  pinyin: string;
  meaning: string;
  audioUrl?: string | null;
}

export type DialogueQuestionType =
  | 'single_choice' | 'multi_choice' | 'true_false'
  | 'fill_blank' | 'ordering' | 'short_answer';

export interface DialogueQuestion {
  id: number;
  type: DialogueQuestionType;
  prompt: string;
  options?: string[];
  answer?: number[] | string[] | string;
  explanation?: string;
  rubric?: string;
  points?: number;
}

export interface DialogueContent {
  title?: string;
  scenario?: string;
  level?: string;
  audioUrl?: string | null;
  turns: DialogueTurn[];
  questions: DialogueQuestion[];
}

export interface Lesson {
  // ...các field hiện có
  kind: LessonKind;
  dialogue?: DialogueContent | null;
}
```

### 5.2. `parseLesson` (routes.ts)

- Thêm `kind` (mặc định `'vocab'`, chỉ nhận `vocab | dialogue`).
- Với `dialogue`: normalize `turns` (id, speaker, hanzi, pinyin, meaning,
  audioUrl) và `questions` (type hợp lệ, options/answer/rubric/points).
- Giới hạn: tối đa 200 turns, 100 questions, độ dài chuỗi cắt hợp lý.
- `items` vẫn parse như cũ (danh sách từ vựng rút ra).

### 5.3. API routes mới

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| `PUT` | `/api/lessons/:id` | requireAuth | Đã có; nhận thêm `kind` + `dialogue` |
| `POST` | `/api/lessons/:id/analyze` | requireAuth (owner) | LLM phân tích hội thoại: từ vựng, ngữ pháp, gợi ý câu hỏi |
| `POST` | `/api/lessons/:id/pronunciation` | requireAuth | Nhận audio (multipart/base64), gọi Azure, trả điểm + chi tiết |
| `POST` | `/api/lessons/:id/attempts` | requireAuth | Lưu lượt làm bài (kèm chấm điểm server-side) |
| `GET` | `/api/lessons/:id/attempts` | requireAuth | Lịch sử lượt làm của chính user |

Chi tiết request/response:

#### `POST /api/lessons/:id/analyze`
```jsonc
// request
{ "turns": [ ... ] }        // hoặc bỏ trống → dùng dialogue đã lưu
// response
{
  "summary": "Cuộc hội thoại mua bán ở chợ...",
  "vocab": [{ "hanzi": "苹果", "pinyin": "píngguǒ", "meaning": "quả táo" }],
  "grammar": [{ "pattern": "多少钱一斤", "explain": "Hỏi giá theo cân" }],
  "suggestedQuestions": [ { "type": "single_choice", "prompt": "...", "options": [...], "answer": [0] } ]
}
```
Không ghi DB trừ khi client gọi `PUT /lessons/:id` để lưu.

#### `POST /api/lessons/:id/pronunciation`
```jsonc
// request: multipart/form-data
//   audio: Blob (webm/ogg/wav, ≤ 8MB, ≤ 60s)
//   referenceText: "你好！苹果多少钱一斤？"
//   turnId: "1"
// response
{
  "turnId": 1,
  "transcript": "你好苹果多少钱一斤",
  "score": 87.5,
  "accuracy": 90, "fluency": 85, "completeness": 88, "prosody": 80,
  "words": [
    { "word": "你好", "accuracy": 95 },
    { "word": "苹果", "accuracy": 88, "errorType": "None" }
  ]
}
```
Backend tự lưu `dialogue_attempts` (kind=`pronunciation`) nếu thành công.

#### `POST /api/lessons/:id/attempts`
```jsonc
// request
{
  "answers": [
    { "questionId": 1, "value": [0] },
    { "questionId": 2, "value": "vì mua nhiều" }
  ]
}
// response
{
  "score": 85,
  "maxScore": 100,
  "results": [
    { "questionId": 1, "correct": true, "awarded": 10, "correctAnswer": [0] },
    { "questionId": 2, "correct": true, "awarded": 20, "feedback": "Nêu đúng ý..." }
  ]
}
```

### 5.4. Service layer

```
backend/src/services/
  dialogueAi.ts      // gọi LLM: analyzeDialogue(), generateQuestions(), gradeShortAnswer()
  pronunciation.ts   // gọi Azure Pronunciation Assessment, map kết quả
  grading.ts         // chấm deterministic các loại câu hỏi + gọi LLM cho short_answer
```

- `dialogueAi.ts`: prompt tiếng Trung → trả JSON (dùng `response_format`).
  Validate JSON; nếu lỗi → `ApiError(502, ...)`.
- `pronunciation.ts`: gọi Azure REST endpoint
  `/stt/v1/.../pronunciation/assessment`; fallback nếu chưa cấu hình env →
  `ApiError(503, 'Chưa cấu hình dịch vụ chấm phát âm.')`.
- `grading.ts`:
  - `single_choice/multi_choice/true_false`: so sánh mảng index.
  - `fill_blank`: so khớp chuẩn hoá (trim, lowercase, bỏ dấu câu).
  - `ordering`: so sánh thứ tự.
  - `short_answer`: gọi `gradeShortAnswer()` với `rubric` + `points`.

### 5.5. Env mới

`backend/src/config.ts` thêm (đều optional; thiếu → tính năng báo lỗi 503):

| Biến | Dùng cho |
|---|---|
| `AZURE_SPEECH_KEY` | Chấm phát âm |
| `AZURE_SPEECH_REGION` | Chấm phát âm (vd `southeastasia`) |
| `AI_PROVIDER` | `openai` / `anthropic` / `gemini` |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` | Phân tích + chấm câu trả lời ngắn |
| `AI_MODEL` | Model dùng (vd `gpt-4o-mini`) |
| `AI_MAX_TOKENS` | Giới hạn chi phí |

Cập nhật `AGENTS.md`, `render.yaml` (các biến `sync: false` để nhập tay).

---

## 6. Frontend

### 6.1. Types (`frontend/src/types.ts`)

Đồng bộ `LessonKind`, `DialogueTurn`, `DialogueQuestion`, `DialogueContent`,
`PronunciationResult`, `AttemptResult` (như backend).

### 6.2. Component mới

```
src/components/dialogue/
  DialogueEditor.tsx        // tạo/sửa hội thoại: turns + từ vựng + câu hỏi
  DialogueTurnRow.tsx       // 1 lượt: speaker, hanzi, pinyin, nghĩa, TTS, audio
  DialogueView.tsx          // xem/phát hội thoại (play từng lượt / play all)
  DialogueQuizView.tsx      // làm bộ câu hỏi + hiển thị kết quả
  QuestionBuilder.tsx       // định nghĩa câu hỏi (form theo từng type)
  PronunciationTrainer.tsx  // ghi âm + gửi chấm + hiển thị điểm/chi tiết
  DialogueAnalysisPanel.tsx // hiện phân tích AI + nút "Gợi ý câu hỏi"
```

### 6.3. Tích hợp `App.tsx`

- Khi tạo bài: chọn **loại** `Từ vựng` / `Hội thoại`.
- `lesson.kind === 'dialogue'` → tab bar:
  - `💬 Hội thoại` (`DialogueView`)
  - `❓ Câu hỏi` (`DialogueQuizView`)
  - `🎤 Luyện phát âm` (`PronunciationTrainer`)
  - `🧠 Phân tích` (`DialogueAnalysisPanel`) — chỉ chủ bài, hoặc ai cũng xem
  - `📚 Từ vựng` (`TableView`) — danh sách từ rút ra
  - `✏️ Chỉnh sửa` (`DialogueEditor`) — chỉ chủ bài
- `kind === 'vocab'` giữ nguyên hành vi hiện tại.
- Lưu ý: `activeLessonId` vẫn là composite `ownerId:id`; không đổi.
- Mutation vẫn đi qua `upsertLesson()` fire-and-forget (cùng pattern hiện có).

### 6.4. Ghi âm & chấm phát âm

```ts
const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
const recorder = new MediaRecorder(stream);      // webm/opus
// thu → Blob → FormData → POST /api/lessons/:id/pronunciation
```
- Xin quyền micro trước khi ghi; hiện trạng thái đang ghi.
- Hiển thị: điểm tổng (vòng tròn màu), điểm từng từ, transcript.
- Tái sử dụng `ProgressRing` cho trạng thái xử lý.
- Nếu chưa cấu hình Azure → nút disable + hint "Chưa bật chấm phát âm".

### 6.5. Nhập hội thoại tự động (tuỳ chọn, phase sau)

- Cho phép dán text hội thoại (`A: ... / B: ...`) → parser tách turns.
- Hoặc upload audio → backend STT + LLM tách turns (phase muộn).

---

## 7. Luồng chấm điểm

### 7.1. Phát âm
1. User chọn một lượt → bấm 🎤 đọc.
2. FE ghi âm → `POST /pronunciation` với `referenceText`.
3. BE kiểm tra quyền, gọi Azure Pronunciation Assessment.
4. Map kết quả → `{score, accuracy, fluency, completeness, prosody, words[]}`.
5. Lưu `dialogue_attempts` (kind=`pronunciation`).
6. FE hiển thị điểm + feedback; có thể nghe lại.

### 7.2. Câu hỏi
1. User mở tab Câu hỏi → trả lời từng câu.
2. Bấm **Chấm điểm** → `POST /attempts`.
3. BE `grading.ts`: chấm máy các loại đóng; `short_answer` gọi LLM.
4. Trả `score`, `maxScore`, `results[]` (đúng/sai, đáp án, feedback).
5. Lưu attempt + FE hiển thị kết quả từng câu.

### 7.3. Phân tích
1. Chủ bài bấm **Phân tích bằng AI**.
2. BE gọi LLM → summary, vocab, grammar, suggestedQuestions.
3. FE hiển thị; user có thể "Thêm vào từ vựng" hoặc "Thêm câu hỏi" (chỉnh sửa trước khi lưu).

---

## 8. Bảo mật & chi phí

- **Key AI/Azure chỉ ở backend**; thêm vào Render env (`sync: false`).
- **Rate limit** theo user cho `/analyze` và `/pronunciation` (vd 30/phút).
- Giới hạn audio: ≤ 8MB, ≤ 60s; validate MIME.
- **Owner check**: chỉ chủ bài được `analyze`/lưu nội dung; user khác chỉ
  `pronunciation`/`attempts` trên bài họ được phép xem.
- **Chi phí**: Azure Speech tính theo giờ âm thanh; LLM theo token. Đặt
  `AI_MAX_TOKENS`, cache kết quả phân tích (lưu vào `dialogue` sau khi chủ bài duyệt)
  để tránh gọi lại.
- Guest: xem bài public (không lưu attempt/lịch sử).

---

## 9. Phases

### Phase A — Nền tảng hội thoại (không AI)
- [x] `supabase-dialogue-lessons.sql` (kind, dialogue, dialogue_attempts).
- [x] Types FE/BE; `parseLesson` hỗ trợ kind/dialogue.
- [x] `DialogueEditor` + `DialogueView`; chọn loại bài khi tạo.
- [x] `TableView` hiển thị từ vựng rút ra cho bài dialogue.

**Nghiệm thu:** tạo, sửa, mở, chia sẻ bài hội thoại; reload vẫn còn; bài vocab không đổi hành vi.

### Phase B — Câu hỏi & chấm điểm máy
- [x] `QuestionBuilder` (6 loại câu).
- [x] `DialogueQuizView` + `grading.ts` (deterministic).
- [x] `POST/GET /attempts`, lưu & hiện lịch sử.

**Nghiệm thu:** tạo câu hỏi, làm bài, điểm đúng; short_answer tạm để "chờ AI".

### Phase C — Phân tích AI
- [x] Nhập nhanh cả đoạn hội thoại: tách `Nhân vật: câu`, tự sinh pinyin, dịch nghĩa qua `POST /api/dialogue/translate` (Gemini → Google Translate fallback).
- [ ] `dialogueAi.ts` + `POST /analyze`.
- [ ] `DialogueAnalysisPanel`, thêm vocab/câu hỏi gợi ý vào bài.
- [ ] `gradeShortAnswer()` cho câu trả lời ngắn.

**Nghiệm thu:** phân tích trả JSON hợp lệ; gợi ý thêm được vào bài; chấm short_answer có feedback.

### Phase D — Chấm phát âm
- [ ] `pronunciation.ts` + Azure integration.
- [ ] `PronunciationTrainer` (MediaRecorder + kết quả).
- [ ] Lưu attempt phát âm; hiển thị lịch sử/điểm cao nhất.

**Nghiệm thu:** ghi âm → điểm 0–100 + chi tiết từng từ; thiếu env → 503 + hint.

### Phase E — Hoàn thiện
- [ ] Đưa số liệu hội thoại vào báo cáo admin (số câu hỏi, số lượt làm).
- [ ] Rate limit, giới hạn kích thước, dọn UI mobile.
- [ ] Cập nhật `AGENTS.md`, `render.yaml`, `README`.
- [ ] `npm run build` xanh.

---

## 10. Checklist test

- [ ] Tạo bài hội thoại với ≥ 3 lượt, reload, dữ liệu còn nguyên.
- [ ] Bài `vocab` cũ vẫn mở/quiz/table bình thường.
- [ ] Chia sẻ/folder hoạt động với bài dialogue.
- [ ] User được chia sẻ thấy nội dung nhưng không sửa được.
- [ ] Guest xem bài public; không lưu attempt.
- [ ] Tạo đủ 6 loại câu hỏi; chấm đúng/sai chính xác.
- [ ] Short answer: LLM chấm theo rubric, có feedback.
- [ ] Phát âm: audio hợp lệ → điểm; audio quá lớn/sai định dạng → 400.
- [ ] Thiếu key AI/Azure → 503 với thông báo rõ, UI không crash.
- [ ] Rate limit chặn gọi quá nhiều.
- [ ] `npm run build` thành công.

---

## 11. Rủi ro & gotcha

1. **`items` là jsonb dùng chung** — giữ nguyên cấu trúc `VocabItem` cho bài
   dialogue để báo cáo admin và bảng từ vựng không vỡ.
2. **Composite key `(user_id, id)`** — `dialogue_attempts` phải dùng FK composite
   tới `lessons(user_id, id)`.
3. **Không cache bài học** — mọi thay đổi hội thoại vẫn đi `upsertLesson()`.
4. **Key provider** — tuyệt đối không đưa vào frontend hay `VITE_*`.
5. **Azure pronunciation** yêu cầu audio đúng định dạng & ngôn ngữ (`zh-CN`);
   validate trước khi gọi để tránh tốn phí.
6. **LLM trả JSON sai** — luôn validate + retry 1 lần, rồi báo lỗi thân thiện.
7. **Chi phí** — cache kết quả phân tích sau khi chủ bài duyệt; giới hạn token.
8. **Mobile** — `MediaRecorder` hỗ trợ khác nhau; cần fallback và test Safari/iOS.
9. **Guest** không được ghi attempt; API lọc theo `user_id` từ token.
10. **RLS mở** (thiết kế auth custom) — API vẫn là lớp kiểm soát chính; giữ
    kiểm tra quyền ở cả `routes.ts`.

---

## 12. Chọn provider AI & free tier (kiểm tra 2026-12)

> Số liệu free tier thay đổi liên tục; luôn xem trang giá/rate limit chính thức
> của provider trước khi tin.

### 12.1. LLM (phân tích hội thoại + chấm câu trả lời ngắn)

| Provider | Có free tier thật? | Mức free (tham khảo) | Ghi chú |
|---|---|---|---|
| **Google Gemini** | ✅ Có | Flash-Lite ~15 RPM / **500 request/ngày**; Flash ~5 RPM / 20 request/ngày; Gemma 4 ~14.400/ngày | **Lựa chọn free tốt nhất.** Đủ cho phân tích + chấm câu ngắn ở quy mô nhỏ |
| **OpenAI** | ❌ Không (chỉ là tên tier) | Tài khoản mới phải nạp tối thiểu **$5**; không có credit miễn phí | "Free tier" chỉ là mức usage, request vẫn trừ số dư |
| **Anthropic Claude** | ❌ Không | Tài khoản mới có credit dùng thử nhỏ (không công bố số); sau đó nạp **$5+** | Credit hàng tháng chỉ có trên gói Max/Ultra/Team (trả phí) |

**Khuyến nghị free-first:** dùng **Gemini Flash-Lite** cho `analyze` và
`gradeShortAnswer`. Giữ interface `dialogueAi.ts` trừu tượng để đổi sang
OpenAI/Anthropic sau nếu cần chất lượng cao hơn.

Các lựa chọn free khác (dự phòng): Groq (Llama), OpenRouter (một số model
`:free`), Cloudflare Workers AI (hạn mức free hàng ngày). Đều có rate limit
thấp, phù hợp demo/personal.

### 12.2. Chấm điểm phát âm

| Giải pháp | Free? | Chất lượng | Ghi chú |
|---|---|---|---|
| **Azure Speech — Pronunciation Assessment** | ⚠️ Có tier **F0 free** (giới hạn giờ/tháng, ~5 giờ STT) | ⭐⭐⭐⭐⭐ (accuracy/fluency/completeness/prosody, từng từ) | Tốt nhất cho mục tiêu; cần key + region; vượt hạn mức thì trả phí |
| **Web Speech API** (trình duyệt) | ✅ Miễn phí 100% | ⭐ (chỉ transcript, không chấm âm) | Có thể so khớp transcript với câu mẫu để "đoán" đúng/sai |
| **Groq Whisper large-v3** | ✅ Có free tier (rate-limited) | ⭐⭐ (transcript chính xác, không có điểm phát âm) | So chuỗi transcript ↔ câu mẫu (Levenshtein/pinyin) → điểm tương đối |
| **Speechace / ELSA** | ❌ Trial ngắn | ⭐⭐⭐⭐⭐ | Chuyên chấm phát âm, nhưng trả phí |

**Khuyến nghị free-first:** bắt đầu bằng **Azure F0** (nếu đăng ký được) hoặc
**Groq Whisper + so khớp** làm fallback miễn phí. Thiết kế `pronunciation.ts`
theo interface chung `assess(reference, audio) → { score, words[] }` để đổi
backend dễ dàng. Ghi rõ trong UI: "Điểm chỉ mang tính tham khảo" khi dùng
fallback so khớp.

### 12.3. Chi phí thực tế khi chạy

- LLM: 1 lần phân tích hội thoại ~ vài nghìn token → free tier Gemini đủ dùng
  cho hàng trăm lượt/ngày nếu chọn Flash-Lite.
- Phát âm: mỗi lần đọc ~5–15 giây; Azure F0 ~5 giờ/tháng ≈ hàng nghìn lượt.
- Khuyến nghị: **cache kết quả phân tích** vào `dialogue` sau khi chủ bài duyệt
  để không gọi LLM lặp lại.

---

## 13. Việc tiếp theo

1. Review tài liệu này, chốt: **Gemini Flash-Lite** (free) + **Azure F0** (nếu
   có) hoặc fallback Groq Whisper.
2. Chạy `supabase-dialogue-lessons.sql` trên Supabase.
3. Bắt đầu **Phase A** (schema + types + editor/view) — chưa cần key AI.
