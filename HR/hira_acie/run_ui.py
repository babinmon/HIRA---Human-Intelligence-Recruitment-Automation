"""Convenience launcher — starts the Streamlit UI."""
import os
import sys
import subprocess

ROOT = os.path.dirname(os.path.abspath(__file__))
app  = os.path.join(ROOT, "ui", "app.py")

subprocess.run(
    [sys.executable, "-m", "streamlit", "run", app,
     "--server.port", "8501",
     "--server.headless", "false"],
    cwd=ROOT,
)
