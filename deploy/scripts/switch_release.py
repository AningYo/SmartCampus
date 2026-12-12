"""Atomically switch only the code symlink; never change persistent data/config.

The coordinator must stop the service, verify schema compatibility and restart it.
This script preserves all releases and rejects unexpected current revisions.
"""
import argparse
import os
from pathlib import Path
import re
from uuid import uuid4


def switch(root, target_sha, expected_sha, *, schema_compatible=False):
    if not schema_compatible:
        raise ValueError('Verify target compatibility with the live DB before switching')
    if not all(re.fullmatch(r'[a-f0-9]{40}', value) for value in (target_sha, expected_sha)):
        raise ValueError('Precise code SHAs are required')
    root = Path(root).resolve()
    releases = (root / 'releases').resolve()
    current = root / 'current'
    if not current.is_symlink():
        raise ValueError('Current must be an existing release symlink')
    previous = current.resolve(strict=True)
    if previous.parent != releases or previous.name != expected_sha:
        raise ValueError('Current release differs from expected SHA')
    target = releases / target_sha
    if target.is_symlink() or target.resolve().parent != releases or not target.is_dir():
        raise ValueError('Target must be a regular precise release directory')
    for part in ('dist/index.html', 'backend/deployment_run.py', 'backend/resources.py', '.venv/bin/python'):
        if not (target / part).is_file():
            raise ValueError('Target release is missing its deployment components')
    temporary = root / ('.current-' + uuid4().hex)
    try:
        temporary.symlink_to(target, target_is_directory=True)
        os.replace(temporary, current)
    finally:
        if temporary.is_symlink():
            temporary.unlink()
    return previous.name, target.name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path('/opt/smartcampus'))
    parser.add_argument('--target-sha', required=True)
    parser.add_argument('--expected-current-sha', required=True)
    parser.add_argument('--schema-compatible', action='store_true')
    args = parser.parse_args()
    try:
        previous, target = switch(args.root, args.target_sha, args.expected_current_sha, schema_compatible=args.schema_compatible)
    except (ValueError, OSError):
        raise SystemExit('Release switch refused; current and persistent data preserved') from None
    print(f'Code pointer: {previous} -> {target}; restart and verify before declaring deployment complete')


if __name__ == '__main__':
    main()
