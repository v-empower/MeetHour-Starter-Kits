"""
The Meet Hour starter kit's web app and kit API (Flask). Development: flask --app app run --port 5050
Docker runs it with Gunicorn (see Dockerfile): gunicorn app:app
"""
import os

from starterkit import create_app

app = create_app()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=int(os.environ.get('PORT') or 5050), threaded=True)
