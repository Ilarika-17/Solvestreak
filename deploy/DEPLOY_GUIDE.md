# Deploying Solvestreak temporarily on AWS (then later on Oracle)

This gets Solvestreak live on a free/cheap AWS instance for a teacher
evaluation. Everything here (gunicorn + Caddy + systemd) transfers almost
unchanged to Oracle Cloud's free-tier VM afterward -- same OS, same
config files, just a different server and domain.

## 0. What you'll need first

- An AWS account (free tier covers a `t3.micro`/`t2.micro` for 12 months
  on a new account; otherwise a small Lightsail instance is ~$3.50/mo and
  simpler to set up).
- A free subdomain from [duckdns.org](https://www.duckdns.org) (Google
  OAuth requires HTTPS or literal `localhost` -- it will never accept a
  bare IP address over plain HTTP).
- Your existing `.env` values (API keys, etc.) and a **new** Google OAuth
  client -- see step 5, this is the one part that can't be skipped.

## 1. Launch the instance

- EC2: launch an Ubuntu 22.04/24.04 `t3.micro`, or Lightsail: smallest
  Ubuntu plan.
- Security group / firewall: open ports **22** (SSH), **80** and **443**
  (HTTP/HTTPS) to `0.0.0.0/0`. Nothing else needs to be open.
- Note the instance's public IP.

## 2. Point your DuckDNS domain at it

In the DuckDNS dashboard, create a subdomain (e.g. `solvestreak-demo`) and
set its IP to the instance's public IP. It'll be reachable at
`solvestreak-demo.duckdns.org`.

## 3. SSH in and install prerequisites

```bash
ssh ubuntu@<your-instance-ip>
sudo apt update && sudo apt install -y python3-venv python3-pip git
```

## 4. Get the code onto the server

```bash
git clone https://github.com/Ilarika-17/Solvestreak.git
cd Solvestreak
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## 5. Create a new Google OAuth client (the one step that's different from local dev)

Your current `credentials.json` is a **Desktop app** OAuth client, which
only works for `http://localhost`. For a real deployed URL you need a
**Web application** client instead:

1. Google Cloud Console → APIs & Services → Credentials → Create
   Credentials → OAuth client ID → **Web application**.
2. Authorized redirect URI: `https://solvestreak-demo.duckdns.org/auth/google/callback`
3. Download the JSON, upload it to the server (e.g. as
   `credentials_web.json`), and reference it with the `GOOGLE_CLIENT_SECRETS_FILE`
   env var below.

## 6. Create `.env` on the server

```bash
FLASK_SECRET_KEY=<a long random string -- generate with: python3 -c "import secrets; print(secrets.token_hex(32))">
GOOGLE_CLIENT_SECRETS_FILE=/home/ubuntu/Solvestreak/credentials_web.json
OAUTH_REDIRECT_URI=https://solvestreak-demo.duckdns.org/auth/google/callback
GEMINI_API_KEY=...
# ...plus whatever other provider keys you use (GROQ_API_KEY, OPENROUTER_API_KEY, etc.)
```

`FLASK_SECRET_KEY` matters here specifically because the app falls back to
a random one on every restart if it's unset -- that would silently log
everyone out whenever gunicorn restarts.

## 7. Set up gunicorn as a systemd service

Copy `deploy/solvestreak.service` to `/etc/systemd/system/solvestreak.service`
(adjust `User`/`WorkingDirectory` if your paths differ), then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now solvestreak
sudo systemctl status solvestreak   # should show "active (running)"
```

## 8. Install Caddy and point it at gunicorn

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

Edit `/etc/caddy/Caddyfile` to match `deploy/Caddyfile` in this repo (your
real DuckDNS domain instead of the placeholder), then:

```bash
sudo systemctl reload caddy
```

Caddy will automatically get a free HTTPS certificate for your domain the
first time it starts.

## 9. Test it

Visit `https://solvestreak-demo.duckdns.org` in a browser. Sign in with
Google, confirm the OAuth flow completes and the app works end to end.

## 10. When you're done with the demo

- EC2/Lightsail instance: stop or terminate it to avoid ongoing charges
  once the evaluation is over (if you're still on free tier, there's no
  rush).
- Keep the DuckDNS domain if you plan to reuse the same setup for testing
  again later -- it's free either way.

## Moving to Oracle later

When you set up the permanent Oracle Cloud VM: repeat steps 1-4 there,
add *another* authorized redirect URI to the same Web application OAuth
client (or create a new one) for the Oracle domain, update `.env`'s
`OAUTH_REDIRECT_URI` to match, and reuse `solvestreak.service` and the
`Caddyfile` format unchanged -- just with Oracle's domain in the Caddyfile.
Nothing about gunicorn or the app code itself needs to change.

## Don't forget the desktop wrapper

Once this is live, update `TARGET_URL` in `desktop_wrapper/main.py` to
your DuckDNS URL and rebuild the .exe (see `desktop_wrapper/README.md`) --
that's the only place the URL needs to be updated by hand.
