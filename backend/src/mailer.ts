import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import {
  GMAIL_APP_PASSWORD,
  GMAIL_USER,
  MAIL_FROM,
  OTP_TTL_SECONDS,
  TWO_FACTOR_ENABLED,
} from './config.js';
import { ApiError } from './errors.js';

let transporter: Transporter | null = null;

function mailer(): Transporter {
  if (!TWO_FACTOR_ENABLED) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình Gmail để gửi mã xác thực.');
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transporter;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Gửi mã xác thực 6 số qua Gmail SMTP. */
export async function sendOtpEmail(
  to: string,
  code: string,
  ttlSeconds: number = OTP_TTL_SECONDS
): Promise<void> {
  const minutes = Math.max(1, Math.round(ttlSeconds / 60));
  const safeCode = escapeHtml(code);
  const appName = 'Từ vựng tiếng Trung';

  const text = [
    `Mã xác thực đăng nhập ${appName}: ${code}`,
    '',
    `Mã có hiệu lực ${minutes} phút và chỉ dùng được một lần.`,
    'Nếu bạn không yêu cầu đăng nhập, hãy bỏ qua email này.',
  ].join('\n');

  const html = `
    <div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1f2d30">
      <h2 style="margin:0 0 8px;color:#316A70;font-size:18px">Mã xác thực đăng nhập</h2>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.5">
        Nhập mã dưới đây để hoàn tất đăng nhập <strong>${escapeHtml(appName)}</strong>.
      </p>
      <div style="font-size:30px;font-weight:700;letter-spacing:8px;text-align:center;padding:16px;border-radius:10px;background:#F6F8F9;border:1px solid #DCE3E6;color:#316A70">
        ${safeCode}
      </div>
      <p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#5b6b70">
        Mã có hiệu lực <strong>${minutes} phút</strong> và chỉ dùng được một lần.
      </p>
      <p style="margin:8px 0 0;font-size:13px;line-height:1.5;color:#5b6b70">
        Nếu bạn không yêu cầu đăng nhập, hãy bỏ qua email này.
      </p>
    </div>
  `;

  try {
    await mailer().sendMail({
      from: MAIL_FROM || GMAIL_USER,
      to,
      subject: `Mã xác thực đăng nhập: ${code}`,
      text,
      html,
    });
  } catch (err) {
    console.error('[mail] không gửi được mã xác thực:', err instanceof Error ? err.message : err);
    throw new ApiError(502, 'Không gửi được mã xác thực tới email. Thử lại sau ít phút.');
  }
}
