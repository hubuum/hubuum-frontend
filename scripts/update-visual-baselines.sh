#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Import only explicitly reviewed captures from the matching CI job.
if [[ "${1:-}" == "--from-ci" ]]; then
	shift
	BASELINES="${ROOT_DIR}/tests/e2e/__screenshots__"
	(( $# > 0 )) || { echo "Pass the reviewed *-actual.png paths" >&2; exit 1; }
	destinations=()
	# Validate the whole batch before replacing any baseline.
	for actual in "$@"; do
		name="${actual##*/}"
		case "$name" in
			login-*-actual.png) suite=public-ui.spec.ts ;;
			classes-*-actual.png) suite=workspace-quality.spec.ts ;;
			*) echo "Unsupported visual capture: $name" >&2; exit 1 ;;
		esac
		baseline="$BASELINES/$suite/${name%-actual.png}.png"
		if [[ ! -f "$actual" ]] ||
			! cmp -s "$baseline" "${actual%-actual.png}-expected.png" ||
			! file -b -- "$actual" | grep -q '^PNG image data'; then
			echo "Invalid capture or stale expected image for $actual" >&2
			exit 1
		fi
		destinations+=("$baseline")
	done
	for baseline in "${destinations[@]}"; do
		cp -- "$1" "$baseline"
		shift
	done
	exit 0
fi

IMAGE="mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe"
NODE_MODULES_VOLUME="hubuum-frontend-visual-amd64-node-modules"
HOST_UID="$(id -u)"
HOST_GID="$(id -g)"

docker run --rm --init --ipc=host --platform linux/amd64 \
	--volume "${ROOT_DIR}:/work" \
	--volume "${NODE_MODULES_VOLUME}:/work/node_modules" \
	--tmpfs /work/.next \
	--workdir /work \
	--env HOME=/tmp \
	--env CI=true \
	--env NEXT_PUBLIC_APP_VERSION=v0.0.0+visual \
	--env VISUAL_REGRESSION=1 \
	--env VISUAL_TEST_HOST_UID="${HOST_UID}" \
	--env VISUAL_TEST_HOST_GID="${HOST_GID}" \
	"${IMAGE}" \
	bash -lc '
		cleanup() {
			chown -R "${VISUAL_TEST_HOST_UID}:${VISUAL_TEST_HOST_GID}" \
				tests/e2e/__screenshots__ test-results playwright-report \
				2>/dev/null || true
		}
		trap cleanup EXIT
		npm ci --no-audit
		npm run test:e2e:visual -- --update-snapshots=all
	'
