import argparse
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
    from .repair_ai_config import LocalConfigError
    try:
        app = create_app(args.db.resolve())
    except LocalConfigError as error:
        raise SystemExit(error.message) from None
    print(f"Open http://127.0.0.1:{args.port}/?backend=pilot#login", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=args.port, access_log=False)


if __name__ == "__main__":
    main()
