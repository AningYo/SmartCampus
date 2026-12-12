"""Production-only loopback server behind a single explicitly trusted local proxy."""
import argparse
import os
from pathlib import Path
import sys

import uvicorn

from .app import create_app
from .auth_config import load_auth_settings
from .deployment_config import DeploymentSettings
from .online_runtime import make_online_runtime


def main():
    if sys.version_info[:2] != (3, 12):
        raise SystemExit('Python 3.12 is required')
    parser = argparse.ArgumentParser(description='SmartCampus HTTPS reverse-proxy application')
    parser.add_argument('--db', required=True, type=Path)
    parser.add_argument('--port', type=int, default=4260)
    args = parser.parse_args()
    config = Path(os.environ['SMARTCAMPUS_AUTH_CONFIG']) if os.environ.get('SMARTCAMPUS_AUTH_CONFIG') else None
    settings = load_auth_settings(config)
    deployment = DeploymentSettings.from_env()
    if settings.environment != 'production' or settings.bootstrap_development_accounts or not deployment.allowed_hosts:
        raise SystemExit('Production mode, explicit hosts and disabled startup bootstrap are required')
    # Configuration inspection sends no provider probe. The same private ledger
    # applies across launchers and restarts; no cloud data is seeded here.
    runtime = make_online_runtime(allow_unlimited=True)
    app = create_app(args.db.resolve(), auth_settings=settings, deployment_settings=deployment,
        repair_parser=runtime.repair_parser, entry_provider=runtime.entry_provider)
    uvicorn.run(app, host='127.0.0.1', port=args.port, proxy_headers=True,
        forwarded_allow_ips='127.0.0.1', access_log=False)


if __name__ == '__main__':
    main()
