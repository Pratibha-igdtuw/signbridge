import os
import secrets

basedir = os.path.abspath(os.path.dirname(__file__))


# Vercel cannot keep a database file between visits: without DATABASE_URL the app uses a
# temporary one and works without accounts. Taught signs stay in each visitor's browser.
ON_VERCEL = bool(os.environ.get('VERCEL'))
TEMPORARY_DB = ON_VERCEL and not os.environ.get('DATABASE_URL')


class Config:
    SECRET_KEY = os.environ.get('SECRET_KEY') or (
        secrets.token_hex(32) if ON_VERCEL else 'dev-secret-key-change-this-in-production')
    GUEST_MODE = TEMPORARY_DB
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        'DATABASE_URL',
        'sqlite:////tmp/signbridge.db' if TEMPORARY_DB
        else f"sqlite:///{os.path.join(basedir, 'signbridge.db')}"
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = 'Lax'
    PERMANENT_SESSION_LIFETIME = 60 * 60 * 8  # 8 hours


class TestConfig(Config):
    TESTING = True
    GUEST_MODE = False
    SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
    WTF_CSRF_ENABLED = False
    RATELIMIT_ENABLED = False
