import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // process.env (not env()) so `prisma generate` also works before .env exists.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
