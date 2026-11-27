"""
Solvestreak Desktop - a thin wrapper around the live Solvestreak web app.

This does NOT run a local server and does NOT store any API keys. It just
opens a native window pointed at wherever Solvestreak is actually deployed.
All Flask routes, the database, and every AI call still run server-side
exactly as they do for a normal browser visit -- nothing security-sensitive
lives in this file or in the .exe built from it.

To move this to a different deployment (temporary AWS demo now, Oracle
Cloud later), change TARGET_URL below and rebuild with PyInstaller. See
README.md in this folder for exact build steps.
"""

import webview

# --- The one thing you change when you move hosts --------------------------
# Local dev (Flask running with `python app.py`):   "http://127.0.0.1:5000"
# Temporary AWS demo (for the teacher evaluation):   "https://your-subdomain.duckdns.org"
# Oracle Cloud (final deployment):                   "https://your-domain.com"
TARGET_URL = "http://127.0.0.1:5000"
# -----------------------------------------------------------------------------

WINDOW_TITLE = "Solvestreak"


def main():
    webview.create_window(
        WINDOW_TITLE,
        TARGET_URL,
        width=1280,
        height=800,
        min_size=(900, 600),
        resizable=True,
        text_select=True,
    )
    # private_mode=False keeps a persistent browser profile (cookies, local
    # storage, etc.) between launches, so a user who signs in with Google
    # stays signed in the next time they open the app -- just like a real
    # browser tab they never closed. With the default (private_mode=True)
    # they would have to log in again every single time.
    webview.start(private_mode=False)


if __name__ == "__main__":
    main()
