import React from 'react';
import { parseRadicalParts } from '../utils/chineseHelpers';

interface Props {
  radicals: string;
}

export const RadicalsDisplay: React.FC<Props> = ({ radicals }) => {
  const parts = parseRadicalParts(radicals);
  if (parts.length === 0) {
    return <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>—</span>;
  }

  return (
    <>
      {parts.map((part, idx) => (
        <span key={idx} className="radical-tag">
          {part.prefix}
          {part.char && <span>{part.char}</span>}
          {part.suffix}
        </span>
      ))}
    </>
  );
};
