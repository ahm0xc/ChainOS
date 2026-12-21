#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Benchmark the docs or landing app at one or more git refs and print the numbers as a table.

Usage: bun run benchmark:docs [options] [ref ...]
       bun run benchmark:landing [options] [ref ...]

A ref is a branch, tag, commit, or a pull request number (14 or #14).
The ref "." is the working tree as it is now, uncommitted changes included.
With no ref, the current HEAD is measured.

Options:
  --app <name>      app under apps/ to measure: docs or landing (default docs)
  --runs <n>        build rounds per ref (default 10)
  --page-runs <n>   browser loads per page (default 5)
  --json <file>     also write the raw results to <file>
  --no-browser      skip the page-load measurements
  --keep            keep the temporary checkouts
  -h, --help        show this help

Environment:
  CHROME            path to a Chrome or Chromium binary
  SITE_BASE         base path the site is served under (default /docs for docs, none for landing)
  SITE_PAGES        comma-separated pages to load
  SITE_NAV          "from,to" pages for the click-to-next-page measurement

Examples:
  bun run benchmark:docs
  bun run benchmark:docs main 14
  bun run benchmark:docs --runs 5 main my-branch
  bun run benchmark:landing main .
EOF
}

APP=docs
RUNS=10
PAGE_RUNS=5
JSON_OUT=""
BROWSER=1
KEEP=0
REFS=""

while [ $# -gt 0 ]; do
  case "$1" in
    --app) APP="$2"; shift 2 ;;
    --runs) RUNS="$2"; shift 2 ;;
    --page-runs) PAGE_RUNS="$2"; shift 2 ;;
    --json) JSON_OUT="$2"; shift 2 ;;
    --no-browser) BROWSER=0; shift ;;
    --keep) KEEP=1; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    *) REFS="$REFS $1"; shift ;;
  esac
done

[ -n "$REFS" ] || REFS="HEAD"

case "$APP" in
  docs|landing) ;;
  *) echo "Unknown app: $APP" >&2; exit 1 ;;
esac

command -v bun >/dev/null 2>&1 || { echo "bun is required" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "git is required" >&2; exit 1; }

REPO="$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/bench-$APP.XXXXXX")"

cleanup() {
  if [ "$KEEP" = 1 ]; then
    echo "Kept checkouts in $WORK" >&2
  else
    rm -rf "$WORK"
  fi
}
BENCH_PID=""

interrupted() {
  [ -z "$BENCH_PID" ] || kill "$BENCH_PID" 2>/dev/null || true
  [ -z "$BENCH_PID" ] || wait "$BENCH_PID" 2>/dev/null || true
  exit 130
}

trap cleanup EXIT
trap interrupted INT TERM HUP

find_chrome() {
  if [ -n "${CHROME:-}" ]; then
    echo "$CHROME"
    return
  fi
  for candidate in \
    "$HOME"/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell \
    "$HOME"/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell \
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    "/Applications/Chromium.app/Contents/MacOS/Chromium"; do
    [ -x "$candidate" ] && found="$candidate"
  done
  if [ -n "${found:-}" ]; then
    echo "$found"
    return
  fi
  for name in google-chrome google-chrome-stable chromium chromium-browser; do
    if command -v "$name" >/dev/null 2>&1; then
      command -v "$name"
      return
    fi
  done
}

CHROME_BIN=""
if [ "$BROWSER" = 1 ]; then
  CHROME_BIN="$(find_chrome)"
  [ -n "$CHROME_BIN" ] || echo "No Chrome found; skipping page-load measurements. Set CHROME to a binary to include them." >&2
fi

TARGETS=""
index=0
for ref in $REFS; do
  index=$((index + 1))
  number="${ref#\#}"
  sha=""
  case "$number" in
    .)
      label="working tree"
      ;;
    *[!0-9]*|"")
      sha="$(git -C "$REPO" rev-parse --verify --quiet "$ref^{commit}")" || { echo "Unknown ref: $ref" >&2; exit 1; }
      label="$ref"
      ;;
    *)
      git -C "$REPO" fetch --quiet origin "pull/$number/head"
      sha="$(git -C "$REPO" rev-parse FETCH_HEAD)"
      label="#$number"
      ;;
  esac
  dir="$WORK/ref-$index"
  mkdir -p "$dir"
  if [ -n "$sha" ]; then
    label="$label ($(git -C "$REPO" rev-parse --short "$sha"))"
    echo "Preparing $label" >&2
    git -C "$REPO" archive "$sha" | tar -x -C "$dir"
  else
    echo "Preparing $label" >&2
    (cd "$REPO" && git ls-files -co --exclude-standard | while IFS= read -r file; do
      [ -f "$file" ] && printf '%s\n' "$file"
    done | tar -cf - -T -) | tar -x -C "$dir"
  fi
  [ -f "$dir/apps/$APP/package.json" ] || { echo "$label has no apps/$APP" >&2; exit 1; }
  (cd "$dir" && bun install --filter "$APP" --ignore-scripts --frozen-lockfile >/dev/null 2>&1) ||
    (cd "$dir" && bun install --filter "$APP" --ignore-scripts >/dev/null 2>&1) ||
    { echo "bun install failed for $label" >&2; exit 1; }
  if grep -q '"postinstall"' "$dir/apps/$APP/package.json"; then
    (cd "$dir/apps/$APP" && bun run postinstall >/dev/null 2>&1) || true
  fi
  TARGETS="$TARGETS$label	$dir
"
done

case "$JSON_OUT" in
  ""|/*) ;;
  *) JSON_OUT="$PWD/$JSON_OUT" ;;
esac

BENCH_APP="$APP" BENCH_TARGETS="$TARGETS" BENCH_RUNS="$RUNS" BENCH_PAGE_RUNS="$PAGE_RUNS" BENCH_CHROME="$CHROME_BIN" BENCH_JSON="$JSON_OUT" \
  bun "$(dirname "$0")/site.ts" &
BENCH_PID=$!
wait "$BENCH_PID"
