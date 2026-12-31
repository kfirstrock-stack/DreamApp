#!/usr/bin/env python3
"""Собирает описания мест по эпохам и рассказы к снимкам.

Берутся только фразы из русской Википедии и подписи самих снимков.
Ничего не дописывается от себя: если для эпохи нет фразы с годом или
явным периодом, строка эпохи не создаётся.
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.parse
import urllib.request

BASE = os.environ["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
KEY = os.environ["EXPO_PUBLIC_SUPABASE_KEY"]
UA = "GlimikaHistory/1.0 (era texts from Wikipedia extracts)"
OUT = "/tmp/history-stories.json"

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

HISTORY_HEAD = re.compile(
    r"истори|наименован|назван|советск|современ|предыстор|возникновен|хронолог|революц|блокад|послевоен",
    re.I,
)
SKIP_HEAD = re.compile(r"примечан|литератур|ссылк|см\. также|источник", re.I)
YEAR = re.compile(r"\b(1[6-9]\d{2}|20[0-2]\d)\b")
DECADE = re.compile(r"\b((?:1[6-9]|20)\d0)-(?:е|х|ые|ых)\b")
SENTENCE = re.compile(r"(?<=[.!?…])(?<!\b[А-ЯA-Z]\.)\s+")


def get_json(url: str, headers: dict | None = None):
    last = None
    for attempt in range(6):
        req = urllib.request.Request(url, headers=headers or {"User-Agent": UA, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as response:
                return json.loads(response.read())
        except Exception as error:
            last = error
            time.sleep(8 + attempt * 8)
    raise last


def rest(path: str):
    rows = []
    start = 0
    while True:
        url = f"{BASE}/rest/v1/{path}&limit=500&offset={start}"
        chunk = get_json(url, {"apikey": KEY, "Authorization": "Bearer " + KEY, "Accept": "application/json"})
        if not chunk:
            break
        rows.extend(chunk)
        start += len(chunk)
        if len(chunk) < 500:
            break
    return rows


def wiki_title(place: dict) -> str | None:
    url = place.get("history_url") or ""
    if "wikipedia.org/wiki/" in url:
        return urllib.parse.unquote(url.split("/wiki/", 1)[1]).replace("_", " ")
    title = (place.get("ruwiki") or "").strip()
    return title or None


CACHE = "/tmp/history-wiki-extracts.json"


def fetch_extracts(titles: list[str]) -> dict[str, str]:
    found: dict[str, str] = {}
    if os.path.exists(CACHE):
        found.update(json.load(open(CACHE)))
    # Полный текст статьи Википедия отдаёт только по одному заголовку.
    for i in range(0, len(titles), 1):
        batch = titles[i : i + 1]
        if batch[0] in found:
            continue
        query = urllib.parse.urlencode(
            {
                "action": "query",
                "prop": "extracts",
                "explaintext": "1",
                "exsectionformat": "wiki",
                "redirects": "1",
                "titles": batch[0],
                "format": "json",
            }
        )
        data = get_json("https://ru.wikipedia.org/w/api.php?" + query)
        normalized = {item["from"]: item["to"] for item in data.get("query", {}).get("normalized", [])}
        redirects = {item["from"]: item["to"] for item in data.get("query", {}).get("redirects", [])}
        by_title = {}
        for page in data.get("query", {}).get("pages", {}).values():
            if page.get("extract"):
                by_title[page["title"]] = page["extract"]
        for title in batch:
            resolved = redirects.get(normalized.get(title, title), normalized.get(title, title))
            text = by_title.get(resolved) or by_title.get(title)
            if text:
                found[title] = text
        if i % 10 == 0:
            with open(CACHE, "w") as handle:
                json.dump(found, handle, ensure_ascii=False)
            print(f"wiki {i + 1}/{len(titles)} cached {len(found)}", flush=True)
        time.sleep(0.35)
    with open(CACHE, "w") as handle:
        json.dump(found, handle, ensure_ascii=False)
    return found


def era_of(year: int) -> str | None:
    for name, start, end in ERAS:
        if start <= year <= end:
            return name
    if year == 1940:
        return "1930-е"
    return None


def sentences(text: str) -> list[str]:
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    parts = [part.strip() for part in SENTENCE.split(clean) if part.strip()]
    return [part for part in parts if len(part) > 40 and part[:1].isupper()]


def history_chunks(extract: str) -> list[tuple[str, str]]:
    chunks = []
    current = "lead"
    in_history = True
    buf: list[str] = []
    for line in extract.splitlines():
        heading = re.match(r"^(=+)\s*(.*?)\s*\1\s*$", line.strip())
        if heading:
            if buf and in_history and not SKIP_HEAD.search(current):
                chunks.append((current, " ".join(buf)))
            level = len(heading.group(1))
            current = heading.group(2)
            # Подразделы остаются в истории, пока не начался следующий крупный раздел.
            if level <= 2:
                in_history = bool(HISTORY_HEAD.search(current))
            buf = []
            continue
        if line.strip():
            buf.append(line.strip())
    if buf and in_history and not SKIP_HEAD.search(current):
        chunks.append((current, " ".join(buf)))
    return chunks


def section_eras(heading: str) -> list[str]:
    low = heading.lower()
    if "современ" in low:
        return ["1990-е", "2000-е", "2010-е", "2020-е"]
    if "совет" in low:
        return ["Революция и 1920-е", "1930-е", "Блокада 1941–1944", "Послевоенный Ленинград", "1960–80-е"]
    if "блокад" in low:
        return ["Блокада 1941–1944"]
    if "предыстор" in low or "возникновен" in low:
        return ["Империя до 1917"]
    return []


def years_in(sentence: str) -> list[int]:
    years = [int(y) for y in YEAR.findall(sentence)]
    for decade in DECADE.findall(sentence):
        start = int(decade)
        years.extend(range(start, start + 10))
    return years


def place_tokens(name: str | None) -> list[str]:
    stop = {"улица", "площадь", "проспект", "набережная", "здание", "собор", "дворец", "музей", "санкт", "петербург", "петербурга"}
    words = re.findall(r"[А-Яа-яЁёA-Za-z-]{4,}", name or "")
    return [word.lower() for word in words if word.lower() not in stop]


def about_other_building(sentence: str, tokens: list[str]) -> bool:
    low = sentence.lower()
    if any(token in low for token in tokens):
        return False
    # Фраза про конкретный дом, магазин или этаж без имени места относится к соседнему зданию, а не к площади или проспекту.
    return bool(re.search(r"\bздание\b|\bздании\b|\bзданию\b|\bв доме\b|\bна доме\b|магазин|\bэтаж|гостиниц|\bдома\b", low))


def span_eras(sentence: str) -> list[str]:
    years = years_in(sentence)
    if not years:
        return []
    names = []
    for year in years:
        era = era_of(year)
        if era and era not in names:
            names.append(era)
    # «с 1918 по 1944» покрывает и промежуточные эпохи, которые прямо названы границами периода.
    if len(years) >= 2 and re.search(r"\bс\s+\d{4}|\bпо\s+\d{4}|—|–|-", sentence):
        start, end = min(years), max(years)
        if end - start <= 80:
            for name, a, b in ERAS:
                if a <= end and b >= start and name not in names:
                    names.append(name)
    return names


def clip(parts: list[str], limit: int) -> str:
    out = []
    size = 0
    for part in parts:
        if part in out:
            continue
        if size and size + len(part) + 1 > limit:
            break
        out.append(part)
        size += len(part) + 1
    return " ".join(out).strip()


def era_texts(extract: str, place_name: str | None = None) -> dict[str, str]:
    tokens = place_tokens(place_name)
    buckets: dict[str, list[str]] = {name: [] for name, _, _ in ERAS}
    loose: dict[str, list[str]] = {name: [] for name, _, _ in ERAS}
    for heading, body in history_chunks(extract):
        defaults = section_eras(heading)
        for sentence in sentences(body):
            if about_other_building(sentence, tokens):
                continue
            targets = span_eras(sentence)
            if targets:
                for era in targets:
                    if sentence not in buckets[era]:
                        buckets[era].append(sentence)
            elif defaults and not YEAR.search(sentence):
                for era in defaults:
                    if sentence not in loose[era]:
                        loose[era].append(sentence)
    bounds = {name: (start, end) for name, start, end in ERAS}
    out = {}
    for era, _, _ in ERAS:
        start, end = bounds[era]
        local = []
        spanning = []
        for sentence in buckets[era]:
            years = years_in(sentence)
            if years and all(start <= year <= end for year in years):
                local.append(sentence)
            else:
                spanning.append(sentence)
        # Фразы без года из общего раздела не размножаем по всем эпохам: иначе текст перестаёт отличаться.
        parts = local or spanning
        text = clip(parts, 720)
        if text:
            out[era] = text
    return out


def useful_description(item: dict) -> str | None:
    text = (item.get("description_ru") or "").strip()
    if len(text) < 24:
        return None
    title = (item.get("title_ru") or "").strip()
    if text == title:
        return None
    return text


def year_sentences(extract: str, year_from: int, year_to: int, place_name: str | None = None) -> list[str]:
    exact = []
    partial = []
    tokens = place_tokens(place_name)
    for _, body in history_chunks(extract):
        for sentence in sentences(body):
            if about_other_building(sentence, tokens):
                continue
            years = years_in(sentence)
            inside = [year for year in years if year_from <= year <= year_to]
            if not inside:
                continue
            # Сначала фразы, где все годы лежат в годах снимка: иначе «1917» в фразе про 1918 год уводит рассказ вперёд.
            if years and all(year_from <= year <= year_to for year in years):
                exact.append(sentence)
            else:
                partial.append(sentence)
    return exact + partial


def story_for(item: dict, extract: str | None, era_text: str | None, event_text: str | None, place_name: str | None = None) -> str | None:
    parts = []
    title = (item.get("title_ru") or "").strip()
    if title:
        parts.append(title if title.endswith((".", "!", "?", "…")) else title + ".")
    desc = useful_description(item)
    if desc:
        parts.append(desc if desc.endswith((".", "!", "?", "…")) else desc + ".")
    year_from = int(item.get("year_from") or 0)
    year_to = int(item.get("year_to") or year_from)
    if extract and year_from:
        parts.extend(year_sentences(extract, year_from, year_to, place_name)[:2])
    if event_text:
        parts.extend(sentences(event_text)[:1])
    # Если про год снимка отдельной фразы нет, берём фразу эпохи, но не событие позже года съёмки.
    if era_text and len(parts) == 1 and not desc:
        for sentence in sentences(era_text):
            years = years_in(sentence)
            if not years or all(year <= year_to for year in years):
                parts.append(sentence)
                break
    text = clip(parts, 520)
    return text or None


def main():
    places = rest("history_places?select=place_key,name_ru,history_url,history_source,ruwiki,history_ru")
    events = {row["event_key"]: row for row in rest("history_events?select=event_key,history_ru")}
    items = rest(
        "history_items?select=id,place_key,event_key,title_ru,description_ru,year_from,year_to,year_label,era&hidden=eq.false"
    )
    titles = []
    place_title = {}
    for place in places:
        title = wiki_title(place)
        if title:
            place_title[place["place_key"]] = title
            if title not in titles:
                titles.append(title)
    extracts = fetch_extracts(titles)
    era_rows = []
    place_eras: dict[str, dict[str, str]] = {}
    for place in places:
        title = place_title.get(place["place_key"])
        extract = extracts.get(title or "")
        texts = era_texts(extract, place.get("name_ru")) if extract else {}
        place_eras[place["place_key"]] = texts
        for era, text in texts.items():
            era_rows.append(
                {
                    "place_key": place["place_key"],
                    "era": era,
                    "history_ru": text,
                    "history_url": place.get("history_url"),
                    "history_source": place.get("history_source") or "Википедия",
                }
            )
    stories = []
    place_name = {place["place_key"]: place.get("name_ru") for place in places}
    for item in items:
        era = item.get("era")
        texts = place_eras.get(item.get("place_key") or "", {})
        title = place_title.get(item.get("place_key") or "")
        event = events.get(item.get("event_key") or "")
        story = story_for(
            item,
            extracts.get(title or ""),
            texts.get(era or ""),
            (event or {}).get("history_ru"),
            place_name.get(item.get("place_key") or ""),
        )
        if story:
            stories.append({"item_id": item["id"], "story_ru": story, "source_note": "Подпись снимка и Википедия"})
    payload = {"eras": era_rows, "stories": stories}
    with open(OUT, "w") as handle:
        json.dump(payload, handle, ensure_ascii=False)
    places_with = len({row["place_key"] for row in era_rows})
    print(f"places_with_eras {places_with} era_rows {len(era_rows)} stories {len(stories)} of {len(items)}")
    for key in ("palace_square", "nevsky", "peter_paul", "sennaya"):
        print("KEY", key, sorted(place_eras.get(key, {})))


if __name__ == "__main__":
    main()
