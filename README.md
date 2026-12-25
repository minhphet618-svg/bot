# Lightning License Platform

Discord key manager + REST API. Client integration will be added later as a separate step.

## Included
- Discord slash commands: `/key-create`, `/key-list`, `/key-info`, `/key-revoke`, `/key-reset-devices`
- Device binding and configurable device limit
- Expiration dates and revocation
- PostgreSQL persistence
- API endpoints: `POST /api/activate`, `POST /api/verify`, `GET /health`

## Required setup
1. Create a PostgreSQL database (Render PostgreSQL or another hosted PostgreSQL provider).
2. Create a Discord bot in Discord Developer Portal and invite it with `bot` + `applications.commands` scopes.
3. Set environment variables from `.env.example` in the hosting dashboard:
   - `DISCORD_TOKEN`: bot token (never put it in GitHub or send it in chat)
   - `CLIENT_ID`: Discord application ID
   - `ADMIN_USER_IDS`: comma-separated Discord user IDs allowed to manage keys
   - `DATABASE_URL`: PostgreSQL connection string
   - `DATABASE_SSL=true` if required by provider
   - `API_SECRET`: long random secret, server-side only
   - `GUILD_ID`: optional; use for instant guild command registration
4. Deploy this repository as a Render Web Service using `render.yaml`.
5. Check `https://YOUR-SERVICE.onrender.com/health`.

## API
Activation:
```json
POST /api/activate
{ "key": "LIGHT-...", "deviceId": "stable-client-device-id" }
```

Verification (server-to-server; requires `x-api-secret` header):
```json
POST /api/verify
{ "key": "LIGHT-...", "deviceId": "stable-client-device-id" }
```

Important: `/api/activate` is intended for the future client integration. `/api/verify` is protected by the server secret and must only be called by trusted server-side code. Never embed `API_SECRET` in a distributed client JAR. Device IDs should be generated and stored by the client; this is a practical limit, not tamper-proof DRM.
