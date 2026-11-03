from datetime import timedelta
from pathlib import Path
from urllib.parse import urlparse
import os

###############################################################################
# Base Directories
###############################################################################
BASE_DIR = Path(__file__).resolve().parent.parent

###############################################################################
# Security and General Settings
###############################################################################

PRODUCTION = os.environ.get("DJANGO_ENV", "production") == "production"

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY")
KMD_API_KEY = os.environ.get("KMD_API_KEY")
FRONTDESK_API_KEY = os.environ.get("FRONTDESK_API_KEY")
WINKAS_USERNAME = os.environ.get("WINKAS_USERNAME")
WINKAS_PW = os.environ.get("WINKAS_PW")
WINKAS_CONTRACTCODE = os.environ.get("WINKAS_CONTRACTCODE")


def _service_key(name, dev_default):
    """
    A shared service-to-service secret from the environment.

    The dev defaults live in dev-environment/ and are therefore published, so
    each one would grant its access to anyone who reads the repo; refuse to boot
    production with one still in place. Absent is fine — HasServiceKey fails
    closed on an unset secret, costing the feature rather than opening it.
    """
    value = os.environ.get(name)
    if PRODUCTION and value == dev_default:
        raise RuntimeError(
            f"{name} is set to the published development default; "
            "set a real secret in production."
        )
    return value


# Shared secret used by the collab-server sidecar to authenticate its
# service-to-service write-back calls (see collab-server/DESIGN.md). Guards
# unscoped read/write of every organisation's content.
COLLAB_SERVER_API_KEY = _service_key("COLLAB_SERVER_API_KEY", "insecure-dev-collab-key")

FRONTEND_HOST = os.environ.get("FRONTEND_HOST", "https://openstream.dk")
# Public base URL of the Django/API host, where /media/ is served under
# FileSystemStorage. Used to build absolute media URLs in service contexts that
# have no request to derive the host from (e.g. the collab sidecar's write-back,
# whose request Host is the internal Docker name). Falls back to FRONTEND_HOST
# for single-origin setups; split-origin deployments (api.* vs app.*) MUST set
# BACKEND_BASE_URL, since /media/ is not served by the frontend host.
BACKEND_HOST = os.environ.get("BACKEND_BASE_URL", FRONTEND_HOST)
EXPRESS_REFRESH_URL = os.environ.get("EXPRESS_REFRESH_URL")

DEBUG = os.environ.get("DEBUG") == "True"

if os.environ.get("ALLOWED_HOSTS"):
    ALLOWED_HOSTS = os.environ.get("ALLOWED_HOSTS").split(",")
else:
    ALLOWED_HOSTS = []

if os.environ.get("CSRF_TRUSTED_ORIGINS"):
    CSRF_TRUSTED_ORIGINS = os.environ.get("CSRF_TRUSTED_ORIGINS").split(",")
else:
    CSRF_TRUSTED_ORIGINS = []

# Reverse proxy configurations
USE_X_FORWARDED_HOST = True if PRODUCTION else False
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https") if PRODUCTION else None

################################################################################
# Media Files and S3-compatible storage (Using Django 4.2+ STORAGES)
################################################################################

# S3 credentials. The AWS_S3_* names are what our own envs use; the AWS_*
# names are the ones django-storages/boto3 document, accepted as aliases.
AWS_S3_KEY = os.environ.get("AWS_S3_KEY") or os.environ.get("AWS_ACCESS_KEY_ID")
AWS_S3_SECRET = os.environ.get("AWS_S3_SECRET") or os.environ.get(
    "AWS_SECRET_ACCESS_KEY"
)
AWS_S3_BUCKET = os.environ.get("AWS_S3_BUCKET") or os.environ.get(
    "AWS_STORAGE_BUCKET_NAME"
)

# Endpoint the backend itself talks to. AWS_S3_INTERNAL_ENDPOINT_URL lets
# containers reach SeaweedFS on the compose network (e.g. http://seaweedfs:9000)
# while browsers get the public URL below.
S3_ENDPOINT = os.environ.get("AWS_S3_ENDPOINT_URL")
S3_INTERNAL_ENDPOINT = os.environ.get("AWS_S3_INTERNAL_ENDPOINT_URL")
# Public, browser-facing base URL for the same bucket.
S3_PUBLIC_ENDPOINT = os.environ.get("MINIO_PUBLIC_URL")

if AWS_S3_KEY and AWS_S3_SECRET and AWS_S3_BUCKET:
    AWS_ACCESS_KEY_ID = AWS_S3_KEY
    AWS_SECRET_ACCESS_KEY = AWS_S3_SECRET
    AWS_STORAGE_BUCKET_NAME = AWS_S3_BUCKET

    AWS_S3_ENDPOINT_URL = S3_INTERNAL_ENDPOINT or S3_ENDPOINT

    if S3_PUBLIC_ENDPOINT:
        MEDIA_URL = f"{S3_PUBLIC_ENDPOINT.rstrip('/')}/{AWS_S3_BUCKET}/"
    elif S3_ENDPOINT and S3_ENDPOINT.startswith("http"):
        MEDIA_URL = f"{S3_ENDPOINT.rstrip('/')}/{AWS_S3_BUCKET}/"
    else:
        # No endpoint given (or a bare host without scheme): serve from the
        # bucket's own domain over https.
        if S3_ENDPOINT:
            host = urlparse(S3_ENDPOINT).netloc or S3_ENDPOINT
            AWS_S3_CUSTOM_DOMAIN = f"{host}/{AWS_S3_BUCKET}"
        else:
            AWS_S3_CUSTOM_DOMAIN = f"{AWS_S3_BUCKET}.s3.amazonaws.com"
        MEDIA_URL = f"https://{AWS_S3_CUSTOM_DOMAIN}/"

    if AWS_S3_ENDPOINT_URL:
        # SeaweedFS and most other S3-compatibles need path-style addressing and
        # signature v4, and boto3 insists on a region even when it is unused.
        AWS_S3_ADDRESSING_STYLE = os.environ.get("AWS_S3_ADDRESSING_STYLE", "path")
        AWS_S3_SIGNATURE_VERSION = os.environ.get("AWS_S3_SIGNATURE_VERSION", "s3v4")
        AWS_S3_REGION_NAME = os.environ.get("AWS_S3_REGION_NAME", "us-east-1")

    AWS_S3_OBJECT_PARAMETERS = {"CacheControl": "max-age=86400"}
    AWS_DEFAULT_ACL = "public-read"

    STORAGES = {
        "default": {
            "BACKEND": "storages.backends.s3boto3.S3Boto3Storage",
        },
        "staticfiles": {
            "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
        },
    }
else:
    # No S3 configured: fall back to files on disk.
    STORAGES = {
        "default": {
            "BACKEND": "django.core.files.storage.FileSystemStorage",
        },
        "staticfiles": {
            "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
        },
    }
    MEDIA_URL = "/media/"
    MEDIA_ROOT = os.path.join(BASE_DIR, "media")

###############################################################################
# Application Definition
###############################################################################

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # 3rd party apps
    "rest_framework",  # Django REST Framework
    "rest_framework_simplejwt",  # Simple JWT for authentication
    "corsheaders",  # CORS headers
    "storages",  # django-storages for DigitalOcean Spaces
    # OpenStream Apps
    "osauth.apps.OSAuthConfig",
    "app.apps.App",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    # WhiteNoise serves static files directly when DEBUG=False
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

###############################################################################
# CORS Settings
###############################################################################

if os.environ.get("CORS_ALLOWED_ORIGINS"):
    CORS_ALLOWED_ORIGINS = os.environ.get("CORS_ALLOWED_ORIGINS").split(",")
else:
    CORS_ALLOWED_ORIGINS = [
        "http://localhost:5173",
        "http://localhost:4173",
        "http://localhost:4174",
    ]

CORS_ALLOW_HEADERS = [
    "accept",
    "accept-encoding",
    "authorization",
    "content-type",
    "dnt",
    "origin",
    "user-agent",
    "x-csrftoken",
    "x-requested-with",
    "x-api-key",
]

ROOT_URLCONF = "project.urls"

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

WSGI_APPLICATION = "project.wsgi.application"

###############################################################################
# Database Configuration
###############################################################################

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("DATABASE_NAME", "db"),
        "USER": os.environ.get("DATABASE_USERNAME", "db"),
        "PASSWORD": os.environ.get("DATABASE_PASSWORD", "dbpassword"),
        "HOST": os.environ.get("DATABASE_HOST", "db"),
        "PORT": os.environ.get("DATABASE_PORT", "5432"),
    }
}

###############################################################################
# Password Validation
###############################################################################

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"
    },
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

USE_TZ = True
TIME_ZONE = "Europe/Copenhagen"

# The languages the admin site actually offers, and the only setting that says
# so on this side. Undeclared, Django's own 99-language default applied, and
# UserLanguagePreferenceView — the one thing in this project that reads
# LANGUAGES — validated against that. Which was wrong in both directions: it
# accepted 94 codes the frontend cannot render, and it rejected "no", because
# Django ships Norwegian as "nb"/"nn" and has no plain "no". Picking Norsk in
# the user menu therefore 400ed and the language silently stayed as it was.
#
# These five are the frontend's five: the options in
# base/navbar/user-dropdown.hbs, the keys in assets/utils/translations.json and
# SUPPORTED_LANGS + DEFAULT_LANG in frontend/server/render.js. "no" rather than
# "nb" because that is the code every one of those uses; the pair has to agree,
# and the frontend's is the one written into a cookie and an <html lang>.
# Adding a language means adding it there too, or the preference will save and
# then render in English.
#
# LANGUAGE_CODE is left at its "en-us" default: nothing here serves Django's own
# translated strings, and the consistency check allows it regardless.
LANGUAGES = [
    ("da", "Dansk"),
    ("sv", "Svenska"),
    ("de", "Deutsch"),
    ("no", "Norsk"),
    ("en", "English"),
]


###############################################################################
# Static Files
###############################################################################

STATIC_URL = "/static/"
STATIC_ROOT = "/data/static"

###############################################################################
# Default Primary Key Field Type
###############################################################################

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

###############################################################################
# Django REST Framework and Simple JWT
###############################################################################

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "EXCEPTION_HANDLER": "project.exceptions.custom_exception_handler",
    "DEFAULT_THROTTLE_RATES": {
        "create_screen_key": "100/min",
    },
}

# G16: a session ends after this long without activity. The frontend trades
# its tokens for fresh ones while the user is active, so both last this long.
SESSION_INACTIVITY_TIMEOUT = timedelta(
    minutes=int(os.environ.get("SESSION_INACTIVITY_TIMEOUT_MINUTES", "60"))
)
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": SESSION_INACTIVITY_TIMEOUT,
    "REFRESH_TOKEN_LIFETIME": SESSION_INACTIVITY_TIMEOUT,
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "ALGORITHM": "HS256",
    "SIGNING_KEY": SECRET_KEY,
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
}

###############################################################################
# Logging Configuration
###############################################################################

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {
        "require_debug_false": {
            "()": "django.utils.log.RequireDebugFalse",
        },
    },
    "handlers": {
        "console": {
            "level": "WARNING",  # Change to "ERROR" or "CRITICAL" to reduce more output
            "class": "logging.StreamHandler",
        },
        "management_command": {
            "level": "INFO",
            "class": "logging.StreamHandler",
        },
    },
    "loggers": {
        "django": {
            "handlers": ["console"],
            "level": "WARNING",  # Change to "ERROR" to suppress most logs
            "propagate": True,
        },
        "django.server": {  # Suppresses server startup logs
            "handlers": ["console"],
            "level": "ERROR",
            "propagate": False,
        },
        "django.management.cmd": {
            "handlers": ["management_command"],
            "level": "INFO",
            "propagate": False,
        },
        # Surface collab-server connect-path timing logs at INFO (the default
        # console handler is WARNING-only). Reuses the INFO StreamHandler.
        "app.views.collab": {
            "handlers": ["management_command"],
            "level": "INFO",
            "propagate": False,
        },
        # Surface migration 0078's progress logs at INFO. `manage.py migrate`
        # runs before gunicorn starts, so this is what lets `docker logs` show
        # the sweep is still moving on an install with a lot of legacy decks.
        "app.migrations.0078_strip_persisted_undo_stacks": {
            "handlers": ["management_command"],
            "level": "INFO",
            "propagate": False,
        },
    },
}

###############################################################################
# Additional Security Settings
###############################################################################

X_FRAME_OPTIONS = "SAMEORIGIN"

###############################################################################
# EMAIL
###############################################################################

EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
EMAIL_HOST = os.environ.get("EMAIL_HOST", "smtp.eu.mailgun.org")
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "587"))
EMAIL_USE_TLS = os.environ.get("EMAIL_USE_TLS", "True").lower() == "true"
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
DEFAULT_FROM_EMAIL = EMAIL_HOST_USER or "noreply@openstream.dk"

###############################################################################
# Keycloak Configuration
###############################################################################

KEYCLOAK_HOST = os.environ.get("KEYCLOAK_HOST", "auth.openstream.dk")
KEYCLOAK_INTERNAL_HOST = os.environ.get("KEYCLOAK_INTERNAL_HOST", KEYCLOAK_HOST)
KEYCLOAK_PORT = os.environ.get("KEYCLOAK_PORT", "")
KEYCLOAK_SCHEME = os.environ.get("KEYCLOAK_SCHEME", None)
KEYCLOAK_ADMIN_USERNAME = os.environ.get("KEYCLOAK_ADMIN_USERNAME", "admin")
KEYCLOAK_ADMIN_PASSWORD = os.environ.get(
    "KEYCLOAK_ADMIN_PASSWORD", "your_keycloak_admin_password_here"
)
KEYCLOAK_CLIENT_ID = os.environ.get(
    "KEYCLOAK_CLIENT_ID", "openstream-customer_name-client_id-here"
)
# The realm shared by every organisation that signs in through KOMBIT's Context
# Handler (FK Adgangsstyring). The name is part of the SP entityID registered
# with KOMBIT, so changing it means registering again. See DESIGN.md.
KEYCLOAK_CONTEXT_HANDLER_REALM = os.environ.get(
    "KEYCLOAK_CONTEXT_HANDLER_REALM", "fk-adgangsstyring"
)
# The domain of the brugersystemroller and constraints registered with KOMBIT
# for this environment's SP, e.g. `http://openstream.dk` in production.
CONTEXT_HANDLER_URI_PREFIX = os.environ.get(
    "CONTEXT_HANDLER_URI_PREFIX", "http://openstream.dk"
)

###############################################################################
# OpenStream Auth Configurations
###############################################################################

OSAUTH_ORG_MEMBERSHIP_ORG_ADMIN = "org_admin"
OSAUTH_ORG_MEMBERSHIP_ORG_USER = "org_user"
