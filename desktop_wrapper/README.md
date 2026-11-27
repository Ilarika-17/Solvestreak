# Solvestreak Desktop (thin wrapper)

This is a tiny native window that loads the live Solvestreak site. It has
no server of its own and holds no API keys -- everything runs on whatever
host `TARGET_URL` in `main.py` points at, the same as a normal browser
visit. That means every change you push to the server (new features, bug
fixes, AI provider swaps) is live for every user instantly, with nothing
to reinstall.

The one exception: if you change *which URL* the app points at (moving
from local dev, to the temporary AWS demo, to the final Oracle deployment),
that address is baked into the .exe, so you do need to edit `TARGET_URL`
and rebuild. Everything else about the app updates itself automatically.

## 1. Set up a virtual environment (first time only)

Run this from inside this `desktop_wrapper` folder, in PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## 2. Test it locally against your dev server

1. In one terminal, start Solvestreak as usual: `python app.py` (with your
   `.env` / `credentials.json` in place, from the main project folder).
2. In this folder, with `TARGET_URL = "http://127.0.0.1:5000"` (the
   default), run:

   ```powershell
   python main.py
   ```

   A window should open showing your Solvestreak login page. Sign in with
   Google once -- because `private_mode=False` is set in `main.py`, the
   session should persist the next time you launch it, without logging in
   again.

## 3. Point it at the temporary AWS demo (or Oracle, later)

Open `main.py` and change:

```python
TARGET_URL = "http://127.0.0.1:5000"
```

to whatever your deployed HTTPS URL is, e.g.:

```python
TARGET_URL = "https://your-subdomain.duckdns.org"
```

Important: Google OAuth requires the redirect URI registered in Google
Cloud Console to match this new host exactly (see the AWS/Oracle
deployment guide for the exact steps -- it's a "Web application" OAuth
client, not the "Desktop app" one currently in `credentials.json`).

## 4. Build the .exe

Still inside the activated venv, from this folder:

```powershell
pyinstaller --onefile --windowed --name Solvestreak main.py
```

The finished executable lands in `dist\Solvestreak.exe`. That single file
is everything you hand to someone else -- they don't need Python
installed, just a recent version of Windows (10/11 ships the WebView2
runtime that pywebview uses under the hood; if an older machine is
missing it, Microsoft's WebView2 installer is a small, free download).

### Notes

- `--windowed` suppresses the background console window. Drop it
  temporarily if you need to see Python errors while debugging.
- To add a custom icon later, save an `.ico` file in this folder and add
  `--icon=yourfile.ico` to the command above, then rebuild.
- There's no auto-update mechanism for the .exe itself -- rebuilding and
  resharing it is only needed when `TARGET_URL` changes (i.e. when you
  move hosts), not for ordinary app updates, which are server-side and
  instant.
