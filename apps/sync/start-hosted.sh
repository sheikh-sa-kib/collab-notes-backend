#!/bin/sh
# Start command for a single hosted service: migrate, then serve.
set -e
# pg already treats sslmode=require as verify-full and warns about it; say what we mean
DATABASE_URL=$(printf '%s' "$DATABASE_URL" | sed 's/sslmode=require/sslmode=verify-full/')
export DATABASE_URL
(cd ../.. && node --import tsx apps/web/scripts/migrate.ts up)
exec node --import tsx src/index.ts
