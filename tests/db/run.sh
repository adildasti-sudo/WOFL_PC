#!/bin/bash
# Runs the database tests against a throw-away Postgres database.
#   tests/db/run.sh            all migrations, including audit_fixes.sql
#   tests/db/run.sh --no-fixes everything except audit_fixes.sql (shows the bugs)
# Connection: PGHOST/PGPORT/PGUSER (defaults to a local socket server).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
sql="$here/../../supabase"
export PGHOST=${PGHOST:-/tmp/pg} PGPORT=${PGPORT:-5544} PGUSER=${PGUSER:-postgres}
db=wofl_test_$$
P="psql -X -q -v ON_ERROR_STOP=1"
files=(schema approvals company security_hardening audit_followup audit_workflow audit_vendor_requests team_registered)
[ "${1:-}" = "--no-fixes" ] || files+=(audit_fixes items history controls phase3 phase3b phase3c phase4 phase5 phase6 phase7 phase8 phase9 phase10 phase11 phase12 phase13 phase14 phase15 phase16 phase17 phase18 phase19 phase20 phase21 phase22 phase23 phase24 phase25 phase26 phase27 phase28 phase29 phase30 phase31 phase32)
$P -d postgres -c "create database $db" || exit 2
trap '$P -d postgres -c "drop database if exists $db" >/dev/null 2>&1' EXIT
$P -d "$db" -f "$here/supabase_stub.sql" >/dev/null 2>&1 || { echo "stub failed"; exit 2; }
for f in "${files[@]}"; do
  $P -d "$db" -f "$sql/$f.sql" >/dev/null 2>"$here/.err" || { echo "migration $f.sql failed:"; cat "$here/.err"; exit 2; }
done
rm -f "$here/.err"
$P -d "$db" -f "$here/lib.sql" >/dev/null || exit 2
fail=0; pass=0
for t in "$here"/*.test.sql; do
  echo "== $(basename "$t")"
  out=$(psql -X -q -d "$db" -f "$t" 2>&1)
  echo "$out" | grep -E "^(psql:.*)?(NOTICE|ERROR):  *(PASS|FAIL|.*)" | grep -vE "NOTICE:  (relation|trigger|policy|function|column|extension|drop cascades)" | sed -E 's/^psql:[^ ]+ //; s/NOTICE:  //'
  p=$(echo "$out" | grep -c "NOTICE:  PASS:"); f=$(echo "$out" | grep -cE "NOTICE:  FAIL:|^psql:.*ERROR:")
  pass=$((pass+p)); fail=$((fail+f))
done
if [ "${1:-}" != "--no-fixes" ]; then
  echo "== upgrade path (data from the old migrations, fixes applied twice)"
  udb=${db}_up
  $P -d postgres -c "create database $udb" || exit 2
  trap '$P -d postgres -c "drop database if exists $db" -c "drop database if exists '$udb'" >/dev/null 2>&1' EXIT
  $P -d "$udb" -f "$here/supabase_stub.sql" >/dev/null 2>&1
  for f in "${files[@]}"; do [ "$f" = audit_fixes ] || [ "$f" = items ] || [ "$f" = history ] || [ "$f" = controls ] || [ "$f" = phase3 ] || [ "$f" = phase3b ] || [ "$f" = phase3c ] || [ "$f" = phase4 ] || [ "$f" = phase5 ] || [ "$f" = phase6 ] || [ "$f" = phase7 ] || [ "$f" = phase8 ] || [ "$f" = phase9 ] || [ "$f" = phase10 ] || [ "$f" = phase11 ] || [ "$f" = phase12 ] || [ "$f" = phase13 ] || [ "$f" = phase14 ] || [ "$f" = phase15 ] || [ "$f" = phase16 ] || [ "$f" = phase17 ] || [ "$f" = phase18 ] || [ "$f" = phase19 ] || [ "$f" = phase20 ] || [ "$f" = phase21 ] || [ "$f" = phase22 ] || [ "$f" = phase23 ] || [ "$f" = phase24 ] || [ "$f" = phase25 ] || [ "$f" = phase26 ] || [ "$f" = phase27 ] || [ "$f" = phase28 ] || [ "$f" = phase29 ] || [ "$f" = phase30 ] || [ "$f" = phase31 ] || [ "$f" = phase32 ] || $P -d "$udb" -f "$sql/$f.sql" >/dev/null 2>&1 || { echo "migration $f.sql failed on the upgrade database"; exit 2; }; done
  $P -d "$udb" -f "$here/lib.sql" >/dev/null && $P -d "$udb" -f "$here/upgrade_before.sql" >/dev/null || { echo "upgrade setup failed"; exit 2; }
  for i in 1 2; do $P -d "$udb" -f "$sql/audit_fixes.sql" >/dev/null 2>"$here/.err" || { echo "audit_fixes.sql failed on run $i:"; cat "$here/.err"; exit 2; }; done
  rm -f "$here/.err"
  out=$(psql -X -q -d "$udb" -f "$here/upgrade_after.sql" 2>&1)
  echo "$out" | grep -E "NOTICE:  (PASS|FAIL)|ERROR" | sed -E 's/^psql:[^ ]+ //; s/NOTICE:  //'
  pass=$((pass+$(echo "$out" | grep -c "NOTICE:  PASS:"))); fail=$((fail+$(echo "$out" | grep -cE "NOTICE:  FAIL:|ERROR:")))
fi
echo "-- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
