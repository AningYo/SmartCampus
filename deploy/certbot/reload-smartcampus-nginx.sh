#!/bin/sh
# Install as a root-owned executable in renewal-hooks/deploy/. No secret arguments.
set -eu
/usr/sbin/nginx -t
/bin/systemctl reload nginx
