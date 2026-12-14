#!/usr/bin/env bash
# ============================================================
# Backup / restore dữ liệu Supabase (chỉ schema public + extensions)
# ============================================================
#
# Mục đích: tải 1 snapshot database từ Supabase về file .dump để cất sang
# thiết bị khác; khi mất dữ liệu thì restore file đó lại (vào Postgres local
# hoặc ngược lại vào chính Supabase). Backend hiện vẫn dùng Supabase JS
# client (backend/src/supabase.ts) — file dump chỉ là bản sao lưu, không
# làm app tự chạy bằng Postgres local.
#
# Cài công cụ (chọn 1 trong 2):
#   - Postgres client : macOS  `brew install postgresql@17`
#                       Ubuntu `sudo apt install postgresql-client`
#   - hoặc Docker Desktop đang chạy (script dùng postgres:17-alpine)
#
# Lấy connection string:
#   Supabase Dashboard → Project Settings → Database → Connection string
#   → "Session pooler" (cổng 5432). KHÔNG dùng Transaction pooler (6543):
#   pg_dump cần session cố định, pooler 6543 sẽ lỗi prepared transaction.
#   Chuỗi này chứa mật khẩu DB — chỉ đặt trong môi trường/file .env* đã
#   được .gitignore, tuyệt đối không commit.
#
# Cách dùng:
#   export SUPABASE_DB_URL='postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres'
#   ./scripts/supabase-backup.sh backup
#       → backups/tuvung-public-YYYYMMDD-HHMMSS.dump (+ .sha256)
#
#   # Chép .dump + .sha256 sang thiết bị khác, rồi ở đó:
#   ./scripts/supabase-backup.sh verify backups/tuvung-public-....dump
#   LOCAL_DB_URL='postgresql://postgres:postgres@localhost:5432/tuvung_restore' \
#     ./scripts/supabase-backup.sh restore backups/tuvung-public-....dump
#
#   # Khôi phục ngược vào Supabase (khi project gốc mất dữ liệu) — CH destructive:
#   LOCAL_DB_URL="$SUPABASE_DB_URL" ./scripts/supabase-backup.sh restore <file>.dump
#
# Biến môi trường:
#   SUPABASE_DB_URL   Bắt buộc cho `backup` (đọc thêm từ .env.local / backend/.env nếu trống)
#   LOCAL_DB_URL      Đích restore. Mặc định postgresql://postgres@localhost:5432/tuvung_restore
#   BACKUP_DIR        Thư mục chứa dump. Mặc định <repo>/backups
#   PG_DOCKER_IMAGE   Mặc định postgres:17-alpine
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$REPO_ROOT/backups}"
DOCKER_IMAGE="${PG_DOCKER_IMAGE:-postgres:17-alpine}"
LOCAL_DB_URL="${LOCAL_DB_URL:-postgresql://postgres@localhost:5432/tuvung_restore}"

die() { echo "❌ $*" >&2; exit 1; }
info() { echo "ℹ️  $*"; }
warn() { echo "⚠️  $*" >&2; }

# ---------- đọc SUPABASE_DB_URL từ file .env nếu env trống (không source file lạ) ----------
load_supabase_db_url() {
  if [ -n "${SUPABASE_DB_URL:-}" ]; then return; fi
  local f val
  for f in "$REPO_ROOT/.env.local" "$REPO_ROOT/backend/.env.local" "$REPO_ROOT/backend/.env" "$REPO_ROOT/.env"; do
    if [ -f "$f" ]; then
      val="$(grep -E '^SUPABASE_DB_URL=' "$f" | tail -n 1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' -e 's/[[:space:]]*$//' || true)"
      if [ -n "$val" ]; then SUPABASE_DB_URL="$val"; info "Đã đọc SUPABASE_DB_URL từ $f"; return; fi
    fi
  done
}

# ---------- phát hiện công cụ ----------
have_host_pg() { command -v pg_dump >/dev/null 2>&1 && command -v pg_restore >/dev/null 2>&1 && command -v psql >/dev/null 2>&1; }
have_docker() { command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; }

install_hint() {
  cat >&2 <<'EOF'
❌ Máy này chưa dùng được pg_dump/pg_restore/psql và Docker cũng chưa sẵn sàng.
   Cài 1 trong 2 cách rồi chạy lại:
     macOS : brew install postgresql@17
     Linux : sudo apt install postgresql-client
     hoặc  : mở Docker Desktop rồi chạy lại (script dùng postgres:17-alpine)
EOF
}

require_pg_tools() {
  if have_host_pg; then PG_MODE=host
  elif have_docker; then PG_MODE=docker
  else install_hint; exit 1; fi
  info "Dùng công cụ Postgres qua: $PG_MODE"
}

# localhost trong URL → host.docker.internal để container gọi được Postgres trên máy host
url_for_container() {
  echo "$1" | sed -e 's/@127\.0\.0\.1:/@host.docker.internal:/' -e 's/@localhost:/@host.docker.internal:/'
}
docker_host_args() {
  if [ "$(uname -s)" = "Linux" ]; then echo "--add-host=host.docker.internal:host-gateway"; fi
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

check_sidecar_checksum() {
  local dump_file="$1" sum_file="$1.sha256"
  [ -f "$sum_file" ] || { warn "Không thấy $sum_file — bỏ qua kiểm tra checksum."; return; }
  local dir base expected actual
  dir="$(dirname "$dump_file")"; base="$(basename "$dump_file")"
  expected="$(awk '{print $1}' "$sum_file")"
  actual="$(cd "$dir" && sha256_of "$base")"
  if [ "$expected" != "$actual" ]; then
    die "Checksum KHÔNG khớp ($sum_file): file dump hỏng hoặc bị sửa trong lúc chép. Dừng restore."
  fi
  info "Checksum khớp: $base"
}

# ---------- verify: pg_restore --list ----------
do_verify() {
  local dump_file="$1"
  [ -f "$dump_file" ] || die "Không thấy file: $dump_file"
  [ -s "$dump_file" ] || die "File rỗng: $dump_file"
  require_pg_tools
  local listing
  if [ "$PG_MODE" = "host" ]; then
    listing="$(pg_restore --list "$dump_file")"
  else
    local dir base
    dir="$(cd "$(dirname "$dump_file")" && pwd)"; base="$(basename "$dump_file")"
    listing="$(docker run --rm -v "$dir:/in:ro" "$DOCKER_IMAGE" pg_restore --list "/in/$base")"
  fi
  local tables
  tables="$(echo "$listing" | grep -c 'TABLE ' || true)"
  echo "$listing" | head -n 20
  info "File hợp lệ: $dump_file — có $tables mục TABLE trong dump."
  [ "$tables" -gt 0 ] || die "Dump không có TABLE nào — file không đúng hoặc đã hỏng."
}

# ---------- backup ----------
do_backup() {
  load_supabase_db_url
  [ -n "${SUPABASE_DB_URL:-}" ] || die "Thiếu SUPABASE_DB_URL. Lấy ở Supabase Dashboard → Settings → Database → Session pooler (cổng 5432) rồi export, ví dụ:
  export SUPABASE_DB_URL='postgresql://postgres.<ref>:<password>@...pooler.supabase.com:5432/postgres'"
  case "$SUPABASE_DB_URL" in
    postgres://*|postgresql://*) ;;
    *) die "SUPABASE_DB_URL phải bắt đầu bằng postgresql:// — xem lại connection string." ;;
  esac
  case "$SUPABASE_DB_URL" in
    *@*:6543/*) warn "URL đang dùng cổng 6543 (Transaction pooler) — pg_dump thường lỗi ở pooler này. Nên đổi sang Session pooler cổng 5432." ;;
  esac

  require_pg_tools
  mkdir -p "$BACKUP_DIR"
  local stamp out_name out_path
  stamp="$(date +%Y%m%d-%H%M%S)"
  out_name="tuvung-public-$stamp.dump"
  out_path="$BACKUP_DIR/$out_name"

  info "Đang dump schema public + extensions từ Supabase → $out_path"
  if [ "$PG_MODE" = "host" ]; then
    pg_dump "$SUPABASE_DB_URL" -Fc --no-owner --no-privileges \
      --schema=public --schema=extensions -f "$out_path" \
      || { rm -f "$out_path"; die "pg_dump thất bại — đã xoá file dump dở dang. Xem lỗi pg_dump phía trên (thường do SUPABASE_DB_URL sai mật khẩu/host hoặc Transaction pooler 6543)."; }
  else
    docker run --rm -v "$BACKUP_DIR:/backups" "$DOCKER_IMAGE" \
      pg_dump "$SUPABASE_DB_URL" -Fc --no-owner --no-privileges \
      --schema=public --schema=extensions -f "/backups/$out_name" \
      || { rm -f "$out_path"; die "pg_dump (Docker) thất bại — đã xoá file dump dở dang. Xem lỗi phía trên (thường do SUPABASE_DB_URL sai mật khẩu/host hoặc Transaction pooler 6543)."; }
  fi

  [ -s "$out_path" ] || die "pg_dump chạy xong nhưng không tạo được file."
  do_verify "$out_path"

  local sum
  sum="$(sha256_of "$out_path")"
  printf '%s  %s\n' "$sum" "$out_name" > "$out_path.sha256"

  echo "✅ Backup xong: $out_path ($(du -h "$out_path" | awk '{print $1}'))"
  echo "   Checksum: $out_path.sha256"
  echo "   ⚠️  File chứa password_hash — chép sang thiết bị khác bằng kênh riêng tư, không commit/push."
}

# ---------- restore ----------
ensure_roles() {
  # Role Supabase bị tham chiếu bởi POLICY/GRANT trong dump; tạo bản rỗng ở local để restore không lỗi.
  local url="$1"
  local sql="DO \$\$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_admin') THEN CREATE ROLE supabase_admin NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticator') THEN CREATE ROLE authenticator NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_storage_admin') THEN CREATE ROLE supabase_storage_admin NOLOGIN; END IF;
  END \$\$;"
  if [ "$PG_MODE" = "host" ]; then
    psql "$url" -v ON_ERROR_STOP=1 -q -c "$sql" \
      || warn "Không tạo được role Supabase ở DB đích (user hiện tại có thể không phải superuser) — pg_restore vẫn chạy, lỗi POLICY/GRANT nếu có sẽ hiện ở output."
  else
    docker run --rm -i $(docker_host_args) "$DOCKER_IMAGE" \
      psql "$(url_for_container "$url")" -v ON_ERROR_STOP=1 -q -c "$sql" \
      || warn "Không tạo được role Supabase ở DB đích — pg_restore vẫn chạy, lỗi POLICY/GRANT nếu có sẽ hiện ở output."
  fi
}

ensure_database() {
  # Tạo DB đích nếu chưa có (admin URL = cùng server, db = postgres). Best-effort: lỗi thì cảnh báo rồi để pg_restore báo lỗi rõ hơn.
  local url="$1"
  local dbname admin_url exists
  dbname="$(echo "$url" | sed -E 's#^.*/##; s#\?.*$##')"
  [ -n "$dbname" ] || return 0
  admin_url="$(echo "$url" | sed -E 's#/[^/?]+(\?.*)?$#/postgres\1#')"
  if [ "$PG_MODE" = "host" ]; then
    exists="$(psql "$admin_url" -tAc "SELECT 1 FROM pg_database WHERE datname='$dbname'" 2>/dev/null || true)"
    if [ "$exists" != "1" ]; then
      psql "$admin_url" -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE \"$dbname\"" 2>/dev/null \
        && info "Đã tạo database đích: $dbname" \
        || warn "Không tự tạo được database '$dbname' (có thể đã tồn tại hoặc thiếu quyền) — vẫn thử restore."
    fi
  else
    exists="$(docker run --rm $(docker_host_args) "$DOCKER_IMAGE" psql "$(url_for_container "$admin_url")" -tAc "SELECT 1 FROM pg_database WHERE datname='$dbname'" 2>/dev/null || true)"
    if [ "$exists" != "1" ]; then
      docker run --rm $(docker_host_args) "$DOCKER_IMAGE" psql "$(url_for_container "$admin_url")" -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE \"$dbname\"" >/dev/null 2>&1 \
        && info "Đã tạo database đích: $dbname" \
        || warn "Không tự tạo được database '$dbname' — vẫn thử restore."
    fi
  fi
}

do_restore() {
  local dump_file="$1" target_url="${2:-$LOCAL_DB_URL}"
  [ -f "$dump_file" ] || die "Không thấy file: $dump_file"
  case "$target_url" in
    postgres://*|postgresql://*) ;;
    *) die "LOCAL_DB_URL phải bắt đầu bằng postgresql:// (hiện tại: $target_url)" ;;
  esac
  require_pg_tools
  check_sidecar_checksum "$dump_file"
  do_verify "$dump_file"

  echo "⚠️  Sắp restore vào: $target_url"
  echo "    Lệnh --clean sẽ XOÁ các bảng/object trùng tên trong dump ở DB đích trước khi nạp lại."
  ensure_database "$target_url"
  ensure_roles "$target_url"

  local dir base rc
  dir="$(cd "$(dirname "$dump_file")" && pwd)"; base="$(basename "$dump_file")"
  rc=0
  if [ "$PG_MODE" = "host" ]; then
    pg_restore --clean --if-exists --no-owner --no-privileges -d "$target_url" "$dump_file" || rc=$?
  else
    docker run --rm $(docker_host_args) -v "$dir:/in:ro" "$DOCKER_IMAGE" \
      pg_restore --clean --if-exists --no-owner --no-privileges -d "$(url_for_container "$target_url")" "/in/$base" || rc=$?
  fi
  if [ "$rc" -ne 0 ]; then
    die "pg_restore kết thúc với lỗi (code $rc). Đọc output phía trên để xem object nào lỗi — thường do DB đích chưa tồn tại hoặc quyền kết nối."
  fi
  echo "✅ Restore xong vào: $target_url"

  # đếm thử vài bảng lõi để mắt thường kiểm chứng (best-effort, không làm hỏng lệnh nếu DB không đọc được)
  local count_sql="SELECT 'login_users='||count(*) FROM public.login_users UNION ALL SELECT 'lessons='||count(*) FROM public.lessons;"
  if [ "$PG_MODE" = "host" ]; then
    psql "$target_url" -tAc "$count_sql" 2>/dev/null && info "(đếm thử ở trên: login_users / lessons)"
  else
    docker run --rm $(docker_host_args) "$DOCKER_IMAGE" psql "$(url_for_container "$target_url")" -tAc "$count_sql" 2>/dev/null \
      && info "(đếm thử ở trên: login_users / lessons)"
  fi
  return 0
}

usage() {
  cat <<'EOF'
Cách dùng:
  ./scripts/supabase-backup.sh backup [BACKUP_DIR]
  ./scripts/supabase-backup.sh verify <file.dump>
  ./scripts/supabase-backup.sh restore <file.dump> [LOCAL_DB_URL]

Xem hướng dẫn đầy đủ ở đầu file script.
EOF
}

CMD="${1:-}"
case "$CMD" in
  backup)
    [ -n "${2:-}" ] && BACKUP_DIR="$2"
    do_backup
    ;;
  verify)
    [ -n "${2:-}" ] || { usage >&2; exit 2; }
    do_verify "$2"
    ;;
  restore)
    [ -n "${2:-}" ] || { usage >&2; exit 2; }
    do_restore "$2" "${3:-}"
    ;;
  -h|--help|help|"")
    usage
    ;;
  *)
    echo "❌ Lệnh không hợp lệ: $CMD" >&2
    usage >&2
    exit 2
    ;;
esac
