import React from 'react';
import { AppButton } from '../../ui/AppButton';
import { ReadingPassage } from '../../types';

interface ReadingHistorySectionProps {
  passages: ReadingPassage[];
  /** id user hiện tại (để phân biệt đoạn của mình / được chia sẻ). */
  currentUserId?: string;
  title?: React.ReactNode;
  emptyText?: string;
  /** Nút tạo đoạn văn mới (hiển thị ở đầu section). */
  onCreate?: () => void;
  onOpen: (passage: ReadingPassage) => void;
  onShare?: (passage: ReadingPassage) => void;
  onDelete?: (passage: ReadingPassage) => void;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Section danh sách đoạn văn (dùng ở Bài học của tôi & Trang chủ):
 * widget gồm tiêu đề, chip nguồn/công khai, số câu, ngày tạo;
 * nút Mở, Chia sẻ và Xoá chỉ hiện với chủ sở hữu.
 */
export const ReadingHistorySection: React.FC<ReadingHistorySectionProps> = ({
  passages,
  currentUserId,
  title = (
    <>
      <span aria-hidden="true">📖</span> Đoạn văn của tôi
    </>
  ),
  emptyText = 'Chưa có đoạn văn nào. Chọn từ vựng và tạo đoạn văn để luyện đọc.',
  onCreate,
  onOpen,
  onShare,
  onDelete,
}) => {
  return (
    <section className="home-section reading-history-section">
      <div className="home-section-head">
        <h2>{title}</h2>
        <span className="home-section-count">{passages.length} đoạn</span>
      </div>

      {onCreate && (
        <div className="reading-history-create">
          <AppButton type="button" className="btn btn-primary" onClick={onCreate}>
            📖 Tạo đoạn văn
          </AppButton>
        </div>
      )}

      {passages.length === 0 ? (
        <p className="reading-empty">{emptyText}</p>
      ) : (
        <ul className="reading-history-list">
          {passages.map((passage) => {
            const isOwn = Boolean(currentUserId) && passage.userId === currentUserId;
            const sourceNames = (passage.sourceRefs || [])
              .map((ref) => ref.lessonName?.trim())
              .filter(Boolean) as string[];
            return (
              <li className="reading-history-item" key={passage.id}>
                <div className="reading-history-info">
                  <strong>{passage.title || 'Đoạn văn luyện đọc'}</strong>
                  <span>
                    {passage.sentences.length} câu • {formatDate(passage.createdAt)}
                    {sourceNames.length > 0 ? ` • Nguồn: ${sourceNames.join(', ')}` : ''}
                    {passage.authorName && !isOwn ? ` • 👤 ${passage.authorName}` : ''}
                  </span>
                  <span className="passage-item-chips">
                    {passage.isPublic ? (
                      <span className="passage-chip is-public">🌐 Công khai</span>
                    ) : !isOwn ? (
                      <span className="passage-chip">👥 Được chia sẻ với bạn</span>
                    ) : (
                      <span className="passage-chip">🔒 Riêng tư</span>
                    )}
                  </span>
                </div>
                <div className="reading-history-actions">
                  <AppButton className="btn" onClick={() => onOpen(passage)}>
                    Mở
                  </AppButton>
                  {isOwn && onShare && (
                    <AppButton
                      className="btn"
                      onClick={() => onShare(passage)}
                      title="Chia sẻ đoạn văn"
                    >
                      🔗
                    </AppButton>
                  )}
                  {isOwn && onDelete && (
                    <AppButton
                      className="btn btn-danger"
                      onClick={() => onDelete(passage)}
                      title="Xoá đoạn văn"
                    >
                      🗑️
                    </AppButton>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
