#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="${ROOT_DIR}/docker-compose.live-backend.yml"
PROJECT="${HUBUUM_LIVE_COMPOSE_PROJECT:-hubuum-frontend-live-test}"
IMAGE="${HUBUUM_LIVE_BACKEND_IMAGE:-ghcr.io/hubuum/hubuum-server:v0.0.25@sha256:914bb2feb7b3dbcb29d611b65e42c0f56e5b9a576b1f05ffe63c6d8d185d7888}"
PORT="${HUBUUM_LIVE_BACKEND_PORT:-9999}"
BASE_URL="${HUBUUM_LIVE_BACKEND_URL:-http://127.0.0.1:${PORT}}"
KEEP_STACK="${HUBUUM_LIVE_KEEP_STACK:-0}"

export HUBUUM_LIVE_BACKEND_IMAGE="${IMAGE}"
export HUBUUM_LIVE_BACKEND_PORT="${PORT}"
runtime_settings_key="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64"))')"
export HUBUUM_RUNTIME_SETTINGS_ENCRYPTION_KEY_REF="deployment"
export HUBUUM_RUNTIME_SETTINGS_KEY_DEPLOYMENT="base64:${runtime_settings_key}"
unset runtime_settings_key

cd "${ROOT_DIR}"

cleanup() {
  local status=$?

  if [ "${status}" -ne 0 ]; then
    echo
    echo "Live backend test failed. Recent hubuum logs:"
    docker compose -f "${COMPOSE_FILE}" -p "${PROJECT}" logs --tail=200 hubuum || true
  fi

  if [ "${KEEP_STACK}" = "1" ]; then
    echo "Keeping live backend stack '${PROJECT}' because HUBUUM_LIVE_KEEP_STACK=1."
  else
    docker compose -f "${COMPOSE_FILE}" -p "${PROJECT}" down -v --remove-orphans >/dev/null 2>&1 || true
  fi

  exit "${status}"
}

trap cleanup EXIT

echo "Pulling latest live backend image: ${IMAGE}"
docker pull "${IMAGE}"
docker compose -f "${COMPOSE_FILE}" -p "${PROJECT}" pull postgres

echo "Starting disposable live backend stack '${PROJECT}' on ${BASE_URL}"
docker compose -f "${COMPOSE_FILE}" -p "${PROJECT}" up -d --force-recreate --renew-anon-volumes

echo "Waiting for backend readiness..."
ready=0
for _ in $(seq 1 90); do
  if curl -fsS "${BASE_URL}/readyz" >/dev/null; then
    ready=1
    break
  fi
  sleep 2
done

if [ "${ready}" -ne 1 ]; then
  echo "Backend did not become ready at ${BASE_URL}/readyz."
  exit 1
fi

echo "Resetting admin password for live test session..."
reset_output="$(docker compose -f "${COMPOSE_FILE}" -p "${PROJECT}" exec -T hubuum /usr/local/bin/hubuum-admin --reset-password admin)"
admin_password="$(printf '%s\n' "${reset_output}" | sed -n 's/^Password for user admin reset to: //p' | tail -1)"

if [ -z "${admin_password}" ]; then
  echo "Could not obtain the disposable admin credential."
  exit 1
fi

disposable_restore=0
if [[ "${BASE_URL}" == "http://127.0.0.1:${PORT}" ]]; then
  disposable_restore=1
fi

HUBUUM_LIVE_DISPOSABLE_RESTORE="${disposable_restore}" \
  HUBUUM_LIVE_BACKEND_URL="${BASE_URL}" \
  HUBUUM_LIVE_ADMIN_PASSWORD="${admin_password}" \
  node scripts/live-backend-suite.mjs
