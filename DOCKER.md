# Docker Deployment Guide — Keystone

Keystone runs as a single self-hosted Node.js + Express + SQLite container. All vault items are encrypted client-side with AES-256-GCM before being written to SQLite.

## Quick start with Docker Compose

```bash
docker compose up -d --build
```

Open `http://localhost:3000` and create your master password.

Your encrypted SQLite database is persisted in the local `./data` directory mapped to `/data/keystone.db`.

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `KEYSTONE_PORT` | `3000` | Host port mapped by `docker-compose.yml` |
| `PORT` | `3000` | Container HTTP port |
| `DATABASE_PATH` | `/data/keystone.db` | Path to SQLite database inside the container |
| `SESSION_TTL_HOURS` | `12` | Session expiry for unlocked vaults (`1`–`168`) |

## Build and run without Compose

```bash
docker build -t keystone .
docker run -d \
  --name keystone-vault \
  --restart unless-stopped \
  -p 3000:3000 \
  -v "$PWD/data:/data" \
  keystone
```

## Backing up your SQLite vault

You can export an encrypted `.keystone` snapshot right from **Settings & Backups** inside the app, or archive the local `./data` directory while stopped:

```bash
tar czf keystone-data-$(date +%F).tar.gz -C ./data .
```

## HTTPS recommendation

Keystone works over plain HTTP on a trusted LAN (falling back automatically from native Web Crypto to pure-JS PBKDF2-SHA256 and AES-256-GCM when `crypto.subtle` is unavailable). When exposing Keystone beyond a local network, place it behind a TLS-terminating reverse proxy (Caddy, Nginx, or Traefik).
