#!/bin/sh
set -e

echo "Waiting for database..."
python <<'PY'
import os, time, socket
host = os.environ.get("POSTGRES_HOST", "db")
port = int(os.environ.get("POSTGRES_PORT", "5432"))
for _ in range(60):
    try:
        s = socket.create_connection((host, port), 2)
        s.close()
        break
    except OSError:
        time.sleep(1)
else:
    raise SystemExit("Database not reachable")
PY

python manage.py migrate --noinput
python manage.py collectstatic --noinput || true
python manage.py seed_data || true

exec daphne -b 0.0.0.0 -p 8000 config.asgi:application
