#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VPS_HOST="${VPS_HOST:-47.100.65.68}"
BUILD_ONLY="${BUILD_ONLY:-0}"
OUT_DIR="${ROOT_DIR}/src-tauri/target/linux-x86_64"
OUT_BIN="${OUT_DIR}/dailytodo-server"

if [ ! -f "${ROOT_DIR}/src-tauri/Cargo.lock" ]; then
  echo "Error: src-tauri/Cargo.lock is missing; the release build uses --locked." >&2
  echo "       Run 'cargo generate-lockfile' in src-tauri/ (and commit it) first." >&2
  exit 1
fi

echo "==> [1/4] Building frontend dist/"
cd "${ROOT_DIR}"
npm run build

echo "==> [2/4] Cross-compiling static Linux x86_64 dailytodo-server via Docker"
if ! docker info >/dev/null 2>&1; then
  if command -v orb >/dev/null 2>&1; then
    echo "    Starting OrbStack..."
    orb start
    for _ in $(seq 1 30); do
      docker info >/dev/null 2>&1 && break
      sleep 1
    done
  fi
fi
docker info >/dev/null 2>&1 || { echo "Error: Docker daemon is not running." >&2; exit 1; }

mkdir -p "${OUT_DIR}"
if ! docker image inspect dailytodo-builder:alpine >/dev/null 2>&1; then
  docker build --platform linux/amd64 -t dailytodo-builder:alpine - <<'DOCKERFILE'
FROM rust:1-alpine
RUN sed -i 's/dl-cdn.alpinelinux.org/mirrors.aliyun.com/g' /etc/apk/repositories && \
    apk add --no-cache musl-dev gcc make clang-dev
ENV LIBCLANG_PATH=/usr/lib
DOCKERFILE
fi

docker run --rm \
  --platform linux/amd64 \
  -v "${ROOT_DIR}/src-tauri:/work" \
  -v dailytodo-cargo-registry:/usr/local/cargo/registry \
  -v dailytodo-cargo-git:/usr/local/cargo/git \
  -v dailytodo-linux-musl-target:/target-linux \
  -w /work \
  -e CARGO_TARGET_DIR=/target-linux \
  -e RUSTFLAGS="-C target-feature=-crt-static" \
  dailytodo-builder:alpine \
  sh -c '
    set -eu
    cargo rustc --release --locked -p dailytodo-server --bin dailytodo-server -- -C target-feature=+crt-static
    strip /target-linux/release/dailytodo-server
    cp -f /target-linux/release/dailytodo-server /work/target/linux-x86_64/dailytodo-server
  '

chmod +x "${OUT_BIN}"
echo "==> Built binary:"
file "${OUT_BIN}"
ls -lh "${OUT_BIN}"
if ! file "${OUT_BIN}" | grep -qi "statically linked\|static-pie linked"; then
  echo "Error: expected statically linked Linux binary!" >&2
  exit 1
fi

if [ "${BUILD_ONLY}" = "1" ]; then
  echo "==> BUILD_ONLY=1 set; skipping VPS upload."
  exit 0
fi

echo "==> [3/4] Uploading binary and dist/ to ${VPS_HOST}:/opt/dailytodo/"
ssh "${VPS_HOST}" "mkdir -p /opt/dailytodo/dist"
rsync -avz "${OUT_BIN}" "${VPS_HOST}:/opt/dailytodo/dailytodo-server.new"
rsync -avz --delete "${ROOT_DIR}/dist/" "${VPS_HOST}:/opt/dailytodo/dist/"

echo "==> [4/4] Activating new binary and checking /api/health on VPS"
ssh "${VPS_HOST}" '
  set -euo pipefail
  chmod 755 /opt/dailytodo/dailytodo-server.new
  mv -f /opt/dailytodo/dailytodo-server.new /opt/dailytodo/dailytodo-server
  systemctl restart dailytodo-server
  sleep 1
  systemctl is-active dailytodo-server
  curl -fsS http://127.0.0.1:8787/api/health
  echo ""
'
echo "==> Deploy complete."
