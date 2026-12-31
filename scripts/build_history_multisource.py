#!/usr/bin/env python3
"""Собирает описания мест по эпохам и факты к снимкам из нескольких источников.

Ничего не дописывается от себя. Каждая фраза берётся из сохранённой страницы
источника. Если источники расходятся, остаётся энциклопедия или музей.
Живой encspb.ru на время сбора не отдавал статьи, поэтому страницы энциклопедии
читаются из веб-архива, а в базе остаётся исходный адрес encspb.ru.
"""

from __future__ import annotations

import html
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser

BASE = os.environ["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
KEY = os.environ["EXPO_PUBLIC_SUPABASE_KEY"]
UA = "GlimikaHistory/1.0 (sourced era texts)"
CACHE = "/tmp/glimika-history-src"
OUT = "/tmp/history-multisource.json"
WIKI_CACHE = "/tmp/history-wiki-extracts.json"

ERAS = [
    ("Империя до 1917", 1, 1916),
    ("Революция и 1920-е", 1917, 1929),
    ("1930-е", 1930, 1939),
    ("Блокада 1941–1944", 1941, 1944),
    ("Послевоенный Ленинград", 1945, 1959),
    ("1960–80-е", 1960, 1989),
    ("1990-е", 1990, 1999),
    ("2000-е", 2000, 2009),
    ("2010-е", 2010, 2019),
    ("2020-е", 2020, 2100),
]
ERA_BOUNDS = {name: (start, end) for name, start, end in ERAS}

YEAR = re.compile(r"\b(1[6-9]\d{2}|20[0-2]\d)\b")
DATE_YEAR = re.compile(r"\b\d{1,2}[./]\d{1,2}[./](1[6-9]\d{2}|20[0-2]\d)\b")
ABBR_END = re.compile(
    r"(?:\b(?:арх|ск|ул|пл|наб|просп|гг|вв|св|имп|см|др|стр|корп|рис|вып|тел)\.|(?:^|\s)[А-ЯA-Zа-я]\.|[а-я]{4,}\.)$",
    re.I,
)
SHORT_RANGE = re.compile(r"\b(1[6-9]\d{2}|20[0-2]\d)\s*[-–—]\s*(\d{2})\b")
DECADE = re.compile(r"\b((?:1[6-9]|20)\d0)-(?:е|х|ые|ых)\b")
SENTENCE = re.compile(r"(?<=[.!?…])(?<!\b[А-ЯA-Z]\.)\s+")
TAG = re.compile(r"<[^>]+>")

# Чем меньше число, тем выше источник при расхождении.
RANK = {
    "Энциклопедия Санкт-Петербурга": 1,
    "Президентская библиотека": 2,
    "Российская национальная библиотека": 2,
    "КГИОП": 3,
    "Citywalls": 4,
    "PastVu": 5,
    "spbin.ru": 6,
    "Русская Википедия": 7,
}

PERIOD_HINTS = [
    (re.compile(r"блокад", re.I), ["Блокада 1941–1944"]),
    (re.compile(r"революц|1917", re.I), ["Революция и 1920-е"]),
    (re.compile(r"советск", re.I), ["Революция и 1920-е", "1930-е", "Послевоенный Ленинград", "1960–80-е"]),
]


def ensure_cache() -> None:
    os.makedirs(CACHE, exist_ok=True)


def cache_path(name: str) -> str:
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", name)[:180]
    return os.path.join(CACHE, safe)


def mojibake_marks(text: str) -> int:
    marks = ("Р°", "Рѕ", "Рµ", "Рё", "СЃ", "С‚", "РЅ", "Р»")
    return sum(text.count(mark) for mark in marks)


def real_russian(text: str) -> int:
    return len(re.findall(r"[А-Яа-яЁё]", text)) - mojibake_marks(text) * 2


def repair_mojibake(text: str) -> str:
    if mojibake_marks(text) < 8:
        return text
    try:
        repaired = text.encode("cp1251").decode("utf-8")
    except UnicodeError:
        return text
    if mojibake_marks(repaired) < mojibake_marks(text) and real_russian(repaired) > real_russian(text):
        return repaired
    return text


def decode_html(raw: bytes, encoding: str | None = None) -> str:
    options = []
    for enc in ([encoding] if encoding else []) + ["utf-8", "windows-1251"]:
        if enc and enc not in options:
            options.append(enc)
    best = ""
    best_score = -10**9
    for enc in options:
        text = repair_mojibake(raw.decode(enc, "replace"))
        score = real_russian(text)
        if score > best_score:
            best = text
            best_score = score
    return best


def fetch(url: str, timeout: int = 45, encoding: str | None = None) -> str | None:
    path = cache_path(url)
    if os.path.exists(path):
        return open(path, encoding="utf-8", errors="replace").read()
    last = None
    for attempt in range(5):
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as response:
                raw = response.read()
            text = decode_html(raw, encoding)
            open(path, "w", encoding="utf-8").write(text)
            return text
        except Exception as error:
            last = error
            time.sleep(2 + attempt * 3)
    print(f"fetch fail {url}: {last}", flush=True)
    return None


def fetch_json(url: str):
    text = fetch(url)
    if not text:
        return None
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return None


def rest(path: str):
    rows = []
    start = 0
    while True:
        url = f"{BASE}/rest/v1/{path}&limit=500&offset={start}"
        req = urllib.request.Request(
            url,
            headers={"apikey": KEY, "Authorization": "Bearer " + KEY, "Accept": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=60) as response:
            chunk = json.loads(response.read())
        if not chunk:
            break
        rows.extend(chunk)
        start += len(chunk)
        if len(chunk) < 500:
            break
    return rows


def plain(raw: str) -> str:
    text = re.sub(r"(?is)<script[^>]*>.*?</script>", " ", raw)
    text = re.sub(r"(?is)<style[^>]*>.*?</style>", " ", text)
    text = TAG.sub(" ", text)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def sentences(text: str) -> list[str]:
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    # Точки в сокращениях энциклопедии не считаем концом фразы.
    protected = re.sub(
        r"\b(?:арх|ск|ул|пл|наб|просп|гг|вв|св|имп|см|др|стр|корп|рис|вып|окт|нояб|сент|янв|февр|апр|авг|дек|дол|шир|выс|пл|гл|центр|юж|сев|вост|зап|воен|иностр|градостроит|иск|заключит|соврем|нач|кон|сер|пол|в|г|д|п|м|н|э|т|н)\.",
        lambda match: match.group(0)[:-1] + "∯",
        clean,
        flags=re.I,
    )
    protected = re.sub(r"\b([А-ЯA-Z])\.", r"\1∯", protected)
    # В энциклопедии сокращение часто кончается точкой перед строчной буквой: «тыс. человек», «Гв. корпуса».
    protected = re.sub(r"\b([А-Яа-яЁё]{1,5})\.\s+(?=[а-яё])", r"\1∯ ", protected)
    # Ссылка в скобках часто кончается без точки, и следующая фраза иначе прилипает к ней.
    protected = re.sub(r"\)\s+(?=[А-ЯA-Z])", "). ", protected)
    raw_parts = [part.replace("∯", ".").strip(" •\t") for part in SENTENCE.split(protected) if part.strip()]
    out = []
    for part in raw_parts:
        if len(part) < 40 or len(part) > 520:
            continue
        if part.startswith("Лит") or part.startswith("=") or "О сайте" in part or "Регистрация" in part:
            continue
        if re.search(
            r"Риэлтор|просмотр|Добавил|Оцените|комментар|Библиография|Хронограф|Архивировано|Большая советская энциклопедия|ВИРТУАЛЬНЫЕ ВЫСТАВКИ|Свидетельство о регистрации|Нарушение законодательства",
            part,
            re.I,
        ):
            continue
        if re.search(r"\bЛ\.,\s*\d{4}|\bСПб\.,\s*\d{4}|\bВып\.", part):
            continue
        if re.match(r"^\d+\s*м\)", part):
            continue
        if part[:1].isupper() or part[:1].isdigit() or part[:1] in "«\"":
            out.append(part)
    return out


def years_in(sentence: str) -> list[int]:
    years = [int(y) for y in YEAR.findall(sentence)]
    years.extend(int(y) for y in DATE_YEAR.findall(sentence))
    for start, short in SHORT_RANGE.findall(sentence):
        start_year = int(start)
        end_year = (start_year // 100) * 100 + int(short)
        if end_year < start_year:
            end_year += 100
        years.append(end_year)
    for decade in DECADE.findall(sentence):
        start = int(decade)
        years.extend(range(start, start + 10))
    return years


def era_of(year: int) -> str | None:
    for name, start, end in ERAS:
        if start <= year <= end:
            return name
    if year == 1940:
        return "1930-е"
    return None


def span_eras(sentence: str) -> list[str]:
    years = years_in(sentence)
    names = []
    for year in years:
        era = era_of(year)
        if era and era not in names:
            names.append(era)
    ranges = re.findall(r"(1[6-9]\d{2}|20[0-2]\d)\s*[-–—]\s*(1[6-9]\d{2}|20[0-2]\d|\d{2})", sentence)
    for start_s, end_s in ranges:
        start = int(start_s)
        end = int(end_s) if len(end_s) == 4 else (start // 100) * 100 + int(end_s)
        if end < start:
            end += 100
        if end - start <= 90:
            for name, a, b in ERAS:
                if a <= end and b >= start and name not in names:
                    names.append(name)
    if not names:
        for pattern, eras in PERIOD_HINTS:
            if pattern.search(sentence):
                for era in eras:
                    if era not in names:
                        names.append(era)
    return names


def tokens(name: str | None) -> list[str]:
    stop = {
        "улица", "площадь", "проспект", "набережная", "здание", "собор", "дворец",
        "музей", "санкт", "петербург", "петербурга", "ленинград", "мост", "сад",
    }
    words = re.findall(r"[А-Яа-яЁёA-Za-z-]{4,}", name or "")
    return [word.lower() for word in words if word.lower() not in stop]


def about_place(sentence: str, place_tokens: list[str]) -> bool:
    if not place_tokens:
        return True
    low = sentence.lower()
    return any(token in low for token in place_tokens)


class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links: list[tuple[str, str]] = []
        self._href = None
        self._text: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self._href = dict(attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self._href is not None:
            self.links.append((self._href, "".join(self._text).strip()))
            self._href = None


def wiki_title(place: dict) -> str | None:
    # history_url — статья, по которой место уже описано. Поле ruwiki часто указывает на соседний объект.
    url = place.get("history_url") or ""
    if "wikipedia.org/wiki/" in url:
        return urllib.parse.unquote(url.split("/wiki/", 1)[1]).replace("_", " ")
    title = (place.get("ruwiki") or "").strip()
    if title:
        return title
    name = (place.get("name_ru") or "").strip()
    return name or None


def wiki_extract(place: dict, wiki: dict) -> tuple[str | None, str | None]:
    titles = []
    for title in (wiki_title(place), (place.get("ruwiki") or "").strip(), (place.get("name_ru") or "").strip()):
        if title and title not in titles:
            titles.append(title)
        specific = f"{title} (Санкт-Петербург)" if title else ""
        if specific and specific not in titles:
            titles.append(specific)
    for title in titles:
        text = wiki.get(title) or ""
        if len(text) < 400:
            continue
        if re.search(r"в различных населённых пунктах|название улиц\b|название площадей\b", text[:400]):
            continue
        if text.count(" — ") >= 3 and len(text) < 900:
            continue
        return title, text
    return (titles[0] if titles else None), None


def wiki_links(title: str) -> list[str]:
    query = urllib.parse.urlencode(
        {"action": "parse", "page": title, "prop": "externallinks", "format": "json", "redirects": "1"}
    )
    url = "https://ru.wikipedia.org/w/api.php?" + query
    for attempt in range(6):
        data = fetch_json(url)
        if data and "parse" in data:
            return data["parse"].get("externallinks") or []
        time.sleep(3 + attempt * 3)
        # Сброс неудачного кэша, чтобы повторить запрос после 429.
        path = cache_path(url)
        if os.path.exists(path):
            os.remove(path)
    return []


def archive_url(original: str) -> str | None:
    query = urllib.parse.urlencode(
        {
            "url": original,
            "output": "json",
            "fl": "timestamp,original,statuscode",
            "filter": "statuscode:200",
            "limit": "-1",
        }
    )
    data = fetch_json("https://web.archive.org/cdx/search/cdx?" + query)
    if not data or len(data) < 2:
        return None
    timestamp, captured = data[-1][0], data[-1][1]
    return f"https://web.archive.org/web/{timestamp}id_/{captured}"


def archived_text(original: str, encoding: str | None = None) -> tuple[str, str] | None:
    snap = archive_url(original)
    if not snap:
        return None
    raw = fetch(snap, encoding=encoding)
    if not raw:
        return None
    text = plain(raw)
    if len(text) < 80:
        return None
    return text, original


def article_about(text: str, place_name: str, window: int = 700) -> bool:
    head = (text or "")[:window].lower()
    name = (place_name or "").lower().strip()
    if name and name in head:
        return True
    place_tokens = tokens(place_name)
    if not place_tokens:
        return False
    return sum(1 for token in place_tokens if token in head) >= max(1, len(place_tokens) - 1)


def encyclopedia_article(object_id: str, place_name: str = "") -> dict | None:
    original = f"https://encspb.ru/object/{object_id}?lc=ru"
    got = archived_text(original)
    if not got:
        got = archived_text(f"http://encspb.ru/object/{object_id}")
    if not got:
        return None
    text, url = got
    if "недоступна" in text or "ORA-12505" in text:
        return None
    # Текст статьи начинается с заголовка прописными, а не с меню портала.
    start = 0
    heading = re.search(r"[А-ЯЁ]{4,}(?:\s+[А-ЯЁ]{2,}){0,6}", text)
    if heading and heading.start() > 40:
        start = heading.start()
    body = text[start:]
    for marker in (" Библиография ", " Предметный указатель ", " Хронограф ", " О проекте "):
        cut = body.find(marker)
        if cut > 200:
            body = body[:cut]
            break
    if place_name and not article_about(body, place_name, 500):
        return None
    return {"source": "Энциклопедия Санкт-Петербурга", "url": url, "text": body}


def citywalls_article(house_url: str, place_name: str = "") -> dict | None:
    house_id = re.search(r"house(\d+)\.html", house_url)
    if not house_id:
        return None
    original = f"https://www.citywalls.ru/house{house_id.group(1)}.html"
    got = archived_text(original)
    if not got:
        got = archived_text(f"http://www.citywalls.ru/house{house_id.group(1)}.html")
    if not got:
        return None
    text, url = got
    if "Проверяем" in text[:80]:
        return None
    for marker in (" Оцените:", " комментариев", " Добавить название", " Библиография", " Литература"):
        at = text.find(marker)
        if at > 800:
            text = text[:at]
            break
    if place_name and not article_about(text, place_name, 1800):
        return None
    return {"source": "Citywalls", "url": url, "text": text}


def spbin_index() -> list[tuple[str, str]]:
    raw = fetch("https://www.spbin.ru/encyclopedia/", encoding="windows-1251")
    if not raw:
        return []
    parser = LinkParser()
    parser.feed(raw)
    found = []
    for href, title in parser.links:
        if "/encyclopedia/" in href and href.endswith(".htm") and title:
            url = urllib.parse.urljoin("https://www.spbin.ru/encyclopedia/", href)
            found.append((title, url))
    return found


def spbin_article(url: str) -> dict | None:
    raw = fetch(url, encoding="windows-1251")
    if not raw:
        return None
    text = plain(raw)
    cut = text.find("Как добраться")
    if cut > 200:
        text = text[:cut]
    return {"source": "spbin.ru", "url": url, "text": text}


def clip_paragraph(items: list[dict], limit: int = 5, max_chars: int = 780) -> list[dict]:
    chosen = []
    seen = []
    size = 0
    for item in items:
        sentence = item["sentence"].strip()
        key = re.sub(r"\W+", "", sentence.lower())
        years = set(years_in(sentence))
        words = set(tokens(sentence))
        duplicate = False
        for prev_key, prev_years, prev_words in seen:
            if key[:70] in prev_key or prev_key[:70] in key:
                duplicate = True
                break
            if years and years == prev_years and len(words & prev_words) >= 3:
                duplicate = True
                break
        if duplicate:
            continue
        if chosen and (len(chosen) >= limit or size + len(sentence) + 1 > max_chars):
            break
        chosen.append(item)
        seen.append((key, years, words))
        size += len(sentence) + 1
        if len(chosen) >= limit:
            break
    return chosen


def library_article(url: str, source: str, place_name: str = "") -> dict | None:
    if "web.archive.org" not in url:
        snap = archive_url(url)
        raw = fetch(snap) if snap else None
        page = url
    else:
        raw = fetch(url)
        page = url
    if not raw:
        return None
    text = plain(raw)
    if len(text) < 120:
        return None
    if place_name:
        # Страница библиотеки годится, только если само место в ней названо, а не одно лишь меню сайта.
        low = text.lower()
        name = place_name.lower()
        hits = low.count(name) if len(name) >= 5 else 0
        if hits < 1:
            hits = sum(low.count(token) for token in tokens(place_name))
        if hits < 2:
            return None
        at = low.find(name) if name in low else min((low.find(token) for token in tokens(place_name) if token in low), default=-1)
        if at > 0:
            text = text[max(0, at - 180) :]
    return {"source": source, "url": page, "text": text[:6000]}


def kgiop_records() -> list[dict]:
    path = os.path.join(CACHE, "kgiop-index.json")
    if os.path.exists(path):
        return json.load(open(path))
    records = []
    # Берём только те страницы перечня, которые архив действительно сохранил.
    pages = ["https://kgiop.gov.spb.ru/uchet/list_objects/"]
    query = urllib.parse.urlencode(
        {
            "url": "kgiop.gov.spb.ru/uchet/list_objects/?page=",
            "matchType": "prefix",
            "output": "json",
            "fl": "original",
            "filter": "statuscode:200",
            "collapse": "urlkey",
            "limit": "2000",
        }
    )
    listed = fetch_json("https://web.archive.org/cdx/search/cdx?" + query) or []
    for row in listed[1:]:
        original = row[0].replace("http://", "https://").replace(":80", "")
        if original not in pages:
            pages.append(original)
    print(f"kgiop archived list pages {len(pages)}", flush=True)
    for page, original in enumerate(pages, 1):
        snap = archive_url(original)
        raw = fetch(snap) if snap else None
        if not raw:
            continue
        for href, title in re.findall(r'class="title"><a href="([^"]+)">([^<]+)</a>', raw):
            object_id = re.search(r"list_objects/(\d+)/", href)
            if not object_id:
                continue
            records.append(
                {
                    "id": object_id.group(1),
                    "title": html.unescape(title).strip(),
                    "url": f"https://kgiop.gov.spb.ru/uchet/list_objects/{object_id.group(1)}/",
                }
            )
        if page % 25 == 0:
            print(f"kgiop pages {page}, records {len(records)}", flush=True)
            json.dump(records, open(path, "w"), ensure_ascii=False)
        time.sleep(0.2)
    json.dump(records, open(path, "w"), ensure_ascii=False)
    return records


def kgiop_article(record: dict) -> dict | None:
    got = archived_text(record["url"])
    if not got:
        return None
    text, url = got
    start = text.find("Наименование объекта")
    body = text[start:] if start != -1 else text
    # Короткая карточка реестра не складывается в абзац истории места.
    if "Время возникновения объекта" in body and not re.search(r"[.!?].{40,}", body[body.find("Местонахождение"):] if "Местонахождение" in body else ""):
        return None
    return {"source": "КГИОП", "url": url, "text": body[:2500]}


def match_kgiop(place: dict, records: list[dict]) -> dict | None:
    name = (place.get("name_ru") or "").lower()
    place_tokens = tokens(place.get("name_ru"))
    if not place_tokens:
        return None
    best = None
    best_score = 0
    for record in records:
        title = record["title"].lower()
        # «Павловск» не должен находиться внутри «Петропавловской».
        score = sum(1 for token in place_tokens if re.search(r"(?<![а-яё])" + re.escape(token), title))
        if name and name in title:
            score += 3
        if score > best_score:
            best = record
            best_score = score
    if not best or best_score < max(1, len(place_tokens)):
        return None
    title = best["title"].lower()
    if not all(re.search(r"(?<![а-яё])" + re.escape(token), title) for token in place_tokens):
        return None
    if re.match(r"памятник|бюст|стела|обелиск", title) and not re.search(r"памятник|бюст|стела|обелиск", name):
        return None
    return best


def pastvu_near(lat: float, lon: float, year: int | None, year2: int | None) -> list[dict]:
    params = {"geo": [lat, lon], "limit": 30, "distance": 180}
    if year:
        params["year"] = max(1826, year - 2)
    if year2:
        params["year2"] = year2 + 2
    url = "https://api.pastvu.com/api2?method=photo.giveNearestPhotos&params=" + urllib.parse.quote(json.dumps(params))
    data = fetch_json(url)
    if not data:
        return []
    return ((data.get("result") or {}).get("photos")) or []


def pastvu_photo(cid: int) -> dict | None:
    url = "https://api.pastvu.com/api2?method=photo.giveForPage&params=" + urllib.parse.quote(json.dumps({"cid": cid}))
    data = fetch_json(url)
    if not data:
        return None
    return (data.get("result") or {}).get("photo")


def pastvu_comments(cid: int) -> list[str]:
    url = "https://api.pastvu.com/api2?method=comment.giveForObj&params=" + urllib.parse.quote(
        json.dumps({"cid": cid, "type": "photo"})
    )
    data = fetch_json(url)
    if not data:
        return []
    out = []

    def walk(items):
        for item in items or []:
            text = plain(item.get("txt") or "")
            if len(text) >= 60 and (YEAR.search(text) or re.search(r"построен|снесен|открыт|находи|был[аи]? ", text, re.I)):
                out.append(text)
            walk(item.get("comments"))

    walk((data.get("result") or {}).get("comments"))
    return out[:2]


def overlap(a: str, b: str) -> int:
    left = set(tokens(a))
    right = set(tokens(b))
    return len(left & right)


def pick_sentences(docs: list[dict], place_name: str, era: str | None, year_from: int | None, year_to: int | None) -> list[dict]:
    place_tokens = tokens(place_name)
    chosen = []
    seen = set()
    for doc in sorted(docs, key=lambda item: RANK.get(item["source"], 9)):
        for sentence in sentences(doc["text"]):
            if era and era not in span_eras(sentence):
                # Для рассказа к снимку эпоха не задана, зато заданы годы снимка.
                if era:
                    continue
            if year_from and year_to:
                years = years_in(sentence)
                if years and (max(years) < year_from - 1 or min(years) > year_to + 1):
                    continue
                if not years and era is None:
                    continue
            # Статья уже найдена для этого места, поэтому сокращения энциклопедии не отбрасываем.
            if doc["source"] == "PastVu" and not about_place(sentence, place_tokens) and not about_place(sentence, tokens(doc.get("title"))):
                continue
            if sentence.lower().startswith(("сам ", "она ", "он ", "это ", "его ", "её ", "ее ")):
                continue
            if "—" in sentence[:80] and re.search(r"—\s+(главн|канал|площадь|название|здание|город|река)", sentence, re.I):
                continue
            if doc["source"] in ("Президентская библиотека", "Российская национальная библиотека", "spbin.ru", "КГИОП"):
                if not about_place(sentence, place_tokens) and place_name.lower() not in sentence.lower():
                    continue
            key = re.sub(r"\W+", "", sentence.lower())[:80]
            if key in seen:
                continue
            # При расхождении годов одного события оставляем более высокий источник.
            conflict = False
            years = set(years_in(sentence))
            for prev in chosen:
                if RANK.get(prev["source"], 9) >= RANK.get(doc["source"], 9):
                    continue
                prev_years = set(years_in(prev["sentence"]))
                shared = set(tokens(prev["sentence"])) & set(tokens(sentence))
                if years and prev_years and years != prev_years and len(shared) >= 2 and not (years & prev_years):
                    conflict = True
                    break
            if conflict:
                continue
            seen.add(key)
            chosen.append({"sentence": sentence, "source": doc["source"], "url": doc["url"]})
    return chosen


def clip_sentences(items: list[dict], limit: int = 5) -> list[dict]:
    return items[:limit]


def source_line(items: list[dict]) -> tuple[str, str]:
    sources = []
    url = items[0]["url"]
    for item in items:
        if item["source"] not in sources:
            sources.append(item["source"])
    return "; ".join(sources), url


def useful_caption(item: dict) -> str | None:
    text = (item.get("description_ru_original") or item.get("description_ru") or "").strip()
    title = (item.get("title_ru") or "").strip()
    if len(text) < 28 or text == title:
        return None
    if re.fullmatch(r".{0,40}(фотография|открытка|снимок).{0,40}", text, re.I):
        return None
    return text


def main() -> None:
    ensure_cache()
    places = rest("history_places?select=place_key,name_ru,ruwiki,wikidata,history_url,lat,lon&order=name_ru")
    items = rest(
        "history_items?select=id,place_key,title_ru,description_ru,description_ru_original,year,year_from,year_to,era,lat,lon,source_page_url&hidden=eq.false&order=id"
    )
    wiki = json.load(open(WIKI_CACHE)) if os.path.exists(WIKI_CACHE) else {}
    print(f"places {len(places)} items {len(items)} wiki cache {len(wiki)}", flush=True)

    spbin = spbin_index()
    print(f"spbin articles {len(spbin)}", flush=True)
    kgiop = kgiop_records()
    print(f"kgiop records {len(kgiop)}", flush=True)

    place_docs: dict[str, list[dict]] = {}
    for index, place in enumerate(places, 1):
        docs = []
        name = place.get("name_ru") or ""
        title = wiki_title(place)
        links = wiki_links(title) if title else []
        time.sleep(0.05)
        enc_ids = []
        house_urls = []
        for link in links:
            enc = re.search(r"encspb\.ru/object/(\d+)", link)
            if enc and enc.group(1) not in enc_ids:
                enc_ids.append(enc.group(1))
            if "citywalls.ru/house" in link:
                house_urls.append(link)
            if "prlib.ru" in link:
                article = library_article(link.split("?")[0], "Президентская библиотека", name)
                if article:
                    docs.append(article)
            if "nlr.ru" in link or "vivaldi.nlr.ru" in link:
                article = library_article(link.split("?")[0], "Российская национальная библиотека", name)
                if article:
                    docs.append(article)
        for object_id in enc_ids[:4]:
            article = encyclopedia_article(object_id, name)
            if article:
                docs.append(article)
        # Страница Citywalls описывает один дом. Для улицы, проспекта или канала она подменяет историю места соседним зданием.
        street_like = bool(re.search(r"проспект|улица|набережная|канал|река|переулок|линия|шоссе|площадь", name, re.I))
        if not street_like:
            for house in house_urls[:3]:
                article = citywalls_article(house, name)
                if article:
                    docs.append(article)
        for sp_title, sp_url in spbin:
            if name and (name.lower() in sp_title.lower() or sp_title.lower() in name.lower()):
                article = spbin_article(sp_url)
                if article:
                    docs.append(article)
                break
        record = match_kgiop(place, kgiop)
        if record:
            article = kgiop_article(record)
            if article:
                docs.append(article)
        resolved, extract = wiki_extract(place, wiki)
        if extract:
            wiki_url = place.get("history_url") or f"https://ru.wikipedia.org/wiki/{urllib.parse.quote(resolved or title or '')}"
            docs.append(
                {
                    "source": "Русская Википедия",
                    "url": wiki_url,
                    "text": extract,
                    "title": resolved,
                }
            )
        place_docs[place["place_key"]] = docs
        if index % 10 == 0:
            print(f"places sourced {index}/{len(places)} docs {sum(len(v) for v in place_docs.values())}", flush=True)

    from build_history_stories import era_texts

    eras_out = []
    era_by_place: dict[str, dict[str, dict]] = {}
    for place in places:
        docs = place_docs.get(place["place_key"]) or []
        name = place.get("name_ru") or ""
        era_by_place[place["place_key"]] = {}
        wiki_doc = next((doc for doc in docs if doc["source"] == "Русская Википедия"), None)
        fallback = era_texts(wiki_doc["text"], name) if wiki_doc else {}
        for era, _, _ in ERAS:
            picked = clip_paragraph(pick_sentences(docs, name, era, None, None))
            if not picked and fallback.get(era):
                # Если в других источниках нет фразы с годом этой эпохи, берём фразы раздела Википедии.
                for sentence in sentences(fallback[era]):
                    picked.append({"sentence": sentence, "source": "Русская Википедия", "url": wiki_doc["url"]})
                picked = clip_paragraph(picked)
            if not picked:
                continue
            text = " ".join(item["sentence"] for item in picked)
            source, url = source_line(picked)
            row = {
                "place_key": place["place_key"],
                "era": era,
                "history_ru": text,
                "history_url": url,
                "history_source": source,
            }
            eras_out.append(row)
            era_by_place[place["place_key"]][era] = row

    stories_out = []
    items_by_place: dict[str, list[dict]] = {}
    for item in items:
        items_by_place.setdefault(item.get("place_key") or "", []).append(item)

    for place in places:
        docs = list(place_docs.get(place["place_key"]) or [])
        lat, lon = place.get("lat"), place.get("lon")
        near = pastvu_near(lat, lon, None, None) if lat and lon else []
        time.sleep(0.15)
        for item in items_by_place.get(place["place_key"], []):
            fact_docs = list(docs)
            matched = None
            best = 0
            for photo in near:
                score = overlap(item.get("title_ru") or "", photo.get("title") or "")
                if about_place(photo.get("title") or "", tokens(place.get("name_ru"))):
                    score += 2
                year = item.get("year") or item.get("year_from")
                photo_year = photo.get("year")
                if year and photo_year and abs(int(photo_year) - int(year)) > 3:
                    continue
                if score > best:
                    best = score
                    matched = photo
            pastvu_url = None
            if matched and best >= 2:
                detail = pastvu_photo(int(matched["cid"]))
                time.sleep(0.12)
                if detail:
                    pastvu_url = f"https://pastvu.com/p/{matched['cid']}"
                    desc = plain(detail.get("desc") or "")
                    title = detail.get("title") or ""
                    bits = [part for part in (title, desc) if part]
                    for comment in pastvu_comments(int(matched["cid"])):
                        bits.append(comment)
                    if bits:
                        fact_docs.append({"source": "PastVu", "url": pastvu_url, "text": ". ".join(bits)})
            year_from = item.get("year_from") or item.get("year")
            year_to = item.get("year_to") or item.get("year")
            picked = clip_paragraph(
                pick_sentences(fact_docs, place.get("name_ru") or "", None, year_from, year_to),
                3,
                520,
            )
            if not picked:
                era_row = era_by_place.get(place["place_key"], {}).get(item.get("era") or "")
                if era_row:
                    for sentence in sentences(era_row["history_ru"]):
                        years = years_in(sentence)
                        if year_to and years and any(year > int(year_to) for year in years):
                            continue
                        picked.append(
                            {
                                "sentence": sentence,
                                "source": era_row["history_source"].split("; ")[0],
                                "url": era_row["history_url"],
                            }
                        )
                        break
            caption = useful_caption(item)
            parts = []
            if caption:
                parts.append(caption)
            for row in picked:
                if row["sentence"] not in parts and row["sentence"] not in (caption or ""):
                    parts.append(row["sentence"])
            if not parts:
                parts = [item.get("title_ru") or ""]
            story = " ".join(part for part in parts if part).strip()
            if picked:
                source, url = source_line(picked)
                if caption:
                    source = "Подпись снимка; " + source
            elif caption:
                source, url = "Подпись снимка, Wikimedia Commons", item.get("source_page_url")
            else:
                source, url = "Wikimedia Commons", item.get("source_page_url")
            stories_out.append(
                {
                    "item_id": item["id"],
                    "story_ru": story,
                    "source_note": source,
                    "story_url": url,
                    "has_fact": bool(picked),
                    "fact_sources": [row["source"] for row in picked],
                }
            )
        print(f"stories {len(stories_out)}", flush=True)

    payload = {"eras": eras_out, "stories": stories_out}
    json.dump(payload, open(OUT, "w"), ensure_ascii=False)
    print(f"wrote {OUT} eras {len(eras_out)} stories {len(stories_out)}", flush=True)


if __name__ == "__main__":
    main()
