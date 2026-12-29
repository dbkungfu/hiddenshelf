"""Look a board game up on BoardGameGeek and YouTube from just its name. No AI and no API keys.

Used by serve.py (the "Add a game" form calls it). Everything here talks to
public web pages and to BoardGameGeek's own website endpoints, which are not an official API and
could change; the app copes with any failure by falling back to the manual form.

Why this is a server-side helper: BoardGameGeek and YouTube do not allow a web page to read their
answers directly (no CORS), so the page asks this local server and the server asks them.
"""
import concurrent.futures, html, json, re, threading, time, unicodedata, urllib.error, urllib.parse, urllib.request

# An honest, simple identifier. (A fake full browser string is rejected by BoardGameGeek's protection.)
UA = "Mozilla/5.0 HiddenShelf/1.0 (personal collection app)"
TIMEOUT = 20
IMAGE_HOSTS = {"cf.geekdo-images.com"}
_cache = {}


def _get(url, headers=None, binary=False, ttl=600, keep=True):
    hit = _cache.get(url)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        data = r.read() if binary else r.read().decode("utf-8", "replace")
        ctype = r.headers.get("Content-Type", "")
    out = (data, ctype) if binary else data
    if keep and not binary:
        _cache[url] = (time.time(), out)
    return out


def video_info(vid):
    """{'secs', 'published'} of one YouTube video from its watch page (1.58.4), or {} if it cannot be read."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid or ""):
        return {}
    h = _get("https://www.youtube.com/watch?v=" + vid, {"Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"}, ttl=86400)
    m = re.search(r'"lengthSeconds":"(\d+)"', h)
    d = re.search(r'"publishDate":"([0-9]{4}-[0-9]{2}-[0-9]{2})', h)
    return {k: v for k, v in (("secs", int(m.group(1)) if m else 0), ("published", d.group(1) if d else "")) if v}


def channel_info(handle):
    """{'handle', 'name'} for a YouTube channel @handle, or None if YouTube has no such channel (1.56.0)."""
    url = "https://www.youtube.com/" + urllib.parse.quote(handle)
    try:
        h = _get(url, {"Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"}, ttl=3600)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
    m = re.search(r'<meta property="og:title" content="([^"]+)"', h) or re.search(r"<title>(.*?)(?: - YouTube)?</title>", h, re.S)
    if not m:
        return None
    m2 = re.search(r'"canonicalBaseUrl":"/(@[^"]+)"', h)          # the handle as the channel writes it
    real = m2.group(1) if m2 and m2.group(1).lower() == handle.lower() else handle
    return {"handle": real, "name": html.unescape(m.group(1)).strip()}


def _json(url, headers=None):
    return json.loads(_get(url, headers))


def _plain(s, limit=1500):
    s = re.sub(r"<br\s*/?>|</p>", "\n", s or "")
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\n{3,}", "\n\n", html.unescape(s)).strip()
    return (s[:limit].rsplit(" ", 1)[0] + "…") if len(s) > limit else s


# ---- BoardGameGeek ------------------------------------------------------------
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
    return _yt_videos(h) or []


def _yt_channel(handle, q):
    """YouTube's own search inside one channel (1.67.0). Not kept in memory: a game reads one such page per channel."""
    url = "https://www.youtube.com/" + urllib.parse.quote(handle, safe="@") + "/search?" + urllib.parse.urlencode({"query": q})
    vids = _yt_videos(_get(url, {"Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"}, keep=False))
    if vids is None:
        raise ValueError("no answer")
    return vids


def _yt_videos(h):
    """The videos on a YouTube search page, or None if it is not such a page."""
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", h, re.S)
    if not m:
        return None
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
                    "secs": _secs(v.get("lengthText", {}).get("simpleText", "")),        # duration in seconds (1.58.4)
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


def video_date(vid):
    """A YouTube video's exact publish date from its page, e.g. '2024-11-05T06:00:48-08:00', or '' (1.49.8).
    Used when you paste a video yourself: YouTube's oEmbed gives the title and channel but no date."""
    if not re.fullmatch(r"[\w-]{11}", vid or ""):
        raise ValueError("That is not a YouTube video id.")
    h = _get(f"https://www.youtube.com/watch?v={vid}", {"Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"}, ttl=86400)
    for pat in (r'"publishDate":"([^"]+)"', r'"uploadDate":"([^"]+)"', r'itemprop="datePublished" content="([^"]+)"'):
        m = re.search(pat, h)
        if m:
            return m.group(1)
    return ""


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


_words = lambda s: re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower())

# After a short game name in a title, these words (or a sign, or the end) mean the video is about that game; another word
# usually makes it a different one: "Nemesis Lockdown" is not "Nemesis" (1.67.0).
_AFTER = set("""review reviews reviewed board game games boardgame boardgames how preview previews playthrough runthrough run play playing played plays
    gameplay final first quick initial thoughts impressions impression overview tutorial rules rule teach explained unboxing unboxed solo solitaire live
    prototype kickstarter gamefound the a an is are was in on by with w vs versus and or for from at to of my our your we i it this that why what when
    should does do did can will would worth best worst top good great bad vol part episode ep session round walkthrough strategy tips setup set
    learn learning video full complete two one three four player players 1 2 3 4 5 6 10 100 revisited retrospective discussion ranked comparison
    demo digital app shorts updated second tabletop card dice about after before let lets not any really still just so even""".split())
FIND_AT_ONCE, FIND_SECONDS, PER_CHANNEL = 6, 60, 3
_finding, _finding_lock = {}, threading.Lock()


def finding(name):
    """How far a video search is: {done, total} channels, for the app to show."""
    with _finding_lock:
        return dict(_finding.get(name) or {})


def _about(title, name):
    """Is a video with this title about this game, and not one whose name only starts the same?"""
    full, words = _words(name), _words(title)
    n = len(full)
    if n > 2 or not n:
        return True                                          # a long name is clear enough
    at = [i for i in range(len(words) - n + 1) if words[i:i + n] == full]
    if not at:
        return n > 1                                         # both words are there, apart
    plain = unicodedata.normalize("NFKD", title).encode("ascii", "replace").decode().lower()
    rests = [plain[m.end():] for m in re.finditer(r"(?<![a-z0-9])" + r"[^a-z0-9]+".join(map(re.escape, full)) + r"(?![a-z0-9])", plain)]
    # a colon or a space goes on with the name; any other sign ends it
    return any(not (m := re.match(r"[\s:]*([a-z0-9]+)", r)) or m.group(1) in _AFTER for r in rests) or not rests


def find_videos(name, preferred=(), deep=True):
    """Return { howto: [...], review: [...] }, best first. Ranking is plain rules:
    the game's name must be in the title; your preferred channels score high; titles that say
    how to play / rules / tutorial (or review) score for their kind; very short or very long loses.
    deep (1.67.0): YouTube's first page is mostly other channels, so each preferred channel it has nothing from is
    then searched by itself. `skipped` counts the channels that gave no answer."""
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
        # what the game already has: up to 30 per game (VIDEO_LIMIT in media.js), plus any from a channel the game has nothing from yet.
        res[kind] = [dict(v, kind=kind) for _, v in ranked if is_pref(v)]
    if not deep:
        return res

    known = {v["handle"] for vids in res.values() for v in vids} | {v["channel"].lower() for vids in res.values() for v in vids}
    left = [h for h in dict.fromkeys(preferred) if h.startswith("@") and h.lower() not in known]
    seen = {v["id"] for vids in res.values() for v in vids}
    lost, stop, until = [], threading.Event(), time.time() + FIND_SECONDS

    def one(handle):
        found = None
        if not stop.is_set() and time.time() < until:
            for again in (True, False):                      # one slow answer is no reason to miss a channel
                try:
                    found = _yt_channel(handle, name)
                    break
                except urllib.error.HTTPError as e:
                    if e.code == 429:                        # YouTube asks us to slow down: leave the rest for next time
                        stop.set()
                    break
                except Exception:
                    if not again or time.time() > until:
                        break
        with _finding_lock:
            if name in _finding:
                _finding[name]["done"] += 1
        if found is None:
            lost.append(handle)
            return []
        best = []
        for v in found:
            v = dict(v, handle=v["handle"] or handle.lower(), channel=v["channel"] or handle)
            pts = {k: score(v, k) + (0 if is_pref(v) else 4) for k in ("howto", "review")}
            kind = "howto" if pts["howto"] > pts["review"] else "review"
            if pts[kind] > 0 and _about(v["title"], name):
                best.append((pts[kind], dict(v, kind=kind)))
        best.sort(key=lambda x: -x[0])
        return best[:PER_CHANNEL]

    with _finding_lock:
        _finding[name] = {"done": 0, "total": len(left)}
    try:
        with concurrent.futures.ThreadPoolExecutor(FIND_AT_ONCE) as pool:
            more = [x for part in pool.map(one, left) for x in part]
    finally:
        with _finding_lock:
            _finding.pop(name, None)
    for _, v in sorted(more, key=lambda x: -x[0]):
        if v["id"] not in seen:
            seen.add(v["id"])
            res[v["kind"]].append(v)
    return {**res, "skipped": len(lost)}


if __name__ == "__main__":                    # quick manual check:  python lookup.py 224517
    import sys
    gid = (sys.argv[1:] or ["224517"])[0]         # a BoardGameGeek game id, e.g. 224517 (Brass: Birmingham)
    if True:
        g = game_details(gid)
        print({k: g[k] for k in ("name", "year", "players", "minutes", "minage", "weight", "types", "mechanisms")})
        print(find_videos(g["name"], ["Watch It Played", "Before You Play", "The Dice Tower"]))


# ---- digital versions, companion apps and fan-made versions (1.50.0) --------------------------------------
# Used by the Apps tab's "Find apps". Every source is tried on its own; one that fails or has changed is
# skipped and named in "errors", so the others still come back. Nothing here is added to the shelf by itself:
# the page shows the results as suggestions and you add the ones you want.
import unicodedata

_NORM = lambda s: re.sub(r"[^a-z0-9]+", "", unicodedata.normalize("NFKD", (s or "").replace("&", " and ")).encode("ascii", "ignore").decode().lower())
_BGG_PLATFORM = {                       # BGG family "Digital Implementations: <name>" -> the Apps tab's kind
    "board game arena": "bga", "steam": "steam", "apple app store": "ios", "google play": "android",
    "tabletop simulator mod (tts)": "tts", "tabletopia": "tabletopia", "yucata": "web", "boiteajeux": "web",
}


# How you use a link (1.51.0): "digital" plays without the physical game; "companion" is used with it (a required app,
# a scorer, tracker, solver, card database...). Kept in step with media.guessUse() in the app.
_DIGITAL_STRONG = re.compile(r"clone|implementation|digital (version|adaptation)|play(ed)? online|online (version|game)|ai opponent|vs\.? ai|multiplayer|single.?player", re.I)
_COMPANION = re.compile(r"scor(e|ing)|counter|\btrack|companion|helper|assistant|player ?aid|reference|gallery|timer|scenario|campaign|solver|database|\bdb\b|creator|generator|randomi[sz]er|viewer|rules? (reference|helper)|setup|calculator|journal|narrat|soundtrack|print", re.I)
_ALWAYS_DIGITAL = {"bga", "steam", "tts", "tabletopia", "vgg"}


def _use(kind, text, hybrid=False, official=False):
    if kind in _ALWAYS_DIGITAL:
        return "digital"
    if _DIGITAL_STRONG.search(text or ""):
        return "digital"
    if (hybrid and official) or _COMPANION.search(text or ""):
        return "companion"
    return "digital"


def _bgg_digital(bgg):
    """What BoardGameGeek says: its 'Digital Implementations' tags, whether the game needs an app, and its linked
    digital versions on VideoGameGeek (with their platforms)."""
    it = _json(f"https://api.geekdo.com/api/geekitems?objecttype=thing&objectid={bgg}")["item"]
    links = it.get("links", {})
    fams = [x.get("name", "") for x in links.get("boardgamefamily", [])]
    platforms = [f.split(":", 1)[1].strip() for f in fams if f.startswith("Digital Implementations:")]
    hybrid = [f.split(":", 1)[1].strip() for f in fams if f.startswith("Components:") and re.search(r"\bapp\b|digital hybrid", f, re.I)]
    digital = []
    for v in links.get("videogamebg", [])[:3]:
        try:
            vi = _json(f"https://api.geekdo.com/api/geekitems?objecttype=thing&objectid={v['objectid']}")["item"]
            plats = [x.get("name") for x in (vi.get("links") or {}).get("videogameplatform", [])]
            digital.append({"title": vi.get("name") or v.get("name"), "url": "https://videogamegeek.com" + (vi.get("href") or f"/videogame/{v['objectid']}"),
                            "platforms": plats, "year": (vi.get("releasedate") or "")[:4]})
        except Exception:
            digital.append({"title": v.get("name"), "url": f"https://videogamegeek.com/videogame/{v['objectid']}", "platforms": [], "year": ""})
    return {"platforms": platforms, "hybrid": hybrid, "digital": digital}


def _bga(title, bgg):
    """Board Game Arena: its own game list carries each game's BGG id, so the match is exact when we know the id."""
    h = _get("https://en.boardgamearena.com/gamelist?section=all", {"Accept-Language": "en-US,en;q=0.9"}, ttl=86400)
    want = _NORM(title)
    for m in re.finditer(r'\{"id":\d+,"name":"([a-z0-9]+)","display_name_en":"((?:[^"\\]|\\.)*)".*?"bgg_id":(null|\d+)', h):
        slug, name, gid = m.group(1), json.loads(f'"{m.group(2)}"'), m.group(3)
        if (bgg and gid == str(bgg)) or (_NORM(name) == want):
            return [{"kind": "bga", "title": name, "url": f"https://boardgamearena.com/gamepanel?game={slug}",
                     "note": "Play online in a browser", "sure": bool(bgg and gid == str(bgg))}]
    return []


def _steam(title, bgg_says):
    j = _json("https://store.steampowered.com/api/storesearch/?" + urllib.parse.urlencode({"term": title, "l": "english", "cc": "US"}))
    want, out = _NORM(title), []
    for x in j.get("items", []):
        n = _NORM(x.get("name"))
        if x.get("type") == "app" and (n == want or n.startswith(want)):
            out.append({"kind": "steam", "title": x.get("name"), "url": f"https://store.steampowered.com/app/{x.get('id')}/",
                        "note": "PC / Mac game on Steam", "sure": n == want and bgg_says})
    return out[:2]


def _appstore(title, bgg_says):
    j = _json("https://itunes.apple.com/search?" + urllib.parse.urlencode({"term": title, "entity": "software", "limit": 15, "country": "us"}))
    want, out = _NORM(title), []
    for x in j.get("results", []):
        n = _NORM(x.get("trackName"))
        genres = " ".join([x.get("primaryGenreName") or ""] + (x.get("genres") or [])).lower()
        # a game or a board-game companion; "I Love Jaipur City" (Travel) and the like are left out
        if want and want in n and ((n == want and bgg_says) or "game" in genres or re.search(r"board ?game|card game|companion app|tabletop", (x.get("trackName") or "") + " " + (x.get("description") or "")[:400], re.I)):
            out.append({"kind": "ios", "title": x.get("trackName"), "url": (x.get("trackViewUrl") or "").split("?")[0],
                        "note": " · ".join(filter(None, [x.get("artistName"), x.get("primaryGenreName")])), "sure": n == want and bgg_says,
                        "_text": f"{x.get('trackName')} {(x.get('description') or '')[:300]}", "_official": n.startswith(want)})
    return out[:3]


def _github(title):
    """Fan-made versions. GitHub allows about 10 searches a minute without signing in; a run over many games waits between them."""
    q = f'"{title}" in:name,description'
    j = _json("https://api.github.com/search/repositories?" + urllib.parse.urlencode({"q": q, "sort": "stars", "order": "desc", "per_page": 10}),
              {"Accept": "application/vnd.github+json"})
    want, out = _NORM(title), []
    for x in j.get("items", []):
        text = _NORM(f"{x.get('name')} {x.get('description') or ''}")
        # must name the game and be about a game (a clone, an AI, a scorer...), not a city or a person of that name
        if want not in text or x.get("fork") or not re.search(r"game|board|card|dice|tabletop|clone|solitaire|scor|implementation|mod\b", f"{x.get('name')} {x.get('description') or ''}", re.I):
            continue
        out.append({"kind": "fan", "title": x.get("full_name"), "url": x.get("html_url"), "_text": f"{x.get('name')} {x.get('description') or ''}",
                    "note": " · ".join(filter(None, [f"★ {x.get('stargazers_count', 0)}", (x.get("language") or ""), _plain(x.get("description") or "", 120)])), "sure": False})
    return out[:4]


def find_apps(title, bgg=""):
    """{ bgg: {platforms, hybrid, digital} | null, found: [{kind, title, url, note, sure}], search: [{kind, title, url}], errors: [..] }"""
    title = (title or "").strip()[:120]
    bgg = re.sub(r"\D", "", str(bgg or ""))
    out, found, errors = {"bgg": None}, [], []
    if bgg:
        try:
            out["bgg"] = _bgg_digital(bgg)
        except Exception as e:
            errors.append(f"BoardGameGeek: {str(e)[:80]}")
    plats = {_BGG_PLATFORM.get(p.lower(), "web") for p in (out["bgg"] or {}).get("platforms", [])}
    for name, fn in (("Board Game Arena", lambda: _bga(title, bgg)), ("Steam", lambda: _steam(title, "steam" in plats)),
                     ("App Store", lambda: _appstore(title, "ios" in plats)), ("GitHub", lambda: _github(title))):
        try:
            found += fn()
        except Exception as e:
            errors.append(f"{name}: {str(e)[:80]}")
    for d in (out["bgg"] or {}).get("digital", []):
        found.append({"kind": "vgg", "title": d["title"], "url": d["url"], "sure": True,
                      "note": "Digital version on VideoGameGeek" + (f" ({', '.join(d['platforms'])})" if d["platforms"] else "")})
    hybrid = bool((out["bgg"] or {}).get("hybrid"))
    for x in found:                          # play digitally, or use with the physical game (1.51.0)
        x["use"] = _use(x["kind"], x.pop("_text", x.get("title", "") + " " + x.get("note", "")), hybrid, x.pop("_official", False))
    q = urllib.parse.quote(title)
    search = []                              # stores without a usable search for us: a link you can open yourself
    if "android" in plats:
        search.append({"kind": "android", "title": "Search Google Play", "url": f"https://play.google.com/store/search?q={q}&c=apps"})
    if "tts" in plats:
        search.append({"kind": "tts", "title": "Search Tabletop Simulator mods", "url": f"https://steamcommunity.com/workshop/browse/?appid=286160&searchtext={q}"})
    if "tabletopia" in plats:
        search.append({"kind": "tabletopia", "title": "Search Tabletopia", "url": f"https://tabletopia.com/games?query={q}"})
    out.update(found=found, search=search, errors=errors)
    return out
