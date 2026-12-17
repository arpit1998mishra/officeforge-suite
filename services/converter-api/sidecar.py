"""
OfficeForge Suite - desktop sidecar entry point
Designed and built by Arpit Mishra - https://arpitmishra.online

Starts the conversion engine on 127.0.0.1 only, so nothing outside this computer can reach it.
The desktop shell launches this as a bundled binary (built with PyInstaller).
"""
import os

os.environ.setdefault("OFFICEFORGE_MAX_MB", "0")
os.environ.setdefault(
    "OFFICEFORGE_ORIGINS",
    "tauri://localhost,http://tauri.localhost,https://tauri.localhost,http://localhost:5173",
)

import uvicorn  # noqa: E402

from app.main import app  # noqa: E402

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("OFFICEFORGE_PORT", "47600")), log_level="warning")
