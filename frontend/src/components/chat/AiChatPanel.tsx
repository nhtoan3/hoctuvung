import React, { useEffect, useRef, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import { AppDialog } from '../../ui/AppDialog';
import { AppTextField } from '../../ui/AppTextField';
import { ProgressRing } from '../ProgressRing';
import { AuthUser, ChatMessage } from '../../types';
import { sendChatMessage } from '../../utils/apiClient';

interface AiChatPanelProps {
  user: AuthUser | null;
  /** Mở hộp đăng nhập sẵn có khi khách chưa đăng nhập dùng chat. */
  onRequestLogin: () => void;
}

const CHAT_SUGGESTIONS = [
  'Từ “学习” nghĩa là gì? Đặt một câu ví dụ.',
  'Phân biệt 还是 và 或者 như thế nào?',
  'Dịch giúp mình: 今天天气很好，我们一起去公园吧。',
];

/**
 * Chat AI toàn cục (đợt 1): nút nổi 🤖 ở mọi màn hình, cửa sổ chat hỏi đáp
 * chung về tiếng Trung. Hội thoại chỉ giữ trong state phiên của app —
 * đóng/mở cửa sổ không mất, tải lại trang hoặc đổi tài khoản là xóa.
 * Mọi câu hỏi đều qua backend (`POST /api/chat`, cần đăng nhập).
 */
export const AiChatPanel: React.FC<AiChatPanelProps> = ({ user, onRequestLogin }) => {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [lastModel, setLastModel] = useState('');

  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Đổi tài khoản/đăng xuất: xóa hội thoại của phiên trước khỏi màn hình.
  const userId = user?.id ?? '';
  const prevUserIdRef = useRef(userId);
  useEffect(() => {
    if (prevUserIdRef.current !== userId) {
      prevUserIdRef.current = userId;
      setMessages([]);
      setDraft('');
      setError('');
      setSending(false);
      setLastModel('');
    }
  }, [userId]);

  // Cuộn xuống tin mới nhất mỗi khi có tin/thay đổi trạng thái/mở cửa sổ.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending, open]);

  // Focus ô nhập khi mở cửa sổ (đã đăng nhập).
  useEffect(() => {
    if (!open || !user) return;
    const timer = window.setTimeout(() => {
      panelRef.current?.querySelector('textarea')?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, user]);

  const handleSend = async () => {
    const content = draft.trim();
    if (!content || sending || !user) return;
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content }];
    setMessages(nextMessages);
    setDraft('');
    setError('');
    setSending(true);
    try {
      const { reply, model } = await sendChatMessage(nextMessages);
      setMessages((prev) => [...prev, { role: 'assistant', content: reply }]);
      setLastModel(model || '');
    } catch (err) {
      // Hoàn lại tin vào ô nhập để người dùng sửa/gửi lại, gỡ tin user vừa thêm.
      setMessages((prev) => prev.slice(0, -1));
      setDraft(content);
      setError(
        err instanceof Error ? err.message : 'Không gửi được câu hỏi lúc này. Thử lại sau.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    // Enter gửi, Shift+Enter xuống dòng.
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  };

  const handleRequestLogin = () => {
    setOpen(false);
    onRequestLogin();
  };

  return (
    <>
      <button
        type="button"
        className="ai-chat-fab"
        aria-label="Mở Chat AI"
        title="Chat AI"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">🤖</span>
      </button>

      <AppDialog
        open={open}
        onClose={() => setOpen(false)}
        width={640}
        role="dialog"
        labelledBy="ai-chat-title"
      >
        <div className="ai-chat-panel" ref={panelRef}>
          <div className="modal-header">
            <h3 id="ai-chat-title">🤖 Chat AI</h3>
            <AppButton
              type="button"
              className="btn"
              onClick={() => setOpen(false)}
              aria-label="Đóng Chat AI"
            >
              ✕
            </AppButton>
          </div>

          {user ? (
            <>
              <div className="modal-body ai-chat-body" ref={listRef}>
                {messages.length === 0 && !sending ? (
                  <div className="ai-chat-welcome">
                    <p>
                      Chào bạn! Hỏi mình bất cứ điều gì về tiếng Trung: nghĩa của từ, ngữ
                      pháp, cách dịch câu, đặt câu với từ vựng…
                    </p>
                    <div className="ai-chat-suggestions">
                      {CHAT_SUGGESTIONS.map((suggestion) => (
                        <AppButton
                          key={suggestion}
                          type="button"
                          className="btn"
                          onClick={() => setDraft(suggestion)}
                        >
                          {suggestion}
                        </AppButton>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((message, index) => (
                    <div
                      key={index}
                      className={`ai-chat-row ${message.role === 'user' ? 'is-user' : 'is-assistant'}`}
                    >
                      <div className="ai-chat-bubble">{message.content}</div>
                    </div>
                  ))
                )}
                {sending && (
                  <div className="ai-chat-row is-assistant">
                    <div className="ai-chat-bubble ai-chat-waiting">
                      <ProgressRing size={16} label="AI đang trả lời" /> AI đang trả lời…
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <Alert severity="error" onClose={() => setError('')} sx={{ mx: 2, mb: 1 }}>
                  {error}
                </Alert>
              )}

              <div className="modal-footer ai-chat-footer">
                <AppTextField
                  className="ai-chat-input"
                  multiline
                  minRows={2}
                  maxRows={5}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Nhập câu hỏi… (Enter để gửi, Shift+Enter xuống dòng)"
                  disabled={sending}
                  aria-label="Nhập câu hỏi cho Chat AI"
                  fullWidth
                />
                <AppButton
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleSend()}
                  disabled={sending || draft.trim() === ''}
                >
                  {sending ? (
                    <>
                      <ProgressRing size={16} label="Đang gửi" /> Đang gửi…
                    </>
                  ) : (
                    'Gửi'
                  )}
                </AppButton>
                {lastModel && !sending && (
                  <span className="ai-chat-model">Trả lời bởi {lastModel}</span>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="modal-body ai-chat-body">
                <div className="ai-chat-login">
                  <p>
                    Đăng nhập để dùng Chat AI: hỏi nghĩa từ, ngữ pháp, dịch câu và đặt ví
                    dụ với trợ lý học tiếng Trung.
                  </p>
                </div>
              </div>
              <div className="modal-footer ai-chat-footer">
                <AppButton
                  type="button"
                  className="btn btn-primary"
                  onClick={handleRequestLogin}
                >
                  Đăng nhập để chat
                </AppButton>
              </div>
            </>
          )}
        </div>
      </AppDialog>
    </>
  );
};
