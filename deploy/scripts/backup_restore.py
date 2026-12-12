"""Private, manifest-verified backup and isolated restore; never replace the live DB.

Uses only Python 3.12's standard library. Quiesce application writes before backup
to align private uploads/config with the SQLite snapshot; SQLite backup itself is
WAL-aware. Partial backups are retained for diagnosis, never silently deleted.
"""
import argparse
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
from datetime import datetime, timezone
from uuid import uuid4

LIVE_ROOTS = (Path('/var/lib/smartcampus'), Path('/etc/smartcampus'), Path('/opt/smartcampus'))


def inside(path, root):
    return path == root or root in path.parents


def private_directory(path):
    path.mkdir(mode=0o700)
    os.chmod(path, 0o700)


def digest(path):
    value = hashlib.sha256()
    with path.open('rb') as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b''):
            value.update(chunk)
    return value.hexdigest()


def validated_db(path):
    with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)) as db:
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise ValueError('Database integrity verification failed')
        if db.execute('PRAGMA foreign_key_check').fetchall():
            raise ValueError('Database foreign-key verification failed')


def copy_tree(source, destination):
    private_directory(destination)
    if not source.is_dir() or source.is_symlink():
        raise ValueError('Expected a private source directory, not a symlink')
    for item in sorted(source.rglob('*')):
        if item.is_symlink():
            raise ValueError('Private backup sources cannot contain symlinks')
        target = destination / item.relative_to(source)
        if item.is_dir():
            private_directory(target)
        elif item.is_file():
            shutil.copyfile(item, target)
            os.chmod(target, 0o600)
        else:
            raise ValueError('Private backup sources must be regular files/directories')


def backup(db_path, uploads, config, destination_root, code_sha, *, quiesced=False):
    if not quiesced:
        raise ValueError('Pause application writes and explicitly pass --quiesced')
    if not re.fullmatch(r'[a-f0-9]{40}', code_sha):
        raise ValueError('A precise lowercase 40-character code SHA is required')
    if any(Path(value).is_symlink() for value in (db_path, uploads, config, destination_root)):
        raise ValueError('Backup source/destination roots cannot be symlinks')
    roots = [Path(value).resolve() for value in (db_path, uploads, config, destination_root)]
    db_path, uploads, config, destination_root = roots
    if not db_path.is_file() or not uploads.is_dir() or not config.is_dir():
        raise ValueError('Expected an existing DB, uploads directory and config directory')
    if inside(destination_root, uploads) or inside(destination_root, config):
        raise ValueError('Backup destination cannot be inside copied source directories')
    destination_root.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(destination_root, 0o700)
    label = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid4().hex[:12]
    destination = destination_root / label
    private_directory(destination)
    snapshot = destination / 'smartcampus.sqlite3'
    with closing(sqlite3.connect(db_path.as_uri() + '?mode=ro', uri=True)) as source, closing(sqlite3.connect(snapshot)) as target:
        source.backup(target)
    os.chmod(snapshot, 0o600)
    validated_db(snapshot)
    copy_tree(uploads, destination / 'uploads')
    copy_tree(config, destination / 'config')
    files = {str(p.relative_to(destination).as_posix()): {'sha256': digest(p), 'size': p.stat().st_size}
             for p in sorted(destination.rglob('*')) if p.is_file()}
    manifest = {'format': 'smartcampus-private-backup-v1', 'created_at': datetime.now(timezone.utc).isoformat(),
                'code_sha': code_sha, 'writes_quiesced': True,
                'live_roots': [str(db_path.parent), str(uploads), str(config)], 'files': files}
    manifest_path = destination / 'manifest.json'
    with manifest_path.open('x', encoding='utf-8') as file:
        json.dump(manifest, file, ensure_ascii=False, indent=2)
    os.chmod(manifest_path, 0o600)
    verify(destination)
    return destination


def verify(backup_path):
    original = Path(backup_path)
    if original.is_symlink():
        raise ValueError('Backup root cannot be a symlink')
    root = original.resolve()
    manifest_file = root / 'manifest.json'
    if manifest_file.is_symlink():
        raise ValueError('Manifest cannot be a symlink')
    manifest = json.loads(manifest_file.read_text(encoding='utf-8'))
    if manifest.get('format') != 'smartcampus-private-backup-v1' or not manifest.get('writes_quiesced'):
        raise ValueError('Unsupported or incomplete backup manifest')
    if not re.fullmatch(r'[a-f0-9]{40}', manifest.get('code_sha', '')):
        raise ValueError('Backup must identify its precise code SHA')
    files = manifest.get('files')
    if not isinstance(files, dict) or 'smartcampus.sqlite3' not in files:
        raise ValueError('Backup manifest is missing its database')
    actual = set()
    for candidate in root.rglob('*'):
        if candidate.is_symlink():
            raise ValueError('Backup cannot contain symlinks')
        if candidate.is_file() and candidate != manifest_file:
            actual.add(candidate.relative_to(root).as_posix())
    if actual != set(files):
        raise ValueError('Backup file inventory mismatch')
    for name, details in files.items():
        part = PurePosixPath(name)
        if part.is_absolute() or '..' in part.parts or '\\' in name:
            raise ValueError('Unsafe backup manifest path')
        file = root.joinpath(*part.parts)
        if not inside(file.resolve(), root) or not file.is_file() or file.is_symlink():
            raise ValueError('Unsafe backup file')
        if digest(file) != details['sha256'] or file.stat().st_size != details['size']:
            raise ValueError('Backup hash or size mismatch')
    validated_db(root / 'smartcampus.sqlite3')
    return manifest


def restore(backup_path, destination):
    manifest = verify(backup_path)
    source = Path(backup_path).resolve()
    original_destination = Path(destination)
    destination = original_destination.resolve()
    protected = [root.resolve() for root in LIVE_ROOTS] + [Path(p).resolve() for p in manifest['live_roots']]
    if any(inside(destination, root) or inside(root, destination) for root in protected):
        raise ValueError('Restore refuses live application/config/release paths')
    if destination.exists() or original_destination.is_symlink() or inside(destination, source):
        raise ValueError('Restore needs a new isolated directory outside the backup')
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    private_directory(destination)
    private_directory(destination / 'uploads')
    private_directory(destination / 'config')
    for name in manifest['files']:
        relative = PurePosixPath(name)
        target = destination.joinpath(*relative.parts)
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        shutil.copyfile(source.joinpath(*relative.parts), target)
        os.chmod(target, 0o600)
    # Retain the manifest so the isolated restored copy is independently auditable.
    shutil.copyfile(source / 'manifest.json', destination / 'manifest.json')
    os.chmod(destination / 'manifest.json', 0o600)
    verify(destination)
    return destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    create = commands.add_parser('backup')
    create.add_argument('--db', type=Path, required=True)
    create.add_argument('--uploads', type=Path, required=True)
    create.add_argument('--config', type=Path, required=True)
    create.add_argument('--destination-root', type=Path, required=True)
    create.add_argument('--code-sha', required=True)
    create.add_argument('--quiesced', action='store_true')
    check = commands.add_parser('verify')
    check.add_argument('--backup', type=Path, required=True)
    recover = commands.add_parser('restore-isolated')
    recover.add_argument('--backup', type=Path, required=True)
    recover.add_argument('--destination', type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.command == 'backup':
            result = backup(args.db, args.uploads, args.config, args.destination_root, args.code_sha, quiesced=args.quiesced)
        elif args.command == 'verify':
            verify(args.backup)
            result = args.backup
        else:
            result = restore(args.backup, args.destination)
    except (OSError, ValueError, sqlite3.DatabaseError, KeyError, TypeError, json.JSONDecodeError):
        # Avoid printing configuration contents, SQL records or exception payloads.
        raise SystemExit('Backup/restore validation failed; preserve inputs and inspect privately') from None
    print(f'{args.command}: verified {result}')


if __name__ == '__main__':
    main()
