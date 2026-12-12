"""Build a runnable, key-free Windows release with explicitly selected sources."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[2]
SELECTED = [
    ("dist/design-tokens.css", "selected-source/ui/design-tokens.css"),
    ("dist/motion-tokens.js", "selected-source/ui/motion-tokens.js"),
    ("dist/locales/app.js", "selected-source/locales/app.js"),
]


def run(arguments, cwd=ROOT, **kwargs):
    return subprocess.run(arguments, cwd=cwd, check=True, **kwargs)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def source_files(stage, revision):
    archive = stage.parent / "source.zip"
    run(["git", "archive", "--format=zip", f"--output={archive}", revision,
         "backend", "dist", "THIRD_PARTY.md", "packaging/submission"])
    with ZipFile(archive) as zipped:
        for member in zipped.infolist():
            name = member.filename
            if member.is_dir():
                continue
            if name.startswith("backend/"):
                if "/tests/" in name or Path(name).suffix not in {".py", ".json", ".txt"}:
                    continue
            if name.startswith("packaging/submission/") and Path(name).name not in {
                "launch_submission.py", "Start-Submission.ps1", "Start-Submission.cmd",
                "README-SUBMISSION.txt", "SOURCE-SCOPE.txt", "DEPLOYMENT.md", "ai.local.example.yml",
            }:
                continue
            if name.endswith((".map", ".log")):
                continue
            target = (stage / name).resolve()
            if not target.is_relative_to(stage.resolve()):
                raise RuntimeError("Source archive path escapes staging")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(zipped.read(member))
    for original, selected in SELECTED:
        target = stage / selected
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(stage / original, target)
    (stage / "VERSION").write_text(revision + "\n", encoding="ascii")


def prepare_demo(stage, python):
    seed = stage.parent / "synthetic-demo"
    script = (
        "import json,sys; from pathlib import Path; "
        "from backend.local_demo_launcher import private_directory,prepare_data,verified_accounts; "
        "p=Path(sys.argv[1]); private_directory(p); db,credentials,_=prepare_data(p); "
        "rows=verified_accounts(db,credentials); assert len(rows)==7; "
        "assert all(r['status']=='available' for r in rows); "
        "labels={'demo_admin':'总管理员','demo_teaching':'教学管理员',"
        "'demo_resources':'场地管理员','demo_repairs':'报修工作人员',"
        "'demo_materials':'材料工作人员','demo_student_1':'学生一','demo_student_2':'学生二'}; "
        "lines=['PixelCampus — 本提交包演示账号','','双击启动.cmd 后可使用以下账号登录。','']; "
        "[(lines.extend([labels[r['username']],'账号：'+r['username'],'密码：'+r['password'],''])) for r in rows]; "
        "lines.extend(['账号仅用于本提交包，与云端无关。','本包不包含 DeepSeek API 密钥。']); "
        "Path('账号密码.txt').write_text('\\n'.join(lines)+'\\n',encoding='utf-8-sig'); "
        "print('Seven independent synthetic accounts prepared')"
    )
    run([str(python), "-B", "-c", script, str(seed)], cwd=stage)
    destination = stage / "demo-data"
    destination.mkdir()
    # Only the fresh snapshot and its identity/credentials are necessary.
    for name in ("smartcampus.sqlite3", "local-demo.json", "demo-credentials.json"):
        shutil.copyfile(seed / name, destination / name)


def compile_backend(stage, python):
    script = (
        "import py_compile; from pathlib import Path; root=Path('backend'); "
        "files=list(root.rglob('*.py')); "
        "[(py_compile.compile(str(p),cfile=str(p.with_suffix('.pyc')),"
        "dfile=p.as_posix(),doraise=True,optimize=0),p.unlink()) for p in files]; "
        "print(str(len(files))+' backend modules compiled; readable core Python removed')"
    )
    run([str(python), "-B", "-c", script], cwd=stage)
    if list((stage / "backend").rglob("*.py")):
        raise RuntimeError("Readable core Python remains")


def assemble(stage, args, revision):
    source_files(stage, revision)
    runtime = stage / "runtime" / "python"
    shutil.copytree(args.runtime_source, runtime, ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.log"))
    (runtime / "python312._pth").write_text(
        "python312.zip\n.\nLib\\site-packages\n..\\..\\\nimport site\n", encoding="ascii"
    )
    python = runtime / "python.exe"
    run([str(python), "-B", "-m", "backend.local_demo_launcher", "--check-dependencies"], cwd=stage)
    prepare_demo(stage, python)
    compile_backend(stage, python)
    javascript = [p for p in (stage / "dist").rglob("*.js") if "vendor" not in p.relative_to(stage / "dist").parts]
    run([str(args.esbuild), *map(str, javascript), "--minify", "--format=esm",
         "--charset=utf8", "--target=es2022", "--legal-comments=inline",
         f"--outbase={stage / 'dist'}", f"--outdir={stage / 'dist'}", "--allow-overwrite",
         "--log-level=warning"], cwd=stage)
    wrapper = (stage / "packaging/submission/Start-Submission.cmd").read_text(encoding="utf-8")
    for name in ("双击启动.cmd", "Start-Submission.cmd", "Start-SmartCampus.cmd"):
        (stage / name).write_bytes(wrapper.replace("\r\n", "\n").replace("\n", "\r\n").encode("ascii"))
    shutil.copyfile(stage / "packaging/submission/README-SUBMISSION.txt", stage / "运行说明.txt")
    shutil.copyfile(stage / "packaging/submission/SOURCE-SCOPE.txt", stage / "SOURCE-SCOPE.txt")
    shutil.copyfile(stage / "packaging/submission/DEPLOYMENT.md", stage / "DEPLOYMENT.md")
    shutil.copyfile(stage / "packaging/submission/ai.local.example.yml", stage / "ai.local.example.yml")
    metadata = {
        "product": "PixelCampus", "source_commit": revision, "installation_id": uuid4().hex,
        "delivery": "Runnable Windows x64 release with selected non-core source",
        "online_ai": "No API key included; evaluator must supply their key as described in DEPLOYMENT.md",
        "source_scope": "SOURCE-SCOPE.txt",
    }
    (stage / "SUBMISSION.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    manifest = {**metadata, "files": {}}
    for path in sorted(stage.rglob("*")):
        if path.is_file():
            manifest["files"][path.relative_to(stage).as_posix()] = digest(path)
    (stage / "PACKAGE-MANIFEST.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    forbidden = [path for path in stage.rglob("*") if path.is_file() and (
        path.name in {"config.local.yml", "ai.local.yml", "auth.yml", ".env"} or
        path.suffix == ".map" or ".git" in path.parts or
        (path.is_relative_to(stage / "backend") and path.suffix == ".py")
    )]
    if forbidden:
        raise RuntimeError("Excluded source or configuration remains in the package")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--runtime-source", type=Path, required=True)
    parser.add_argument("--esbuild", type=Path, required=True)
    parser.add_argument("--work-dir", type=Path, required=True)
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists() or output.suffix != ".zip":
        parser.error("Use a new ZIP output path")
    if run(["git", "status", "--porcelain", "--untracked-files=no"], capture_output=True, text=True).stdout.strip():
        parser.error("Commit source changes before building")
    revision = run(["git", "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    args.work_dir.mkdir(parents=True, exist_ok=True)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="submission-", dir=args.work_dir) as temporary:
        stage = Path(temporary) / "PixelCampus"
        stage.mkdir()
        assemble(stage, args, revision)
        temporary_zip = output.with_suffix("." + uuid4().hex + ".tmp")
        try:
            with ZipFile(temporary_zip, "w", ZIP_DEFLATED, compresslevel=6) as zipped:
                for path in sorted(stage.rglob("*")):
                    if path.is_file():
                        zipped.write(path, "PixelCampus/" + path.relative_to(stage).as_posix())
            temporary_zip.replace(output)
        finally:
            temporary_zip.unlink(missing_ok=True)
    checksum = digest(output)
    output.with_suffix(".zip.sha256.txt").write_text(checksum + "  " + output.name + "\n", encoding="utf-8")
    print(json.dumps({"package": str(output), "source_commit": revision, "sha256": checksum,
                      "bytes": output.stat().st_size, "contains_ai_key": False}, indent=2))


if __name__ == "__main__":
    main()
