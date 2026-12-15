# Poker Party

Multiplayer 3D Texas Hold'em in the browser for 2 to 8 players, on desktop and phone. One player hosts, friends join with a 4-letter code. Play money only.

## Run it

```bash
cd /Volumes/Work/OneBanc/Personal/Poker
npm install      # first time only
npm start        # http://localhost:3000
```

Friends on the same Wi-Fi open `http://<your-mac-ip>:3000`.
To try it alone, create a table and add a computer player: `node tools/bot.js CODE Bot`.
Tests: `npm test`.

## Your cards

Your two cards are dealt face down. Tap a card (the big pair at the bottom of the screen) to flip it, tap again to put it back.
Only your screen changes. **Space** flips both, **1** / **2** flip one. They turn back down when you switch tabs.

## Host settings

Starting chips, small and big blind, blinds doubling every 5/10/20 hands, no limit or pot limit, turn timer (off/15/30/60 s),
automatic next hand, buy-backs, deck style and table colour. The host can refill broke players and return to the lobby.

## Fun

Tap another player's name to throw something at them. The 😀 button sends a reaction. There is table chat too.

## Layout

- `server/`: `poker.js` (deck, hand ranking, side pots), `game.js` (rooms, betting, chat), `index.js` (static files + websocket)
- `public/`: three.js client (`scene.js` 3D table, `main.js` UI, `cards.js` card faces, `audio.js` sounds)
- Deploy: `render.yaml` (free Render web service). Rooms live in memory, so run one instance.

Other players' cards are never sent to your browser until the showdown.
