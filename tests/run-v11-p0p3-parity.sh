#!/usr/bin/env bash
# Stable UI-tree coordinates recorded from the unmodified, user-uploaded V11 project.
# Requires tests/tsconfig.unified-ui.json to have been compiled first.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
trace=$(mktemp)
trap 'rm -f "$trace"' EXIT
V11_UI_PARITY_FILE="$trace" node tests/run-v11-p0p3-ui-mock.js
python3 - "$trace" <<'PY'
import json,sys
from pathlib import Path
original = json.loads(Path('tests/fixtures/v11-p0p3-original-ui-trace.json').read_text())
current = json.loads(Path(sys.argv[1]).read_text())
assert original == current, 'V11 UI node hierarchy/geometry changed relative to user-uploaded project'
print('V11_P0_P3_UI_PARITY_OK', len(original), 'snapshots',
      sum(len(s['tree']) for s in original), 'nodes across snapshots')
PY
