import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI config.
 *
 * Schema database thật vẫn do các file `supabase-*.sql` quản lý (chạy tay trong
 * Supabase SQL Editor) — không dùng `prisma migrate`/`db push`. URL dưới đây chỉ
 * phục vụ các lệnh CLI như `prisma db pull`/`prisma validate`; lúc chạy, backend
 * truyền thẳng pg.Pool tới `@prisma/adapter-pg` (xem `src/repositories/client.ts`).
 */
const datasourceUrl =
  process.env.SUPABASE_DB_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  'postgresql://placeholder:placeholder@localhost:5432/placeholder';

// Schema vẫn cần khai báo `url` (Prisma 6 yêu cầu); biến này chỉ là cầu nối
// từ config để `prisma validate`/`generate` chạy được cả khi chưa có DSN.
process.env.PRISMA_DATABASE_URL = datasourceUrl;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: datasourceUrl,
  },
});
