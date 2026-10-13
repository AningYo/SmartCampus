"""HF-07 synthetic assignments, independent of the imported academic workbook.

Call after LearningStore and AcademicStore have initialized their tables. Explicit
local bootstrap is required; no accounts, courses, enrolments or submissions are
created here. The first initialization clock is durable, including for any later
missing-row repair, so restarting never grants a new submission deadline.
"""
from datetime import timedelta

from .auth_config import AuthSettings
from .learning import LearningStore, utc_text, utc_time


SOURCE_VERSION = "home-first-02-assignments-v1"
SOURCE = "HOME-FIRST-02 synthetic demonstration; not workbook coursework"
# These actual courses belong to the four 2026 CS/AI/SE classes. The TE and
# 2025 CS classes remain genuine no-assignment examples under the existing
# server-side class/course visibility rules; no new visibility policy is needed.
ASSIGNMENTS = (
    ("home-demo-programming-01", "CSIT881", "程序步骤说明（合成演示）",
     "合成演示作业，非原课表作业：用纯文本描述把一组数字按升序排列的步骤，并给出一个小例子。仅用于体验文本模拟提交，无评分。", 7),
    ("home-demo-data-01", "CSIT882", "数据表设计说明（合成演示）",
     "合成演示作业，非原课表作业：用纯文本列出一个图书借阅数据表的字段，说明如何避免重复记录。仅用于体验文本模拟提交，无评分。", 10),
    ("home-demo-analysis-01", "CSIT883", "需求场景说明（合成演示）",
     "合成演示作业，非原课表作业：用纯文本描述一位学生的校园服务需求、必要输入和可观察的完成结果。仅用于体验文本模拟提交，无评分。", 14),
)


def initialize_home_demo_assignments(learning: LearningStore, settings: AuthSettings | None) -> int:
    """Return number of newly inserted assignments; never update existing rows.

    Revalidate programmatic settings just like the established bootstrap flows.
    Missing academic prerequisites cause a no-op, rather than creating fake
    courses or prematurely recording a successful initialization.
    """
    if settings is None:
        return 0
    settings = AuthSettings.model_validate(settings.model_dump())
    if settings.environment != "local" or not settings.bootstrap_development_accounts:
        return 0
    with learning.store.transaction() as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='academic_courses'").fetchone():
            return 0
        for _, course_id, _, _, _ in ASSIGNMENTS:
            if not db.execute("""SELECT 1 FROM learning_courses c
                JOIN academic_courses ac ON ac.id=c.id
                JOIN academic_links l ON l.course_id=c.id
                JOIN academic_classes cl ON cl.id=l.class_id
                WHERE c.id=? AND ac.active=1 AND l.active=1 AND cl.active=1 LIMIT 1""", (course_id,)).fetchone():
                return 0
        db.execute("""CREATE TABLE IF NOT EXISTS home_learning_seed_ledger (
            source_version TEXT PRIMARY KEY, source TEXT NOT NULL, initialized_at TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS home_learning_assignment_sources (
            assignment_id TEXT PRIMARY KEY REFERENCES learning_assignments(id),
            source_version TEXT NOT NULL REFERENCES home_learning_seed_ledger(source_version),
            synthetic INTEGER NOT NULL CHECK(synthetic=1))""")
        saved = db.execute("SELECT initialized_at FROM home_learning_seed_ledger WHERE source_version=?",
                           (SOURCE_VERSION,)).fetchone()
        first = utc_time(saved["initialized_at"]) if saved else learning.now()
        db.execute("INSERT OR IGNORE INTO home_learning_seed_ledger VALUES (?,?,?)",
                   (SOURCE_VERSION, SOURCE, utc_text(first)))
        inserted = 0
        for identifier, course_id, title, description, days in ASSIGNMENTS:
            changed = db.execute("INSERT OR IGNORE INTO learning_assignments VALUES (?,?,?,?,?)",
                                 (identifier, course_id, title, description, utc_text(first + timedelta(days=days)))).rowcount
            if changed:
                db.execute("INSERT INTO home_learning_assignment_sources VALUES (?,?,1)",
                           (identifier, SOURCE_VERSION))
                inserted += 1
        return inserted
