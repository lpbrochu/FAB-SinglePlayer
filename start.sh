#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

NO_OPEN=0
REQUESTED_PORT=""

for arg in "$@"; do
  case "$arg" in
    --no-open)
      NO_OPEN=1
      ;;
    -h|--help)
      echo "Usage: ./start.sh [port] [--no-open]"
      exit 0
      ;;
    *)
      if [[ "$arg" =~ ^[0-9]+$ ]]; then
        REQUESTED_PORT="$arg"
      else
        echo "Unknown argument: $arg" >&2
        echo "Usage: ./start.sh [port] [--no-open]" >&2
        exit 1
      fi
      ;;
  esac
done

if ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is required to serve the game." >&2
  exit 1
fi

START_PORT="${REQUESTED_PORT:-8123}"

PORT="$(python3 - "$START_PORT" <<'PY'
import socket, sys

start = int(sys.argv[1])
for p in range(start, start + 50):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", p))
            print(p)
            sys.exit(0)
        except OSError:
            continue
sys.exit(1)
PY
)"

if [[ -z "$PORT" ]]; then
  echo "Error: Could not find an open port starting at $START_PORT." >&2
  exit 1
fi

URL="http://127.0.0.1:${PORT}"
ERR_LOG="$(mktemp -t fab_server_err.XXXXXX)"

python3 server.py "$PORT" --bind 127.0.0.1 >/dev/null 2>"$ERR_LOG" &
SERVER_PID=$!

cleanup() {
  rm -f "$ERR_LOG"
  if kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

# Wait briefly until the HTTP server accepts connections (or stays alive cleanly)
READY=0
for _ in {1..30}; do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    break
  fi
  PROBE_RC=0
  python3 - "$PORT" <<'PY' || PROBE_RC=$?
import errno, socket, sys
with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
    s.settimeout(0.2)
    rc = s.connect_ex(("127.0.0.1", int(sys.argv[1])))
    if rc == 0:
        sys.exit(0)
    if rc in (errno.EPERM, errno.EACCES):
        sys.exit(2)
    sys.exit(1)
PY
  if [[ "$PROBE_RC" -eq 0 ]]; then
    READY=1
    break
  elif [[ "$PROBE_RC" -eq 2 ]]; then
    sleep 0.3
    if kill -0 "$SERVER_PID" 2>/dev/null; then
      READY=1
    fi
    break
  fi
  sleep 0.1
done

if [[ "$READY" -ne 1 ]]; then
  echo "Error: Local server failed to start on $URL." >&2
  if [[ -s "$ERR_LOG" ]]; then
    cat "$ERR_LOG" >&2
  fi
  exit 1
fi

echo "Flesh & Blood — Classic Constructed is running at: $URL"
echo "Press Ctrl+C to stop the server."

if [[ "$NO_OPEN" -eq 0 ]]; then
  if command -v open >/dev/null 2>&1; then
    open "$URL" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 || true
  fi
fi

wait "$SERVER_PID"
