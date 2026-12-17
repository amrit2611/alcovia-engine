# Alcovia onboarding engine

Needs Node 20.19+ and Docker.

```bash
cp .env.example .env
npm install
npm run db:up        # Postgres on port 5433
npm run db:migrate
npm run dev
```

Check it: `curl localhost:3000/api/health` should return `{"ok":true,"students":0}`.
