#!/bin/bash
# Standalone reference copy of the zero-SSH deployment update script invoked
# on EC2 instances by GitHub Actions via AWS SSM Run Command.
set -euo pipefail

APP_GIT_BRANCH="${APP_GIT_BRANCH:-main}"
APP_TLS_PORT="${APP_TLS_PORT:-8443}"

echo "=== Refreshing SSM environment parameters ==="
/etc/meeting-app/refresh-env.sh || true

if [ -d /opt/meeting-app/repo/.git ]; then
  echo "=== Pulling latest code from origin/${APP_GIT_BRANCH} ==="
  git -C /opt/meeting-app/repo fetch origin "${APP_GIT_BRANCH}"
  git -C /opt/meeting-app/repo reset --hard "origin/${APP_GIT_BRANCH}"
else
  echo "ERROR: /opt/meeting-app/repo is not a git clone yet." >&2
  exit 1
fi

if [ -f /opt/meeting-app/repo/app/start.sh ]; then
  chmod +x /opt/meeting-app/repo/app/start.sh
fi

echo "=== Restarting meeting-app.service and reloading Nginx ==="
systemctl restart meeting-app.service
nginx -t && systemctl reload nginx

echo "=== Verifying local HTTPS health check ==="
curl -skf "https://127.0.0.1:${APP_TLS_PORT}/health"
echo ""
echo "=== Deployment complete ==="
