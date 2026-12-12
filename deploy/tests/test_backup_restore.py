"""Standard-library tests with temporary synthetic DB/files, never a real application DB."""
import importlib.util
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest


def load(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).parents[1] / 'scripts' / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


backups = load('backup_restore')
switcher = load('switch_release')
SHA = 'a' * 40


class BackupRestoreTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve()
        live = self.root / 'live'
        live.mkdir()
        self.database = live / 'demo.sqlite3'
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute('CREATE TABLE receipts(id TEXT PRIMARY KEY,payload TEXT NOT NULL)')
            db.execute("INSERT INTO receipts VALUES ('synthetic-id','synthetic-payload')")
        self.uploads = live / 'uploads'
        self.uploads.mkdir()
        (self.uploads / 'synthetic.png').write_bytes(b'synthetic-content-not-an-image')
        self.config = self.root / 'private-config'
        self.config.mkdir()
        (self.config / 'auth.yml').write_text('auth:\n  environment: production\n', encoding='utf-8')

    def create(self):
        return backups.backup(self.database, self.uploads, self.config, self.root / 'backups', SHA, quiesced=True)

    def test_roundtrip_isolated_preserves_live_and_checks_exact_files(self):
        original_database = self.database.read_bytes()
        snapshot = self.create()
        manifest = backups.verify(snapshot)
        self.assertEqual(manifest['code_sha'], SHA)
        restored = backups.restore(snapshot, self.root / 'restore-check')
        self.assertEqual((restored / 'uploads/synthetic.png').read_bytes(), (self.uploads / 'synthetic.png').read_bytes())
        self.assertEqual((restored / 'config/auth.yml').read_bytes(), (self.config / 'auth.yml').read_bytes())
        self.assertEqual(self.database.read_bytes(), original_database)
        with closing(sqlite3.connect(restored / 'smartcampus.sqlite3')) as db:
            self.assertEqual(db.execute('SELECT * FROM receipts').fetchall(), [('synthetic-id', 'synthetic-payload')])
        with self.assertRaises(ValueError):
            backups.restore(snapshot, restored)

    def test_live_path_and_unpaused_backup_refused(self):
        with self.assertRaises(ValueError):
            backups.backup(self.database, self.uploads, self.config, self.root / 'backups', SHA)
        snapshot = self.create()
        for live in (self.database.parent / 'restore', self.uploads / 'restore', self.config / 'restore', self.root):
            with self.assertRaises(ValueError):
                backups.restore(snapshot, live)

    def test_tampered_or_unlisted_files_refused_before_restore(self):
        snapshot = self.create()
        (snapshot / 'uploads/synthetic.png').write_bytes(b'altered-synthetic-content')
        with self.assertRaises(ValueError):
            backups.restore(snapshot, self.root / 'restore-check')
        self.assertFalse((self.root / 'restore-check').exists())
        snapshot2 = self.create()
        (snapshot2 / 'unlisted.txt').write_text('unlisted', encoding='utf-8')
        with self.assertRaises(ValueError):
            backups.verify(snapshot2)

    def test_manifest_traversal_refused(self):
        snapshot = self.create()
        manifest_path = snapshot / 'manifest.json'
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
        manifest['files']['../outside'] = {'sha256': '0' * 64, 'size': 0}
        manifest_path.write_text(json.dumps(manifest), encoding='utf-8')
        with self.assertRaises(ValueError):
            backups.restore(snapshot, self.root / 'restore-check')

    def test_wal_snapshot_contains_latest_committed_rows(self):
        with closing(sqlite3.connect(self.database)) as live, live:
            live.execute('PRAGMA journal_mode=WAL')
            live.execute("INSERT INTO receipts VALUES ('wal-record','committed-synthetic')")
            live.commit()
            snapshot = self.create()
        with closing(sqlite3.connect(snapshot / 'smartcampus.sqlite3')) as restored:
            self.assertEqual(restored.execute('SELECT COUNT(*) FROM receipts').fetchone()[0], 2)


class ReleaseSwitchTests(unittest.TestCase):
    def test_code_only_atomic_switch_and_expected_sha_guard(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            releases = root / 'releases'
            old, new = 'a' * 40, 'b' * 40
            for sha in (old, new):
                target = releases / sha
                for relative in ('dist/index.html', 'backend/deployment_run.py', 'backend/resources.py', '.venv/bin/python'):
                    file = target / relative
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_text('synthetic', encoding='utf-8')
            try:
                (root / 'current').symlink_to(releases / old, target_is_directory=True)
            except OSError:
                self.skipTest('Host does not permit symlinks; Linux release pointer check remains required')
            with self.assertRaises(ValueError):
                switcher.switch(root, new, old)
            self.assertEqual(switcher.switch(root, new, old, schema_compatible=True), (old, new))
            with self.assertRaises(ValueError):
                switcher.switch(root, old, old, schema_compatible=True)
            self.assertTrue((releases / old).is_dir())
            self.assertEqual((root / 'current').resolve(), releases / new)
            self.assertEqual(switcher.switch(root, old, new, schema_compatible=True), (new, old))


if __name__ == '__main__':
    unittest.main()
