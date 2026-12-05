#!/usr/bin/env bash
set -euo pipefail

# Cloud Run deployment helper for "Let's Jam"
#
# Default mode uses Google Cloud Secret Manager:
#   ./deploy.sh
#
# Fallback mode (before Secret Manager is provisioned) reads GEMINI_API_KEY from
# your local shell environment without ever printing the key:
#   GEMINI_API_KEY=... ./deploy.sh --env-fallback
#   # or:
#   USE_ENV_FALLBACK=true ./deploy.sh

SERVICE_NAME="${SERVICE_NAME:-lets-jam}"
REGION="${REGION:-us-central1}"
SECRET_NAME="${SECRET_NAME:-GEMINI_API_KEY}"
USE_ENV_FALLBACK="${USE_ENV_FALLBACK:-false}"

for arg in "$@"; do
  case "$arg" in
    --env-fallback)
      USE_ENV_FALLBACK="true"
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./deploy.sh [--env-fallback]

Environment variables:
  SERVICE_NAME       Cloud Run service name (default: lets-jam)
  REGION             GCP region (default: us-central1)
  SECRET_NAME        Secret Manager secret name (default: GEMINI_API_KEY)
  USE_ENV_FALLBACK   Set to "true" (or pass --env-fallback) to pass GEMINI_API_KEY
                     via --set-env-vars instead of Secret Manager.
  GOOGLE_CLOUD_PROJECT  Optional: enables Firestore persistence if set with GCS_BUCKET
  GCS_BUCKET            Optional: enables Cloud Storage persistence for audio takes
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (use --help)" >&2
      exit 1
      ;;
  esac
done

if ! command -v gcloud >/dev/null 2>&1; then
  echo "Error: gcloud CLI not found. Install Google Cloud SDK first." >&2
  exit 1
fi

EXTRA_ENV_VARS=()
if [[ -n "${GEMINI_LIVE_MODEL:-}" ]]; then
  EXTRA_ENV_VARS+=("GEMINI_LIVE_MODEL=${GEMINI_LIVE_MODEL}")
fi
if [[ -n "${GEMINI_REVIEW_MODEL:-}" ]]; then
  EXTRA_ENV_VARS+=("GEMINI_REVIEW_MODEL=${GEMINI_REVIEW_MODEL}")
fi
if [[ -n "${LYRIA_MODEL:-}" ]]; then
  EXTRA_ENV_VARS+=("LYRIA_MODEL=${LYRIA_MODEL}")
fi
if [[ -n "${GCS_BUCKET:-}" ]]; then
  EXTRA_ENV_VARS+=("GCS_BUCKET=${GCS_BUCKET}")
fi
if [[ -n "${GOOGLE_CLOUD_PROJECT:-}" ]]; then
  EXTRA_ENV_VARS+=("GOOGLE_CLOUD_PROJECT=${GOOGLE_CLOUD_PROJECT}")
fi

CMD=(
  gcloud run deploy "$SERVICE_NAME"
  --source .
  --region "$REGION"
  --allow-unauthenticated
  --session-affinity
)

if [[ "$USE_ENV_FALLBACK" == "true" ]]; then
  if [[ -z "${GEMINI_API_KEY:-}" ]]; then
    echo "Error: --env-fallback requires GEMINI_API_KEY in your local environment." >&2
    echo "Example: GEMINI_API_KEY=... ./deploy.sh --env-fallback" >&2
    exit 1
  fi
  echo "Deploying $SERVICE_NAME to Cloud Run ($REGION) using local GEMINI_API_KEY env fallback..."
  ENV_LIST="GEMINI_API_KEY=${GEMINI_API_KEY}"
  if [[ ${#EXTRA_ENV_VARS[@]} -gt 0 ]]; then
    for kv in "${EXTRA_ENV_VARS[@]}"; do
      ENV_LIST="${ENV_LIST},${kv}"
    done
  fi
  CMD+=(--set-env-vars "$ENV_LIST")
else
  echo "Deploying $SERVICE_NAME to Cloud Run ($REGION) with Secret Manager (${SECRET_NAME}:latest)..."
  CMD+=(--set-secrets "GEMINI_API_KEY=${SECRET_NAME}:latest")
  if [[ ${#EXTRA_ENV_VARS[@]} -gt 0 ]]; then
    ENV_LIST="$(IFS=,; echo "${EXTRA_ENV_VARS[*]}")"
    CMD+=(--set-env-vars "$ENV_LIST")
  fi
fi

"${CMD[@]}"
