# Roll a Weapon

A browser action game where every run starts with a weapon roll. Play the story campaign or open **PVP Arena** from the world map to create or join an online lobby.

## Story game

Open `index.html` in a browser, sign in or create a local browser account, then travel from the world map. Story accounts are stored in that browser and are separate from online PvP lobbies.

## Online PvP

PvP uses a small Node.js WebSocket server; the static itch.io game page cannot host multiplayer rooms by itself. Each lobby accepts up to three players and gets a random five-digit party code. Save the server address once on each device; after that, players can share and enter only the party code. Normal mode is three rounds with a new weapon roll each round. Custom mode lets the host choose player health, a weapon pool, and either a duel or a co-op boss fight.

### Run the server locally

1. Install Node.js 20 or newer.
2. Run `npm install` and `npm start` in this repository.
3. Serve the repository with `python3 -m http.server 8000`.
4. Open `http://localhost:8000` and enter `ws://localhost:10000/pvp` in **PVP Arena → Multiplayer server address**.

### Deploy the PvP server on Render

1. Create a Render account and connect this GitHub repository.
2. Create a Blueprint deployment from `render.yaml`; Render will deploy the `roll-a-weapon-pvp` Web Service.
3. Copy the service's HTTPS hostname, use it in the game's server field as `wss://<your-service>.onrender.com/pvp`, then save it on each device.

The free Render plan is suitable for testing, not reliable always-on play: free services can sleep after 15 minutes without traffic and take about a minute to wake. Lobby state is kept in server memory, so a restart or sleep clears active rooms. Use a paid always-on service for dependable matches. The default origin allowlist supports itch.io, GitHub Pages, and localhost; configure `ALLOWED_ORIGINS` with comma-separated hostnames if you use a custom domain.

## Checks

Run `npm test` to exercise lobby capacity and codes, normal-round setup, custom boss settings, and the server health endpoint.
