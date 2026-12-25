#!/bin/sh
# Called by Part A's meeting-app.service. Nginx owns TLS on the instance.
set -eu
case "$0" in */*) cd "${0%/*}" ;; esac
export NODE_ENV=production ROOMLY_NGINX=true DEMO=false STORAGE=s3
export APP_PORT="${APP_PORT:-8000}" AWS_REGION="${AWS_REGION:-us-east-1}"
node scripts/prepare.mjs
exec node server/index.js
