#!/bin/bash
# Standalone reference copy of the zero-SSH deployment update script invoked
# on EC2 instances by GitHub Actions via AWS SSM Run Command.
set -euo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

APP_GIT_BRANCH="${APP_GIT_BRANCH:-main}"
APP_TLS_PORT="${APP_TLS_PORT:-8443}"

echo "=== Ensuring 1 GiB swapfile & Node.js 24 are available ==="
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=1024
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v node >/dev/null 2>&1 || ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" 2>/dev/null; then
  dnf install -y nodejs24 nodejs24-npm
  if ! command -v node >/dev/null 2>&1 && [ -x /usr/bin/node-24 ]; then
    ln -sf /usr/bin/node-24 /usr/local/bin/node
  fi
  if ! command -v npm >/dev/null 2>&1 && [ -x /usr/bin/npm-24 ]; then
    ln -sf /usr/bin/npm-24 /usr/local/bin/npm
  fi
fi

echo "=== Refreshing RDS CA bundle & SSM environment parameters ==="
if [ ! -s /etc/meeting-app/rds-ca-bundle.pem ]; then
  curl -fsSL "https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem" -o /etc/meeting-app/rds-ca-bundle.pem
  chmod 644 /etc/meeting-app/rds-ca-bundle.pem
fi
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
if [ -f /opt/meeting-app/repo/app/scripts/prepare.mjs ]; then
  echo "=== Pre-building Roomly dependencies and frontend assets ==="
  (cd /opt/meeting-app/repo/app && node scripts/prepare.mjs)
fi

echo "=== Restarting meeting-app.service and reloading Nginx ==="
systemctl restart meeting-app.service
nginx -t && systemctl reload nginx

echo "=== Verifying local HTTPS health check (up to 180s) ==="
HEALTH_OK=0
for i in $(seq 1 36); do
  if curl -skf "https://127.0.0.1:${APP_TLS_PORT}/health"; then
    HEALTH_OK=1
    echo ""
    break
  fi
  sleep 5
done
if [ "$HEALTH_OK" -ne 1 ]; then
  echo "ERROR: Local HTTPS /health did not pass within 180s." >&2
  exit 1
fi
echo "=== Deployment complete ==="
