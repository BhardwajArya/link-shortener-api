# Link Shortener API

**A backend service (REST API) that shortens URLs.** You send it a long URL and it returns a short link. When anyone opens the short link, it redirects them to the original and counts the click. Built with Node.js, Express, PostgreSQL and Redis, with JWT authentication, a Redis cache, a custom rate limiter, automated tests, CI and Docker.

> This is a backend-only project, so there is no app interface. The live server's home page is a small landing page with a live status check and a try-it form. The full API is documented below.

**Live server:** https://link-shortener-api-tmaf.onrender.com

> The server runs on Render's free tier. It sleeps after 15 minutes without traffic, so the first request can take about a minute. The free database also expires 30 days after creation (created December 2026), so the live server may be offline later. You can always run it locally with the quickstart below.

## Try it in 30 seconds

Open the live server in a browser and use the "Try it" form, or use curl:

```bash
URL=https://link-shortener-api-tmaf.onrender.com

# create an account (use any email) and keep the token
TOKEN=$(curl -s -X POST $URL/auth/register -H "Content-Type: application/json" -d '{"email":"you@example.com","password":"password123"}' | sed -E 's/.*"token":"([^"]+)".*/\1/')

# create a short link
curl -s -X POST $URL/links -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" -d '{"url":"https://example.com/some/long/page"}'
```

The response contains a `shortUrl`. Open it in a browser and you are redirected to the original page.

## Quickstart (run it locally)

```bash
git clone https://github.com/BhardwajArya/link-shortener-api.git
cd link-shortener-api
docker compose up --build
```

The API is then at `http://localhost:3000`. The app container applies the database migration on startup.

For local development with auto-reload:

```bash
docker compose up -d db redis
npm install
npm run migrate
npm run dev
```

Run the tests (they need a `shortener_test` database; see `tests/env.js`):

```bash
npm test
```

## API

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/` | no | landing page with live status and a try-it form |
| POST | `/auth/register`, `/auth/login` | no | bcrypt, returns a JWT (1 hour) |
| POST | `/links` | yes | body: `url`, optional `alias`, optional `expiresAt` |
| GET | `/:code` | no | 302 redirect, 404 if missing, 410 if expired |
| GET | `/links?page=&limit=` | yes | your links, paginated |
| GET | `/links/:code/stats?days=` | yes, owner only | total clicks and clicks per day |
| DELETE | `/links/:code` | yes, owner only | also clears the cache entry |
| GET | `/health` | no | checks Postgres and Redis |

## Architecture

```mermaid
flowchart LR
  C[Client] --> E[Express app]
  E -->|rate limit counters| R[(Redis)]
  E -->|cache-aside lookup| R
  E -->|cache miss, auth, writes, stats| P[(PostgreSQL)]
  E -.->|async click insert| P
```

Request path for `GET /:code`: rate limiter (Redis) -> Redis lookup -> on a miss, Postgres lookup and write back to Redis -> 302 redirect. The click is logged after the redirect is sent, without waiting for it.

## Design decisions

**Code generation.** Each code is 7 random base62 characters from `crypto.randomInt` (62^7 is about 3.5 trillion combinations). On a unique-constraint violation the insert is retried, up to 5 times. I did not use base62 of the sequential id, because that makes every link enumerable: anyone could walk through all codes. Uniqueness is enforced by the database's `UNIQUE` constraint, not by a check-then-insert, which would have a race condition.

**Cache strategy.** Redirects use a cache-aside pattern. The key is `link:{code}` with a 1 hour TTL, capped at the link's expiry time so an expired link is never served from cache. Unknown codes are cached for 60 seconds with a marker value, so repeated requests for a bad code cannot hammer the database. The key is deleted when a link is deleted, and also when one is created, to clear any cached "not found". If Redis is down, redirects fall back to Postgres, so the cache is an optimization and not a dependency.

**Async click logging.** The redirect does not wait for the click insert. The insert runs in the background and its errors are caught and logged, so analytics can never slow down or break a redirect. The trade-off is that a crash right after a redirect can lose a click, which is acceptable for analytics. IP addresses are stored only as an HMAC-SHA256 hash with a server secret, never raw. A plain hash would be reversible by brute force, since there are only about 4 billion IPv4 addresses.

**Rate limiting.** A custom fixed-window limiter using Redis: `INCR` plus `EXPIRE ... NX` inside a `MULTI` block, so the counter can never be left without a TTL. Limits are per IP: 60 requests per minute on `/:code` and 10 per minute on `/auth/*`. Blocked requests get a `429` with a `Retry-After` header. It fails open when Redis is unavailable. The app sets `trust proxy` through an environment variable so the real client IP is used behind a hosting proxy.

**Security basics.** All queries are parameterized. Passwords use bcrypt (cost 12). Login returns the same generic error for a wrong password and an unknown email, and runs a bcrypt comparison in both cases so response time does not reveal which emails exist. JWTs are HS256 with the algorithm pinned on verification and a 1 hour expiry. Ownership is enforced inside the SQL (`WHERE code = $1 AND user_id = $2`), and a link you do not own returns 404, the same as a missing one. URLs must be http or https and cannot point at this service. Aliases are alphanumeric, and reserved names are blocked. The container runs as a non-root user, and the app refuses to start in production without its secrets.

## Testing and CI

19 integration tests (Jest and Supertest) run against real Postgres and Redis, using a separate test database. They cover register and login, duplicate aliases, URL validation, ownership checks on delete, cache hit and miss, cache invalidation, expired links, async click logging with hashed IPs, and rate limiting returning 429. GitHub Actions runs the tests against Postgres and Redis service containers, then builds the Docker image.

## Benchmark

Tool: k6, 50 virtual users for 30 seconds, hitting `GET /:code` (302 responses, redirects not followed). Environment: Docker Compose on a MacBook Air (M5) with the app, Postgres, Redis and k6 all on the same machine. The clicks table was emptied before each run, and the second run of each mode is reported. Every response was a 302 in all runs.

| | Cache off | Cache on | Change |
|---|---|---|---|
| Average latency | 5.38 ms | 4.02 ms | 25% lower |
| Median latency | 5.39 ms | 3.98 ms | 26% lower |
| p95 latency | 6.97 ms | 6.01 ms | 14% lower |
| Throughput | 9,247 req/s | 12,295 req/s | 33% higher |

The improvement is modest because Postgres runs on the same machine, so an indexed lookup is already very cheap, and because both modes still pay for a Redis round trip (rate limiter) and a Postgres insert (click log) on every request. The cache only removes the lookup query. Absolute numbers are relative to this setup, since k6 and the server share one CPU. The gap should grow when the database is on a separate network host or under heavier load.

## What I would do next

- Batch click writes: count clicks in Redis and flush them to Postgres in batches, which also removes the per-redirect insert from the benchmark above.
- Sliding-window or token-bucket rate limiting to remove the fixed-window burst at window edges.
- Keyset pagination instead of `OFFSET` for large link lists.
- A migration tool with a version table, instead of re-running idempotent SQL at startup.
- Horizontal scaling behind a load balancer (the app is stateless; state is in Postgres and Redis) and a Postgres read replica for redirect lookups.
- Fail closed on the auth rate limiter if Redis is down.
