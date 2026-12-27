"""Historical engine fingerprint contract. Preserve the old byte ordering and paths."""
import hashlib
from pathlib import Path

BUILD = Path('tests/.build/assets/scripts')
V11 = BUILD / 'Battle/Engine/V11'
TRAINING_EQUIPMENT = ('EquipmentCatalogRH.js', 'EquipmentGrowth16RH.js')


def legacy_engine_digest(root, runner, *, training=False):
    root = Path(root).resolve()
    runner = Path(runner).resolve()
    h = hashlib.sha256()
    for file in sorted((root / V11).rglob('*.js')) + [runner]:
        h.update(str(file.relative_to(root)).encode('utf8'))
        h.update(file.read_bytes())
    if not training:
        return h.hexdigest()
    h = hashlib.sha256(h.hexdigest().encode())
    for name in TRAINING_EQUIPMENT:
        h.update(name.encode())
        h.update((root / BUILD / 'HeroState' / name).read_bytes())
    return h.hexdigest()
