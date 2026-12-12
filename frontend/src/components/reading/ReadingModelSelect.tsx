import React, { useEffect, useState } from 'react';
import { AppSelect } from '../../ui/AppSelect';
import { ReadingModelOption } from '../../types';
import { fetchReadingModels } from '../../utils/apiClient';

/** Khóa lưu model AI đã chọn cho luyện đọc (chỉ lưu lựa chọn, không phải dữ liệu bài học). */
export const READING_MODEL_STORAGE_KEY = 'tuvung_reading_model_v1';

/**
 * Danh sách dự phòng khi chưa tải được API (backend cũ/chưa deploy):
 * giữ đúng các model free trong backend/src/reading.ts.
 */
export const FALLBACK_READING_MODELS: ReadingModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', description: 'Nhanh, quota free lớn — hợp sinh đoạn văn ngắn' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'Flash mới nhất cho project mới, viết tự nhiên hơn' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', description: 'Thế hệ Flash trước, quota riêng' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', description: 'Nhẹ và nhanh, quota riêng' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', description: 'Model free mạnh nhất hiện tại' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', description: 'Bản cũ — chỉ còn với project đã dùng trước đây' },
];

export function loadStoredReadingModel(): string {
  try {
    return localStorage.getItem(READING_MODEL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveStoredReadingModel(model: string): void {
  try {
    if (model) localStorage.setItem(READING_MODEL_STORAGE_KEY, model);
    else localStorage.removeItem(READING_MODEL_STORAGE_KEY);
  } catch {
    // Bỏ qua: trình duyệt chặn localStorage thì vẫn dùng được trong phiên.
  }
}

/** Model đã lưu chỉ giữ lại khi còn nằm trong danh sách hiện tại; ngược lại về “Tự động”. */
export function resolveValidReadingModel(
  model: string,
  models: ReadingModelOption[]
): string {
  return model && models.some((option) => option.id === model) ? model : '';
}

/** Tải danh sách model free từ backend; lỗi thì dùng danh sách dự phòng ở trên. */
export function useReadingModels(enabled = true): {
  models: ReadingModelOption[];
  defaultModel: string;
} {
  const [models, setModels] = useState<ReadingModelOption[]>(FALLBACK_READING_MODELS);
  const [defaultModel, setDefaultModel] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchReadingModels()
      .then((data) => {
        if (cancelled || data.models.length === 0) return;
        setModels(data.models);
        setDefaultModel(data.defaultModel);
      })
      .catch(() => {
        // Giữ danh sách dự phòng — backend sẽ tự chuyển model dự phòng khi sinh.
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { models, defaultModel };
}

interface ReadingModelSelectProps {
  /** Model đã chọn ('' = tự động theo mặc định máy chủ). */
  value: string;
  onChange: (model: string) => void;
  models: ReadingModelOption[];
  defaultModel?: string;
  disabled?: boolean;
}

/**
 * Ô chọn model Gemini free để sinh đoạn văn. Giá trị '' là chế độ tự động:
 * server thử model mặc định rồi lần lượt chuyển sang các model free khác
 * khi model chính lỗi/quá tải.
 */
export const ReadingModelSelect: React.FC<ReadingModelSelectProps> = ({
  value,
  onChange,
  models,
  defaultModel = '',
  disabled = false,
}) => {
  const selected = models.find((option) => option.id === value);
  const options = [
    {
      value: '',
      label: defaultModel ? `Tự động (${defaultModel})` : 'Tự động — model mặc định',
    },
    ...models.map((model) => ({ value: model.id, label: model.label })),
  ];
  // Luôn hiện rõ lúc này sẽ dùng model nào: model đã chọn, hoặc mặc định khi để Tự động.
  const hint =
    selected?.description ||
    (value === ''
      ? defaultModel
        ? `Tự động dùng ${defaultModel} trước — model bận sẽ tự chuyển sang model free khác`
        : 'Tự động dùng model mặc định của máy chủ'
      : undefined);

  return (
    <span className="reading-model-select">
      <span className="reading-model-label">🤖 Model AI:</span>
      <AppSelect
        className="reading-model-control"
        value={value}
        options={options}
        onChange={onChange}
        disabled={disabled}
        aria-label="Chọn model AI sinh đoạn văn"
      />
      {hint && <span className="reading-model-hint">{hint}</span>}
    </span>
  );
};
