# Flesh & Blood — Single Player (Classic Constructed)

A zero-build-step HTML/CSS/Vanilla JS single-player Flesh and Blood TCG web application where you play Classic Constructed against a tactical heuristic AI opponent.

## Running Locally

Run the startup script to launch a local HTTP server and open the game in your browser:

```sh
./start.sh
```

You can also pass a custom port (default `8123`) or skip auto-opening the browser:

```sh
./start.sh 8080 --no-open
```

Or run Python's built-in server manually and open `http://127.0.0.1:8123`:

```sh
python3 -m http.server 8123
```

## Features

- **Classic Constructed Rules Engine** (`src/engine/gameEngine.js`):
  - Adult 40-Life / 4-Intellect Heroes, Equipment (Head/Chest/Arms/Legs), and Weapons (1H/2H).
  - Accurate **Turn 1 dual-draw rule** (both players draw up to Intellect at the end of Turn 1; active player only thereafter).
  - Pitching to pay costs (Red = 1, Yellow = 2, Blue = 3) with floating resources and End Phase deck-bottom cycling.
  - Full Combat Chain: Attack, Defend (with Dominate/Overpower restrictions), alternating Attack/Defense Reaction step, Damage & On-Hit resolution, Go Again chaining, Battleworn, Blade Break, Combo, Crush, Reprise, Runechants, and Arcane Barrier.
  - Arsenal placement and play.
- **Tactical Heuristic AI** (`src/ai/tacticalAI.js`):
  - Evaluates hand retention vs. incoming damage and on-hit threats (e.g., *Command and Conquer*, *Dawnblade*, *Crush*, *Mask of Momentum*).
  - Optimizes Go Again chains, Combo sequencing, pitch efficiency, reactions, and Arsenal selection.
- **4 Prebuilt 60-Card CC Decks** (`src/cards/cardDatabase.js`):
  - Ira, Scarlet Revenger (Ninja Kodachi Tempo)
  - Dorinthea Ironsong (Warrior Dawnblade Reprise)
  - Bravo, Showstopper (Guardian Crush & Dominate)
  - Viserai, Rune Blood (Runeblade Runechant Storm)
- **Fabrary Deck Importer** (`src/import/fabraryParser.js`, `src/cards/fullCardCatalog.js`, `server.py`):
  - Dedicated **Import from Fabrary** modal in the top navigation bar.
  - Supports Fabrary's **Copy Decklist** format (`-- Equipment & Weapons --`, `-- Deck --`, `-- Maybe Board --`), **Export to GEM / Tournament** text, CSV, set printing codes (`1HP360`, etc.), JSON exports, and Fabrary URL checks (`/api/fabrary`, with optional `FABRARY_API_KEY` env var).
  - Backed by a **4,965-card official FAB catalog + 9,403 printing codes** so imported Heroes, Weapons, Equipment, Actions, Reactions, and Instants resolve their official types, stats, keywords, rules text, and card images.
  - Visual card preview gallery, Red/Yellow/Blue pitch breakdown, automatic sideboard gear separation, Auto-Pad / Trim to 60 helpers, and one-click **Play Now (Your Deck)** or **Play vs AI**.

## Running Tests

```sh
node --test tests/engine.test.js
```
