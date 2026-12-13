#!/bin/sh
set -eu

repo=ahm0xc/ChainOS
app_dir=/opt/chainos
data_dir=/var/lib/chainos
env_dir=/etc/chainos
env_file=$env_dir/chainos.env
unit_file=/etc/systemd/system/chainos.service
min_node_major=22

fail() {
  echo "error: $1" >&2
  exit 1
}

[ "$(uname -s)" = "Linux" ] || fail "this installer supports Linux only. Use the Docker image on other systems."
[ "$(id -u)" -eq 0 ] || fail "run this installer as root, for example with sudo."
command -v systemctl >/dev/null 2>&1 || fail "systemd was not found. Use the Docker image instead."
command -v curl >/dev/null 2>&1 || fail "curl is required."
command -v tar >/dev/null 2>&1 || fail "tar is required."

case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) fail "unsupported CPU $(uname -m). ChainOS ships for 64-bit x86 and 64-bit ARM." ;;
esac

node_bin=$(command -v node || true)
[ -n "$node_bin" ] || fail "Node.js $min_node_major or newer is required. Install it, then run this again."
node_major=$("$node_bin" -p "process.versions.node.split('.')[0]")
[ "$node_major" -ge "$min_node_major" ] || fail "Node.js $min_node_major or newer is required, found $("$node_bin" -v)."

version=${CHAINOS_VERSION:-latest}
asset=chainos-linux-$arch.tar.gz
if [ "$version" = "latest" ]; then
  url=https://github.com/$repo/releases/latest/download/$asset
else
  url=https://github.com/$repo/releases/download/$version/$asset
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "Downloading $url"
curl -fSL --progress-bar -o "$tmp/$asset" "$url"
mkdir "$tmp/app"
tar -xzf "$tmp/$asset" -C "$tmp/app"
[ -f "$tmp/app/server/index.mjs" ] || fail "the downloaded archive is not a ChainOS release."

if ! id chainos >/dev/null 2>&1; then
  useradd --system --home-dir "$data_dir" --shell /usr/sbin/nologin chainos
fi

mkdir -p "$data_dir" "$env_dir"
chown chainos:chainos "$data_dir"
chmod 750 "$data_dir"

rm -rf "$app_dir"
mv "$tmp/app" "$app_dir"
chown -R root:root "$app_dir"
chmod 755 "$app_dir" "$app_dir/start.sh"

if [ ! -f "$env_file" ]; then
  port=${CHAINOS_PORT:-5690}
  public_url=${CHAINOS_URL:-http://localhost:$port}
  case "$public_url" in
    https://* | http://localhost | http://localhost[:/]* | http://127.0.0.1 | http://127.0.0.1[:/]*) ;;
    *) fail "CHAINOS_URL must start with https:// unless it is http://localhost." ;;
  esac
  {
    echo "BETTER_AUTH_URL=$public_url"
    echo "PORT=$port"
    echo "DATA_DIR=$data_dir"
  } >"$env_file"
  chmod 640 "$env_file"
  chown root:chainos "$env_file"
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

systemctl daemon-reload
systemctl enable chainos >/dev/null 2>&1
systemctl restart chainos

public_url=$(sed -n 's/^BETTER_AUTH_URL=//p' "$env_file")
echo
echo "ChainOS is running at $public_url"
case "$public_url" in
  http://*) echo "To open it from another device, put it behind HTTPS and set BETTER_AUTH_URL in $env_file." ;;
esac
echo "  Settings  $env_file (see $app_dir/.env.example for every option)"
echo "  Data      $data_dir"
echo "  Logs      journalctl -u chainos -f"
echo "  Upgrade   run this installer again"
