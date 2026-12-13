# Card Benefits

Tell the app which credit cards you carry, then ask it things like *“I’m renting a car in Italy, which card should I use?”* It picks the card, explains why, and lists the practical steps to take (for example: decline the rental company’s insurance and charge the whole rental to the card).

It is a web app that installs on your phone’s home screen. It updates itself over the internet, so there is nothing to re-download.

## Using it

- **Add cards:** *My cards* → *Scan a card* (photograph the front, covering the number) or search the list.
- **Ask:** type a plain-English question, or tap a suggestion.
- **Install:** iPhone: Share → *Add to Home Screen*. Android: menu → *Install app*.

Your wallet is stored only on your device and holds card **names**, never numbers.

### Card photos
- **Without a Claude key:** the photo is read on your phone (OCR). It never leaves the device.
- **With a Claude key** (Settings): Claude vision recognises the card more reliably. Only the top half of the photo is sent, it is not stored, and the prompt tells Claude to ignore numbers. You always confirm the match before anything is added.

### Optional: free-form questions
Paste an Anthropic API key in *Settings*. Questions then also get a written answer from Claude, grounded in your cards’ data. The key stays in your device’s storage.

## How it stays up to date

1. **The app** is plain HTML/JS, deployed by GitHub Pages on every push to `main`. A service worker fetches the newest version whenever you’re online and falls back to the last copy offline.
2. **The benefit data** lives in `data/cards.json`, separate from the code.
3. **Every Monday** the *Update benefits* workflow asks Claude (with web search and page fetch) to re-verify each stale card against the issuer’s official pages. Each card is validated, stamped with a *verified* date and source links, and diffed against the old entry.
   - Safe changes go straight to `main`, and the app redeploys.
   - Risky changes (annual fee change, a removed benefit, a lower earn rate) open a **pull request** for you to approve.
4. **New cards:** add a card’s name on its own line in `data/wanted_cards.txt` (you can do it from the GitHub mobile site). The next update researches and adds it.

Data in the repo starts as unverified seed data (the app marks it as such). Run the update once to replace it with sourced data.

## One-time setup

1. **Pages:** repo *Settings → Pages → Source: GitHub Actions*.
2. **API key for the updater:** *Settings → Secrets and variables → Actions → New repository secret* named `ANTHROPIC_API_KEY`.
3. **Allow pull requests:** *Settings → Actions → General → Workflow permissions →* tick *Allow GitHub Actions to create and approve pull requests*.
4. **First run:** *Actions → Update benefits → Run workflow* with `cards` = `all`.
5. Open `https://<your-username>.github.io/Card-Benefits/` on your phone and add it to your home screen.

Optional: set a repository variable `CLAUDE_MODEL` to change the model the updater uses (default `claude-opus-5-5`).

## Development

```
npm ci
npm test                 # validates data/cards.json and runs the engine tests
python3 -m http.server   # then open http://localhost:8000
node scripts/update_benefits.mjs --dry-run   # needs ANTHROPIC_API_KEY
```

- `engine.js` turns a question into situations (car rental, hotel, dining…) and scores each card by coverage strength and earn rate.
- `data/playbooks.json` holds general tips per situation.
- Coverage varies by card version, country and claim. Always confirm in the card’s Guide to Benefits.
