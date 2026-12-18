# Alcovia onboarding engine

Needs Node 20.19+ and a Postgres database (we use Neon). Put its connection string in `.env`.

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run dev
```

Check it: `curl localhost:3000/api/health` should return `{"ok":true,"students":0}`.
