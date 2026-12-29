"""The Trophy Shelf (1.62.0): top 10s, rankings and best-of lists from your YouTube channels.

Searches inside each channel on channels.json, keeps the videos that look like lists in <data>/toplists.json, and
hands the app a sorted view: topics worked out from the title, the year each list belongs to, and a series such as
"Top 100: 100-91 ... 10-1" as one entry. A scan runs in the background, one gentle request at a time.
serve.py owns the web side (/api/toplists); this file has no web code, so it can be tested alone.
"""
import concurrent.futures, json, os, re, threading, time, urllib.error, urllib.parse, urllib.request

import lookup

HEADERS = {"User-Agent": lookup.UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"}
PAUSE = 0.5                       # seconds between two channel searches
MIN_SECS = 180                    # shorter than this is a Short or a trailer
REFRESH_DAYS = 7
QUERIES = ("top 10", "best board games", "most anticipated games", "ranked")
YEAR_QUERIES = ("top 10 {y}", "best games {y}", "most anticipated {y}", "ranked {y}")
GIVE_UP = 8                       # this many searches failing in a row: YouTube is not answering, stop

# ---- reading a title -------------------------------------------------------------------------------------------------
_NUM = {"three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "twelve": 12,
        "fifteen": 15, "twenty": 20, "fifty": 50, "hundred": 100}
_GAMES = r"(?:board ?games?|boardgames?|card ?games?|euro ?games?|euros|war ?games?|games?|expansions?|fillers?|designers?)"
_MONTHS = (r"january|february|march|april|may|june|july|august|september|october|november|december"
           r"|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec")
_RANGE = re.compile(r"[\[(]?\s*(?:numbers?\s*|nos?\.?\s*)?#?\b(\d{1,3})\s*(?:-|\u2013|\u2014|\bto\b|\bthrough\b|\bthru\b)\s*#?(\d{1,3})\b\s*[\])]?"
                    r"(?!\s*(?:\+|-)?\s*(?:players?|hours?|hrs?|min|people|ages?|years?|p\b))", re.I)
_PART = re.compile(r"[\[(]?\s*\b(?:part|pt|episode|ep|day|vol|volume)\b\.?\s*#?(\d{1,2}|one|two|three|four|five|six)\b(?:\s*(?:of|/)\s*\d{1,2})?\s*[\])]?", re.I)

_RANKING = r"\b(?:re-?)?rank(?:ed|ings?|ening)\b|\b(?:let'?s|we) rank\b|\branks (?:his|her|their|the|all|every)\b|\btier[- ]?(?:list|rank)|\b(?:worst to best|best to worst)\b"
_STRONG = re.compile(_RANKING + r"|\btop\s*\d+\b|\banticipated\b|\bhidden gems?\b", re.I)
_LISTY = re.compile(
    r"\brank(?:ed|ing|ings|s)\b|\bunder-?rated\b|\bover-?rated\b|\bdisappoint(?:ing|ed|ments?)\b"
    rf"|\bbest\b.*\b{_GAMES}\b|\b{_GAMES}\b.*\bbest\b|\bworst\b.*\b{_GAMES}\b|\b{_GAMES}\b.*\bworst\b"
    r"|\bfavou?rites?\b.*\b(?:board|card)?games\b|\b(?:board|card)?games\b.*\bfavou?rites\b"
    rf"|\btop\b.*\b{_GAMES}\b.*\b(?:of|from|in|right now|20\d\d)\b|\bmost played\b|\b{_GAMES} of the year\b|\bgames awards?\b"
    rf"|\b{_GAMES}\b.*\b(?:getting rid of|got rid of|i'?m selling|leaving my|culling|never getting rid)\b|\bcull(?:ing|ed)?\b.*\b{_GAMES}\b"
    r"|\bgateway games\b", re.I)
_COUNT = re.compile(rf"(?<![$#\d])\b(\d{{1,3}})\s+(?!minutes?\b|mins?\b|players?\b|hours?\b|years?\b|days?\b|weeks?\b|months?\b)(?:[\w'&/+-]+\s+){{0,5}}?{_GAMES}\b", re.I)
_NOT = re.compile(r"\bplay-?through\b|\bhow to play\b|\blet'?s play\b|\bplays?\b.*\blive\b|\bunboxing\b|\bgameplay\b|\btutorial\b|\bsetup\b"
                  r"|\bcommentary\b|\bmoments\b|\bbloopers\b|\bgiveaway\b|\btrailer\b|\bstrategy (?:guide|tips)\b|\bvideo ?games?\b"
                  r"|\brules (?:overview|explained|teach)\b|\bq ?& ?a\b|#shorts\b|\bpick(?:ing)? up and deliver\b", re.I)
_NOT_WEAK = re.compile(r"\blet'?s talk\b|\btips\b|\bhaul\b|\brundown\b|\breview(?:s|ed)?\b|\bpreviews?\b|\bfirst impressions?\b|\bvs\.?\b|\bversus\b|\bpodcast\b|\binterview\b", re.I)


def plain(title):
    """The title with its number words as digits, for matching."""
    t = title.replace("\u2019", "'")
    return re.sub(r"\b(" + "|".join(_NUM) + r")\b", lambda m: str(_NUM[m.group(1).lower()]), t, flags=re.I)


def is_list(title, secs=0):
    """Does this look like a top list, a ranking or a best-of?"""
    if secs and secs < MIN_SECS:
        return False
    t = plain(title)
    if _NOT.search(t):
        return False
    if _STRONG.search(t):
        return True
    if _NOT_WEAK.search(t):
        return False
    if _LISTY.search(t):
        return True
    m = _COUNT.search(t)
    return bool(m and 3 <= int(m.group(1)) <= 300)


TOPICS = [                       # id, pattern; a video can have several
    ("anticipated", r"\banticipat|\bmost wanted\b|\bupcoming\b|\blooking forward\b|\bexcited (?:for|about)\b|\bcoming (?:soon|in|to)\b|\bhyped?\b|\bto (?:watch|look) (?:out )?for\b|\bto (?:see|check out|watch)\s*(?:@|at\b)|\bmust[- ]see\b"),
    ("alltime", r"\ball[- ]?time\b|\btop (?:2[05]|30|40|50|75|100|150|200)\b|\bgames ever\b|\bever (?:made|played)\b"),
    ("ranking", _RANKING),
    ("solo", r"\bsolo\b|\bsoloable\b|\bone[- ]player\b|\b1[- ]player\b|\bsolitaire\b"),
    ("two", r"\b(?:2|two)[- ]?players?\b|\bat (?:2|two)\b|\bfor (?:2|two)\b|\bcouples?\b|\bdate night\b|\bduel(?:l?ing)?\b|\bhead[- ]to[- ]head\b"),
    ("coop", r"\bco-?ops?\b|\bco-?operative\b"),
    ("family", r"\bfamil(?:y|ies)\b|\bkids?\b|\bchild(?:ren)?'?s?\b|\bparty\b|\bparties\b|\bsocial deduction\b|\bholiday season\b|\blarge groups?\b"),
    ("strategy", r"\bstrateg|\beuros?\b|\beurogames?\b|\bheav(?:y|ier|iest)\b|\bcomplex|\beconomic\b|\bbrain ?burn|\bwar ?games?\b|\bworker placement\b|\bengine[- ]build|\bciv(?:ili[sz]ation)?s?\b|\b(?:mid|medium)[- ]?weight\b"),
    ("gems", r"\bhidden gems?\b|\bunder-?rated\b|\boverlooked\b|\bforgotten\b|\bunder[- ]the[- ]radar\b|\bnever heard\b|\bslept on\b|\bunder ?appreciated\b|\bobscure\b|\bfallen flat\b"),
    ("worst", r"\bworst\b|\bover-?rated\b|\bdisappoint|\bhate[ds]?\b|\bregret|\bgetting rid\b|\bgot rid\b|\bcull|\bpurg(?:e|ing)\b|\bselling\b|\bleaving my\b|\bavoid\b|\bdon'?t like\b|\bdethroned\b"),
    ("beginner", r"\bbeginners?\b|\bgateway\b|\bstarters?\b|\bstart(?:ing)? (?:a|your|with)\b|\bnew (?:players|gamers|to)\b|\bnon-? ?gamers?\b|\bintroduc|\bfirst (?:board ?)?games\b|\banyone can play\b|\beasy to (?:learn|teach)\b|\bevery(?:one| collection)\b"),
    ("type", r"\bdeck[- ]?build|\bworker placement\b|\broll (?:and|&|'?n'?) ?write\b|\bflip (?:and|&) ?write\b|\btile[- ]lay|\blegacy\b|\bcampaign|\bdungeon|\btrick[- ]?tak|\barea control\b|\babstract\b|\bboss battl|\bengine[- ]build|\bwar ?games?\b|\bbluff|\bset collection\b|\btableau\b|\bdice games?\b|\bcard games?\b|\bescape room\b|\bpuzzle\b|\bmechanic|\bsocial deduction\b"),
    ("small", r"\bsmall[- ]?box\b|\btravel\b|\bpocket\b|\btiny\b|\bportable\b|\b(?:under|less than|or less|in) (?:\d+ ?(?:min|\$|dollars|bucks)|an hour)|\bquick\b|\bfast\b|\bshort\b|\bfillers?\b|\bbudget\b|\bcheap\b|\bbig[- ]box\b|\bunder \$?\d+\b|\bhour or less\b"),
    ("theme", r"\bhorror\b|\bfantasy\b|\bsci-?fi\b|\bscience fiction\b|\bspace\b|\bhistor|\bhalloween\b|\bchristmas\b|\bnature\b|\banimals?\b|\btrains?\b|\bstar wars\b|\blord of the rings\b|\bmarvel\b|\bzombies?\b|\bpirates?\b|\bfood\b|\bliterary\b|\bthem(?:e|es|ed|atic)\b|\bcozy\b|\bcosy\b|\badventure\b|\bmystery\b|\bdetective\b|\bsurvival\b"),
    ("extras", r"\bexpansions?\b|\bcomponents?\b|\bproductions?\b|\bart(?:work)?\b|\bcovers?\b|\bcrowdfund|\bkickstarter\b|\bgamefound\b|\baccessor|\bdesigners?\b|\bpublishers?\b|\bmost played\b|\binserts?\b"),
]
TOPICS = [(k, re.compile(p, re.I)) for k, p in TOPICS]
_MONTHLY = re.compile(rf"\b(?:of|in|from|during|for) (?:{_MONTHS})\b|\b(?:{_MONTHS})\.? (?:19|20)\d\d\b|\b(?:of|last|this|per) (?:the )?months?\b|\bmonthly\b|\b(?:{_MONTHS}) (?:rankings?|recap|round-?up)\b", re.I)
_BEST = re.compile(r"\bbest\b|\btop\b|\bfavou?rites?\b|\brank|\bof the year\b|\bawards?\b|\bsurprises\b", re.I)


def title_year(title, now_year):
    ys = [int(y) for y in re.findall(r"(?<![\d$])((?:19|20)\d\d)(?!\d)", title)]
    ys = [y for y in ys if 1990 <= y <= now_year + 1]
    return max(ys) if ys else 0


def topics_of(title, now_year):
    t = plain(title)
    out = [k for k, p in TOPICS if p.search(t)]
    if _MONTHLY.search(t):
        big = re.search(r"\btop (\d+)", t, re.I)
        in_brackets = re.search(rf"[(\[]\s*(?:{_MONTHS})", t, re.I)
        # "Top 10 Literary Games (May 2026)" is a themed list with a date on it, not a monthly round-up
        if not (big and int(big.group(1)) >= 10 and in_brackets) and "anticipated" not in out and "alltime" not in out:
            out.append("monthly")
    if title_year(title, now_year) and _BEST.search(t) and not {"monthly", "anticipated", "alltime"} & set(out):
        out.append("year")
    return out


def series_of(title):
    """(key, order, clean title) if the title is one part of a series, else None. Order: 100-91 comes before 90-81."""
    for m in _RANGE.finditer(title):
        a, b = int(m.group(1)), int(m.group(2))
        if 4 <= abs(a - b) <= 60 and max(a, b) <= 300 and min(a, b) % 5 == 1:       # 100-91, 20-16, 50-26
            return _series(title, m, -max(a, b))
    m = _PART.search(title)
    if m:
        n = m.group(1).lower()
        return _series(title, m, int(n) if n.isdigit() else {"one": 1, "two": 2}.get(n) or _NUM[n])
    return None


def _series(title, m, order):
    clean = title[:m.start()] + " " + title[m.end():]
    clean = re.sub(r"\b(?:the )?(?:grand )?finale\b!?", " ", clean, flags=re.I)
    if order < 0:
        clean = _PART.sub(" ", clean)                  # "(Part 3: #10-1)" says it twice
    clean = re.sub(r"[(\[]\s*[:,-]?\s*(?=[)\]]|$)", " ", clean) if clean.count("(") > clean.count(")") else clean
    clean = re.sub(r"\s*[,:-]\s+(?=\(\d{4})", " ", clean)
    clean = re.sub(r"\(\s*\)|\[\s*\]", " ", clean)
    clean = re.sub(r"\s+", " ", clean).strip()
    clean = re.sub(r"(?:\s*[-:|,\u2013\u2014#]\s*)+$", "", clean)
    clean = re.sub(r"^\s*[-:|,\u2013\u2014]\s*", "", clean)
    clean = re.sub(r"\s*([-:|\u2013\u2014])\s*(?:[-:|\u2013\u2014]\s*)+", r" \1 ", clean)
    key = " ".join(w for w in re.findall(r"[a-z0-9]+", clean.lower()) if w not in ("the", "our", "my", "board", "game", "games", "boardgames"))
    return (key, order, clean) if len(key) > 5 else None


# ---- dates -----------------------------------------------------------------------------------------------------------
def age_span(text, now):
    """'1y ago' -> the (earliest, latest) time it can mean, or None. YouTube rounds down."""
    m = re.search(r"(\d+)\s*([a-z]+)\s+ago", (text or "").lower())
    unit = m and next((u for pat, u in lookup._AGE_UNIT if re.fullmatch(pat, m.group(2))), None)
    if not unit:
        return None
    n, d = int(m.group(1)), lookup._AGE_DAYS[unit] * 86400
    slack = 86400 * (12 if unit == "year" else 3 if unit == "month" else 1)
    return now - (n + 1) * d - slack, now - n * d + slack


def _year(ts):
    return time.gmtime(ts).tm_year


# ---- YouTube ---------------------------------------------------------------------------------------------------------
def _fetch(url):
    """One page, never kept in memory: these are about a megabyte each and a scan reads hundreds."""
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=lookup.TIMEOUT) as r:
        return r.read().decode("utf-8", "replace")


def search_channel(handle, query):
    """Videos found by YouTube's own search inside one channel. Raises if the page is not a normal answer."""
    h = _fetch("https://www.youtube.com/" + urllib.parse.quote(handle, safe="@") + "/search?" + urllib.parse.urlencode({"query": query}))
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", h, re.S)
    if not m:
        raise ValueError("no data on the page")
    out, stack = [], [json.loads(m.group(1))]
    while stack:
        o = stack.pop()
        if isinstance(o, dict):
            v = o.get("videoRenderer")
            if isinstance(v, dict) and re.fullmatch(r"[\w-]{11}", str(v.get("videoId", ""))):
                out.append({"id": v["videoId"], "title": "".join(r.get("text", "") for r in v.get("title", {}).get("runs", []))[:200],
                            "secs": lookup._secs(v.get("lengthText", {}).get("simpleText", "")),
                            "age": v.get("publishedTimeText", {}).get("simpleText", "")})
            stack.extend(o.values())
        elif isinstance(o, list):
            stack.extend(o)
    return out


def exact_date(vid):
    m = re.search(r'"(?:publishDate|uploadDate)":"(\d{4}-\d\d-\d\d)', _fetch("https://www.youtube.com/watch?v=" + vid))
    return m.group(1) if m else ""


def video_id(link):
    """The id in a link to one YouTube video, or ""."""
    m = re.search(r"(?:youtu\.be/|youtube(?:-nocookie)?\.com/(?:(?:shorts|live|embed|v)/|(?:watch)?\?(?:[^#\s]*&)?v=))([\w-]{11})(?![\w-])", link.strip(), re.I | re.A)
    return m.group(1) if m else ""


def about(vid):
    """One video by its id: title, channel, length and date. Raises HTTPError when YouTube does not have it (or it is private)."""
    j = json.loads(_fetch("https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote("https://www.youtube.com/watch?v=" + vid, safe="")))
    url = urllib.parse.unquote(j.get("author_url") or "")
    m = re.search(r"youtube\.com/(@[^/?#]+|channel/[^/?#]+)", url)
    out = {"title": j["title"], "name": j.get("author_name") or "", "handle": m.group(1) if m else j.get("author_name") or "YouTube", "secs": 0, "date": ""}
    try:                                                     # length and date are on the video's own page
        page = _fetch("https://www.youtube.com/watch?v=" + vid)
        s, d = re.search(r'"lengthSeconds":"(\d+)"', page), re.search(r'"(?:publishDate|uploadDate)":"(\d{4}-\d\d-\d\d)', page)
        out.update(secs=int(s.group(1)) if s else 0, date=d.group(1) if d else "")
    except OSError:
        pass
    return out


# ---- the store -------------------------------------------------------------------------------------------------------
class TopLists:
    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        self.job = {"running": False}
        self.data = {"file_type": "hidden-shelf-toplists", "schema_version": 1, "scanned_at": 0, "years": [], "hidden": [], "favs": [], "watched": [], "seen_at": {}, "progress": {}, "videos": {}}
        try:
            with open(path, encoding="utf-8") as f:
                j = json.load(f)
            if isinstance(j.get("videos"), dict):
                self.data.update(j)
        except (OSError, ValueError):
            pass

    def _save(self):                                   # call with self.lock held
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.data, f, ensure_ascii=False)
        os.replace(tmp, self.path)

    @staticmethod
    def base_years():
        y = time.gmtime().tm_year
        return [y, y - 1, y - 2]

    def years(self):
        return sorted({*self.base_years(), *self.data["years"]}, reverse=True)

    def status(self):
        return {k: v for k, v in self.job.items()}

    def stale(self):
        return bool(self.data["scanned_at"]) and time.time() - self.data["scanned_at"] > REFRESH_DAYS * 86400

    # -- scanning
    def start(self, channels, year=0):
        """Scan every channel in the background: the usual searches, or the ones for one year. False if one is running."""
        with self.lock:
            if self.job.get("running"):
                return False
            self.job = {"running": True, "year": year, "phase": "channels", "done": 0, "total": len(channels), "now": ""}
        threading.Thread(target=self._run, args=(list(channels), year), daemon=True).start()
        return True

    def _run(self, channels, year):
        error, failed, added = "", [], 0
        try:
            error, failed, added = self._scan(channels, year)
        except Exception as e:                            # never leave the page waiting for a scan that died
            error = f"The search stopped: {e}"
        with self.lock:
            self.job = {"running": False, "year": year, "error": error, "failed": failed, "added": added, "ended": time.time()}

    def _scan(self, channels, year):
        queries = [q.format(y=year) for q in YEAR_QUERIES] if year else QUERIES
        failed, added, row = [], 0, 0
        for i, ch in enumerate(channels):
            self.job.update(done=i, now=ch["name"])
            found, ok = {}, 0
            for q in queries:
                try:
                    for v in search_channel(ch["handle"], q):
                        found[v["id"]] = v
                    ok, row = ok + 1, 0
                except Exception:
                    row += 1
                time.sleep(PAUSE)
                if row >= GIVE_UP:
                    return "YouTube stopped answering, so the search was cut short. What was found is kept; try again in an hour or so.", failed, added
            if not ok:
                failed.append(ch["name"])
            added += self._take(ch, found.values())
        self.job.update(phase="dates", done=0, total=0, now="")
        self._dates(sorted({*self.years(), *([year] if year else [])}))
        with self.lock:
            if year:
                if year not in self.base_years() and year not in self.data["years"]:
                    self.data["years"].append(year)
            elif len(failed) < len(channels):
                self.data["scanned_at"] = time.time()
            self._save()
        return "", failed, added

    def _take(self, ch, found):
        """Keep the videos that look like lists. An exact date already looked up is never lost."""
        now, new = time.time(), 0
        with self.lock:
            vids = self.data["videos"]
            for v in found:
                if not is_list(v["title"], v["secs"]):
                    continue
                span = age_span(v["age"], now)
                old = vids.get(v["id"])
                rec = {"t": v["title"], "h": ch["handle"], "n": ch["name"], "s": v["secs"], "a": old["a"] if old else int(now)}
                if old and old.get("d"):
                    rec["d"] = old["d"]
                elif old and old.get("span"):
                    rec["span"] = [max(old["span"][0], span[0]), min(old["span"][1], span[1])] if span else old["span"]
                    if rec["span"][0] > rec["span"][1]:
                        rec["span"] = old["span"]
                elif span:
                    rec["span"] = [int(span[0]), int(span[1])]
                if old and old.get("m"):
                    rec["m"] = 1                         # added by hand: it stays whatever its channel or year
                vids[v["id"]] = rec
                new += not old
            self._save()
        return new

    def _dates(self, years):
        """Look up the exact date where the age YouTube gives ("1 year ago") does not settle which year a video belongs to."""
        now_year, want = time.gmtime().tm_year, []
        with self.lock:
            for vid, r in self.data["videos"].items():
                if r.get("d") or r.get("nd") or (title_year(r["t"], now_year) and not series_of(r["t"])):
                    continue
                span = r.get("span")
                if not span:
                    want.append(vid)
                elif _year(span[0]) != _year(span[1]) and any(_year(span[0]) <= y <= _year(span[1]) for y in years):
                    want.append(vid)
        self.job.update(total=len(want))
        if not want:
            return
        misses = 0

        def one(vid):
            if misses >= GIVE_UP:
                return vid, None
            time.sleep(PAUSE)
            try:
                return vid, exact_date(vid)
            except Exception:
                return vid, None
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            for i, (vid, d) in enumerate(pool.map(one, want)):
                misses = 0 if d else misses + 1
                with self.lock:
                    r = self.data["videos"].get(vid)
                    if r is not None and d:
                        r["d"] = d
                        r.pop("span", None)
                    elif r is not None and d == "":
                        r["nd"] = 1                      # the page has no date; do not ask again
                    if i % 25 == 24:
                        self._save()
                self.job.update(done=i + 1)

    # -- changes from the app
    def add(self, link):
        """Add one video by its link (1.64.0). Its year comes from the title, or else from the date it was posted. Returns (status, body)."""
        vid = video_id(link)
        if not vid:
            return 400, {"error": "Paste a link to one YouTube video, like https://www.youtube.com/watch?v=... or https://youtu.be/..."}
        with self.lock:
            old = self.data["videos"].get(vid)
            here = old and vid not in self.data["hidden"]
        if not old:
            try:
                v = about(vid)
            except urllib.error.HTTPError as e:
                return (502, {"error": "YouTube is not answering right now. Try again later."}) if e.code == 429 or e.code >= 500 else \
                    (404, {"error": "YouTube does not have that video, or it is private."})
            except (OSError, ValueError, KeyError):
                return 502, {"error": "The helper could not reach YouTube. Try again later."}
        with self.lock:
            rec = self.data["videos"].get(vid)
            if rec is None:
                rec = {"t": v["title"][:300], "h": v["handle"][:100], "n": v["name"][:100], "s": v["secs"], "a": int(time.time())}
                if v["date"]:
                    rec["d"] = v["date"]
                self.data["videos"][vid] = rec
            rec["m"] = 1
            self.data["hidden"] = [i for i in self.data["hidden"] if i != vid]
            self._save()
            return 200, {"ok": True, "id": vid, "title": rec["t"], "year": _year_of(rec), "by": "title" if _said(rec) else "date" if _when(rec) else "", "here": bool(here)}

    def hide(self, ids):
        with self.lock:
            have = set(self.data["hidden"])
            self.data["hidden"] += [i for i in ids if i in self.data["videos"] and i not in have]
            self._save()

    def fav(self, ids, on):
        """Tag or untag a list as a favourite; a series is tagged by all its parts."""
        with self.lock:
            ids = [i for i in ids if i in self.data["videos"]]
            keep = [i for i in self.data["favs"] if i not in ids]
            self.data["favs"] = keep + ids if on else keep
            self._save()

    def watch(self, on, off=(), at=None):
        """Mark videos as watched, or not watched. Each part of a series counts by itself. at: {id: when, in seconds} for History (1.65.0)."""
        now, at = int(time.time()), at if isinstance(at, dict) else {}
        with self.lock:
            when = self.data["seen_at"]
            for i in off:
                when.pop(i, None)
            for i in on:
                t = at.get(i)
                self.data["progress"].pop(i, None)
                if i in self.data["videos"]:
                    when[i] = max(when.get(i, 0), min(int(t), now) if type(t) in (int, float) and t > 1e9 else now)
            have = [i for i in self.data["watched"] if i not in off]
            self.data["watched"] = have + [i for i in on if i in self.data["videos"] and i not in have]
            self._save()

    def progress(self, rows):
        """How far videos were watched that are not finished: {id: [seconds in, when]} (1.66.0). The newest one counts."""
        now, ok = int(time.time()), lambda v: type(v) in (int, float) and 0 < v < 1e11
        with self.lock:
            have, seen = self.data["progress"], set(self.data["watched"])
            for i, r in list(rows.items())[:2000]:
                if i in self.data["videos"] and i not in seen and isinstance(r, list) and len(r) == 2 and ok(r[0]) and ok(r[1]) and r[0] < 1e6:
                    at = min(int(r[1]), now)
                    if at >= have.get(i, [0, 0])[1]:
                        have[i] = [int(r[0]), at]
            self._save()

    def unhide(self, ids=None):
        """Put removed lists back: these, or all of them."""
        with self.lock:
            self.data["hidden"] = [i for i in self.data["hidden"] if ids and i not in ids]
            self._save()

    def drop_year(self, year):
        with self.lock:
            self.data["years"] = [y for y in self.data["years"] if y != year]
            self._save()

    # -- backups (1.64.0)
    KEPT = ("scanned_at", "years", "hidden", "favs", "watched", "seen_at", "progress", "videos")

    def export(self):
        """Everything worth keeping, for Export everything."""
        with self.lock:
            return json.loads(json.dumps({k: self.data[k] for k in self.KEPT}))

    def restore(self, b):
        """Put a backup back. Only ever adds: lists, years, favourites, ticks and hidden lists that are here already stay."""
        text = lambda v, n: v[:n] if isinstance(v, str) else ""
        num = lambda v: int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v < 1e11 else 0
        rows = b.get("videos") if isinstance(b.get("videos"), dict) else {}
        listed = lambda k: b[k] if isinstance(b.get(k), list) else []
        out = {"lists": 0, "favs": 0, "watched": 0, "hidden": 0}
        with self.lock:
            vids = self.data["videos"]
            for vid, r in list(rows.items())[:50_000]:
                if not re.fullmatch(r"[\w-]{11}", vid, re.A) or not isinstance(r, dict) or not text(r.get("t"), 1) or not text(r.get("h"), 1):
                    continue
                date = r["d"] if isinstance(r.get("d"), str) and re.fullmatch(r"\d{4}-\d\d-\d\d", r["d"], re.A) else ""
                if vid in vids:                              # known already: only an exact date can add something
                    if date and not vids[vid].get("d"):
                        vids[vid]["d"] = date
                        vids[vid].pop("span", None)
                    continue
                rec = {"t": text(r["t"], 300), "h": text(r["h"], 100), "n": text(r.get("n"), 100), "s": num(r.get("s")), "a": num(r.get("a"))}
                span = r.get("span")
                if date:
                    rec["d"] = date
                elif isinstance(span, list) and len(span) == 2 and all(map(num, span)):
                    rec["span"] = [num(span[0]), num(span[1])]
                for k in ("nd", "m"):
                    if r.get(k):
                        rec[k] = 1
                vids[vid] = rec
                out["lists"] += 1
            for k in ("favs", "watched", "hidden"):
                have = set(self.data[k])
                new = [i for i in dict.fromkeys(x for x in listed(k) if isinstance(x, str)) if i in vids and i not in have]
                self.data[k] = self.data[k] + new
                out[k] = len(new)
            seen, when = set(self.data["watched"]), self.data["seen_at"]
            for i, t in (b["seen_at"] if isinstance(b.get("seen_at"), dict) else {}).items():
                if i in seen and 1e9 < num(t) <= time.time():
                    when[i] = max(when.get(i, 0), num(t))
            for i in seen:
                self.data["progress"].pop(i, None)
            now, base = time.gmtime().tm_year, self.base_years()
            for y in listed("years"):
                if isinstance(y, int) and 2006 <= y <= now and y not in base and y not in self.data["years"]:
                    self.data["years"].append(y)
            self.data["scanned_at"] = max(self.data["scanned_at"], min(num(b.get("scanned_at")), time.time()))
            self._save()
        if isinstance(b.get("progress"), dict):
            self.progress(b["progress"])
        return out

    # -- the view
    def view(self, channels):
        """What the page draws: the lists of the years on show, series merged, newest first."""
        names = {c["handle"].lower(): c["name"] for c in channels}
        now_year = time.gmtime().tm_year
        with self.lock:
            hidden, favs = set(self.data["hidden"]), set(self.data["favs"])
            # when each was watched; ticks from before 1.65.0 have no time, only their order
            watched = {i: self.data["seen_at"].get(i) or n + 1 for n, i in enumerate(self.data["watched"])}
            part = dict(self.data["progress"])
            rows = [dict(r, id=i) for i, r in self.data["videos"].items() if i not in hidden and (r["h"].lower() in names or i in favs or r.get("m"))]
            removed = [{"id": i, "title": r["t"], "channel": names.get(r["h"].lower()) or r.get("n") or r["h"]}
                       for i in reversed(self.data["hidden"]) for r in [self.data["videos"].get(i)] if r]
        for r in rows:
            r["when"] = _when(r)
            r["year"] = _year_of(r)
            r["ser"] = series_of(r["t"])
        years = {*self.years(), *(r["year"] for r in rows if r.get("m") and r["year"] <= now_year)}       # a video added by hand brings its year with it
        items = [self._item(g, names, now_year) for g in self._groups(rows)]
        for i in items:
            i["fav"] = any(x["id"] in favs for x in i.get("parts", [i]))
            for x in i.get("parts", [i]):
                if x["id"] in watched:
                    x["seen"], x["at"] = True, watched[x["id"]]
                elif x["id"] in part:
                    x["pos"], x["at"] = part[x["id"]]
        # a favourite stays on the page however old it gets, even if its channel was taken off the list
        items = [i for i in items if i["fav"] or i["year"] in years or ("anticipated" in i["topics"] and i["year"] == now_year + 1)]
        items.sort(key=lambda i: i["when"], reverse=True)
        return {"scanned_at": self.data["scanned_at"], "years": sorted(years, reverse=True), "extra_years": sorted(self.data["years"], reverse=True),
                "items": items, "removed": removed, "job": self.status()}

    @staticmethod
    def _groups(rows):
        singles, series, prefix = [], {}, {}
        for r in rows:
            if r["ser"]:
                series.setdefault((r["h"].lower(), r["ser"][0]), []).append(r)
                continue
            m = re.match(r"(.{12,80}?)\s*[:|]\s+\S", r["t"])       # "The Top 100 Board Games of All Time: Agricola", one video per game
            if m and re.search(r"\btop \d+", plain(m.group(1)), re.I) and len(m.group(1).split()) >= 4:
                prefix.setdefault((r["h"].lower(), m.group(1).lower(), r["year"]), []).append((r, m.group(1)))
            else:
                singles.append(r)
        out = [[r] for r in singles]
        for g in prefix.values():
            if len(g) >= 4:
                g.sort(key=lambda x: x[0]["when"])
                for n, (r, clean) in enumerate(g):
                    r["ser"] = ("", n, clean)
                out.append([r for r, _ in g])
            else:
                out += [[r] for r, _ in g]
        for g in series.values():                       # the same series made again next year: start a new one when a part repeats, or after a long gap
            g.sort(key=lambda r: r["when"])
            run, seen, last = [], set(), ""
            for r in g:
                if run and (r["ser"][1] in seen or _days(last, r["when"]) > 150):
                    out.append(run)
                    run, seen = [], set()
                run.append(r)
                seen.add(r["ser"][1])
                last = r["when"]
            out.append(run)
        return out

    @staticmethod
    def _item(g, names, now_year):
        g = sorted(g, key=lambda r: r["ser"][1]) if len(g) > 1 else g
        newest = max(g, key=lambda r: r["when"])
        one = g[0]
        title = one["ser"][2] if len(g) > 1 else one["t"]
        out = {"id": one["id"], "title": title, "handle": one["h"], "channel": names.get(one["h"].lower()) or one.get("n") or one["h"], "year": newest["year"],
               "when": newest["when"], "secs": sum(r["s"] for r in g), "topics": topics_of(title if len(g) > 1 else one["t"], now_year), "added": max(r["a"] for r in g)}
        if len(g) > 1:
            out["parts"] = [{"id": r["id"], "title": r["t"], "secs": r["s"]} for r in g]
        return out


def _when(r):
    span = r.get("span")
    return r.get("d") or (time.strftime("%Y-%m-%d", time.gmtime(sum(span) / 2)) if span else "")


def _said(r):
    """The year in the title. For a video added by hand only if it can be on show: "Best games of 1999" goes by its date."""
    now = time.gmtime().tm_year
    y = title_year(r["t"], now)
    return y if not r.get("m") or 2006 <= y <= now or (y == now + 1 and "anticipated" in topics_of(r["t"], now)) else 0


def _year_of(r):
    when = _when(r)
    return _said(r) or (int(when[:4]) if when else _year(r["a"]) if r.get("m") else 0)


def _days(a, b):
    try:
        return abs(time.mktime(time.strptime(b, "%Y-%m-%d")) - time.mktime(time.strptime(a, "%Y-%m-%d"))) / 86400
    except ValueError:
        return 0
