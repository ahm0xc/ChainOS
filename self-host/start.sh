#!/bin/sh
set -eu

app_dir=$(cd "$(dirname "$0")" && pwd)
data_dir=${DATA_DIR:-$app_dir/data}
secrets_file=$data_dir/secrets.env

random_secret() {
  node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
}

saved_secret() {
  sed -n "s/^$1=//p" "$secrets_file"
}

mkdir -p "$data_dir"

if [ ! -f "$secrets_file" ]; then
  (
    umask 077
    {
      echo "BETTER_AUTH_SECRET=$(random_secret)"
      echo "ENCRYPTION_KEY=$(random_secret)"
    } >"$secrets_file"
  )
  echo "Generated secrets in $secrets_file. Back this file up with the database."
fi

if [ -z "${BETTER_AUTH_SECRET:-}" ]; then
  BETTER_AUTH_SECRET=$(saved_secret BETTER_AUTH_SECRET)
fi
if [ -z "${ENCRYPTION_KEY:-}" ]; then
  ENCRYPTION_KEY=$(saved_secret ENCRYPTION_KEY)
fi

export PORT="${PORT:-5690}"

if [ -z "${BETTER_AUTH_URL:-}" ]; then
  BETTER_AUTH_URL=http://localhost:$PORT
  echo "BETTER_AUTH_URL is not set, using $BETTER_AUTH_URL. Set it to the address people open ChainOS at."
fi

case "$BETTER_AUTH_URL" in
  https://* | http://localhost | http://localhost[:/]* | http://127.0.0.1 | http://127.0.0.1[:/]*) ;;
  *)
    echo "error: BETTER_AUTH_URL is $BETTER_AUTH_URL, but it must start with https:// unless it is http://localhost." >&2
    echo "Put ChainOS behind an HTTPS reverse proxy or tunnel to open it from another device." >&2
    exit 1
    ;;
esac

if [ -z "${TURSO_DATABASE_URL:-}" ]; then
  TURSO_DATABASE_URL=file:$data_dir/chainos.db
fi

export BETTER_AUTH_SECRET ENCRYPTION_KEY BETTER_AUTH_URL TURSO_DATABASE_URL
export BINARY_DATA_DIR="${BINARY_DATA_DIR:-$data_dir/files}"
export AUTO_MIGRATE="${AUTO_MIGRATE:-true}"
export MIGRATIONS_DIR="$app_dir/drizzle"
export NODE_ENV=production

exec node "$app_dir/server/index.mjs"
