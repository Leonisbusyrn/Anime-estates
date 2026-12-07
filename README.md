# Anime Estates

A property-trading board game for 2–4 friends, played online in the browser. No accounts: the host creates a room, shares the link, friends type their name and join.

## House rules
- Passing GO pays the full $200 salary, and the bank adds $25 to the Parking pot.
- Landing on Parking wins the whole pot.
- The game ends after 50 rounds (configurable); the richest player by net worth wins.
- Optional auctions for skipped properties, and a configurable jail limit (default 2 tries).

## How it works
Static site (`index.html`, `css/`, `js/`). The host's browser runs the game rules (`js/engine.js`) and syncs state to friends peer-to-peer via PeerJS (`js/vendor/peerjs.min.js`, MIT). Nothing is stored on a server.

Add `?local` to the URL to test with several tabs in one browser.

Run the rules simulation: `node test/sim.js 500`
