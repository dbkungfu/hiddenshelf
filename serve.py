#!/usr/bin/env python3
"""Hidden Shelf's small local web server:  python serve.py   then open http://localhost:8080
(start.bat on Windows does this for you.)

It serves the app's files, and it also answers the "Add a game" search: a web page is not allowed to
ask BoardGameGeek or YouTube directly, so the page asks this server and the server asks them (the same
helper reads a BoardGameGeek user's collection for "Add from a BoardGameGeek collection"). A plain
web server (python -m http.server) or a hosted copy (GitHub Pages, Netlify) has no search; the app then
falls back to typing the name yourself.

localhost counts as a secure address, so the home-screen install, offline cache and
folder linking all work. Press Ctrl+C to stop.

By default only this PC can open it. To open it from a phone or tablet on the same home Wi-Fi:
    python serve.py --lan          (or start-lan.bat)
It then prints the address to type on the other device, such as http://192.168.1.23:8080. Browsers treat
that address as not secure, so on the other device the shelf, search and Add work, but installing to the
home screen and the offline cache do not. Anyone on the same network can reach it while it runs: use it at home.

On an always-on home server (a small Linux box), run it as a service:
    python3 serve.py 8080 --server
which is --lan without opening a browser, and lets any device on the home network use Send to phone
(on a PC, only the PC itself may send). tools/package_server.py builds a package with an install script.
"""
import concurrent.futures, functools, hashlib, hmac, http.server, ipaddress, json, os, random, re, secrets, socket, socketserver, sys, time, threading, urllib.parse, webbrowser

sys.dont_write_bytecode = True                           # no __pycache__ folder inside the app folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lookup   # BoardGameGeek / YouTube lookup used by the "Add a game" form
import toplists

ROOT = os.path.dirname(os.path.abspath(__file__))        # this file sits in the app folder
ARGS = sys.argv[1:]
SERVER = "--server" in ARGS                              # always-on home server: --lan, no browser, any home device may send
LAN = SERVER or "--lan" in ARGS                          # also listen on the home network (off by default)
PORT = next((int(a) for a in ARGS if a.isdigit()), 8080)
# Server data folder (1.44.0): on a home server the shelf itself is kept here and every client syncs with it.
# --data <folder> picks it; with --server it defaults to a "data" folder beside the app folder, so app updates never touch it.
_di = ARGS.index("--data") if "--data" in ARGS else -1
DATA = os.path.abspath(ARGS[_di + 1]) if 0 <= _di < len(ARGS) - 1 else (os.path.join(os.path.dirname(ROOT), "data") if SERVER else None)
SYNC_PARTS = ("library", "covers", "gallery", "statuses", "media")
SYNC_KEEP = 5                                            # earlier versions kept per part, as <part>.json.1 (newest) to .5
_sync_lock = threading.Lock()


def _sync_state():
    try:
        with open(os.path.join(DATA, "state.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"parts": {}}


def _write_atomic(path, data):
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


# ---- game files (1.57.0): rulebooks, player aids, variants and campaigns uploaded to a game ----------------------
# Kept by the helper, not in the browser, so every device sees the same files: in <data>/files on a home server, or in
# a "data/files" folder beside the app folder on a PC. Laid out for people too: files/<Game> [id]/<Category>/<name>.
# files/index.json lists them: {"files": [{id, game, cat, name, size, type, path, added_at}]}.
FILES_DIR = os.path.join(DATA or os.path.join(os.path.dirname(ROOT), "data"), "files")
FILE_CATS = {"rulebook": "Rulebook", "aid": "Player aid", "variant": "Variant", "campaign": "Campaign"}
FILE_TYPES = {".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
FILE_MAX = 150 * 1024 * 1024
_files_lock = threading.Lock()


def _files_index():
    try:
        with open(os.path.join(FILES_DIR, "index.json"), encoding="utf-8") as f:
            return json.load(f).get("files", [])
    except (OSError, ValueError):
        return []


def _files_save(rows):
    os.makedirs(FILES_DIR, exist_ok=True)
    _write_atomic(os.path.join(FILES_DIR, "index.json"), json.dumps({"files": rows}, indent=1, ensure_ascii=False).encode("utf-8"))


def _safe_name(s, limit=80):
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", str(s or "")).strip(" .")
    return s[:limit].strip(" .") or "file"


def _looks_like(data, ext):
    head = data[:16]
    if ext == ".pdf":
        return b"%PDF" in data[:1024]
    if ext in (".jpg", ".jpeg"):
        return head[:3] == b"\xff\xd8\xff"
    if ext == ".png":
        return head[:8] == b"\x89PNG\r\n\x1a\n"
    if ext == ".webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    return False


def files_public(rows):
    return [{k: r[k] for k in ("id", "game", "cat", "name", "size", "type", "added_at") if k in r} for r in rows]


def file_add(q, data):
    """Save one uploaded file. q: game, title, cat, name, and (when restoring a backup) id and added_at. -> (code, body)"""
    game, cat, name = q.get("game", "").strip(), q.get("cat", ""), _safe_name(q.get("name", ""))
    ext = os.path.splitext(name)[1].lower()
    if not game or len(game) > 120:
        return 400, {"error": "Which game is this file for?"}
    if cat not in FILE_CATS:
        return 400, {"error": "Choose rulebook, player aid, variant or campaign."}
    if ext not in FILE_TYPES or not _looks_like(data, ext):
        return 415, {"error": f"{name} is not a PDF, JPG, PNG or WebP file."}
    with _files_lock:
        rows = _files_index()
        fid = q.get("id") or ""
        if fid and not re.fullmatch(r"[a-z0-9]{6,32}", fid):
            fid = ""
        if fid and any(r["id"] == fid for r in rows):
            return 200, {"file": files_public([r for r in rows if r["id"] == fid])[0], "existed": True}
        fid = fid or os.urandom(6).hex()
        title = _safe_name(q.get("title") or game, 60)
        folder = os.path.join(FILES_DIR, f"{title} [{_safe_name(game, 40)}]", FILE_CATS[cat])
        os.makedirs(folder, exist_ok=True)
        stem, n, target = os.path.splitext(name)[0], 1, os.path.join(folder, name)
        while os.path.exists(target):
            n += 1
            target = os.path.join(folder, f"{stem} ({n}){ext}")
        _write_atomic(target, data)
        row = {"id": fid, "game": game, "cat": cat, "name": os.path.basename(target), "size": len(data), "type": FILE_TYPES[ext],
               "path": os.path.relpath(target, FILES_DIR).replace(os.sep, "/"), "added_at": q.get("added_at") or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        rows.append(row)
        _files_save(rows)
    return 200, {"file": files_public([row])[0]}


def file_change(fid, req):
    """{'cat': ...} moves a file to another category; {'delete': true} removes it. -> (code, body)"""
    with _files_lock:
        rows = _files_index()
        row = next((r for r in rows if r["id"] == fid), None)
        if not row:
            return 404, {"error": "That file is not there any more."}
        src = os.path.join(FILES_DIR, row["path"])
        if req.get("delete"):
            try:
                os.remove(src)
            except FileNotFoundError:
                pass
            try:                                         # tidy up empty category and game folders
                os.removedirs(os.path.dirname(src))
            except OSError:
                pass
            rows = [r for r in rows if r["id"] != fid]
        elif req.get("cat") in FILE_CATS and req["cat"] != row["cat"]:
            folder = os.path.join(os.path.dirname(os.path.dirname(src)), FILE_CATS[req["cat"]])
            os.makedirs(folder, exist_ok=True)
            stem, ext = os.path.splitext(row["name"])
            n, target = 1, os.path.join(folder, row["name"])
            while os.path.exists(target):
                n += 1
                target = os.path.join(folder, f"{stem} ({n}){ext}")
            os.replace(src, target)
            try:
                os.removedirs(os.path.dirname(src))
            except OSError:
                pass
            row.update(cat=req["cat"], name=os.path.basename(target), path=os.path.relpath(target, FILES_DIR).replace(os.sep, "/"))
        else:
            return 400, {"error": "Nothing to change."}
        _files_save(rows)
    return 200, {"files": files_public(rows)}


def sync_put(part, base, data):
    """Store a new version of one part if the client had the latest one (base). Returns (ok, version)."""
    with _sync_lock:
        st = _sync_state()
        cur = st["parts"].get(part, {}).get("ver", 0)
        if base != cur:
            return False, cur
        path = os.path.join(DATA, part + ".json")
        for i in range(SYNC_KEEP, 0, -1):                 # keep the last few versions in case a client sends something wrong
            older = path if i == 1 else f"{path}.{i - 1}"
            if os.path.exists(older):
                os.replace(older, f"{path}.{i}")
        _write_atomic(path, data)
        st["parts"][part] = {"ver": cur + 1, "bytes": len(data), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        _write_atomic(os.path.join(DATA, "state.json"), json.dumps(st, indent=1).encode("utf-8"))
        return True, cur + 1


def lan_addresses():
    """This PC's addresses on the local network (for the message that says what to type on a phone)."""
    found = []
    try:                                                 # the address the PC would use to go out (sends nothing)
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        found.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        found += socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        pass
    return [a for i, a in enumerate(found) if a not in found[:i] and not a.startswith(("127.", "169.254."))]


# YouTube channels whose how-to-play videos are listed first when a game is added
# Channels whose videos are picked live in channels.json next to this file (1.47.1), by @handle only (unique and
# permanent; display names have look-alikes). Read again whenever the file changes, so editing it is enough.
# Since 1.56.0 the list can be changed in the app (menu, YouTube channels tab). Changes are written to the data folder
# when there is one (a home server: app updates replace the app folder, the data folder is kept), otherwise to the
# app's own channels.json. The app's copy is the starting list until the first change.
APP_CHANNELS = os.path.join(ROOT, "channels.json")
CHANNELS_FILE = APP_CHANNELS   # kept for older tools; see channels_path()
_channels = {"key": None, "rows": []}
_channels_lock = threading.Lock()


def _user_channels_file():
    return os.path.join(DATA, "channels.json") if DATA else APP_CHANNELS


def channels_path():
    """The file the list is read from: your changed copy if there is one, else the app's starting list."""
    mine = _user_channels_file()
    return mine if os.path.exists(mine) else APP_CHANNELS


def channel_rows():
    """[{handle, name}], as in the file. Read again whenever the file or its place changes."""
    path = channels_path()
    try:
        key = (path, os.path.getmtime(path))
        if key != _channels["key"]:
            with open(path, encoding="utf-8") as f:
                rows = json.load(f).get("channels", [])
            rows = [r if isinstance(r, dict) else {"handle": str(r), "name": str(r)} for r in rows if r]
            _channels.update(key=key, rows=[{"handle": r["handle"], "name": r.get("name") or r["handle"]} for r in rows])
    except (OSError, ValueError, KeyError) as e:
        print(f"{os.path.basename(path)} could not be read ({e}); using the last good list", flush=True)
    return _channels["rows"]


def preferred_channels():
    return [r["handle"] for r in channel_rows()]


def save_channel_rows(rows):
    path = _user_channels_file()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"channels": rows}, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)


def _handle_of(text):
    """'@WatchItPlayed', 'WatchItPlayed' or a youtube.com/@WatchItPlayed link -> '@WatchItPlayed', or '' if it is none of those."""
    t = (text or "").strip()
    m = re.search(r"youtube\.com/(@[A-Za-z0-9._-]{3,30})", t)
    if m:
        return m.group(1)
    t = t if t.startswith("@") else "@" + t
    return t if re.fullmatch(r"@[A-Za-z0-9._-]{3,30}", t) else ""


def _safe_info(vid):
    try:
        return lookup.video_info(vid)
    except Exception:
        return {}


def change_channels(req):
    """{'add': '@handle or link'} or {'remove': '@handle'}. Returns (status, body)."""
    with _channels_lock:
        rows = [dict(r) for r in channel_rows()]
        have = {r["handle"].lower() for r in rows}
        if isinstance(req.get("restore"), list):            # from a backup (1.58.0): add the ones missing, keep the rest
            added = 0
            for r in req["restore"][:500]:
                h = _handle_of(str((r or {}).get("handle", ""))) if isinstance(r, dict) else ""
                if h and h.lower() not in have:
                    rows.append({"handle": h, "name": str(r.get("name") or h)[:80]})
                    have.add(h.lower())
                    added += 1
            if added:
                save_channel_rows(rows)
                _channels["key"] = None
            return 200, {"channels": channel_rows(), "added": added}
        if req.get("remove"):
            h = str(req["remove"]).lower()
            if h not in have:
                return 404, {"error": "That channel is not on the list."}
            rows = [r for r in rows if r["handle"].lower() != h]
        elif req.get("add"):
            h = _handle_of(str(req["add"]))
            if not h:
                return 400, {"error": "Type the channel's @handle, like @WatchItPlayed, or paste its YouTube link."}
            if h.lower() in have:
                return 409, {"error": "That channel is already on the list."}
            try:
                found = lookup.channel_info(h)
            except Exception as e:
                return 502, {"error": f"Could not reach YouTube to check that channel ({str(e)[:80]}). Please try again."}
            if not found:
                return 404, {"error": f"YouTube has no channel called {h}. Check the handle on the channel's page."}
            rows.append(found)
        else:
            return 400, {"error": "Nothing to change."}
        save_channel_rows(rows)
        _channels["key"] = None
        return 200, {"channels": channel_rows()}


# ---- edit lock (1.60.0): editing needs 3 words picked from a 5 x 5 grid ----------------------------------------------
# <data>/lock.json keeps the 25 grid words, a salted PBKDF2 hash of the 3 chosen ones (order does not matter) and hashes
# of the passes handed to unlocked devices. The words themselves are never stored. Delete lock.json to remove the lock.
LOCK_PATH = os.path.join(DATA or os.path.join(os.path.dirname(ROOT), "data"), "lock.json")
LOCK_ITER = 200_000
LOCK_PASS_DAYS = 30
LOCK_FREE_TRIES = 5                                     # wrong tries before a wait; each later wrong try doubles it
_lock_lock = threading.Lock()
_lock_fails = {"n": 0, "until": 0.0}


def lock_words():
    """The word list, by group: {group: [words]}."""
    with open(os.path.join(ROOT, "words.json"), encoding="utf-8") as f:
        return json.load(f)["categories"]


def lock_fresh_grid():
    """25 words, 5 from each group, shuffled."""
    out = []
    for words in lock_words().values():
        out += random.SystemRandom().sample(words, 5)
    random.SystemRandom().shuffle(out)
    return out


def _lock_read():
    try:
        with open(LOCK_PATH, encoding="utf-8") as f:
            j = json.load(f)
        return j if j.get("hash") and len(j.get("grid", [])) == 25 else None
    except (OSError, ValueError):
        return None


def _lock_write(j):
    os.makedirs(os.path.dirname(LOCK_PATH), exist_ok=True)
    _write_atomic(LOCK_PATH, json.dumps(j, indent=1).encode("utf-8"))


def _lock_key(words, salt):
    key = "|".join(sorted(w.strip().lower() for w in words)).encode("utf-8")
    return hashlib.pbkdf2_hmac("sha256", key, bytes.fromhex(salt), LOCK_ITER).hex()


def _picked(req, key, grid):
    words = req.get(key)
    if not isinstance(words, list) or len(words) != 3:
        return None
    words = [str(w).strip().lower() for w in words]
    low = {g.lower() for g in grid}
    return words if len(set(words)) == 3 and all(w in low for w in words) else None


def _pass_hash(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _new_pass(j):
    token = secrets.token_urlsafe(24)
    now = time.time()
    passes = {h: t for h, t in (j.get("passes") or {}).items() if t > now}
    passes[_pass_hash(token)] = now + LOCK_PASS_DAYS * 86400
    j["passes"] = dict(sorted(passes.items(), key=lambda kv: kv[1])[-40:])      # the 40 newest devices
    return token


def lock_pass_ok(token):
    """No lock set, or `token` is a pass handed out by an unlock that has not run out."""
    j = _lock_read()
    if not j:
        return True
    return bool(token) and (j.get("passes") or {}).get(_pass_hash(token), 0) > time.time()


def _wait_left():
    return max(0, round(_lock_fails["until"] - time.time()))


def _check(j, words):
    """Compare in constant time; count wrong tries and make the caller wait after LOCK_FREE_TRIES of them."""
    if hmac.compare_digest(_lock_key(words, j["salt"]), j["hash"]):
        _lock_fails.update(n=0, until=0.0)
        return True
    _lock_fails["n"] += 1
    extra = _lock_fails["n"] - LOCK_FREE_TRIES
    if extra >= 0:
        _lock_fails["until"] = time.time() + min(60 * (2 ** extra), 30 * 60)
    return False


def lock_state(token, fresh=False):
    """fresh: also a new grid, for changing the words."""
    j = _lock_read()
    if not j:
        return {"set": False, "grid": lock_fresh_grid()}
    grid = list(j["grid"])
    random.SystemRandom().shuffle(grid)                 # the same 25 words, in new places every time
    out = {"set": True, "grid": grid, "valid": lock_pass_ok(token), "wait": _wait_left()}
    if fresh:
        out["fresh"] = lock_fresh_grid()
    return out


def change_lock(req, token):
    """setup {words, grid} | unlock {words} | lock {} | change {old, words, grid}. Returns (code, body)."""
    act = req.get("action")
    with _lock_lock:
        j = _lock_read()
        if act == "lock":
            if j and token:
                j.get("passes", {}).pop(_pass_hash(token), None)
                _lock_write(j)
            return 200, {"ok": True}
        if act == "setup":
            if j:
                return 409, {"error": "Editing already has a lock. Unlock it, or change the words in About."}
            grid = req.get("grid")
            known = {w.lower() for v in lock_words().values() for w in v}
            if not isinstance(grid, list) or len(grid) != 25 or len({str(g).lower() for g in grid}) != 25 or not all(str(g).lower() in known for g in grid):
                return 400, {"error": "That word grid is not right. Close this and try again."}
            words = _picked(req, "words", grid)
            if not words:
                return 400, {"error": "Pick 3 different words from the grid."}
            j = {"file_type": "hidden-shelf-lock", "schema_version": 1, "grid": [str(g) for g in grid], "salt": secrets.token_hex(16),
                 "iterations": LOCK_ITER, "set_on": time.strftime("%Y-%m-%d"), "passes": {}}
            j["hash"] = _lock_key(words, j["salt"])
            token = _new_pass(j)
            _lock_write(j)
            return 200, {"ok": True, "pass": token}
        if not j:
            return 404, {"error": "Editing has no lock yet."}
        wait = _wait_left()
        if wait:
            return 429, {"error": f"Too many tries. Wait {wait} seconds.", "wait": wait}
        if act == "unlock":
            words = _picked(req, "words", j["grid"])
            if not words or not _check(j, words):
                return 403, {"error": "Those are not the words.", "wait": _wait_left()}
            token = _new_pass(j)
            _lock_write(j)
            return 200, {"ok": True, "pass": token}
        if act == "change":
            old = _picked(req, "old", j["grid"])
            if not old or not _check(j, old):
                return 403, {"error": "Those are not your current words.", "wait": _wait_left()}
            grid = req.get("grid")
            known = {w.lower() for v in lock_words().values() for w in v}
            if not isinstance(grid, list) or len(grid) != 25 or len({str(g).lower() for g in grid}) != 25 or not all(str(g).lower() in known for g in grid):
                return 400, {"error": "That word grid is not right. Close this and try again."}
            words = _picked(req, "words", grid)
            if not words:
                return 400, {"error": "Pick 3 different words from the new grid."}
            j.update(grid=[str(g) for g in grid], salt=secrets.token_hex(16), iterations=LOCK_ITER, set_on=time.strftime("%Y-%m-%d"), passes={})
            j["hash"] = _lock_key(words, j["salt"])
            token = _new_pass(j)                             # other devices have to unlock again with the new words
            _lock_write(j)
            return 200, {"ok": True, "pass": token}
    return 400, {"error": "Nothing to do."}


# ---- the Trophy Shelf (1.62.0): top lists from the YouTube channels, kept in <data>/toplists.json. See toplists.py ----
TOPS = toplists.TopLists(os.path.join(DATA or os.path.join(os.path.dirname(ROOT), "data"), "toplists.json"))


def change_tops(req):
    """{scan:true} | {year:2019} | {hide:[ids]} | {unhide:true or [ids]} | {fav:[ids], on:bool} | {watched:[ids], unwatched:[ids], at:{id:seconds}} | {progress:{id:[seconds in, when]}} | {drop_year:2019} | {add:link} | {restore:{...}}. Returns (status, body)."""
    ids = lambda k: [str(i) for i in req[k][:300]] if isinstance(req.get(k), list) else []
    if req.get("scan") or req.get("year"):
        rows = channel_rows()
        if not rows:
            return 400, {"error": "There are no YouTube channels on the list yet. Add some in the menu, YouTube channels."}
        year = 0
        if req.get("year"):
            year = req["year"] if isinstance(req["year"], int) else 0
            if not 2006 <= year <= time.gmtime().tm_year:
                return 400, {"error": f"Type a year from 2006 to {time.gmtime().tm_year}."}
        if not TOPS.start(rows, year):
            return 409, {"error": "A search is already running. Try again when it is done."}
        return 200, {"job": TOPS.status()}
    if isinstance(req.get("restore"), dict):               # from a backup (1.64.0): adds what is missing, keeps the rest
        return 200, {"ok": True, **TOPS.restore(req["restore"])}
    if isinstance(req.get("add"), str):                    # one video by its link (1.64.0)
        return TOPS.add(req["add"][:500])
    if ids("hide"):
        TOPS.hide(ids("hide"))
    elif req.get("unhide"):
        TOPS.unhide(ids("unhide") or None)              # some of them (1.64.0), or true for all
    elif ids("fav"):
        TOPS.fav(ids("fav"), bool(req.get("on")))
    elif ids("watched") or ids("unwatched"):
        TOPS.watch(ids("watched"), ids("unwatched"), req.get("at"))
    elif isinstance(req.get("progress"), dict) and req["progress"]:
        TOPS.progress(req["progress"])
    elif isinstance(req.get("drop_year"), int):
        TOPS.drop_year(req["drop_year"])
    else:
        return 400, {"error": "Nothing to do."}
    return 200, {"ok": True}


# "Send to phone": the PC's own page hands over a backup zip, a phone on the home network fetches it.
# Kept in memory only, for HANDOFF_TTL seconds, and only the PC itself (127.0.0.1) may hand one over.
HANDOFF_TTL = 30 * 60
HANDOFF_MAX = 400 * 1024 * 1024
_handoff = {"data": None, "name": "", "at": 0.0}
_handoff_lock = threading.Lock()


def handoff_now():
    with _handoff_lock:
        if _handoff["data"] is not None and time.time() - _handoff["at"] > HANDOFF_TTL:
            _handoff.update(data=None, name="", at=0.0)
        return dict(_handoff)


class Handler(http.server.SimpleHTTPRequestHandler):
    def _sync_post(self, u):
        part = u.path.rsplit("/", 1)[-1]
        if not DATA or part not in SYNC_PARTS:
            return self._send(404, {"error": "unknown"})
        if not self._may_send():
            return self._send(403, {"error": "Only devices on the home network can change the shelf on the server."})
        if not self._edit_ok():
            return self._locked()
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0 or size > HANDOFF_MAX:
            return self._send(413, {"error": "Too big to save on the server."})
        data = self.rfile.read(size)
        try:
            head = json.loads(data[:2_000_000] if size < 2_000_000 else data)
            assert isinstance(head, dict) and head.get("file_type")
        except (ValueError, AssertionError):
            return self._send(400, {"error": "That is not a shelf file."})
        try:
            base = int(urllib.parse.parse_qs(u.query).get("base", ["-1"])[0])
        except ValueError:
            base = -1
        ok, ver = sync_put(part, base, data)
        return self._send(200 if ok else 409, {"ver": ver})

    def _from_this_pc(self):
        return self.client_address[0] in ("127.0.0.1", "::1", "::ffff:127.0.0.1")

    def _edit_ok(self):
        """Editing is not locked, or this device unlocked it (1.60.0)."""
        return lock_pass_ok(self.headers.get("X-Edit-Pass") or "")

    def _locked(self):
        return self._send(423, {"error": "Editing is locked. Unlock it with your 3 words, then try again.", "locked": True})

    def _may_send(self):
        """Who may hand over a shelf for Send to phone: the PC itself, or on a home server any device on the home network."""
        if self._from_this_pc():
            return True
        try:
            return SERVER and ipaddress.ip_address(self.client_address[0]).is_private
        except ValueError:
            return False

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        if u.path.startswith("/api/sync/"):
            return self._sync_post(u)
        if u.path == "/api/files" or u.path.startswith("/api/files/"):     # game files (1.57.0)
            if not self._may_send():
                return self._send(403, {"error": "Only this PC, or a device on the home network when this is the home server, can change game files."})
            if not self._edit_ok():
                return self._locked()
            size = int(self.headers.get("Content-Length") or 0)
            if u.path == "/api/files":
                if size <= 0:
                    return self._send(400, {"error": "That file is empty."})
                if size > FILE_MAX:
                    return self._send(413, {"error": f"That file is over {FILE_MAX // (1024 * 1024)} MB, too big to keep here."})
                q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
                code, body = file_add(q, self.rfile.read(size))
                return self._send(code, body)
            try:
                req = json.loads(self.rfile.read(size) if 0 < size < 10_000 else b"{}")
                assert isinstance(req, dict)
            except (ValueError, AssertionError):
                return self._send(400, {"error": "Nothing to change."})
            code, body = file_change(u.path.rsplit("/", 1)[-1], req)
            return self._send(code, body)
        if u.path == "/api/channels":            # add or remove a YouTube channel (1.56.0)
            if not self._may_send():
                return self._send(403, {"error": "Only this PC, or a device on the home network when this is the home server, can change the channels."})
            if not self._edit_ok():
                return self._locked()
            size = int(self.headers.get("Content-Length") or 0)
            try:
                req = json.loads(self.rfile.read(size) if 0 < size < 10_000 else b"{}")
                assert isinstance(req, dict)
            except (ValueError, AssertionError):
                return self._send(400, {"error": "Nothing to change."})
            code, body = change_channels(req)
            return self._send(code, body)
        if u.path == "/api/toplists":            # scan, find a year, hide or favourite a list (1.62.0)
            if not self._may_send():
                return self._send(403, {"error": "Only this PC, or a device on the home network when this is the home server, can change the Trophy Shelf."})
            free = self._edit_ok()
            size = int(self.headers.get("Content-Length") or 0)
            try:
                req = json.loads(self.rfile.read(size) if 0 < size < (20_000_000 if free else 100_000) else b"{}")
                assert isinstance(req, dict)
            except (ValueError, AssertionError):
                return self._send(400, {"error": "Nothing to do."})
            if not free and not (req and (set(req) <= {"fav", "on"} or set(req) <= {"watched", "unwatched", "at"} or set(req) == {"progress"})):      # favourites (1.64.4) and watched ticks (1.65.1) need no unlocking
                return self._locked()
            code, body = change_tops(req)
            return self._send(code, body)
        if u.path == "/api/lock":                # set up, unlock, lock or change the edit lock (1.60.0)
            if not self._may_send():
                return self._send(403, {"error": "Only this PC, or a device on the home network when this is the home server, can unlock editing."})
            size = int(self.headers.get("Content-Length") or 0)
            try:
                req = json.loads(self.rfile.read(size) if 0 < size < 10_000 else b"{}")
                assert isinstance(req, dict)
            except (ValueError, AssertionError):
                return self._send(400, {"error": "Nothing to do."})
            code, body = change_lock(req, self.headers.get("X-Edit-Pass") or "")
            return self._send(code, body)
        if u.path != "/api/handoff":
            return self._send(404, {"error": "unknown"})
        if not self._may_send():
            return self._send(403, {"error": "Only the PC itself can send a shelf." if not SERVER else "Only devices on the home network can send a shelf."})
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0 or size > HANDOFF_MAX:
            return self._send(413, {"error": "That backup is too big to send this way. Use Export everything instead."})
        data = self.rfile.read(size)
        name = re.sub(r"[^A-Za-z0-9_.-]", "_", urllib.parse.parse_qs(u.query).get("name", ["hidden-shelf.zip"])[0])[:80]
        with _handoff_lock:
            _handoff.update(data=data, name=name, at=time.time())
        return self._send(200, {"ok": True, "bytes": len(data), "expires_in": HANDOFF_TTL})

    def _send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if not u.path.startswith("/api/"):
            return super().do_GET()
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        try:
            if u.path == "/api/files":              # game files: all of them, or one game's (1.57.0)
                rows = _files_index()
                if q.get("game"):
                    rows = [r for r in rows if r["game"] == q["game"]]
                return self._send(200, {"files": files_public(rows), "editable": self._may_send()})
            if u.path.startswith("/api/files/"):
                row = next((r for r in _files_index() if r["id"] == u.path.rsplit("/", 1)[-1]), None)
                path = os.path.join(FILES_DIR, row["path"]) if row else ""
                if not row or not os.path.isfile(path):
                    return self._send(404, {"error": "That file is not there any more."})
                self.send_response(200)
                self.send_header("Content-Type", row["type"])
                self.send_header("Content-Length", str(os.path.getsize(path)))
                self.send_header("Content-Disposition", "inline; filename*=UTF-8''" + urllib.parse.quote(row["name"]))
                self.send_header("Cache-Control", "private, max-age=300")
                self.end_headers()
                with open(path, "rb") as f:
                    while True:
                        chunk = f.read(1 << 20)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                return
            if u.path == "/api/ytinfo":             # duration (and date) of up to 24 YouTube videos (1.58.4)
                ids = [i for i in (q.get("ids") or "").split(",") if re.fullmatch(r"[A-Za-z0-9_-]{11}", i)][:24]
                out = {}
                with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                    for vid, info in zip(ids, pool.map(lambda i: _safe_info(i), ids)):
                        if info:
                            out[vid] = info
                return self._send(200, {"videos": out})
            if u.path == "/api/channels":           # the YouTube channels videos are picked from (1.56.0)
                return self._send(200, {"channels": channel_rows(), "editable": self._may_send(), "changed": channels_path() != APP_CHANNELS})
            if u.path == "/api/toplists":           # the Trophy Shelf; ?status=1 is only how far a search has got (1.62.0)
                if q.get("status") == "1":
                    return self._send(200, {"job": TOPS.status()})
                if q.get("export") == "1":           # for Export everything (1.64.0)
                    return self._send(200, {"backup": TOPS.export()})
                if TOPS.stale() and channel_rows():
                    TOPS.start(channel_rows())       # a week old: look for new lists while the page is read
                return self._send(200, {**TOPS.view(channel_rows()), "editable": self._may_send()})
            if u.path == "/api/lock":               # is editing locked, the grid to show, and is this device's pass still good (1.60.0)
                return self._send(200, lock_state(self.headers.get("X-Edit-Pass") or "", q.get("fresh") == "1"))
            if u.path == "/api/ping":
                return self._send(200, {"lookup": True, "send": self._may_send(), "server": SERVER})
            if u.path == "/api/sync":                    # what the server holds, and the version of each part
                if not DATA:
                    return self._send(200, {"enabled": False})
                return self._send(200, {"enabled": True, "parts": _sync_state()["parts"]})
            if u.path.startswith("/api/sync/") and DATA:
                part = u.path.rsplit("/", 1)[-1]
                path = os.path.join(DATA, part + ".json")
                if part not in SYNC_PARTS or not os.path.exists(path):
                    return self._send(404, {"error": "Nothing stored for that yet."})
                with _sync_lock:
                    ver = _sync_state()["parts"].get(part, {}).get("ver", 0)
                    with open(path, "rb") as f:
                        data = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("X-Shelf-Version", str(ver))
                self.end_headers()
                self.wfile.write(data)
                return
            if u.path == "/api/lan":                     # can a phone reach this helper, and at which addresses
                return self._send(200, {"lan": LAN, "port": PORT, "addresses": lan_addresses() if LAN else [], "here": self._from_this_pc(), "server": SERVER})
            if u.path == "/api/handoff/info":
                h = handoff_now()
                ready = h["data"] is not None
                return self._send(200, {"ready": ready, "bytes": len(h["data"]) if ready else 0, "name": h["name"],
                                        "age": round(time.time() - h["at"]) if ready else 0, "expires_in": round(HANDOFF_TTL - (time.time() - h["at"])) if ready else 0})
            if u.path == "/api/handoff":
                h = handoff_now()
                if h["data"] is None:
                    return self._send(404, {"error": "Nothing is waiting. On the PC, open the menu, Backup and sync, and choose Send to phone."})
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Length", str(len(h["data"])))
                self.send_header("Content-Disposition", f'attachment; filename="{h["name"]}"')
                self.end_headers()
                self.wfile.write(h["data"])
                return
            if u.path == "/api/game":
                return self._send(200, lookup.game_details(q.get("id", "")))
            if u.path == "/api/videos":
                name = q.get("q", "").strip()[:120]
                if q.get("status") == "1":               # how far a search is (1.67.0)
                    return self._send(200, lookup.finding(name))
                return self._send(200, lookup.find_videos(name, preferred_channels(), q.get("quick") != "1"))
            if u.path == "/api/apps":                    # digital versions, companion and fan-made apps for the Apps tab (1.50.0)
                return self._send(200, lookup.find_apps(q.get("q", ""), q.get("bgg", "")))
            if u.path == "/api/videodate":               # publish date of one video, for "Add video" (1.49.8)
                return self._send(200, {"published": lookup.video_date(q.get("id", "").strip())})
            if u.path == "/api/image":
                data, ctype = lookup.fetch_image(q.get("url", ""))
                return self._send(200, data, ctype)
            return self._send(404, {"error": "unknown"})
        except Exception as e:                      # network trouble, site changed, bad input
            return self._send(502, {"error": str(e)[:200]})

    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
                      ".webmanifest": "application/manifest+json", ".woff2": "font/woff2",
                      ".svg": "image/svg+xml", ".webp": "image/webp"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    handler = functools.partial(Handler, directory=ROOT)
    if DATA:
        os.makedirs(DATA, exist_ok=True)                 # made the first time; the shelf on the server lives here
    with Server(("0.0.0.0" if LAN else "127.0.0.1", PORT), handler) as httpd:
        url = f"http://localhost:{PORT}"
        if SERVER:                                       # a service: no browser to open, just say where it is
            ips = lan_addresses()
            print(f"Hidden Shelf server on port {PORT}: " + (", ".join(f"http://{ip}:{PORT}" for ip in ips) or "address not found (run: hostname -I)"), flush=True)
            print(f"Shelf data folder: {DATA}", flush=True)
            try:
                httpd.serve_forever()
            except KeyboardInterrupt:
                print("Stopped.")
            sys.exit(0)
        print(f"Hidden Shelf is running at {url}  (Ctrl+C to stop)")
        if LAN:
            ips = lan_addresses()
            print("\nOpen from a client (phone, tablet, another computer) on the same Wi-Fi:")
            for ip in ips or ["(this PC's address could not be found; run ipconfig and use its IPv4 address)"]:
                print(f"    http://{ip}:{PORT}" if ips else f"    {ip}")
            print("If Windows asks, allow Python on Private networks. Anyone on this network can open it while it runs.")
            print("On a client the shelf, search and Add work; home-screen install and offline use need https or localhost.")
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")
