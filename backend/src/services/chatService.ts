import { ApiError } from '../errors.js';
import { asBody } from '../utils/validation.js';
import { allowChatMessage, chatReply, normalizeChatMessages } from './chat.js';

export async function sendChat(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const messages = normalizeChatMessages(body.messages);
  if (!allowChatMessage(userId)) {
    throw new ApiError(429, 'Bạn gửi tin quá nhanh, thử lại sau ít phút.');
  }
  const { reply, model } = await chatReply({ messages });
  return { reply, model };
}
