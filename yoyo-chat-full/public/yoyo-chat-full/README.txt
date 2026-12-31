YoYo Chat - Cloudflare full system
==================================

1) Create D1 database named yoyo-db in Cloudflare.
2) Run schema.sql in the D1 console.
3) Put the database_id in wrangler.toml.
4) Deploy: npx wrangler deploy
   Or upload worker.js as a Worker and the public folder as static assets.
5) Open the site, create account from login page, then chat.

Files:
- worker.js       API + serves the site
- schema.sql      D1 tables: users, sessions, messages, push_subscriptions
- wrangler.toml   Cloudflare config
- public/         index, login, chat, style, script, manifest, sw, yoyo.png
