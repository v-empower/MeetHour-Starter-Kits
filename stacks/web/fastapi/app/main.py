"""
The Meet Hour starter kit's web app and kit API (FastAPI). Development: uvicorn app.main:app --reload --port 8000
Docker runs the same app with Uvicorn (see Dockerfile).
"""
from . import create_app

app = create_app()
