import React from 'react';
import { parseRadicalParts } from '../utils/chineseHelpers';
import { getRadicalMeta, useRadicalLibrary } from '../utils/radicalLibrary';

interface Props {
  radicals: string;
}

export const RadicalsDisplay: React.FC<Props> = ({ radicals }) => {
  // Theo dõi thư viện bộ thủ để hiển thị tên + nghĩa ngay khi tải xong.
  useRadicalLibrary();
  const parts = parseRadicalParts(radicals);
  if (parts.length === 0) {
    return <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>—</span>;
  }

  return (
    <>
      {parts.map((part, idx) => {
        const meta = part.char ? getRadicalMeta(part.char) : null;
        if (!meta) {
          return (
            <span key={idx} className="radical-tag">
              {part.prefix}
              {part.char}
              {part.suffix}
            </span>
          );
        }

        return (
          <span key={idx} className="radical-tag" title={meta.meaning || meta.name}>
            <span className="radical-char">{part.char}</span>
            <span className="radical-name">{meta.name}</span>
            {meta.meaning && <span className="radical-meaning">{meta.meaning}</span>}
          </span>
        );
      })}
    </>
  );
};
