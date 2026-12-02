#!/usr/bin/env bash
# Starts a throwaway Postgres on port 54329 for the database rule tests (npm run test:db).
# CI uses a Postgres service container instead and sets DATABASE_URL.
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
DIR=${PGTEST_DIR:-/tmp/form-pg}
RUN=""
[ "$(id -u)" = "0" ] && RUN="runuser -u postgres --"
if [ ! -d "$DIR" ]; then
  mkdir -p "$DIR" && [ -n "$RUN" ] && chown postgres "$DIR"
  $RUN "$BIN/initdb" -D "$DIR" -U postgres --auth=trust >/dev/null
fi
$RUN "$BIN/pg_ctl" -D "$DIR" -o "-p 54329 -k /tmp -c listen_addresses=127.0.0.1" -l "$DIR/log" status >/dev/null 2>&1 \
  || $RUN "$BIN/pg_ctl" -D "$DIR" -o "-p 54329 -k /tmp -c listen_addresses=127.0.0.1" -l "$DIR/log" -w start >/dev/null
echo "Postgres ready on 127.0.0.1:54329"
