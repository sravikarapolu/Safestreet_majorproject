"""
AI Models Server - Clean and Organized
Main Flask application entry point
"""
import sys

if sys.platform == 'win32':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass

from src.core.app_factory import create_app
from src.core.config import FLASK_HOST, FLASK_PORT, FLASK_DEBUG
from src.models.model_manager import model_manager

app = create_app()

if __name__ == "__main__":
    for name, status in model_manager.get_all_model_status().items():
        print(f"{name}: {status}")
    app.run(host=FLASK_HOST, port=FLASK_PORT, debug=FLASK_DEBUG, use_reloader=False)
