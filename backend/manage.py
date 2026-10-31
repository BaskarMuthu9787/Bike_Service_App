#!/usr/bin/env python
"""Django's command-line utility for administrative tasks."""
import os
import sys
from pathlib import Path


def _reexec_with_project_venv() -> None:
    """If Django is missing, retry with backend/.venv when present (Windows-friendly)."""
    backend_dir = Path(__file__).resolve().parent
    if sys.platform == "win32":
        venv_python = backend_dir / ".venv" / "Scripts" / "python.exe"
    else:
        venv_python = backend_dir / ".venv" / "bin" / "python"
    if not venv_python.is_file():
        return
    try:
        if Path(sys.executable).resolve() == venv_python.resolve():
            return
    except OSError:
        return
    os.execv(str(venv_python), [str(venv_python), *sys.argv])


def main():
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        _reexec_with_project_venv()
        raise ImportError(
            "Couldn't import Django. From the backend folder run:\n"
            "  Windows: .\\.venv\\Scripts\\Activate.ps1  then  python manage.py migrate\n"
            "  Or:      .\\.venv\\Scripts\\python.exe manage.py migrate\n"
            "  First time: python -m venv .venv && pip install -r requirements.txt"
        ) from exc
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
