#!/bin/bash
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  printf "Node.js 18 or newer is required. Install Node.js, then run this file again.\n"
  read -r -p "Press Return to close."
  exit 1
fi

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  printf "Web Bro requires Node.js 18 or newer. Detected Node.js %s.\n" "$(node --version)"
  read -r -p "Press Return to close."
  exit 1
fi

if [ -f ".env.local" ]; then
  set -a
  . ./.env.local
  set +a
fi

if [ -z "${NVIDIA_API_KEY:-}" ]; then
  if ! command -v ollama >/dev/null 2>&1; then
    printf "Set NVIDIA_API_KEY or install Ollama to run Web Bro's AI. See README.md for setup.\n"
    read -r -p "Press Return to close."
    exit 1
  fi

  if ! curl --silent --fail "http://127.0.0.1:11434/api/tags" >/dev/null; then
    printf "Ollama is installed but its local service is not responding. Open the Ollama app, then run this file again.\n"
    read -r -p "Press Return to close."
    exit 1
  fi
fi

node server.js &
SERVER_PID=$!

cleanup() {
  kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

READY=0
for ATTEMPT in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30; do
  if curl --silent --fail "http://127.0.0.1:4173/api/auth/status" >/dev/null; then
    READY=1
    break
  fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    wait "$SERVER_PID"
    exit $?
  fi
  sleep 0.1
done

if [ "$READY" -ne 1 ]; then
  printf "The Web Bro server did not become ready. Check the server output above.\n"
  exit 1
fi

open "http://127.0.0.1:4173"
wait "$SERVER_PID"
