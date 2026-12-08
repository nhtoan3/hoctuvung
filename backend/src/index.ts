import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { apiRouter } from './routes.js';
import { ApiError } from './errors.js';
import {
  AUTH_SECRET,
  BREVO_API_KEY,
  CORS_ORIGIN,
  GOOGLE_CONFIGURED,
  MAIL_FROM,
  NODE_ENV,
  PORT,
  SUPABASE_CONFIGURED,
  TWO_FACTOR_ENABLED,
} from './config.js';

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

const corsOrigin =
  CORS_ORIGIN === '*'
    ? '*'
    : CORS_ORIGIN.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

app.use(
  cors({
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  })
);

// Bài học/backup có thể lớn, cho phép payload tới 10 MB.
app.use(express.json({ limit: '10mb' }));

app.get('/', (_req, res) => {
  res.json({
    name: 'tuvung-api',
    version: '1.0.0',
    docs: '/api/health',
  });
});

app.use('/api', apiRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Không tìm thấy API.' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'JSON không hợp lệ.' });
    return;
  }
  console.error('[api] lỗi không xử lý:', err);
  const message = err instanceof Error ? err.message : 'Lỗi máy chủ.';
  res.status(500).json({ error: message });
});

if (!SUPABASE_CONFIGURED) {
  console.warn('[api] Thiếu SUPABASE_URL hoặc SUPABASE_ANON_KEY — API sẽ trả 503 cho dữ liệu.');
}
if (!AUTH_SECRET) {
  console.warn('[api] Thiếu AUTH_SECRET ở production — đăng nhập sẽ không hoạt động.');
}
if (!GOOGLE_CONFIGURED) {
  console.warn('[api] Thiếu GOOGLE_CLIENT_ID — nút đăng nhập Google sẽ bị ẩn.');
}
if (!TWO_FACTOR_ENABLED) {
  console.warn(
    '[api] Thiếu BREVO_API_KEY hoặc GMAIL_USER/GMAIL_APP_PASSWORD — tắt xác thực 2 lớp qua email.'
  );
}
if (BREVO_API_KEY && !MAIL_FROM) {
  console.warn('[api] Thiếu MAIL_FROM — Brevo cần email người gửi đã xác minh.');
}

app.listen(PORT, () => {
  console.log(`[api] ${NODE_ENV} — nghe tại http://localhost:${PORT}`);
});
