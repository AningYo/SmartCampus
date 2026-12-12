"""Start the key-free course deliverable using its bundled Python runtime."""
import argparse
import json
import os
from pathlib import Path
import shutil
from uuid import uuid4

from backend.local_demo_launcher import main as start_demo, private_directory, startup_lock
from backend.repair_ai_config import load_ai_settings

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4268)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--no-credentials", action="store_true")
    args = parser.parse_args()
    identifier = json.loads((ROOT / "SUBMISSION.json").read_text(encoding="utf-8"))["installation_id"]
    if len(identifier) != 32 or any(char not in "0123456789abcdef" for char in identifier):
        raise RuntimeError("Invalid submission identity")
    installation = Path(os.environ["LOCALAPPDATA"]) / "PixelCampus" / "submission" / identifier
    private_directory(installation)
    data = installation / "data"
    with startup_lock(installation):
        if not data.exists():
            temporary = installation / ("data-" + uuid4().hex + ".tmp")
            private_directory(temporary)
            try:
                shutil.copytree(ROOT / "demo-data", temporary, dirs_exist_ok=True)
                os.replace(temporary, data)
            finally:
                if temporary.exists():
                    if temporary.parent != installation or not temporary.name.endswith(".tmp"):
                        raise RuntimeError("Unexpected temporary data path")
                    shutil.rmtree(temporary)
    for name in list(os.environ):
        if name.startswith("SMARTCAMPUS_AI_") or name == "DEEPSEEK_API_KEY":
            os.environ.pop(name, None)
    config = ROOT / "ai.local.yml"
    if config.is_file():
        load_ai_settings(config, environ={})
        os.environ["SMARTCAMPUS_AI_CONFIG"] = str(config)
        print("Using the DeepSeek configuration supplied locally by the evaluator.", flush=True)
    else:
        os.environ["SMARTCAMPUS_AI_API_KEY"] = ""
        os.environ["DEEPSEEK_API_KEY"] = ""
        os.environ["SMARTCAMPUS_AI_CONFIG"] = str(installation / "no-api-config.yml")
        print("No AI key supplied. Local business API and rules mode are available; see DEPLOYMENT.md for online AI.", flush=True)
    os.environ["SMARTCAMPUS_AI_BUDGET_PATH"] = str(installation / "ai-budget.sqlite3")
    arguments = ["--data-dir", str(data), "--port", str(args.port)]
    if args.no_browser:
        arguments.append("--no-browser")
    if args.no_credentials:
        arguments.append("--no-credentials")
    return start_demo(arguments)


if __name__ == "__main__":
    raise SystemExit(main())
