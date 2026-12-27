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

find_database_file() {
  case "${DATABASE_URL:-}" in
    "") db_file=$data_dir/chainos.db ;;
    file:/*) db_file=${DATABASE_URL#file:} ;;
    *)
      echo "error: backups are only kept for a SQLite file with an absolute path. DATABASE_URL is $DATABASE_URL." >&2
      exit 1
      ;;
  esac
}

list_backups() {
  [ -d "$1" ] || return 0
  ls -1 "$1" | grep '^chainos-[0-9]\{8\}T[0-9]\{6\}Z-from-.*\.db$' | sort -r || true
}

backup_version() {
  printf '%s' "$1" | sed -n 's/^chainos-[0-9TZ]*-from-\(.*\)\.db$/\1/p'
}

case "${1:-}" in
  "") ;;
  backups)
    find_database_file
    backups_dir=$(dirname "$db_file")/backups
    names=$(list_backups "$backups_dir")
    if [ -z "$names" ]; then
      echo "There are no backups in $backups_dir."
      exit 0
    fi
    echo "Backups in $backups_dir, newest first:"
    for name in $names; do
      version=$(backup_version "$name")
      if [ "$version" = unknown ]; then
        echo "  $name  (made before an upgrade from a version that was not recorded)"
      else
        echo "  $name  (made before upgrading from $version)"
      fi
    done
    exit 0
    ;;
  restore)
    find_database_file
    backups_dir=$(dirname "$db_file")/backups
    name=${2:-$(list_backups "$backups_dir" | head -n 1)}
    if [ -z "$name" ]; then
      echo "error: there are no backups in $backups_dir." >&2
      exit 1
    fi
    name=$(basename "$name")
    version=$(backup_version "$name")
    if [ -z "$version" ] || [ ! -f "$backups_dir/$name" ]; then
      echo "error: $name is not a backup in $backups_dir. Run the backups command to list them." >&2
      exit 1
    fi
    if [ -f "$db_file" ]; then
      replaced=$backups_dir/replaced-$(date -u +%Y%m%dT%H%M%SZ)
      mkdir -p "$replaced"
      for file in "$db_file" "$db_file-wal" "$db_file-shm"; do
        [ ! -f "$file" ] || mv "$file" "$replaced/"
      done
      echo "Moved the current database to $replaced."
    fi
    cp "$backups_dir/$name" "$db_file"
    echo "$version" >"$(dirname "$db_file")/chainos.version"
    echo "Restored $name."
    if [ "$version" = unknown ]; then
      echo "Now start the ChainOS version you ran before the upgrade."
    else
      echo "Now start ChainOS $version. The Docker image tag is ${version#v}."
    fi
    exit 0
    ;;
  *)
    echo "error: unknown command $1. Use backups or restore, or no command to start ChainOS." >&2
    exit 1
    ;;
esac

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

if [ -z "${DATABASE_URL:-}" ]; then
  DATABASE_URL=file:$data_dir/chainos.db
fi

export BETTER_AUTH_SECRET ENCRYPTION_KEY BETTER_AUTH_URL DATABASE_URL
export BINARY_DATA_DIR="${BINARY_DATA_DIR:-$data_dir/files}"
export AUTO_MIGRATE="${AUTO_MIGRATE:-true}"
export MIGRATIONS_DIR="$app_dir/drizzle"
export NODE_ENV=production

exec node "$app_dir/server/index.mjs"
