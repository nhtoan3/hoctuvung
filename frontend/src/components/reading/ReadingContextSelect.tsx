import React, { useState } from 'react';
import { AppSelect } from '../../ui/AppSelect';
import { AppTextField } from '../../ui/AppTextField';

/** Giới hạn độ dài ngữ cảnh tự nhập — khớp MAX_READING_CONTEXT_LENGTH ở backend/src/reading.ts. */
export const MAX_READING_CONTEXT_INPUT_LENGTH = 200;

export interface ReadingContextPreset {
  id: string;
  label: string;
  /** Câu mô tả ngữ cảnh gửi cho AI khi chọn preset này. */
  context: string;
}

/** Các ngữ cảnh gợi ý sẵn để đoạn văn có mạch lạc cụ thể thay vì chủ đề chung chung. */
export const READING_CONTEXT_PRESETS: ReadingContextPreset[] = [
  {
    id: 'daily',
    label: 'Đời sống hằng ngày',
    context: 'Một ngày sinh hoạt thường nhật ở nhà và trên đường đi làm/học.',
  },
  {
    id: 'school',
    label: 'Học tập ở trường',
    context: 'Buổi học ở trường: vào lớp, học cùng bạn bè và thầy cô, giờ ra chơi.',
  },
  {
    id: 'travel',
    label: 'Du lịch',
    context: 'Chuyến đi du lịch tham quan một thành phố ở Trung Quốc.',
  },
  {
    id: 'food',
    label: 'Ẩm thực',
    context: 'Một bữa ăn ở quán ăn: gọi món, ăn uống cùng người thân/bạn bè.',
  },
  {
    id: 'family',
    label: 'Gia đình & bạn bè',
    context: 'Thời gian bên gia đình và bạn bè: trò chuyện, cùng nhau làm việc, đi dạo.',
  },
  {
    id: 'health',
    label: 'Sức khỏe & thể thao',
    context: 'Rèn luyện sức khỏe và tập thể thao mỗi ngày.',
  },
  {
    id: 'work',
    label: 'Công việc',
    context: 'Một ngày làm việc ở công ty cùng đồng nghiệp.',
  },
  {
    id: 'shopping',
    label: 'Mua sắm',
    context: 'Đi mua sắm ở cửa hàng/chợ: chọn đồ, hỏi giá và trả tiền.',
  },
];

const AUTO_VALUE = '__auto';
const CUSTOM_VALUE = '__custom';

interface ReadingContextSelectProps {
  /** Báo lên chuỗi ngữ cảnh hiệu lực ('' = tự động để AI tự chọn ngữ cảnh). */
  onChange: (context: string) => void;
  disabled?: boolean;
}

/**
 * Ô chọn ngữ cảnh cho đoạn văn luyện đọc: preset gợi ý hoặc tự nhập tình huống
 * cụ thể. Lựa chọn chỉ giữ trong phiên làm việc của component — không lưu
 * localStorage/DB theo quyết định đợt này. Server vẫn giới hạn đoạn văn trong
 * các từ đã chọn; ngữ cảnh chỉ định hướng nội dung.
 */
export const ReadingContextSelect: React.FC<ReadingContextSelectProps> = ({
  onChange,
  disabled = false,
}) => {
  const [preset, setPreset] = useState(AUTO_VALUE);
  const [customText, setCustomText] = useState('');

  const handlePresetChange = (next: string) => {
    setPreset(next);
    if (next === AUTO_VALUE) {
      onChange('');
    } else if (next === CUSTOM_VALUE) {
      onChange(customText.trim());
    } else {
      onChange(READING_CONTEXT_PRESETS.find((item) => item.id === next)?.context ?? '');
    }
  };

  const handleCustomTextChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const text = event.target.value.slice(0, MAX_READING_CONTEXT_INPUT_LENGTH);
    setCustomText(text);
    onChange(text.trim());
  };

  const options = [
    { value: AUTO_VALUE, label: 'Tự động (AI chọn ngữ cảnh)' },
    ...READING_CONTEXT_PRESETS.map((item) => ({ value: item.id, label: item.label })),
    { value: CUSTOM_VALUE, label: 'Tự nhập ngữ cảnh…' },
  ];

  const hint =
    preset === AUTO_VALUE
      ? 'AI tự chọn một ngữ cảnh mạch lạc phù hợp các từ đã chọn'
      : preset === CUSTOM_VALUE
        ? 'Mô tả ngắn tình huống — AI vẫn chỉ dùng các từ đã chọn'
        : 'Mọi câu sẽ diễn ra trong ngữ cảnh này';

  return (
    <span className="reading-model-select">
      <span className="reading-model-label">🎬 Ngữ cảnh:</span>
      <AppSelect
        className="reading-model-control"
        value={preset}
        options={options}
        onChange={handlePresetChange}
        disabled={disabled}
        aria-label="Chọn ngữ cảnh cho đoạn văn"
      />
      {preset === CUSTOM_VALUE && (
        <AppTextField
          value={customText}
          onChange={handleCustomTextChange}
          disabled={disabled}
          placeholder="VD: Một ngày đi chơi công viên cùng gia đình"
          aria-label="Nhập ngữ cảnh đoạn văn"
          sx={{ minWidth: 240 }}
        />
      )}
      <span className="reading-model-hint">{hint}</span>
    </span>
  );
};
