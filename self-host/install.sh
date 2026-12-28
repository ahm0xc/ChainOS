#!/bin/sh
set -eu

repo=ahm0xc/ChainOS
app_dir=/opt/chainos
isolated_data_dir=/var/lib/chainos
env_dir=/etc/chainos
env_file=$env_dir/chainos.env
version_file=$app_dir/VERSION
unit_file=/etc/systemd/system/chainos.service
min_node_major=24
total_steps=5
start_timeout=90
node_lookup_timeout=20
node_marker=chainos-node=

tmp=
current=
reported=0
waiting=0

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != "dumb" ]; then
  bold=$(printf '\033[1m')
  dim=$(printf '\033[2m')
  red=$(printf '\033[31m')
  green=$(printf '\033[32m')
  yellow=$(printf '\033[33m')
  reset=$(printf '\033[0m')
  mark_ok=✓
  mark_fail=✗
  mark_warn=!
  live=1
else
  bold=
  dim=
  red=
  green=
  yellow=
  reset=
  mark_ok=ok
  mark_fail=error
  mark_warn=warning
  live=0
fi

step() {
  current=$2
  printf '\n%s[%s/%s]%s %s%s%s\n' "$dim" "$1" "$total_steps" "$reset" "$bold" "$2" "$reset"
}

ok() {
  printf '  %s%s%s %s\n' "$green" "$mark_ok" "$reset" "$1"
}

note() {
  printf '  %s%s%s\n' "$dim" "$1" "$reset"
}

warn() {
  printf '  %s%s%s %s\n' "$yellow" "$mark_warn" "$reset" "$1"
}

end_wait_line() {
  if [ "$waiting" -eq 1 ]; then
    printf '\r\033[K'
    waiting=0
  fi
}

fail() {
  end_wait_line
  reported=1
  printf '  %s%s%s %s\n' "$red" "$mark_fail" "$reset" "$1" >&2
  exit 1
}

finish() {
  status=$?
  [ -z "$tmp" ] || rm -rf "$tmp"
  if [ "$status" -ne 0 ] && [ "$reported" -eq 0 ]; then
    end_wait_line
    printf '  %s%s%s The install stopped during "%s". Nothing after that step was done.\n' \
      "$red" "$mark_fail" "$reset" "$current" >&2
  fi
}
trap finish EXIT

human_size() {
  awk -v bytes="$1" 'BEGIN { printf "%.1f MB", bytes / 1048576 }'
}

account_field() {
  getent passwd "$1" | cut -d: -f"$2"
}

# nvm, fnm and volta put node on PATH from the user's shell startup files,
# which root never reads, so ask an interactive login shell of that user.
# Node reports its own path because `command -v` returns nothing useful when
# node is a lazy-loading function, and a shim or per-shell symlink otherwise.
user_node() {
  shell=$(account_field "$service_user" 7)
  case "$shell" in
    "" | */nologin | */false) shell=/bin/sh ;;
  esac
  command -v runuser >/dev/null 2>&1 || return 0
  probe=$(mktemp)
  timeout -k 2 "$node_lookup_timeout" runuser -u "$service_user" -- env -i \
    HOME="$user_home" USER="$service_user" LOGNAME="$service_user" SHELL="$shell" \
    PATH=/usr/local/bin:/usr/bin:/bin TERM=dumb \
    "$shell" -lic "node -p '\"$node_marker\" + process.execPath'" </dev/null >"$probe" 2>/dev/null || true
  sed -n "s/^$node_marker//p" "$probe" | tail -n 1
  rm -f "$probe"
}

# Shell startup files can skip their setup for a session without a terminal,
# so fall back to the folders version managers install into, newest first.
installed_node() {
  newest=
  newest_rank=0
  for candidate in \
    "$user_home"/.nvm/versions/node/*/bin/node \
    "$user_home"/.local/share/fnm/node-versions/*/installation/bin/node \
    "$user_home"/.fnm/node-versions/*/installation/bin/node \
    "$user_home"/.local/share/mise/installs/node/*/bin/node \
    "$user_home"/.asdf/installs/nodejs/*/bin/node \
    "$user_home"/.volta/tools/image/node/*/bin/node \
    "$user_home"/.nodenv/versions/*/bin/node \
    "$user_home"/n/bin/node \
    "$user_home"/.n/bin/node \
    "$user_home"/.local/bin/node; do
    [ -x "$candidate" ] || continue
    rank=$("$candidate" -p "process.versions.node.split('.').reduce((sum, part) => sum * 1000 + Number(part), 0)" 2>/dev/null || true)
    case "$rank" in
      "" | *[!0-9]*) continue ;;
    esac
    if [ "$rank" -gt "$newest_rank" ]; then
      newest=$candidate
      newest_rank=$rank
    fi
  done
  printf '%s' "$newest"
}

choose_mode() {
  if [ -z "$invoker" ]; then
    mode=isolated
    note "Running as root directly, so ChainOS gets its own chainos user."
    note "To run it as your account, start the installer with sudo from that account."
    return
  fi
  if ! (exec </dev/tty) 2>/dev/null; then
    mode=user
    note "No terminal to ask on, so ChainOS will run as $invoker. Pass --isolated to change that."
    return
  fi
  printf '\n  How should ChainOS run?\n'
  printf '    %s1)%s As %s, using your Node.js and keeping data in your home folder %s(default)%s\n' \
    "$bold" "$reset" "$invoker" "$dim" "$reset"
  printf '    %s2)%s Isolated, as a separate chainos system user that cannot see your files\n' "$bold" "$reset"
  while [ -z "$mode" ]; do
    printf '  Choose 1 or 2 [1]: '
    read -r answer </dev/tty || answer=
    case "$answer" in
      "" | 1) mode=user ;;
      2) mode=isolated ;;
      *) printf '  Type 1 or 2.\n' ;;
    esac
  done
  printf '\n'
}

mode=${CHAINOS_MODE:-}
rollback=0
for arg in "$@"; do
  case "$arg" in
    --user) mode=user ;;
    --isolated) mode=isolated ;;
    --rollback) rollback=1 ;;
    *) fail "unknown option $arg. Use --user, --isolated or --rollback." ;;
  esac
done
case "$mode" in
  "" | user | isolated) ;;
  *) fail "CHAINOS_MODE must be user or isolated." ;;
esac

printf '\n%sChainOS installer%s\n' "$bold" "$reset"

version=${CHAINOS_VERSION:-latest}
if [ "$rollback" -eq 1 ]; then
  version=${CHAINOS_VERSION:-}
elif [ "$version" = "latest" ] && command -v curl >/dev/null 2>&1; then
  latest_url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$repo/releases/latest" 2>/dev/null || true)
  case "$latest_url" in
    */releases/tag/*) version=${latest_url##*/} ;;
  esac
fi

installed_version=
if [ -d "$app_dir" ]; then
  installed_version=unknown
  [ ! -f "$version_file" ] || installed_version=$(cat "$version_file")
fi

if [ "$version" = "latest" ]; then
  target_name="the latest ChainOS"
else
  target_name="ChainOS $version"
fi
if [ "$rollback" -eq 1 ]; then
  [ -n "$installed_version" ] || fail "ChainOS is not installed, so there is nothing to roll back."
  printf '%sRolling ChainOS back from %s%s\n' "$bold" "$installed_version" "$reset"
elif [ -z "$installed_version" ]; then
  printf '%sInstalling %s%s\n' "$bold" "$target_name" "$reset"
elif [ "$installed_version" = "$version" ]; then
  printf '%sReinstalling %s%s\n' "$bold" "$target_name" "$reset"
else
  printf '%sUpgrading ChainOS from %s to %s%s\n' "$bold" "$installed_version" "$version" "$reset"
fi

step 1 "Checking your system"

[ "$(uname -s)" = "Linux" ] || fail "this installer supports Linux only. Use the Docker image on other systems."
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) fail "unsupported CPU $(uname -m). ChainOS ships for 64-bit x86 and 64-bit ARM." ;;
esac
ok "Linux on $(uname -m)"

[ "$(id -u)" -eq 0 ] || fail "run this installer as root, for example with sudo."
ok "Running as root"

command -v systemctl >/dev/null 2>&1 || fail "systemd was not found. Use the Docker image instead."
ok "systemd found"

command -v curl >/dev/null 2>&1 || fail "curl is required."
command -v tar >/dev/null 2>&1 || fail "tar is required."
ok "curl and tar found"

invoker=${SUDO_USER:-}
[ "$invoker" != root ] || invoker=

installed_user=
[ ! -f "$unit_file" ] || installed_user=$(sed -n 's/^User=//p' "$unit_file")
if [ -n "$installed_user" ]; then
  if [ "$installed_user" = chainos ]; then
    installed_mode=isolated
  else
    installed_mode=user
  fi
  if [ -z "$mode" ]; then
    mode=$installed_mode
  elif [ "$mode" != "$installed_mode" ]; then
    fail "ChainOS is already installed to run as $installed_user. The installer cannot switch an existing install to the other mode."
  fi
fi

[ -n "$mode" ] || choose_mode

if [ "$mode" = isolated ]; then
  service_user=chainos
  data_dir=$isolated_data_dir
else
  service_user=${installed_user:-$invoker}
  [ -n "$service_user" ] || fail "--user runs ChainOS as the account that started sudo. Run the installer with sudo from your own account, or pass --isolated."
  id "$service_user" >/dev/null 2>&1 || fail "the account $service_user does not exist."
  user_home=$(account_field "$service_user" 6)
  [ -n "$user_home" ] && [ -d "$user_home" ] || fail "$service_user has no home folder to keep ChainOS data in. Pass --isolated instead."
  data_dir=$user_home/.local/share/chainos
fi
if [ -f "$env_file" ]; then
  saved_data_dir=$(sed -n 's/^DATA_DIR=//p' "$env_file")
  data_dir=${saved_data_dir:-$data_dir}
fi
if [ "$mode" = isolated ]; then
  ok "Runs isolated as the chainos system user"
else
  ok "Runs as $service_user"
fi

db_url=
[ ! -f "$env_file" ] || db_url=$(sed -n 's/^DATABASE_URL=//p' "$env_file")
case "$db_url" in
  "") db_file=$data_dir/chainos.db ;;
  file:/*) db_file=${db_url#file:} ;;
  *) db_file= ;;
esac

if [ "$rollback" -eq 1 ]; then
  [ -n "$db_file" ] || fail "a rollback restores a SQLite file with an absolute path, and DATABASE_URL in $env_file is $db_url. Restore the database with your database server's own backups."
  backups_dir=$(dirname "$db_file")/backups
  backup=${CHAINOS_BACKUP:-}
  if [ -z "$backup" ] && [ -d "$backups_dir" ]; then
    backup=$(ls -1 "$backups_dir" | grep '^chainos-[0-9]\{8\}T[0-9]\{6\}Z-from-.*\.db$' | sort | tail -n 1 || true)
  fi
  [ -n "$backup" ] || fail "there are no backups in $backups_dir. ChainOS makes one each time a new version changes the database."
  backup=$(basename "$backup")
  backup_version=$(printf '%s' "$backup" | sed -n 's/^chainos-[0-9TZ]*-from-\(.*\)\.db$/\1/p')
  [ -n "$backup_version" ] && [ -f "$backups_dir/$backup" ] || fail "$backup is not a backup in $backups_dir."
  if [ -z "$version" ]; then
    [ "$backup_version" != unknown ] || fail "$backup does not record the version it was made on. Run this again with CHAINOS_VERSION set to the version you ran before the upgrade, for example CHAINOS_VERSION=v0.1.35."
    version=$backup_version
  fi
  target_name="ChainOS $version"
  ok "Found the backup $backup, made on $backup_version"
fi

node_bin=${CHAINOS_NODE:-}
if [ -n "$node_bin" ]; then
  [ -x "$node_bin" ] || fail "CHAINOS_NODE is set to $node_bin, which is not a program that can be run."
else
  node_bin=$(command -v node || true)
fi
if [ -z "$node_bin" ] && [ "$mode" = user ]; then
  note "Looking for Node.js in the shell setup of $service_user (waits up to ${node_lookup_timeout}s)"
  node_bin=$(user_node)
  [ -n "$node_bin" ] || node_bin=$(installed_node)
fi
if [ -z "$node_bin" ]; then
  if [ "$mode" = user ]; then
    fail "Node.js $min_node_major or newer is required, and none was found for root or $service_user. Install it, or if it is already installed, run this again with CHAINOS_NODE set to the path that \"command -v node\" prints."
  fi
  if [ -n "$invoker" ]; then
    fail "Node.js $min_node_major or newer is required. An isolated install needs a Node.js that every account can use, such as one in /usr/bin. To use the Node.js $invoker already has, pass --user."
  fi
  fail "Node.js $min_node_major or newer is required. Install it, then run this again."
fi
if [ "$mode" = isolated ]; then
  case "$(readlink -f "$node_bin")" in
    /home/* | /root/*) fail "Node.js at $node_bin is inside a home folder, which the isolated chainos user cannot reach. Install Node.js system-wide, or pass --user." ;;
  esac
fi
node_major=$("$node_bin" -p "process.versions.node.split('.')[0]")
[ "$node_major" -ge "$min_node_major" ] || fail "Node.js $min_node_major or newer is required, found $("$node_bin" -v)."
ok "Node.js $("$node_bin" -v) at $node_bin"
case "$node_bin" in
  */.nvm/* | */.fnm/* | */fnm/node-versions/* | */mise/installs/* | */.asdf/installs/* | */.volta/tools/* | */.nodenv/versions/*) note "If you remove this Node.js version later, run this installer again so ChainOS picks up the new one." ;;
esac

if [ ! -f "$env_file" ]; then
  port=${CHAINOS_PORT:-5690}
  public_url=${CHAINOS_URL:-http://localhost:$port}
  case "$public_url" in
    https://* | http://localhost | http://localhost[:/]* | http://127.0.0.1 | http://127.0.0.1[:/]*) ;;
    *) fail "CHAINOS_URL must start with https:// unless it is http://localhost." ;;
  esac
  ok "Address $public_url is valid"
fi

asset=chainos-linux-$arch.tar.gz
if [ "$version" = "latest" ]; then
  url=https://github.com/$repo/releases/latest/download/$asset
else
  url=https://github.com/$repo/releases/download/$version/$asset
fi

step 2 "Downloading $target_name"

tmp=$(mktemp -d)
note "$url"
if [ "$live" -eq 1 ] && [ -t 2 ]; then
  curl -fSL --progress-bar -o "$tmp/$asset" "$url" || fail "the download failed. Check the connection and that this release exists."
else
  curl -fsSL -o "$tmp/$asset" "$url" || fail "the download failed. Check the connection and that this release exists."
fi
ok "Downloaded $asset ($(human_size "$(wc -c <"$tmp/$asset")"))"

step 3 "Unpacking"

mkdir "$tmp/app"
tar -xzf "$tmp/$asset" -C "$tmp/app" || fail "the archive could not be unpacked."
ok "Unpacked the archive"
[ -f "$tmp/app/server/index.mjs" ] || fail "the downloaded archive is not a ChainOS release."
ok "Checked that it is a ChainOS release"

if [ "$rollback" -eq 1 ]; then
  step 4 "Restoring the backup and installing $target_name in $app_dir"
elif [ -d "$app_dir" ]; then
  step 4 "Upgrading the install in $app_dir"
else
  step 4 "Installing to $app_dir"
fi

if [ "$mode" = isolated ]; then
  if id chainos >/dev/null 2>&1; then
    ok "System user chainos already exists"
  else
    useradd --system --home-dir "$data_dir" --shell /usr/sbin/nologin chainos
    ok "Created the system user chainos"
  fi
fi
service_group=$(id -gn "$service_user")

mkdir -p "$env_dir"
if [ "$mode" = user ]; then
  runuser -u "$service_user" -- mkdir -p "$data_dir" || fail "could not create $data_dir as $service_user."
else
  mkdir -p "$data_dir"
fi
chown "$service_user:$service_group" "$data_dir"
chmod 750 "$data_dir"
if [ -f "$data_dir/chainos.db" ]; then
  ok "Kept your data in $data_dir"
else
  ok "Data directory ready at $data_dir"
fi

version_record=
[ -z "$db_file" ] || version_record=$(dirname "$db_file")/chainos.version

if [ "$rollback" -eq 1 ]; then
  systemctl stop chainos 2>/dev/null || true
  ok "Stopped ChainOS"
  if [ -f "$db_file" ]; then
    replaced=$backups_dir/replaced-$(date -u +%Y%m%dT%H%M%SZ)
    mkdir -p "$replaced"
    for file in "$db_file" "$db_file-wal" "$db_file-shm"; do
      [ ! -f "$file" ] || mv "$file" "$replaced/"
    done
    chown -R "$service_user:$service_group" "$replaced"
    ok "Moved the current database to $replaced"
  fi
  cp "$backups_dir/$backup" "$db_file"
  echo "$version" >"$version_record"
  chown "$service_user:$service_group" "$db_file" "$version_record"
  ok "Restored the database from $backup"
elif [ -n "$version_record" ] && [ -f "$db_file" ] && [ ! -f "$version_record" ]; then
  case "$installed_version" in
    "" | unknown | latest) ;;
    *)
      echo "$installed_version" >"$version_record"
      chown "$service_user:$service_group" "$version_record"
      ;;
  esac
fi

rm -rf "$app_dir"
mv "$tmp/app" "$app_dir"
chown -R root:root "$app_dir"
chmod 755 "$app_dir" "$app_dir/start.sh"
[ "$version" = "latest" ] || echo "$version" >"$version_file"
ok "App files placed in $app_dir"

if [ -f "$env_file" ]; then
  ok "Kept your settings in $env_file"
else
  {
    echo "BETTER_AUTH_URL=$public_url"
    echo "PORT=$port"
    echo "DATA_DIR=$data_dir"
  } >"$env_file"
  chmod 640 "$env_file"
  chown "root:$service_group" "$env_file"
  ok "Wrote settings to $env_file"
fi

memory_line=
if [ -n "${CHAINOS_MEMORY_MAX:-}" ]; then
  memory_line="MemoryMax=$CHAINOS_MEMORY_MAX"
fi
home_line=
if [ "$mode" = isolated ]; then
  home_line=ProtectHome=true
fi

cat >"$unit_file" <<EOF
[Unit]
Description=ChainOS
After=network-online.target
Wants=network-online.target

[Service]
User=$service_user
Group=$service_group
WorkingDirectory=$app_dir
EnvironmentFile=$env_file
Environment=PATH=$(dirname "$node_bin"):/usr/local/bin:/usr/bin:/bin
ExecStart=$app_dir/start.sh
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true
$home_line
$memory_line

[Install]
WantedBy=multi-user.target
EOF
if [ -n "$memory_line" ]; then
  ok "Wrote the chainos service, limited to $CHAINOS_MEMORY_MAX of memory"
else
  ok "Wrote the chainos service"
fi

step 5 "Starting ChainOS"

systemctl daemon-reload
systemctl enable chainos >/dev/null 2>&1
ok "Set to start on boot"
systemctl restart chainos
ok "Service started"

port=$(sed -n 's/^PORT=//p' "$env_file")
port=${port:-5690}
public_url=$(sed -n 's/^BETTER_AUTH_URL=//p' "$env_file")
public_url=${public_url:-http://localhost:$port}

show_logs() {
  printf '\n%sLast lines of the service log:%s\n' "$dim" "$reset" >&2
  journalctl -u chainos -n 20 --no-pager >&2 2>/dev/null || true
  printf '\n' >&2
}

if [ "$live" -eq 0 ]; then
  note "Waiting for it to answer on port $port, up to ${start_timeout}s"
fi

answered=0
elapsed=0
while [ "$elapsed" -lt "$start_timeout" ]; do
  if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$port/"; then
    answered=1
    break
  fi
  restarts=$(systemctl show -p NRestarts --value chainos 2>/dev/null || echo 0)
  if systemctl is-failed --quiet chainos || [ "${restarts:-0}" -gt 0 ]; then
    end_wait_line
    show_logs
    fail "ChainOS stopped right after starting. Fix what the log shows, then run this installer again."
  fi
  if [ "$live" -eq 1 ]; then
    waiting=1
    printf '\r\033[K  %sWaiting for it to answer on port %s, %ss of up to %ss%s' \
      "$dim" "$port" "$elapsed" "$start_timeout" "$reset"
  fi
  sleep 1
  elapsed=$((elapsed + 1))
done
end_wait_line

if [ "$answered" -eq 1 ]; then
  ok "Answering on port $port after ${elapsed}s"
  printf '\n%s%s ChainOS is running at %s%s\n' "$green" "$mark_ok" "$public_url" "$reset"
else
  warn "The service is running but has not answered on port $port after ${start_timeout}s."
  note "A first start on a slow machine can take longer. Watch it with: journalctl -u chainos -f"
  printf '\n%sChainOS will be at %s once it finishes starting%s\n' "$bold" "$public_url" "$reset"
fi

case "$public_url" in
  http://*) echo "To open it from another device, put it behind HTTPS and set BETTER_AUTH_URL in $env_file." ;;
esac
echo
echo "  Runs as   $service_user"
echo "  Settings  $env_file (see $app_dir/.env.example for every option)"
echo "  Data      $data_dir"
echo "  Logs      journalctl -u chainos -f"
echo "  Upgrade   run this installer again"
echo "  Roll back run this installer again with --rollback"
