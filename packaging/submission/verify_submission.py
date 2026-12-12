"""Check the packaged runtime, source scope, accounts and optional AI setup."""
import argparse
import hashlib
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, ProxyHandler, HTTPCookieProcessor, build_opener
from uuid import uuid4
from zipfile import ZipFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zip", required=True, type=Path)
    parser.add_argument("--work-dir", required=True, type=Path)
    parser.add_argument("--private-key-check", required=True, type=Path)
    args = parser.parse_args()
    root = args.work_dir / "中文路径 Submission Demo" / "PixelCampus"
    if root.exists():
        raise RuntimeError("Choose a fresh verification directory")
    args.work_dir.mkdir(parents=True, exist_ok=True)
    private_text = args.private_key_check.read_text(encoding="utf-8")
    match = re.search(r"(?m)^\s*api_key:\s*['\"]?([^\s'\"]+)", private_text)
    if not match:
        raise RuntimeError("Could not load private comparison value")
    forbidden_key = match[1].encode()
    with ZipFile(args.zip) as archive:
        for name in archive.namelist():
            assert ".git" not in Path(name).parts
            assert not name.endswith((".map", "ai.local.yml", "config.local.yml", ".env"))
            assert not (name.startswith("PixelCampus/backend/") and name.endswith(".py"))
            assert forbidden_key not in archive.read(name), "Private API key found"
        archive.extractall(root.parent)
    manifest = json.loads((root / "PACKAGE-MANIFEST.json").read_text(encoding="utf-8"))
    for name, expected in manifest["files"].items():
        with (root / name).open("rb") as stream:
            assert hashlib.file_digest(stream, "sha256").hexdigest() == expected, name
    assert all((root / "backend" / (name + ".pyc")).exists()
               for name in ("app", "auth", "store", "booking", "learning", "home_intent"))
    assert (root / "DEPLOYMENT.md").exists() and (root / "ai.local.example.yml").exists()
    assert 'api_key: ""' in (root / "ai.local.example.yml").read_text()
    accounts = json.loads((root / "demo-data/demo-credentials.json").read_text(encoding="utf-8"))["accounts"]
    account_text = (root / "账号密码.txt").read_text(encoding="utf-8-sig")
    assert len(accounts) == 7
    for account in accounts.values():
        assert account["username"] in account_text and account["password"] in account_text
    assert len(account_text.splitlines()) > 20
    print("PASS manifest, key exclusion, compiled core, selected sources, deployment guide and account TXT", flush=True)

    system = Path(os.environ["SystemRoot"])
    env = dict(os.environ)
    env["PATH"] = os.pathsep.join(map(str, [system / "System32", system / "System32/WindowsPowerShell/v1.0", system]))
    env["PIXELCAMPUS_NO_PAUSE"] = "1"
    env["SMARTCAMPUS_AI_CONFIG"] = str(args.private_key_check)
    env["DEEPSEEK_API_KEY"] = "synthetic-inherited-key-that-must-be-ignored"
    assert all(subprocess.run(["where.exe", tool], env=env, capture_output=True).returncode != 0
               for tool in ("python", "node", "git"))
    identity = json.loads((root / "SUBMISSION.json").read_text())
    data = Path(os.environ["LOCALAPPDATA"]) / "PixelCampus/submission" / identity["installation_id"] / "data"
    direct = build_opener(ProxyHandler({}))
    preferred = 4328
    busy = socket.socket()
    busy.bind(("127.0.0.1", preferred))
    busy.listen()
    process = None
    log = None
    base = None

    def stop():
        nonlocal process, log
        if process and process.poll() is None:
            subprocess.run([str(system / "System32/taskkill.exe"), "/PID", str(process.pid), "/T", "/F"],
                           capture_output=True, check=True)
            process.wait(timeout=10)
        process = None
        if log:
            log.close()
            log = None

    def start(label, expected_ai):
        nonlocal process, log, base
        log = (args.work_dir / (label + ".log")).open("wb")
        command = '"' + str(system / "System32/cmd.exe") + '" /d /s /c "Start-Submission.cmd -NoBrowser -NoCredentials -Port ' + str(preferred) + '"'
        process = subprocess.Popen(command, cwd=root, env=env, stdout=log, stderr=subprocess.STDOUT,
                                   creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError("Submission launcher exited; inspect verification log")
            for port in range(preferred + 1, preferred + 12):
                try:
                    with direct.open(f"http://127.0.0.1:{port}/_smartcampus/local-demo/ready", timeout=.2) as response:
                        ready = json.load(response)
                    if ready["version"] == manifest["source_commit"]:
                        assert ready["ai"]["mode"] == expected_ai
                        base = f"http://127.0.0.1:{port}"
                        return
                except (URLError, OSError, ValueError):
                    pass
            time.sleep(.2)
        raise RuntimeError("Submission did not become ready")

    def request(opener, route, payload=None, csrf=None):
        headers = {"Origin": base, "X-SmartCampus-Client": "web"}
        body = None
        if payload is not None:
            body = json.dumps(payload).encode()
            headers["Content-Type"] = "application/json"
        if csrf:
            headers["X-CSRF-Token"] = csrf
        try:
            with opener.open(Request(base + route, data=body, headers=headers), timeout=20) as response:
                body = response.read()
                return response.status, json.loads(body) if response.headers.get_content_type() == "application/json" else body
        except HTTPError as error:
            return error.code, json.load(error)

    def login(username):
        opener = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))
        account = accounts[username]
        status, result = request(opener, "/api/auth/login", {"username": username, "password": account["password"]})
        assert status == 200, username
        return opener, result["csrf_token"], result

    try:
        start("first-no-key", "server_rules")
        assert request(direct, "/api/auth/session")[0] == 401
        status, html = request(direct, "/")
        assert status == 200 and b'name="smartcampus-backend" content="auth"' in html
        for username in accounts:
            opener, csrf, result = login(username)
            assert result["username"] == username
            assert request(opener, "/api/auth/logout", {}, csrf)[0] == 200
        student, csrf, _ = login("demo_student_1")
        payload = {"request_id": "submission-" + uuid4().hex, "device": "其他",
                   "location": "南湖4栋203", "description": "课程提交版验证厕所漏水", "phone": "13800138000"}
        status, record = request(student, "/api/repairs", payload, csrf)
        assert status == 201
        assert request(student, "/api/repairs", payload, csrf)[1] == record
        other, _, _ = login("demo_student_2")
        assert request(other, "/api/repairs/" + record["id"])[0] == 404
        status, plan = request(student, "/api/unify/matches",
                               {"text": "南湖4栋203寝室厕所坏了", "request_version": 1, "mode": "auto", "language": "zh"}, csrf)
        assert status == 200 and plan["plans"] and plan["origin"] != "online_ai"
        print("PASS no-key startup, all seven logins, repair, idempotency, isolation and rules fallback", flush=True)
        stop()
        start("restart-no-key", "server_rules")
        student, csrf, _ = login("demo_student_1")
        assert request(student, "/api/repairs/" + record["id"])[1]["status"] == "pending"
        worker, csrf_worker, _ = login("demo_repairs")
        for old, new in (("pending", "working"), ("working", "done")):
            status, changed = request(worker, "/api/repairs/" + record["id"] + "/transitions",
                                      {"expected_status": old, "status": new, "note": "合成演示验证"}, csrf_worker)
            assert status == 200 and changed["status"] == new
        print("PASS restart persistence and staff acceptance/completion", flush=True)
        stop()
        (root / "ai.local.yml").write_text(json.dumps({"ai": {
            "provider": "deepseek", "base_url": "https://api.deepseek.com", "model": "deepseek-flash",
            "api_key": "synthetic-config-validation-only-no-request", "timeout": 25, "max_tokens": 2048}}), encoding="utf-8")
        start("template-config-check-only", "online_configured")
        print("PASS evaluator-supplied configuration loads; no model request sent", flush=True)
        (args.work_dir / "result.json").write_text(json.dumps({
            "package": str(args.zip), "source_commit": manifest["source_commit"], "extracted_root": str(root),
            "data": str(data), "checks": "passed", "paid_calls": 0}, indent=2), encoding="utf-8")
    finally:
        stop()
        busy.close()
        (root / "ai.local.yml").unlink(missing_ok=True)
    print("Submission verification passed", flush=True)


if __name__ == "__main__":
    main()
