#!/usr/bin/env python3
"""Run the existing engineering gate inventory without stopping on failure.
Diagnostic only: failure remains a nonzero exit; never resets baselines or publishes.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import gate


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['build', 'quick', 'full', 'release'], default='full', nargs='?')
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--timeout', type=int, default=360, help='Per-step timeout in seconds')
    parser.add_argument('--list', action='store_true')
    args = parser.parse_args()
    if args.timeout <= 0:
        parser.error('timeout must be positive')
    commands = gate.commands(args.mode)
    if args.list:
        print(json.dumps(commands, ensure_ascii=False, indent=2))
        return 0
    if not (gate.ROOT / gate.TSC[1]).is_file():
        parser.error('locked TypeScript missing: run npm ci')
    compiler = subprocess.check_output(gate.TSC + ['--version'], cwd=gate.ROOT, text=True).strip()
    if compiler != 'Version 5.8.2':
        parser.error('expected TypeScript 5.8.2, got ' + compiler)
    result = {'mode': args.mode, 'diagnosticOnly': True, 'compiler': compiler,
              'plannedSteps': len(commands), 'passed': False, 'complete': False, 'steps': [],
              'externalAcceptance': 'NOT_RUN: Cocos GPU/mobile/production'}
    env = {**os.environ, 'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1'}
    args.report.parent.mkdir(parents=True, exist_ok=True)
    def save():
        temporary = args.report.with_name(args.report.name + '.tmp')
        temporary.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
        temporary.replace(args.report)
    save()
    for label, command in commands:
        print('=== ' + label, flush=True)
        start = time.perf_counter()
        try:
            rc = subprocess.run(command, cwd=gate.ROOT, env=env, timeout=args.timeout).returncode
        except subprocess.TimeoutExpired:
            rc = 124
        except OSError as exc:
            print(exc, file=sys.stderr)
            rc = 127
        result['steps'].append({'step': label, 'command': command, 'exitCode': rc,
                                'seconds': round(time.perf_counter() - start, 3)})
        save()
    result['complete'] = True
    result['passed'] = all(s['exitCode'] == 0 for s in result['steps'])
    save()
    failures = [s['step'] for s in result['steps'] if s['exitCode'] != 0]
    print('DIAGNOSTIC_' + ('PASS' if result['passed'] else 'FAIL'), len(result['steps']), 'steps;', 'failed:', failures)
    return 0 if result['passed'] else 1


if __name__ == '__main__':
    sys.exit(main())
