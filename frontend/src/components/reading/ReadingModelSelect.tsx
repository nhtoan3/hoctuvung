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
/**
 * Model mặc định của dropdown khi chưa có lựa chọn đã lưu:
 * phần tử đầu tiên trong danh sách model.
 */
export const DEFAULT_READING_MODEL_ID = 'gemini-3.5-flash-lite';

export const FALLBACK_READING_MODELS: ReadingModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', description: 'Nhanh, quota free lớn — hợp sinh đoạn văn ngắn' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'Flash mới nhất cho project mới, viết tự nhiên hơn' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', description: 'Thế hệ Flash trước, quota riêng' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', description: 'Nhẹ và nhanh, quota riêng' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', description: 'Model free mạnh nhất hiện tại' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', description: 'Bản cũ — chỉ còn với project đã dùng trước đây' },
];

/** Lấy ID model đầu tiên trong danh sách (fallback về DEFAULT_READING_MODEL_ID). */
export function getFirstReadingModelId(models: ReadingModelOption[]): string {
  return models[0]?.id || DEFAULT_READING_MODEL_ID;
}

/**
 * Model đã lưu; chưa có (hoặc giá trị cũ rỗng / không còn trong danh sách dự phòng)
 * thì mặc định phần tử đầu tiên của danh sách.
 */
export function loadStoredReadingModel(): string {
  try {
    const stored = localStorage.getItem(READING_MODEL_STORAGE_KEY) || '';
    return stored && FALLBACK_READING_MODELS.some((option) => option.id === stored)
      ? stored
      : getFirstReadingModelId(FALLBACK_READING_MODELS);
  } catch {
    return getFirstReadingModelId(FALLBACK_READING_MODELS);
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

/**
 * Model đã lưu chỉ giữ lại khi còn nằm trong danh sách hiện tại.
 * Giá trị rỗng ('') hoặc không còn hợp lệ → chuẩn hoá về phần tử đầu tiên của danh sách.
 */
export function resolveValidReadingModel(
  model: string,
  models: ReadingModelOption[]
): string {
  if (model && models.some((option) => option.id === model)) return model;
  return getFirstReadingModelId(models);
}

/** Tải danh sách model free từ backend; lỗi thì dùng danh sách dự phòng ở trên. */
export function useReadingModels(enabled = true): {
  models: ReadingModelOption[];
  defaultModel: string;
} {
  const [models, setModels] = useState<ReadingModelOption[]>(FALLBACK_READING_MODELS);
  const [defaultModel, setDefaultModel] = useState(DEFAULT_READING_MODEL_ID);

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
  /** Model đã chọn (nếu rỗng hoặc không hợp lệ sẽ tự chuẩn hoá về model đầu tiên). */
  value: string;
  onChange: (model: string) => void;
  models: ReadingModelOption[];
  defaultModel?: string;
  disabled?: boolean;
  /** Nhãn hiển thị trước ô chọn (mặc định `🤖 Model AI:`). */
  label?: string;
  /** aria-label cho ô chọn (mặc định theo luồng sinh đoạn văn). */
  ariaLabel?: string;
}

/**
 * Ô chọn model Gemini free để sinh đoạn văn / phân tích / quiz AI.
 * Không còn lựa chọn "Tự động"; luôn mặc định phần tử đầu tiên trong danh sách.
 */
export const ReadingModelSelect: React.FC<ReadingModelSelectProps> = ({
  value,
  onChange,
  models,
  defaultModel: _defaultModel,
  disabled = false,
  label = '🤖 Model AI:',
  ariaLabel = 'Chọn model AI sinh đoạn văn',
}) => {
  const safeValue = resolveValidReadingModel(value, models);
  const selected = models.find((option) => option.id === safeValue) ?? models[0];
  const options = models.map((model) => ({ value: model.id, label: model.label }));
  const hint = selected?.description;

  return (
    <span className="reading-model-select">
      <span className="reading-model-label">{label}</span>
      <AppSelect
        className="reading-model-control"
        value={safeValue}
        options={options}
        onChange={onChange}
        disabled={disabled}
        aria-label={ariaLabel}
      />
      {hint && <span className="reading-model-hint">{hint}</span>}
    </span>
  );
};
