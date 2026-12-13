#!/bin/sh
set -eu

repo=ahm0xc/ChainOS
app_dir=/opt/chainos
data_dir=/var/lib/chainos
env_dir=/etc/chainos
env_file=$env_dir/chainos.env
unit_file=/etc/systemd/system/chainos.service
min_node_major=22
total_steps=5
start_timeout=90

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

printf '\n%sChainOS installer%s\n' "$bold" "$reset"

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

node_bin=$(command -v node || true)
[ -n "$node_bin" ] || fail "Node.js $min_node_major or newer is required. Install it, then run this again."
node_major=$("$node_bin" -p "process.versions.node.split('.')[0]")
[ "$node_major" -ge "$min_node_major" ] || fail "Node.js $min_node_major or newer is required, found $("$node_bin" -v)."
ok "Node.js $("$node_bin" -v) at $node_bin"

if [ ! -f "$env_file" ]; then
  port=${CHAINOS_PORT:-5690}
  public_url=${CHAINOS_URL:-http://localhost:$port}
  case "$public_url" in
    https://* | http://localhost | http://localhost[:/]* | http://127.0.0.1 | http://127.0.0.1[:/]*) ;;
    *) fail "CHAINOS_URL must start with https:// unless it is http://localhost." ;;
  esac
  ok "Address $public_url is valid"
fi

version=${CHAINOS_VERSION:-latest}
asset=chainos-linux-$arch.tar.gz
if [ "$version" = "latest" ]; then
  latest_url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$repo/releases/latest" 2>/dev/null || true)
  case "$latest_url" in
    */releases/tag/*) version=${latest_url##*/} ;;
  esac
fi
if [ "$version" = "latest" ]; then
  url=https://github.com/$repo/releases/latest/download/$asset
  label="the latest ChainOS"
else
  url=https://github.com/$repo/releases/download/$version/$asset
  label="ChainOS $version"
fi

step 2 "Downloading $label"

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

if [ -d "$app_dir" ]; then
  step 4 "Upgrading the install in $app_dir"
else
  step 4 "Installing to $app_dir"
fi

if id chainos >/dev/null 2>&1; then
  ok "System user chainos already exists"
else
  useradd --system --home-dir "$data_dir" --shell /usr/sbin/nologin chainos
  ok "Created the system user chainos"
fi

mkdir -p "$data_dir" "$env_dir"
chown chainos:chainos "$data_dir"
chmod 750 "$data_dir"
if [ -f "$data_dir/chainos.db" ]; then
  ok "Kept your data in $data_dir"
else
  ok "Data directory ready at $data_dir"
fi

rm -rf "$app_dir"
mv "$tmp/app" "$app_dir"
chown -R root:root "$app_dir"
chmod 755 "$app_dir" "$app_dir/start.sh"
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
  chown root:chainos "$env_file"
  ok "Wrote settings to $env_file"
fi

memory_line=
if [ -n "${CHAINOS_MEMORY_MAX:-}" ]; then
  memory_line="MemoryMax=$CHAINOS_MEMORY_MAX"
fi

cat >"$unit_file" <<EOF
[Unit]
Description=ChainOS
After=network-online.target
Wants=network-online.target

[Service]
User=chainos
Group=chainos
WorkingDirectory=$app_dir
EnvironmentFile=$env_file
Environment=PATH=$(dirname "$node_bin"):/usr/local/bin:/usr/bin:/bin
ExecStart=$app_dir/start.sh
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true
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
echo "  Settings  $env_file (see $app_dir/.env.example for every option)"
echo "  Data      $data_dir"
echo "  Logs      journalctl -u chainos -f"
echo "  Upgrade   run this installer again"
