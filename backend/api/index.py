"""Vercel entry point: every request to the backend project is rewritten here (see vercel.json).

Vercel's Python runtime serves the WSGI callable named ``app``. Live chat (WebSockets) can't run on
serverless functions, so on Vercel the frontend sets NEXT_PUBLIC_WS_URL=off and chat polls instead.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

from config.wsgi import application as app  # noqa: E402
