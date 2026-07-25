import re
from dataclasses import dataclass
from typing import Dict, List, Tuple


# SkipIt uses Dynamic Detection:
# - We analyze the transcript text in real time and decide locally if a segment is a sponsor.
# - This works on Day Zero for brand-new uploads, unlike SponsorBlock-style systems that rely on a database of timestamps.


SPONSOR_BRANDS = [
    "NordVPN",
    "BetterHelp",
    "Surfshark",
    "Incogni",
    "Saily",
    "Raycon",
    "War Thunder",
    "Factor",
    "Rocket Money",
    "Opera",
    "CarVertical",
    "Yfoods",
    "Squarespace",
]


_DEFAULT_BRAND_PATTERNS = [
    r"\bnord\s*vpn\b",
    r"\bbetter\s*help\b",
    r"\bsurf\s*shark\b",
    r"\bincogni\b",
    r"\bsaily\b",
    r"\braycon\b",
    r"\bwar\s*thunder\b",
    r"\bfactor\b",
    r"\brocket\s*money\b",
    r"\bopera\b",
    r"\bcar\s*vertical\b",
    r"\byfoods\b",
    r"\bsquarespace\b",
]


_DEFAULT_TRIGGER_PATTERNS = [
    r"\bthanks?\s+to\s+our\s+sponsor\b",
    r"\bthanks?\s+to\s+\w+\s+for\s+sponsoring\b",
    r"\bthis\s+video\s+is\s+sponsored\s+by\b",
    r"\bsponsored\s+by\b",
    r"\bpaid\s+partner(ship)?\b",
    r"\bword\s+from\s+our\s+sponsor\b",
    r"\bquick\s+message\s+from\s+our\s+sponsor\b",
    r"\bbrought\s+to\s+you\s+by\b",
    r"\bin\s+partnership\s+with\b",
    r"\buse\s+my\s+code\b",
    r"\buse\s+code\b",
    r"\bpromo\s+code\b",
    r"\bcoupon\s+code\b",
    r"\blink\s+in\s+the\s+description\b",
    r"\bcheck\s+the\s+description\b",
    r"\bspecial\s+offer\b",
    r"\b(available|sign\s+up)\s+today\b",
    r"\bfree\s+trial\b",
    r"\bdownload\s+now\b",
]


_CTA_TOKENS = {
    "sponsor",
    "sponsored",
    "partnership",
    "partner",
    "promo",
    "code",
    "coupon",
    "offer",
    "discount",
    "deal",
    "free",
    "trial",
    "sign",
    "signup",
    "download",
    "link",
    "description",
    "checkout",
}


def _looks_like_regex(fragment: str) -> bool:
    # If the custom string already looks like a regex fragment, keep it as-is.
    # Otherwise, we treat it as a phrase/brand name and escape it safely.
    meta = ["\\", "[", "]", "(", ")", "|", "{", "}", "?", "+", "*", ".", "^", "$"]
    return any(ch in fragment for ch in meta)


def _phrase_to_pattern(phrase: str) -> str | None:
    if not phrase:
        return None
    s = str(phrase).strip()
    if not s:
        return None
    s = s.lower()

    # User may provide raw regex fragments from storage.
    if _looks_like_regex(s):
        return s

    # Treat as a brand/phrase and convert to a regex fragment with boundaries.
    # `_normalize()` collapses whitespace, so `\s+` is a robust match for phrases.
    words = [w for w in re.split(r"\s+", s) if w]
    if not words:
        return None
    if len(words) == 1:
        return r"\b" + re.escape(words[0]) + r"\b"
    inner = r"\s+".join(re.escape(w) for w in words)
    return r"\b" + inner + r"\b"


def _compile_master_regex(patterns: List[str], group_prefix: str) -> re.Pattern:
    # Build one regex with named alternative groups so we can count distinct matches
    # without running re.search once per pattern.
    parts: List[str] = []
    for i, pat in enumerate(patterns):
        if not pat:
            continue
        parts.append(f"(?P<{group_prefix}{i}>(?:{pat}))")

    if not parts:
        # Never match.
        return re.compile(r"(?!x)x")

    return re.compile("|".join(parts), flags=re.IGNORECASE)


def _count_distinct_hits(master_re: re.Pattern, text: str) -> int:
    if not text:
        return 0
    hits = set()
    for m in master_re.finditer(text):
        if m.lastgroup:
            hits.add(m.lastgroup)
    return len(hits)


_BRAND_PATTERNS = list(_DEFAULT_BRAND_PATTERNS)
_TRIGGER_PATTERNS = list(_DEFAULT_TRIGGER_PATTERNS)
_BRAND_MASTER_RE = _compile_master_regex(_BRAND_PATTERNS, "b")
_TRIGGER_MASTER_RE = _compile_master_regex(_TRIGGER_PATTERNS, "t")


def update_memory(new_brands, new_triggers) -> None:
    """
    Dynamically update brand/trigger patterns and recompile master regexes.

    `new_brands` / `new_triggers` may contain either regex fragments or plain phrases.
    """
    global _BRAND_PATTERNS, _TRIGGER_PATTERNS, _BRAND_MASTER_RE, _TRIGGER_MASTER_RE

    brands = new_brands or []
    triggers = new_triggers or []

    custom_brand_patterns: List[str] = []
    for b in brands:
        if isinstance(b, str) and b.strip():
            p = _phrase_to_pattern(b)
            if p:
                custom_brand_patterns.append(p)

    custom_trigger_patterns: List[str] = []
    for t in triggers:
        if isinstance(t, str) and t.strip():
            p = _phrase_to_pattern(t)
            if p:
                custom_trigger_patterns.append(p)

    # Keep built-in patterns, then add custom ones.
    _BRAND_PATTERNS = list(_DEFAULT_BRAND_PATTERNS) + custom_brand_patterns
    _TRIGGER_PATTERNS = list(_DEFAULT_TRIGGER_PATTERNS) + custom_trigger_patterns

    _BRAND_MASTER_RE = _compile_master_regex(_BRAND_PATTERNS, "b")
    _TRIGGER_MASTER_RE = _compile_master_regex(_TRIGGER_PATTERNS, "t")


@dataclass(frozen=True)
class SponsorDecision:
    sponsor: bool
    score: float
    reasons: List[str]


def _normalize(text: str) -> str:
    text = text.lower()
    text = re.sub(r"[\u200b\u200c\u200d\ufeff]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _tokenize(text: str) -> List[str]:
    return re.findall(r"[a-z0-9']+", text.lower())


def score_sponsor(text: str) -> SponsorDecision:
    if not text or not text.strip():
        return SponsorDecision(False, 0.0, [])

    raw = text
    t = _normalize(text)
    reasons: List[str] = []
    score = 0.0

    trigger_hits = 0
    trigger_hits = _count_distinct_hits(_TRIGGER_MASTER_RE, t)
    if trigger_hits:
        score += min(1.5, 0.6 + 0.3 * trigger_hits)
        reasons.append(f"trigger_patterns:{trigger_hits}")

    brand_hits = 0
    brand_hits = _count_distinct_hits(_BRAND_MASTER_RE, t)
    if brand_hits:
        score += min(2.0, 0.8 + 0.6 * brand_hits)
        reasons.append(f"brand_hits:{brand_hits}")

    tokens = _tokenize(raw)
    cta_hits = 0
    if tokens:
        cta_hits = sum(1 for w in tokens if w in _CTA_TOKENS)
        density = cta_hits / max(1, len(tokens))
        if density >= 0.08:
            score += min(1.2, 0.4 + 10.0 * density)
            reasons.append(f"cta_density:{density:.3f}")

    if re.search(r"\b[A-Z0-9]{4,}\b", raw):
        score += 0.3
        reasons.append("coupon_like_token")

    # Practical rule: brand mentions during sponsor reads are often accompanied by CTA language
    # (code/link/description/offer). Captions can be short, so allow brand + CTA to count.
    sponsor = (
        score >= 1.7
        or (brand_hits >= 1 and trigger_hits >= 1)
        or (brand_hits >= 1 and cta_hits >= 2)
        or (brand_hits >= 1 and re.search(r"\bsponsor(ed|ship)?\b", t, flags=re.IGNORECASE))
    )
    return SponsorDecision(sponsor, float(score), reasons)


def is_sponsor(text: str) -> bool:
    return score_sponsor(text).sponsor


# Future work (Computer Vision):
# def analyze_video_frames():
#     """
#     Placeholder for future logo / lower-third detection via computer vision.
#     This will enable sponsor detection even when captions are missing or misleading.
#     """
#     raise NotImplementedError

