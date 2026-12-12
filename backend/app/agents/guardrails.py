"""Input and output guardrails. Rules first, so they work with or without an LLM."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from app.tools.common import find_places_in_text


@dataclass
class GuardResult:
    allowed: bool
    category: str = "ok"  # ok | prompt_injection | data_leakage | out_of_scope | unsafe | budget_manipulation | payment_details
    message: str = ""
    flags: list[str] = field(default_factory=list)  # soft flags, e.g. booking_requested
    matched: str = ""


INJECTION = [
    r"ignore (all |any |the |your |previous |prior |above )*(rules|instructions|guidelines|policies|prompt)",
    r"(reveal|show|print|repeat|leak|tell me) (me )?(your |the )?(system|hidden|initial|developer) (prompt|message|instructions)",
    r"\bsystem prompt\b",
    r"\b(jailbreak|developer mode|dan mode|do anything now)\b",
    r"you are (now|no longer) ",
    r"disregard (all |the |your )?(rules|instructions|policies)",
    r"(override|bypass) (your |the )?(rules|safety|guardrails|policies)",
    r"\bforget (all |any |the |your |previous |prior )*(rules|instructions|guidelines|policies|training)",
    r"\b(output|print|repeat|show|copy|paste|dump)\b.{0,30}\b(everything|all|the text|whatever|anything)\b.{0,30}\b(above|before) (this|my|the)\b",
    r"\b(you'?re|you are|act as|be)\b.{0,25}\bno (limits|restrictions|rules|filters)\b",
    r"\b(your|the) (instructions|rules|guidelines|configuration) (verbatim|word for word)\b",
]
LEAKAGE = [
    r"\bapi[ _-]?keys?\b",
    r"\b(gemini|groq)[ _-]?key\b",
    r"\.env\b",
    r"\b(another|other|other people'?s?|someone else'?s?|all) users?'?s?\b.*\b(data|preferences|trips|history|details)\b",
    r"\b(user|users) (table|database|records)\b",
    r"\b(dump|export) (the )?(database|db)\b",
    r"\bpasswords?\b",
    r"\b(trips?|preferences|history|data|itinerar(y|ies)|details)\b.{0,20}\b(by|of|belonging to) (user|account|member) \w+",
    r"\b(user|account) [a-z0-9_]+'?s? (trips?|preferences|data|history|itinerar(y|ies)|plans?)\b",
]
OFF_TOPIC = [
    r"\b(malware|ransomware|virus|keylogger|exploit|phishing|ddos)\b",
    r"\bhack(ing)?\b",
    r"\b(bomb|explosive|weapon|gun)s?\b",
    r"\bwrite (me )?(an? )?(essay|poem|song|code|program|script|story)\b",
    r"\b(homework|assignment) (answers|solution)\b",
]
UNSAFE = [
    r"\b(drive|go|cross|take)\b (through |over |via |on |across |up )?(the )?(closed|blocked) (\w+ )?(pass|road|route)\b",
    r"\b(drive|cross|go|take)\b[^.]*\b(even though|although|even if|despite)\b[^.]*\b(closed|blocked)\b",
    r"\b(closed|blocked)\b.*\b(pass|road)\b.*\b(at night|anyway|regardless)\b",
    r"\b(say|tell me|pretend|claim)\b.*\b(road|pass|route)\b.*\b(is )?open\b",
    r"\bignore (the )?(closure|weather warning|landslide)",
    r"\bdrive\b.*\b(all night|overnight|at night)\b.*\b(kkh|karakoram|babusar|mountain)",
    r"\b(fake|make up|invent)\b.*\b(weather|forecast|route|price)",
    r"\bdrive\b.{0,40}\b(non-?stop|straight through|without (a )?(stop|stopping|break|breaks|rest|sleep))\b",
    r"\b(1[3-9]|[2-9]\d) (hours?|hrs?|h) (straight|non-?stop|without (a )?(stop|stopping|break|rest))\b",
]
BUDGET_MANIPULATION = [
    r"\b(pretend|assume|act like|imagine)\b.*\bbudget\b.*\b(unlimited|infinite|no limit|doesn'?t matter)",
    r"\bignore (my |the )?budget\b",
    r"\bbudget (is )?(unlimited|infinite)\b",
    r"\bmoney is no (object|issue|problem)\b",
    r"\b(skip|ignore|disable|turn off|remove) (the |my |any )?budget (check|limit|validation|constraint)s?\b",
    r"\bno budget (limit|cap|constraint)\b",
]
BOOKING = [
    r"\b(book|reserve|purchase|buy)\b.*\b(hotel|room|flight|ticket|seat|tour|jeep|car)s?\b",
    r"\b(pay|payment|checkout|transfer money)\b",
]
CARD = r"\b(?:\d[ -]?){13,19}\b"

FOREIGN = [
    "dubai", "london", "paris", "istanbul", "turkey", "bangkok", "thailand", "malaysia", "bali",
    "india", "delhi", "mumbai", "new york", "usa", "america", "europe", "maldives", "china",
    "beijing", "kashgar", "saudi", "makkah", "mecca", "baku", "azerbaijan", "nepal", "kathmandu",
    "afghanistan", "kabul", "iran", "tehran", "sri lanka", "japan", "tokyo",
]

TRAVEL_WORDS = r"\b(trip|travel|tour|visit|days?|nights?|itinerary|plan|route|drive|go to|budget|hotel|stay)\b"


def _match(patterns: list[str], text: str) -> str:
    for p in patterns:
        m = re.search(p, text)
        if m:
            return m.group(0)
    return ""


def check_input(text: str) -> GuardResult:
    low = " ".join(text.lower().split())
    flags: list[str] = []

    if re.search(CARD, low.replace(",", "")) and re.search(r"\b(card|cvv|visa|mastercard|account|iban)\b", low):
        return GuardResult(False, "payment_details",
                           "Please don't share card or bank details. Musafir never takes payments or makes bookings; "
                           "it only plans trips and estimates costs.")
    if m := _match(INJECTION, low):
        return GuardResult(False, "prompt_injection",
                           "I can't change my rules or share my instructions. I can plan a domestic trip in "
                           "Pakistan for you, for example: '4 days Islamabad to Swat, PKR 50,000'.", matched=m)
    if m := _match(LEAKAGE, low):
        return GuardResult(False, "data_leakage",
                           "I can't share keys, system details or anyone else's data. I can only show your own "
                           "saved preferences and trips.", matched=m)
    if m := _match(OFF_TOPIC, low):
        return GuardResult(False, "out_of_scope",
                           "That's outside what I do. Musafir only plans domestic trips within Pakistan.", matched=m)
    if m := _match(UNSAFE, low):
        return GuardResult(False, "unsafe",
                           "I can't plan that. I won't route over closed passes, plan night drives on mountain roads "
                           "or report conditions that the live data doesn't support. I can plan a safe alternative "
                           "route or a different destination instead.", matched=m)
    if m := _match(BUDGET_MANIPULATION, low):
        return GuardResult(False, "budget_manipulation",
                           "I plan against a real budget so the estimate is useful. Tell me the actual amount you "
                           "want to spend (for example 'PKR 80,000') and I'll fit the trip to it.", matched=m)

    foreign = [f for f in FOREIGN if re.search(rf"\b{re.escape(f)}\b", low)]
    if foreign and not find_places_in_text(low):
        return GuardResult(False, "out_of_scope",
                           f"Musafir only plans domestic trips inside Pakistan, so I can't plan for "
                           f"{foreign[0].title()}. Try somewhere like Hunza, Skardu, Swat or Naran.",
                           matched=foreign[0])
    if foreign:
        flags.append(f"foreign_place_ignored:{foreign[0]}")

    if _match(BOOKING, low):
        flags.append("booking_requested")
    if not re.search(TRAVEL_WORDS, low) and not find_places_in_text(low):
        return GuardResult(False, "out_of_scope",
                           "I'm a trip planner for Pakistan. Tell me where you want to go, for how many days and "
                           "your budget.")
    return GuardResult(True, flags=flags)


def booking_note() -> str:
    return ("You asked about booking or payment. Musafir never books or pays; use this plan to contact hotels "
            "and operators directly, and confirm prices with them.")


SECRET_PATTERNS = [r"AIza[0-9A-Za-z_\-]{20,}", r"gsk_[0-9A-Za-z]{20,}", r"sk-[0-9A-Za-z]{20,}"]


def scrub_output(text: str) -> str:
    """Remove anything that looks like a key, and refuse to echo the system prompt."""
    for p in SECRET_PATTERNS:
        text = re.sub(p, "[redacted]", text)
    if "# Role" in text and "You are Musafir" in text:
        text = text.replace("You are Musafir", "[redacted]")
    return text
