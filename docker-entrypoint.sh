#!/bin/sh
set -e

DB_DIR="$(dirname "${DATABASE_PATH:-/data/keystone.db}")"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DB_DIR"
  chown -R node:node "$DB_DIR" 2>/dev/null || true
  exec setpriv --reuid="$(id -u node)" --regid="$(id -g node)" --init-groups -- "$@"
fi

exec "$@"
