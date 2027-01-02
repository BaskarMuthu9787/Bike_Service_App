"""
Django settings for Bike Service Booking Platform (Chennai).
"""
from datetime import timedelta
from pathlib import Path

from decouple import Csv, config

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = config("SECRET_KEY", default="dev-insecure-change-me-in-production")
DEBUG = config("DEBUG", default=True, cast=bool)
ALLOWED_HOSTS = config("ALLOWED_HOSTS", default="localhost,127.0.0.1,backend,testserver", cast=Csv())

INSTALLED_APPS = [
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party
    "rest_framework",
    "rest_framework_simplejwt",
    "corsheaders",
    "django_filters",
    "drf_spectacular",
    "channels",
    "storages",
    # Local apps
    "apps.core",
    "apps.accounts",
    "apps.bikes",
    "apps.mechanics",
    "apps.bookings",
    "apps.payments",
    "apps.chat",
    "apps.notifications",
    "apps.reviews",
    "apps.reports",
    "apps.parts",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "apps.core.middleware.AuditMiddleware",
]

ROOT_URLCONF = "config.urls"
ASGI_APPLICATION = "config.asgi.application"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": config("POSTGRES_DB", default="bike_service"),
        "USER": config("POSTGRES_USER", default="bike_user"),
        "PASSWORD": config("POSTGRES_PASSWORD", default="bike_pass"),
        "HOST": config("POSTGRES_HOST", default="localhost"),
        "PORT": config("POSTGRES_PORT", default="5432"),
        "CONN_MAX_AGE": config("DB_CONN_MAX_AGE", default=0, cast=int),
        "OPTIONS": {
            "connect_timeout": config("DB_CONNECT_TIMEOUT", default=5, cast=int),
        },
    }
}

# SQLite fallback for local quick-start without Docker
if config("USE_SQLITE", default=False, cast=bool):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-in"
TIME_ZONE = "Asia/Kolkata"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# CORS — in DEBUG allow any dev origin (localhost, 127.0.0.1, LAN IP from Vite)
if DEBUG:
    CORS_ALLOW_ALL_ORIGINS = True
else:
    CORS_ALLOWED_ORIGINS = config(
        "CORS_ALLOWED_ORIGINS",
        default="http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173",
        cast=Csv(),
    )
CORS_ALLOW_CREDENTIALS = True

# REST Framework
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_FILTER_BACKENDS": (
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ),
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.StandardPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "100/hour",
        "user": "1000/hour",
        "otp": "5/hour",
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=config("JWT_ACCESS_MINUTES", default=60, cast=int)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=config("JWT_REFRESH_DAYS", default=7, cast=int)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": False,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

SPECTACULAR_SETTINGS = {
    "TITLE": "Bike Service Booking API",
    "DESCRIPTION": "Production API for two-wheeler service booking in Chennai",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

# Channels / Redis
REDIS_URL = config("REDIS_URL", default="redis://localhost:6379/0")
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [REDIS_URL]},
    }
}
if config("CHANNEL_INMEMORY", default=DEBUG, cast=bool):
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

# Celery
CELERY_BROKER_URL = config("CELERY_BROKER_URL", default=REDIS_URL)
CELERY_RESULT_BACKEND = config("CELERY_RESULT_BACKEND", default=REDIS_URL)
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = TIME_ZONE
CELERY_TASK_ALWAYS_EAGER = config(
    "CELERY_TASK_ALWAYS_EAGER",
    default=config("USE_SQLITE", default=False, cast=bool)
    or config("CHANNEL_INMEMORY", default=False, cast=bool),
    cast=bool,
)

# Closes unanswered requests, opens payment disputes and chases refunds on time (celery -A config beat).
CELERY_BEAT_SCHEDULE = {
    "booking-timers": {
        "task": "apps.bookings.tasks.run_booking_timers",
        "schedule": 60.0,
    },
}

# Shop inventory uploads (CSV/Excel/PDF/image) — stored via FileField → local media or MinIO when USE_S3=true
INVENTORY_MAX_UPLOAD_BYTES = config("INVENTORY_MAX_UPLOAD_BYTES", default=12 * 1024 * 1024, cast=int)

# Email
EMAIL_BACKEND = config(
    "EMAIL_BACKEND",
    default="django.core.mail.backends.console.EmailBackend",
)
EMAIL_HOST = config("EMAIL_HOST", default="")
EMAIL_PORT = config("EMAIL_PORT", default=587, cast=int)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = config("EMAIL_USE_TLS", default=True, cast=bool)
DEFAULT_FROM_EMAIL = config("DEFAULT_FROM_EMAIL", default="noreply@bikeservice.chennai")

# Storage (S3 / MinIO) — can share one MinIO server (e.g. datalakehouse on :9000) with a dedicated bucket
USE_S3 = config("USE_S3", default=False, cast=bool)
STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
        "OPTIONS": {"location": MEDIA_ROOT, "base_url": MEDIA_URL},
    },
    "staticfiles": {
        "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
    },
}
S3_FALLBACK_TO_LOCAL = config("S3_FALLBACK_TO_LOCAL", default=True, cast=bool)

if USE_S3:
    AWS_ACCESS_KEY_ID = config("AWS_ACCESS_KEY_ID")
    AWS_SECRET_ACCESS_KEY = config("AWS_SECRET_ACCESS_KEY")
    AWS_STORAGE_BUCKET_NAME = config("AWS_STORAGE_BUCKET_NAME", default="bike-service-media")
    AWS_S3_ENDPOINT_URL = config("AWS_S3_ENDPOINT_URL", default="http://localhost:9000")
    AWS_S3_REGION_NAME = config("AWS_S3_REGION_NAME", default="ap-south-1")
    AWS_DEFAULT_ACL = None
    AWS_QUERYSTRING_AUTH = True
    AWS_S3_ADDRESSING_STYLE = "path"
    AWS_S3_SIGNATURE_VERSION = "s3v4"
    STORAGES["default"] = {"BACKEND": "storages.backends.s3.S3Storage"}
    if S3_FALLBACK_TO_LOCAL:
        from apps.core.storage_utils import is_minio_reachable

        if not is_minio_reachable(AWS_S3_ENDPOINT_URL):
            STORAGES["default"] = {
                "BACKEND": "django.core.files.storage.FileSystemStorage",
                "OPTIONS": {"location": MEDIA_ROOT, "base_url": MEDIA_URL},
            }
            USE_S3 = False  # introspection / health messages

# Razorpay
RAZORPAY_KEY_ID = config("RAZORPAY_KEY_ID", default="")
RAZORPAY_KEY_SECRET = config("RAZORPAY_KEY_SECRET", default="")
# Accepts pretend Razorpay payments when no keys are set. Never turn on for a live site.
ALLOW_TEST_PAYMENTS = config("ALLOW_TEST_PAYMENTS", default=False, cast=bool)
RAZORPAY_WEBHOOK_SECRET = config("RAZORPAY_WEBHOOK_SECRET", default="")

# OTP / SMS (stubbed for local; wire MSG91/Twilio in production)
OTP_EXPIRY_MINUTES = config("OTP_EXPIRY_MINUTES", default=10, cast=int)
OTP_LENGTH = 6
SMS_PROVIDER = config("SMS_PROVIDER", default="console")  # console | msg91 | twilio

# FCM
FCM_SERVER_KEY = config("FCM_SERVER_KEY", default="")

# Business
GST_PERCENT = config("GST_PERCENT", default=18, cast=float)
PLATFORM_FEE_PERCENT = config("PLATFORM_FEE_PERCENT", default=0, cast=float)
# Printed on the PDF bills. The defaults are samples: put the real details in backend/.env.
# Without a GSTIN the bill is not called a tax invoice.
BUSINESS = {
    "name": config("BUSINESS_NAME", default="Chennai BikeCare Services"),
    "tagline": config("BUSINESS_TAGLINE", default="Bike and car service with pickup and return"),
    "address": config("BUSINESS_ADDRESS", default="42, Lattice Bridge Road, Adyar, Chennai 600020"),
    "phone": config("BUSINESS_PHONE", default="+91 44 4000 2211"),
    "email": config("BUSINESS_EMAIL", default="billing@bikeservice.chennai"),
    "gstin": config("BUSINESS_GSTIN", default=""),
    "pan": config("BUSINESS_PAN", default=""),
}
CHENNAI_CENTER_LAT = 13.0827
CHENNAI_CENTER_LNG = 80.2707
DEFAULT_SEARCH_RADIUS_KM = config("DEFAULT_SEARCH_RADIUS_KM", default=10, cast=float)
# A mechanic whose app has been silent this long is not offered to customers.
MECHANIC_ONLINE_TIMEOUT_MINUTES = config("MECHANIC_ONLINE_TIMEOUT_MINUTES", default=30, cast=int)
BOOKING_REQUEST_TIMEOUT_MINUTES = config("BOOKING_REQUEST_TIMEOUT_MINUTES", default=20, cast=int)
BOOKING_CANCELLATION_FEE = config("BOOKING_CANCELLATION_FEE", default=99, cast=float)
COLLEAGUE_MIN_PAYOUT = config("COLLEAGUE_MIN_PAYOUT", default=50, cast=float)
BOOKING_INSPECTION_FEE = config("BOOKING_INSPECTION_FEE", default=99, cast=float)
PAYMENT_CONFIRM_TIMEOUT_MINUTES = config("PAYMENT_CONFIRM_TIMEOUT_MINUTES", default=60, cast=int)
REFUND_OVERDUE_HOURS = config("REFUND_OVERDUE_HOURS", default=24, cast=int)
HANDOVER_OTP_EXPIRY_MINUTES = config("HANDOVER_OTP_EXPIRY_MINUTES", default=15, cast=int)
HANDOVER_MIN_PHOTOS = config("HANDOVER_MIN_PHOTOS", default=2, cast=int)
LOGISTICS_RATE_PER_KM = config("LOGISTICS_RATE_PER_KM", default=4, cast=float)
# Least the customer pays for one doorstep pickup or return trip.
LOGISTICS_MIN_TRIP_FEE = config("LOGISTICS_MIN_TRIP_FEE", default=50, cast=float)
# Car bookings have their own numbers. Bikes never use these.
CAR_SEARCH_RADIUS_KM = config("CAR_SEARCH_RADIUS_KM", default=25, cast=float)
CAR_LOGISTICS_RATE_PER_KM = config("CAR_LOGISTICS_RATE_PER_KM", default=10, cast=float)
CAR_ADVANCE_AMOUNT = config("CAR_ADVANCE_AMOUNT", default=1000, cast=float)
# 0 = a customer cancels a car booking without paying anything. Planned: 500.
CAR_CANCELLATION_FEE = config("CAR_CANCELLATION_FEE", default=0, cast=float)
LOGISTICS_USE_ROAD_DISTANCE = config("LOGISTICS_USE_ROAD_DISTANCE", default=True, cast=bool)
OSRM_ROUTING_URL = config("OSRM_ROUTING_URL", default="http://localhost:5000").rstrip("/")
OSRM_REQUEST_TIMEOUT_SECONDS = config("OSRM_REQUEST_TIMEOUT_SECONDS", default=10, cast=int)
PARTS_MARKETPLACE_ENABLED = config("PARTS_MARKETPLACE_ENABLED", default=False, cast=bool)

# Logging
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "[{asctime}] {levelname} {name} {message}",
            "style": "{",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "verbose",
        },
    },
    "root": {"handlers": ["console"], "level": "INFO"},
}
