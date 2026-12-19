# Hop to Camp

Getting out the door is the final boss.

[Open Hop to Camp](https://rensutherland.com/packbeforedark/) · A pixel-art camping packing checklist by [Ren Sutherland](https://rensutherland.com/).

Pack one item at a time, add your own gear, and rename your list. Switch between English and Spanish or turn on readable text. The solo list lives in your browser. Use **Share this list** to pack together on multiple devices, without making accounts.

Anyone with a guest invite can edit. Keep the separate owner link private: it can also delete the shared list. Shared links stop working after 30 days. This repository has a generic starter list only.

## Creek Hop

Finish a non-empty packing list to unlock **Creek Hop**, a fast pixel-art platformer. Hop over the creek and its walking rocks with one of seven critters. Your Camp Race choice carries over when you use the checklist's bonus link. The bonus in this repository is solo and does not require an account or a share link.

- Live checklist: <https://rensutherland.com/packbeforedark/>
- Live bonus: <https://rensutherland.com/packbeforedark/platformer.html?theme=camp>

## Camp Race

1. Use **Share this list** and open the owner link to start a Camp Race.
2. Send the guest link to the people packing with you. Pick a different racer: frog, bear, raccoon, squirrel, skunk, possum, or gecko. Each racer can be claimed once per round.
3. Pack the list together. When a racer checks off a previously unpacked item, they earn a point. Unchecking removes that credit. Already-packed items don't count when a race starts.
4. The owner can end the race without clearing the packing list. You can still use shared lists without racing.

## Run locally

- **Solo only:** From this folder run `python3 -m http.server 8000` and open <http://localhost:8000/>. This does not enable shared lists. The solo bonus can also be opened directly at <http://localhost:8000/platformer.html?theme=camp>.
- **With sharing:** Configure your own Cloudflare D1 database in `wrangler.jsonc`. Replace the placeholder database ID with your own. To make a local test database, run `npx wrangler d1 execute hop-to-camp --local --file=schema.sql`, then `npx wrangler dev` and open the path `/packbeforedark/` on the local server Wrangler prints.
- **Tests:** Run `node share.mjs && node race.mjs` from the repository root (Node.js 24 or later). Tests use in-memory SQLite, an isolated test checklist and no external services.

The self-contained UI is in `index.html`. The Worker handles only the packing-list route; D1 stores the shared items, expiry and hashed invite tokens. There are no analytics scripts in this repository.

## Upgrading a self-hosted copy

If you already ran the original schema, apply `migration-001-camp-race.sql` once before deploying this update. It adds a nullable race column while preserving lists and invites. For a local database use `npx wrangler d1 execute hop-to-camp --local --file=migration-001-camp-race.sql`; for your deployed database use `--remote` instead. A new install needs only `schema.sql`.

The standalone source includes its own generic shared-list backend, but not the portfolio analytics or the itch-host ownership integration used by the hosted site. It never connects to the author’s shared-list database.
