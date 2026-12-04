"""Look a board game up on BoardGameGeek and YouTube from just its name. No AI and no API keys.

Used by serve.py (the "Add a game" form calls it). Everything here talks to
public web pages and to BoardGameGeek's own website endpoints, which are not an official API and
could change; the app copes with any failure by falling back to the manual form.

Why this is a server-side helper: BoardGameGeek and YouTube do not allow a web page to read their
answers directly (no CORS), so the page asks this local server and the server asks them.
"""
import html, json, re, time, urllib.error, urllib.parse, urllib.request

# An honest, simple identifier. (A fake full browser string is rejected by BoardGameGeek's protection.)
UA = "Mozilla/5.0 HiddenShelf/1.0 (personal collection app)"
TIMEOUT = 20
IMAGE_HOSTS = {"cf.geekdo-images.com"}
_cache = {}


def _get(url, headers=None, binary=False, ttl=600):
    hit = _cache.get(url)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        data = r.read() if binary else r.read().decode("utf-8", "replace")
        ctype = r.headers.get("Content-Type", "")
    out = (data, ctype) if binary else data
    if not binary:
        _cache[url] = (time.time(), out)
    return out


def _json(url, headers=None):
    return json.loads(_get(url, headers))


def _plain(s, limit=1500):
    s = re.sub(r"<br\s*/?>|</p>", "\n", s or "")
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\n{3,}", "\n\n", html.unescape(s)).strip()
    return (s[:limit].rsplit(" ", 1)[0] + "…") if len(s) > limit else s


# ---- BoardGameGeek ------------------------------------------------------------
class Blocked(Exception):
    """BoardGameGeek's bot protection (Cloudflare) refused the request. The message is shown in the app as is."""


def _bgg_page(url, what, instead, **kw):
    """Fetch a boardgamegeek.com page; turn a 403/429 (a "Just a moment..." check that only a real browser passes)
    into a plain message saying what still works."""
    try:
        return _get(url, **kw)
    except urllib.error.HTTPError as e:
        if e.code in (403, 429):
            raise Blocked(f"BoardGameGeek is blocking {what} from this computer right now. {instead}") from e
        raise


def collection_page(user, page=1):
    """One page (300 games) of a public BoardGameGeek collection, as the HTML BoardGameGeek itself shows.
    The page reads it with the browser's own HTML parser. (The official collection API needs a token.)"""
    user = (user or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_.\- ]{1,40}", user):
        raise ValueError("That does not look like a BoardGameGeek username.")
    page = max(1, min(int(page or 1), 30))
    url = f"https://boardgamegeek.com/collection/user/{urllib.parse.quote(user)}?pageID={page}&subtype=boardgame"
    return _bgg_page(url, "collection reads", "Use the CSV export from your BoardGameGeek collection instead, that still works.", ttl=900)


def search_games(q, n=8):
    url = "https://boardgamegeek.com/search/boardgame?" + urllib.parse.urlencode({"q": q, "nosession": 1, "showcount": n})
    d = json.loads(_bgg_page(url, "searches", "Paste the game's BoardGameGeek link instead, that still works.",
                             headers={"Accept": "application/json", "X-Requested-With": "XMLHttpRequest"}))
    found = [{"id": str(i["objectid"]), "name": i.get("name") or i.get("primaryname"), "year": i.get("yearpublished")}
             for i in d.get("items", []) if i.get("subtype", "boardgame") == "boardgame"]
    found.sort(key=lambda x: "expansion" in (x["name"] or "").lower())      # base games first, expansions after
    return found


def game_details(gid):
    gid = re.sub(r"\D", "", str(gid))
    it = _json(f"https://api.geekdo.com/api/geekitems?objecttype=thing&objectid={gid}")["item"]
    links = it.get("links", {})
    names = lambda k, n=8: [x["name"] for x in links.get(k, []) if x.get("name")][:n]
    try:
        weight = float(_json(f"https://api.geekdo.com/api/dynamicinfo?objectid={gid}&objecttype=thing")["item"]["stats"]["avgweight"])
    except Exception:
        weight = None
    num = lambda v: int(v) if str(v).isdigit() else 0
    cover = (it.get("images") or {}).get("original") or it.get("imageurl")
    out = {
        "id": gid, "name": it.get("name"), "year": it.get("yearpublished"),
        "players": [num(it.get("minplayers")), num(it.get("maxplayers"))],
        "minutes": [num(it.get("minplaytime")), num(it.get("maxplaytime"))],
        "minage": num(it.get("minage")),
        "weight": round(weight, 2) if weight else None,
        "short": _plain(it.get("short_description"), 300), "desc": _plain(it.get("description")),
        "types": names("boardgamesubdomain"), "categories": names("boardgamecategory"), "mechanisms": names("boardgamemechanic", 12),
        "designers": names("boardgamedesigner", 4), "publishers": names("boardgamepublisher", 3),
        "cover": cover, "photo": None,
    }
    try:                                      # one user photo that is not just the box
        im = _json("https://api.geekdo.com/api/images?" + urllib.parse.urlencode({
            "ajax": 1, "gallery": "all", "nosession": 1, "objecttype": "thing", "objectid": gid, "pageid": 1, "showcount": 12, "size": "thumb", "sort": "hot"}))
        for x in im.get("images", []):
            cap = (x.get("caption") or "").lower()
            if str(x.get("imageid")) == str(it.get("imageid")) or "cover" in cap or "box" in cap:
                continue
            out["photo"] = {"url": x.get("imageurl_lg") or x.get("imageurl"), "caption": _plain(x.get("caption"), 140)}
            break
    except Exception:
        pass
    return out


def fetch_image(url):
    host = urllib.parse.urlparse(url).hostname or ""
    if host not in IMAGE_HOSTS:
        raise ValueError("image host not allowed")
    data, ctype = _get(url, binary=True)
    if len(data) > 8_000_000:
        raise ValueError("image too large")
    return data, ctype or "image/jpeg"


# ---- YouTube ------------------------------------------------------------------
def _yt_search(q):
    url = "https://www.youtube.com/results?" + urllib.parse.urlencode({"search_query": q})
    h = _get(url, {"Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"})
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", h, re.S)
    if not m:
        return []
    out = []

    def walk(o):
        if isinstance(o, dict):
            v = o.get("videoRenderer")
            if v and v.get("videoId"):
                out.append({
                    "id": v["videoId"],
                    "title": "".join(r.get("text", "") for r in v.get("title", {}).get("runs", [])),
                    "channel": "".join(r.get("text", "") for r in v.get("ownerText", {}).get("runs", [])),
                    # the channel's @handle (e.g. "@shutupandsitdown"), which never changes, unlike its display name
                    "handle": next((r.get("navigationEndpoint", {}).get("browseEndpoint", {}).get("canonicalBaseUrl", "").lstrip("/").lower()
                                    for r in v.get("ownerText", {}).get("runs", []) if r.get("navigationEndpoint")), ""),
                    "length": v.get("lengthText", {}).get("simpleText", ""),
                    # YouTube says "3 months ago" (or "Streamed 2 years ago"); kept as an estimated date (1.49.0)
                    "published_at": _published_iso(v.get("publishedTimeText", {}).get("simpleText", "")),
                })
            for x in o.values():
                walk(x)
        elif isinstance(o, list):
            for x in o:
                walk(x)
    walk(json.loads(m.group(1)))
    return out


_AGE_DAYS = {"second": 1 / 86400, "minute": 1 / 1440, "hour": 1 / 24, "day": 1, "week": 7, "month": 30.44, "year": 365.25}


# YouTube writes the age long ("3 years ago") or short ("3y ago", "2mo ago"), depending on region and its own tests
_AGE_UNIT = [(r"mo|mos|months?", "month"), (r"y|yrs?|years?", "year"), (r"w|wks?|weeks?", "week"), (r"d|days?", "day"),
             (r"h|hrs?|hours?", "hour"), (r"m|mins?|minutes?", "minute"), (r"s|secs?|seconds?", "second")]


def _published_iso(text):
    """'3 months ago' or '3mo ago' -> an estimated ISO date-time (UTC), or '' if YouTube gave no age. Rounded like YouTube's own."""
    m = re.search(r"(\d+)\s*([a-z]+)\s+ago", (text or "").lower())
    if not m:
        return ""
    unit = next((u for pat, u in _AGE_UNIT if re.fullmatch(pat, m.group(2))), None)
    if not unit:
        return ""
    when = time.time() - int(m.group(1)) * _AGE_DAYS[unit] * 86400
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(when))


def _secs(t):
    parts = [int(p) for p in re.findall(r"\d+", t or "")]
    s = 0
    for p in parts:
        s = s * 60 + p
    return s if parts else 0


_words = lambda s: re.findall(r"[a-z0-9]+", s.lower())


def find_videos(name, preferred=()):
    """Return { howto: [...], review: [...] }, best first. Ranking is plain rules:
    the game's name must be in the title; your preferred channels score high; titles that say
    how to play / rules / tutorial (or review) score for their kind; very short or very long loses."""
    pref = {p.lower() for p in preferred}
    full = _words(name)
    key = [w for w in full if w not in ("the", "a", "an", "of", "and")][:3]   # title words a video must contain

    def is_pref(v):
        return v["channel"].lower() in pref or bool(v.get("handle") and v["handle"] in pref)

    def score(v, kind):
        t = " ".join(_words(v["title"]))
        if not all(w in t.split() for w in key):
            return -99
        s = 0
        if "expansion" in t and "expansion" not in full:
            s -= 4                                 # about an add-on, not the game itself
        if is_pref(v):
            s += 4                                 # a preferred channel, by display name or by @handle
        if kind == "howto":
            # rules explainers that never say "how to play", e.g. 3 Minute Board Games: "X in about 3 minutes"
            if re.search(r"how to play|learn to play|rules|tutorial|teach|in (about )?\d+ minutes|explained", t):
                s += 3
            if re.search(r"review|unboxing|top \d|playthrough|let s play", t):
                s -= 2
        else:
            if "review" in t:
                s += 3
            if re.search(r"how to play|rules|unboxing", t):
                s -= 2
        if full and all(w in t.split() for w in full):
            s += 1
        secs = _secs(v["length"])
        if secs and (secs < 120 or secs > 3600):
            s -= 2
        return s

    res = {}
    for kind, suffix in (("howto", "how to play"), ("review", "review")):
        try:
            vids = _yt_search(f"{name} board game {suffix}")
        except Exception:
            vids = []
        seen, ranked = set(), []
        taken = {x["id"] for x in res.get("howto", [])}    # a video picked as how-to is not picked again as a review
        for v in vids:
            if v["id"] in seen or v["id"] in taken:
                continue
            seen.add(v["id"])
            sc = score(v, kind)
            if sc > 0:
                ranked.append((sc, v))
        ranked.sort(key=lambda x: -x[0])
        # Every matching video from the preferred channels, best first; a channel can give several (1.48.2).
        # Only preferred channels (1.46.8, the owner's choice). How many are added is decided by the app, which knows
        # what the game already has: up to 15 per game, plus any from a channel the game has nothing from yet.
        res[kind] = [dict(v, kind=kind) for _, v in ranked if is_pref(v)]
    return res


if __name__ == "__main__":                    # quick manual check:  python lookup.py "brass birmingham"
    import sys
    q = " ".join(sys.argv[1:]) or "brass birmingham"
    c = search_games(q)
    print(c[:4])
    if c:
        g = game_details(c[0]["id"])
        print({k: g[k] for k in ("name", "year", "players", "minutes", "minage", "weight", "types", "mechanisms")})
        print(find_videos(g["name"], ["Watch It Played", "Before You Play", "The Dice Tower"]))
