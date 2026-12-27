#!/usr/bin/env bash
# Current production target: only the v11 tactical pack and Cocos view.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
echo '[1/4] TypeScript battle and Cocos UI compilation'
tsc -p tests/tsconfig.core.json --pretty false
tsc -p tests/tsconfig.unified-ui.json --pretty false
echo '[2/4] Tactical core and historical v11 tactical regression'
node tests/.build/tests/run-v11-stage7-tests.js
node tests/.build/tests/run-v11-stage8-layout-tests.js
node tests/.build/tests/run-v11-stage9-presentation-tests.js
node tests/.build/tests/run-v11-stage10-tests.js
node tests/.build/tests/run-v11-stage10-touch-coordinates-tests.js
node tests/.build/tests/run-v11-deployment-fix-tests.js
node tests/.build/tests/run-v11-tactical-next-tests.js
node tests/.build/tests/run-v11-combat-reaction-upgrade-tests.js
node tests/.build/tests/run-v11-e0e4-tests.js
node tests/.build/tests/run-v11-e5e6-parity-tests.js
node tests/.build/tests/run-v11-e5e6-unit-tests.js
node tests/.build/tests/run-v11-p0p3-map-state-tests.js
echo '[3/4] Current floating-drawer Cocos touch and 9-stage original UI geometry parity'
bash tests/run-v11-p0p3-parity.sh
echo '[4/4] Tactical-only Creator metadata and content'
python -m pytest -q tests/test_v11_tactical_next_assets.py tests/test_v11_combat_reaction_assets.py tests/test_v11_p4p5_architecture.py tests/test_v11_p6p7_architecture.py tests/test_v11_e0e4_architecture.py tests/test_v11_e5e6_architecture.py
printf '\nV11_COMBAT_REACTION_REGRESSION_OK\n'
