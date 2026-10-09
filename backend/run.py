import argparse
import secrets
import sys
from pathlib import Path

import uvicorn

from .app import create_app


def main():
    if sys.version_info[:2] != (3, 12):
        raise SystemExit("Sprint 1 requires Python 3.12")
    parser = argparse.ArgumentParser(description="Local-only SmartCampus repair pilot")
    parser.add_argument("--port", type=int, default=4180)
    parser.add_argument("--db", type=Path, default=Path(__file__).resolve().parent / ".runtime" / "repairs.sqlite3")
    args = parser.parse_args()
    grants = {
        secrets.token_urlsafe(18): {"id": "student-demo-1", "role": "student"},
        secrets.token_urlsafe(18): {"id": "staff-demo-1", "role": "staff"},
    }
    print("Local demo only: codes change on restart; sessions expire in 2 hours.", flush=True)
    for code, identity in grants.items():
        print(f"{identity['role']} demo code: {code}", flush=True)
    print(f"Open http://127.0.0.1:{args.port}/?backend=pilot#repair", flush=True)
    uvicorn.run(create_app(args.db.resolve(), grants), host="127.0.0.1", port=args.port, access_log=False)


if __name__ == "__main__":
    main()
