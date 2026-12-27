#!/usr/bin/env bash
# Historical pre-floating-drawer UI mocks. Retained as migration evidence.
# These fail on the original user-uploaded code because they refer to removed node contracts.
# Do not treat their expected failures as new P0-P3 regressions.
set +e
cd "$(dirname "${BASH_SOURCE[0]}")/.."
failures=0
for file in tests/run-v11-stage10-ui-mock.js tests/run-v11-stage10-drag-coordinates-mock.js \
            tests/run-v11-tactical-next-ui-mock.js tests/run-v11-combat-reaction-ui-mock.js; do
  node "$file"
  status=$?
  echo "LEGACY_MOCK_EXIT $file=$status"
  if (( status != 0 )); then failures=$((failures+1)); fi
done
echo "LEGACY_MOCK_FAILURES $failures (known failures present in user-uploaded baseline)"
exit "$failures"
