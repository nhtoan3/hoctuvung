import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import {
  BREVO_API_KEY,
  GMAIL_APP_PASSWORD,
  GMAIL_USER,
  MAIL_FROM,
  OTP_TTL_SECONDS,
  TWO_FACTOR_ENABLED,
} from '../config.js';
import { ApiError } from '../errors.js';

let transporter: Transporter | null = null;

function smtpMailer(): Transporter {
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

/** Tách "Tên <email>" hoặc email trần. */
function parseSender(raw: string): { name: string; email: string } {
  const value = raw.trim();
  const match = /^(.*?)\s*<([^>]+)>$/.exec(value);
  if (match) {
    return { name: match[1].trim() || 'Từ vựng tiếng Trung', email: match[2].trim() };
  }
  return { name: 'Từ vựng tiếng Trung', email: value };
}

/** Gửi qua Brevo HTTP API — HTTPS nên chạy được cả trên Render Free. */
async function sendViaBrevo(to: string, subject: string, text: string, html: string): Promise<void> {
  if (!MAIL_FROM) {
    throw new Error('Thiếu MAIL_FROM (email người gửi đã xác minh trên Brevo).');
  }

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': BREVO_API_KEY,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender: parseSender(MAIL_FROM),
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Brevo ${response.status}: ${detail.slice(0, 200)}`);
  }
}

/** Gửi mã xác thực 6 số qua email (Brevo nếu có key, còn lại Gmail SMTP). */
export async function sendOtpEmail(
  to: string,
  code: string,
  ttlSeconds: number = OTP_TTL_SECONDS
): Promise<void> {
  if (!TWO_FACTOR_ENABLED) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình email để gửi mã xác thực.');
  }

  const minutes = Math.max(1, Math.round(ttlSeconds / 60));
  const appName = 'Từ vựng tiếng Trung';
  const subject = `Mã xác thực đăng nhập: ${code}`;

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
        ${escapeHtml(code)}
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
    if (BREVO_API_KEY) {
      await sendViaBrevo(to, subject, text, html);
    } else {
      await smtpMailer().sendMail({
        from: MAIL_FROM || GMAIL_USER,
        to,
        subject,
        text,
        html,
      });
    }
  } catch (err) {
    console.error('[mail] không gửi được mã xác thực:', err instanceof Error ? err.message : err);
    throw new ApiError(502, 'Không gửi được mã xác thực tới email. Thử lại sau ít phút.');
  }
}
