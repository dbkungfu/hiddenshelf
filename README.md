# Hidden Shelf

**A private home for your board game collection.** Keep track of the games you own, sold or gave away, and browse them on a shelf that looks like the real thing.

**Demo:** <https://dbkungfu.github.io/hiddenshelf/>. Click **Sample board games (23)** to try it. The demo is a plain web page without the helper, so **Add a game**, **Find videos**, **Find apps** and syncing between devices are not there, and anything you change stays only in your own browser. To use it for real, host it yourself (see below).

![Pick a game and its page flips open from where it sits, then a band of gold light wipes it away in a drift of star dust](docs/hidden-shelf-demo.gif)

## What it does

- Shows your games as a 3D carousel, a wall of covers, or a cube shelf.
- Marks each game as Owned, Sold, Given away or Wish list, gives it your own 1 to 5 stars, and tracks the plays. You can filter and sort by your rating.
- Gives every game its own page, styled like a rulebook, with how to play, videos, apps, photos and similar games.
- Shows **similar games you own** on every game page, with their box covers: *Plays like* (the closest matches by BoardGameGeek mechanisms, weight, players and length, worked out live from your current shelf, games you added included) and *Same feel* (hand-picked games that feel alike).
- Lists a game's **apps and digital versions** on its Apps tab, in two groups: **Play digitally** (Board Game Arena, Steam, full app versions, fan-made clones) and **Companion** (apps you use with the physical game, such as scorers, trackers and required apps). Paste any link yourself, or press **Find apps** to search BoardGameGeek, Board Game Arena, Steam, the App Store and GitHub (for fan-made versions). One tap moves a link to the other group.
- Picks a game for you when you can't decide ("What should we play?").
- Adds a new game for you: paste its BoardGameGeek link, and it fetches the details, cover and videos (both hosting options below include this). Only games found on BoardGameGeek can be added.
- Adds games from a BoardGameGeek collection: choose the CSV you download from your collection page ("Download board games: all", you need to be logged in) or a saved collection page. Owned becomes Owned (also For Trade and Preordered), Prev. Owned becomes Owned on the Cull list, and Want to Play, Want to Buy and Wishlist become Wish. BoardGameGeek's 1 to 10 rating becomes your 1 to 5 stars (1-2 is one star, 9-10 is five) and the play count comes along. Games already on your shelf are never changed, except that a missing rating or play count is filled in.
- Runs on your own Windows PC or home Linux server. No account, no cloud, and your data stays at home.

## Screenshots

Click a picture to see it larger.

<table>
  <tr>
    <td align="center"><a href="docs/carousel.jpg"><img src="docs/carousel.jpg" alt="The carousel of box covers"></a><br>Carousel</td>
    <td align="center"><a href="docs/wall.jpg"><img src="docs/wall.jpg" alt="The wall of covers"></a><br>Wall</td>
    <td align="center"><a href="docs/shelf.jpg"><img src="docs/shelf.jpg" alt="The cube shelf"></a><br>Shelf</td>
    <td align="center"><a href="docs/game-page.jpg"><img src="docs/game-page.jpg" alt="A game page, styled as a rulebook page"></a><br>Game page</td>
  </tr>
</table>

## Using it

- **How to use.** The "..." button at the top right has a "How to use" window, and so does the empty shelf.
- **Where your data lives.** On a Windows PC, your shelf is saved in the browser you use it in. On a Linux server, the server keeps the shelf and every device you open it on stays in step with it automatically.
- **Each browser keeps its own copy (Windows hosting).** A shelf set up on your PC is not on your phone until you move it: use **Send to client** (see below) or export a backup and restore it there.
- **Back up now and then.** Clearing your browser's site data wipes the shelf. Safari on iPhone can also clear a site you have not opened for about a week, unless you add it to the Home Screen. Chrome and Edge are safer. A backup file keeps everything safe.
- **Starting again.** "Reset Hidden Shelf" in the same window makes a full backup first, and only after that finishes and you type RESET does it erase everything on this device: your records, photos, videos and covers, but also every game with its details and box art, and your settings. The shelf is then truly empty. Restore the backup zip (the empty shelf has an Restore button) and everything comes back, games included. The backup zip carries the whole game library, so it also fills a blank app on another device. Backups made before version 1.33 do not hold the games, so they only bring back your records.
- **Save into a folder (optional).** In Chrome or Edge on a computer, "..." then "Link a folder" saves every change into a folder you choose, as a file you control.
- **Simple and Advanced mode.** Once your shelf has games it starts in Simple mode (view only), so a stray tap can't change anything. Tap the padlock at the top to edit. An empty shelf starts in editing mode, so you can restore a backup or add games straight away.

## Games and the first start

Hidden Shelf comes with **no games of its own**. The first time you open it, the shelf is empty and offers two buttons:

- **Sample board games (23)** loads ten recent Owned games (Magical Athlete, Tag Team, Compile: Main 1, Kabuto Sumo: Sakura Slam, SETI, DroPolter, Come Sail Away!, Sky Team, Long Shot: The Dice Game and Clank!: Catacombs), each with a rating of 3 to 5 stars so you can try the filters and the shining star on the game page. They live in the `sample/` folder. Four of them (Sky Team, Tag Team, Compile: Main 1 and Magical Athlete) also come with a few links on their Apps tab. It also adds ten games with other statuses, so every tab has something in it: 3 Sold (Regicide, In Front of the Elevators, Black Orchestra), 3 Given away (Sausage Sizzle!, Risk, Mini Rogue) and 4 on the Wishlist (Hit Z Road, Agricola: All Creatures Big and Small, Jaipur, Palm Island). Three more Owned games sit on the cull list with a reason each (War Story: Occupied France, Tzolk’in: The Mayan Calendar and Karuba).
- The sample includes all 23 box covers but no copies of BoardGameGeek gallery photos (those belong to the BGG users who took them); a game page shows its BGG photo straight from BoardGameGeek.
- **Restore a backup (.zip)** brings back your own shelf from a backup made with "Export everything". That backup carries your games, their box art and photos, and all your records, so it also fills a blank app on another device.

Your games are stored in your own browser, not in the app's files. "Reset Hidden Shelf" empties the shelf again.

## Host it yourself

Hidden Shelf is a small set of web files plus a tiny helper (`serve.py`, Python 3.8 or newer, standard library only) that serves them and searches BoardGameGeek for you. It needs no database, no sign-up and nothing to build. Pick where to run it.

Don't open `index.html` by double-clicking it: browsers won't let a page opened that way load its own files, and without the helper there is no **Add a game**.

### Windows (your own PC)

1. Download this repository: click the green **Code** button, then **Download ZIP**, and unzip it (or `git clone` it).
2. Install [Python](https://www.python.org/downloads/) and tick **Add python.exe to PATH** during the install.
3. Double-click **`start.bat`**. Hidden Shelf opens in your browser at <http://localhost:8080>. Leave the black window open while you use it; close it to stop.

**Use it from your phone on the same Wi-Fi:** double-click **`start-lan.bat`** instead. The window shows an address such as `http://192.168.1.23:8080`; open it on the phone. If Windows asks, allow Python on **Private networks**. Each device keeps its own shelf: to copy yours over, open the "..." menu on the PC, **Backup and sync**, **Send to client**, and scan the QR code with the phone. Anyone on the same network can open it while it runs, so use it at home only.

Best when the PC is on whenever you want to use the app. For a shelf that is always there and shared by every device, use a Linux server.

### Linux (an always-on home server)

A mini PC or Raspberry Pi can host Hidden Shelf for every device at home, and **keeps the shelf on the server**: every phone, tablet and computer you open it on stays in step with it. Needs Python 3.8+ and systemd (Debian, Ubuntu, Raspberry Pi OS, Fedora, Arch, Manjaro and most others).

```bash
git clone https://github.com/dbkungfu/hiddenshelf.git
cd hiddenshelf
sudo bash install-linux.sh          # or: sudo bash install-linux.sh 8090  for another port
```

The script copies the app to `/opt/hidden-shelf`, runs it as the service `hidden-shelf` under its own user (it starts at boot and restarts if it stops), and prints the address to open, such as `http://192.168.1.25:8080`. If your firewall is on, it also prints the command to let your home network in.

- **First time:** open the address on one device and restore a backup there (or load the sample). Every other device then gets the shelf by itself.
- **Sync:** changes go up within seconds; other devices pick them up when opened, or every 30 seconds while on screen. Where two devices changed the same game, the newest change wins. Changes made while the server is unreachable go up when it is back.
- **Your data:** `/opt/hidden-shelf/data`. Updates never touch it, and the server keeps the last 5 versions of each data file.
- **Update:** `git pull`, then run `sudo bash install-linux.sh` again.
- **Game files:** rulebooks, player aids, variants and campaigns you upload on a game's How to play tab are kept by the helper: in `data/files` on a home server (updates don't touch it), or in a `data/files` folder beside the app folder on a PC, one folder per game and category. Export everything includes them.
- **YouTube channels:** the videos picked for a game come only from a list of YouTube channels (by @handle). Add or remove them in the app: the menu, **YouTube channels** tab. On a home server your changes are kept in the data folder (`data/channels.json`), so updates don't undo them; the app's own `channels.json` is only the starting list.
- **Check on it:** `systemctl status hidden-shelf` and `journalctl -u hidden-shelf`.
- **Remove it:** `sudo bash install-linux.sh --uninstall` (keeps your shelf data; add `--purge` to delete that too).

There is no login: anyone on your home network can open it. Don't open its port to the internet.

**Installing to the home screen and offline use** need a secure (https) address, which these plain home addresses are not. Everything else works.

## Update

**28 December 2026 (v1.62.0):** New **Trophy Shelf** page (the cup at the top, or T): top 10s, rankings and best-of lists from your YouTube channels, on a wooden shelf for each of the last 3 years, plus the most anticipated games. Filter by topic or channel, star your **favourites**, and use **Find year** to add an older year. It needs the helper.

**28 December 2026 (v1.60.5 to v1.61.5):** The Genuine / Bootleg / Print & play stamp now sits on the bottom-left corner of a game's cover and looks hand-pressed, with patches of missing ink, while the word on it stays easy to read.

**28 December 2026 (v1.61.0 to v1.61.1):** Genuine games now get a shiny gold-foil stamp on the cover, with raised edges so it stands out on bright box art and a glint of light that sweeps across it now and then.

**28 December 2026 (v1.60.0):** Editing now has a lock. The first time you turn editing on, you choose 3 words from a grid of 25 (animals, superheroes, fruits, Greek mythology and sports); after that, turning editing on asks for those 3 words, in any order. The helper checks them, so the lock works on every device, and you can change the words in **About**. Forgot them? Delete `lock.json` in the helper's data folder.

**28 December 2026 (v1.59.0 to v1.59.1):** Each game's page now marks your copy with a small, faint rubber stamp on the corner of its title: **Genuine**, **Bootleg** or **Print & play**. Games are Genuine unless you change it with the **Copy** picker while editing the game. A new **Copy** choice in **More filters** shows only the games of one kind, in every view.

**27 December 2026 (v1.58.1 to v1.58.2):** Solo games now fly a war banner on the cover of their game page, **Official solo** or **Fan-made solo** (with "via app" when the official solo needs the publisher's app), and it makes an entrance: just after the rating star lands, the banner knocks into place on the cover's corner and its cloth unrolls with a flap.

**27 December 2026 (v1.57.4):** You can set **Playable solo** yourself on a game's page while editing, for example when you have a fan-made solo variant, or turn it off. Games you add are also marked Playable solo when BoardGameGeek lists them for 1 player.

**26 December 2026 (v1.57.0):** New **My files** section on a game's How to play tab: upload rulebooks, player aids, variants and campaigns (PDF or images), sorted by category. They are kept in the helper's folder so every device sees them, and **Export everything** now includes them.

**24 December 2026 (v1.56.0):** New **YouTube channels** tab in the menu: see the channels videos are picked from, and add or remove channels right in the app instead of editing `channels.json`. On a home server your changes are kept in the data folder, so updates don't undo them.

**6 December 2026 (v1.53.0 to v1.53.2):** The **Similar** tab is rebuilt. *Plays like* now finds the closest games you own from their BoardGameGeek mechanisms (rare and game-defining ones count more), weight, players and length, and works for games you add later too. *Same feel* keeps the hand-picked matches. Each game shows its box cover and one short line; point at it for the details. A game added without BoardGameGeek details gets a button to fetch them.

**6 December 2026 (v1.50.0 to v1.51.2):** A new **Apps** tab on every game page, between Videos and Photos. It lists digital versions, companion apps and fan-made versions of the game, grouped into *Play digitally* and *Companion*. Paste a link, or press **Find apps** (needs the helper) for suggestions from BoardGameGeek, Board Game Arena, Steam, the App Store and GitHub. A few sample games now come with app links too.

**5 December 2026 (v1.49.8):** A YouTube video you paste into **Add video** now shows how old it is, like the videos found for you. Eleven more YouTube channels were added to `channels.json`: The Discriminating Gamer, Board Game Casual, The Cardboard Herald, Man vs Meeple, True Solo Studios, Gaming Rules!, How To Teach, Peaky Boardgamer, The Rules Girl, No Pun Included and Ricky Royal.

**5 December 2026 (v1.49.5 to v1.49.7):** Display tweaks: bigger boxes and a smaller game title in the carousel, long game names on the side of the boxes made smaller so more of the name fits, and the Videos tab now comes before Photos on a game page. Solo Gaming Spotlight was added to the YouTube channels used for videos.

**5 December 2026:** Hidden Shelf won't be using the official BoardGameGeek XML API. I applied for an API token and shared the app in the BGG forums, but sadly the forum post was removed by a BGG moderator with a request not to keep promoting it, so I'm leaving it there. The "Powered by BGG" logo, which the API terms asked for, has been removed.

Nothing else changes: you can still add a game by pasting its BoardGameGeek link, or import your collection from the CSV you download from BGG. Hidden Shelf stays a free personal project, shared here for anyone who finds it useful. I'll keep adding features whenever a eureka moment strikes :)

## Free to use, not to sell

Hidden Shelf is **free for personal and non-commercial use**. You can use it, change it for yourself and share it, as long as it stays non-commercial and you keep the license with it.

You may **not** sell it, sell a copy or something built from it, include it in a paid product or service, or use it to make money.

It uses the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Please read the license for the exact terms. If you want to use it commercially, ask first.

## About

Made by **dbkungfu**: [GitHub](https://github.com/dbkungfu) and [BoardGameGeek](https://boardgamegeek.com/profile/dbkungfu).

Hidden Shelf is an independent hobby project. It is not affiliated with BoardGameGeek or GitHub. Game names, box covers and descriptions belong to their publishers and owners. The game information comes from sources such as BoardGameGeek and YouTube, and is shown only so the shelf can display your own collection. It is not covered by the license.

Fonts: [Fraunces](https://fonts.google.com/specimen/Fraunces), [Nunito](https://fonts.google.com/specimen/Nunito) and [Caveat](https://fonts.google.com/specimen/Caveat), under the SIL Open Font License.
