import os

import django
from django.conf import settings

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
os.environ.setdefault("USE_SQLITE", "true")
os.environ.setdefault("CHANNEL_INMEMORY", "true")

django.setup()


def pytest_configure():
    settings.DEBUG = False
