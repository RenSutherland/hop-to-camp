# Hop to Camp

Getting out the door is the final boss.

[Open Hop to Camp](https://rensutherland.com/packbeforedark/) · A pixel-art camping packing checklist by [Ren Sutherland](https://rensutherland.com/).

Pack one item at a time, add your own gear, and rename your list. Switch between English and Spanish or turn on readable text. The solo list lives in your browser. Use **Share this list** to pack together on multiple devices, without making accounts.

Anyone with a guest invite can edit. Keep the separate owner link private: it can also delete the shared list. Shared links stop working after 30 days. This repository has a generic starter list only.

## Run locally

- **Solo only:** From this folder run `python3 -m http.server 8000` and open <http://localhost:8000/>. This does not enable shared lists.
- **With sharing:** Configure your own Cloudflare D1 database in `wrangler.jsonc`. Replace the placeholder database ID with your own. To make a local test database, run `npx wrangler d1 execute hop-to-camp --local --file=schema.sql`, then `npx wrangler dev` and open the path `/packbeforedark/` on the local server Wrangler prints.
- **Tests:** Run `node share.mjs` from the repository root (Node.js 24 or later). Tests use in-memory SQLite, an isolated test checklist and no external services.

The self-contained UI is in `index.html`. The Worker handles only the packing-list route; D1 stores the shared items, expiry and hashed invite tokens. There are no analytics scripts in this repository.
