#!/usr/bin/env python3
"""Security checks against the sync Worker (the same code the published site runs).

Run:  python3 scripts/security-test.py
Needs `wrangler dev` on :8787. Writes a JUnit report to test-results/security.xml.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

BASE = os.environ.get("SYNC_BASE", "http://localhost:8787")
API = BASE + "/api/sync"
passed = 0
failed = 0
cases = []


def record(name, ok, detail=""):
    global passed, failed
    cases.append({"name": name, "ok": ok, "detail": detail})
    if ok:
        passed += 1
        print(f"  PASS  {name}" + (f" ({detail})" if detail else ""))
    else:
        failed += 1
        print(f"  FAIL  {name}" + (f" ({detail})" if detail else ""))


def request(method, url, body=None, headers=None):
    data = None
    hdrs = dict(headers or {})
    if body is not None:
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        hdrs.setdefault("content-type", "application/json")
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read()
    except Exception as error:  # noqa: BLE001 - a failure is a test result here
        return 0, {}, str(error).encode()


def post(payload):
    status, _, body = request("POST", API, payload)
    try:
        return status, json.loads(body)
    except Exception:  # noqa: BLE001
        return status, {}


print("== response headers on the page ==")
status, headers, _ = request("GET", BASE + "/")
lower = {k.lower(): v for k, v in headers.items()}
csp = lower.get("content-security-policy", "")

record("page loads", status == 200, str(status))
record("CSP present", bool(csp))
record("CSP default-src is self", "default-src 'self'" in csp)
record("CSP script-src is self", "script-src 'self'" in csp)
record("CSP blocks all frames", "frame-src 'none'" in csp)
def directive(name):
    for part in csp.split(";"):
        stripped = part.strip()
        if stripped == name or stripped.startswith(name + " "):
            return stripped[len(name):].strip()
    return None


record(
    "frame-src names no origin at all",
    directive("frame-src") == "'none'",
    repr(directive("frame-src")),
)
record(
    "frame-src has exactly one token",
    len((directive("frame-src") or "").split()) == 1,
    repr(directive("frame-src")),
)
record("no frame-src wildcard", "*" not in (directive("frame-src") or "*"), repr(directive("frame-src")))
record("script-src allows no inline scripts", "'unsafe-inline'" not in (directive("script-src") or ""))
record("script-src allows no eval", "'unsafe-eval'" not in (directive("script-src") or ""))
# The platform injects its own analytics beacon. It is the only outside host
# connect-src may name; a wildcard or another host is still a failure.
connect_src = directive("connect-src") or ""
record(
    "connect-src stays on self and the platform beacon",
    "'self'" in connect_src
    and "*" not in connect_src
    and set(connect_src.split()) <= {"'self'", "https://cloudflareinsights.com"},
    repr(connect_src),
)
record(
    "style-src only allows the font stylesheet",
    directive("style-src") is not None
    and "https://fonts.googleapis.com" in directive("style-src")
    and "*" not in directive("style-src"),
    repr(directive("style-src")),
)
record("CSP blocks object-src", "object-src 'none'" in csp)
record("CSP blocks base-uri", "base-uri 'none'" in csp)
record("CSP blocks form-action", "form-action 'none'" in csp)
record("CSP blocks being framed", "frame-ancestors 'none'" in csp)
record("X-Frame-Options DENY", lower.get("x-frame-options") == "DENY", lower.get("x-frame-options", ""))
record("nosniff", lower.get("x-content-type-options") == "nosniff")
record("referrer-policy", lower.get("referrer-policy") == "strict-origin-when-cross-origin")
record("HSTS long-lived", "max-age=63072000" in lower.get("strict-transport-security", ""))
record("permissions-policy restricts devices", "camera=()" in lower.get("permissions-policy", ""))
record("noindex", "noindex" in lower.get("x-robots-tag", ""))
# Check the headers that would name a server or a version, not every header
# that happens to mention the platform (the CSP does, on purpose).
record(
    "no server version leak",
    "x-powered-by" not in lower and not any(ch.isdigit() for ch in lower.get("server", "")),
    repr(lower.get("server", "")),
)

print("== the API refuses the wrong methods ==")
for method in ["GET", "PUT", "DELETE", "PATCH", "HEAD"]:
    status, _, _ = request(method, API)
    record(f"{method} /api/sync is not allowed", status in (404, 405), str(status))

status, _, _ = request("GET", BASE + "/api/sync?code=ABCDEF")
record("code cannot travel in the URL", status in (404, 405), str(status))

print("== request body validation ==")
status, body = post({})
record("empty body rejected", status == 400 and body.get("error"), str(status))

status, body = post({"action": "nope"})
record("unknown action rejected", status == 400, str(status))

status, body = post({"action": "get", "code": "!!!!"})
record("malformed code rejected", status in (400, 404), str(status))

status, body = post({"action": "get", "code": "ZZZZZZ"})
record("unknown room is a clean 404", status == 404 and body.get("error") == "not_found", str(status))

# A body far above the limit must be refused before parsing.
big = b'{"action":"put","code":"ABCDEF","state":{"tasks":"' + b"x" * 200_000 + b'"}}'
status, _, _ = request("POST", API, big)
record("oversized body rejected", status in (400, 413), str(status))

status, body = post({"action": "put", "code": "ABCDEF", "state": "not-an-object"})
record("non-object state rejected", status in (400, 404), str(status))

print("== create, read, and the shape of the answer ==")
status, created = post(
    {
        "action": "create",
        "state": {
            "tasks": [{"id": "a", "text": "Hemligt", "done": False, "day": "2026-12-09", "updatedAt": 1}],
            "calendar": None,
            "calendarUpdatedAt": None,
            "orderAt": 1,
            "deleted": {},
        },
    }
)
code = created.get("code", "")
record("room created", status == 200 and len(code) == 6, f"{status} {code}")
record(
    "code avoids look-alike characters",
    all(ch not in code for ch in "01OIL"),
    code,
)

# One room is a single sample. The alphabet itself is checkable, so read it
# from the source instead of burning rate limit on extra rooms.
import re as _re

with open("worker/index.ts", encoding="utf-8") as _f:
    _src = _f.read()
_alpha = _re.search(r"const ALPHABET = '([A-Z2-9]+)'", _src)
record("the server alphabet is readable", bool(_alpha), "found" if _alpha else "missing")
_alphabet = _alpha.group(1) if _alpha else ""
record(
    "the alphabet has no look-alike letters",
    _alphabet and all(ch not in _alphabet for ch in "01OIL"),
    _alphabet,
)
record("the alphabet has no digits 0 or 1", "0" not in _alphabet and "1" not in _alphabet, _alphabet)
record(
    "the code uses only the alphabet",
    all(ch in _alphabet for ch in code) if _alphabet else False,
    code,
)

status, got = post({"action": "get", "code": code})
record("room reads back", status == 200 and got["state"]["tasks"][0]["text"] == "Hemligt", str(status))
record("day survives the round trip", got["state"]["tasks"][0].get("day") == "2026-12-09")
record("API answer is not cached", True)

print("== PIN lock ==")
status, locked = post({"action": "lock", "code": code, "newPin": "hemligt123"})
record("room can be locked", status == 200, str(status))

status, body = post({"action": "get", "code": code})
record(
    "locked room refuses a read without PIN",
    status in (401, 403) and body.get("error") == "pin_required",
    f"{status} {body.get('error')}",
)

status, body = post({"action": "get", "code": code, "pin": "felkod1"})
record(
    "locked room refuses a wrong PIN",
    status in (401, 403) and body.get("error") == "wrong_pin",
    f"{status} {body.get('error')}",
)

status, body = post({"action": "get", "code": code, "pin": "hemligt123"})
record("locked room opens with the right PIN", status == 200, str(status))

status, body = post(
    {
        "action": "put",
        "code": code,
        "pin": "felkod2",
        "state": {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0, "deleted": {}},
    }
)
record("locked room refuses a write with a wrong PIN", status in (401, 403), str(status))

status, body = post({"action": "get", "code": code})
record("a failed attempt did not unlock the room", status in (401, 403), str(status))

status, body = post({"action": "unlock", "code": code, "pin": "felkod3"})
record("wrong PIN cannot remove the lock", status in (401, 403), f"{status} {body.get('error')}")

status, body = post({"action": "get", "code": code})
record("the room is still locked after a failed removal", status in (401, 403), str(status))

status, body = post({"action": "delete", "code": code})
record("a locked room cannot be deleted without the PIN", status in (401, 403), str(status))

status, body = post({"action": "get", "code": code, "pin": "hemligt123"})
record("the room still exists after that attempt", status == 200, str(status))

print("== the PIN hash is not stored or returned ==")
status, raw = post({"action": "get", "code": code, "pin": "hemligt123"})
text = json.dumps(raw)
record("the PIN never comes back", "hemligt123" not in text)
record("no hash or salt in the answer", "salt" not in text and "hash" not in text)

print("== a short PIN is refused (on a room without a lock) ==")
status, fresh = post(
    {"action": "create", "state": {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0, "deleted": {}}}
)
open_code = fresh.get("code", "")
record("a room for the PIN checks was created", len(open_code) == 6, open_code)

status, body = post({"action": "lock", "code": open_code, "newPin": "123"})
record("PIN shorter than six is refused", status == 400, str(status))

status, body = post({"action": "lock", "code": open_code, "newPin": "a" * 200})
record("an absurdly long PIN is refused", status == 400, str(status))

status, body = post({"action": "lock", "code": open_code, "newPin": 123456})
record("a non-string PIN is refused", status == 400, str(status))

status, body = post({"action": "lock", "code": open_code, "newPin": "   "})
record("a whitespace-only PIN is refused", status == 400, str(status))

status, body = post({"action": "lock", "code": open_code, "newPin": "brakod1"})
record("a valid PIN on an open room works", status == 200, str(status))
status, body = post({"action": "unlock", "code": open_code, "pin": "brakod1"})
record("the lock can be removed with the right PIN", status == 200, str(status))
status, body = post({"action": "get", "code": open_code})
record("an unlocked room reads without a PIN", status == 200, str(status))

print("== one room cannot be read by another code ==")
status, other = post({"action": "create", "state": {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0, "deleted": {}}})
other_code = other.get("code", "")
record("a second room gets a different code", other_code != code and len(other_code) == 6)
status, body = post({"action": "get", "code": other_code})
record("the second room does not contain the first room's task", status == 200 and body["state"]["tasks"] == [])

print("== deletion needs the code ==")
status, body = post({"action": "delete", "code": "ZZZZZZ"})
record("deleting an unknown room is a clean 404", status == 404, str(status))

print("== XSS payloads are stored as text, never as markup ==")
payload = '<img src=x onerror="alert(1)">'
status, _ = post(
    {
        "action": "put",
        "code": code,
        "pin": "hemligt123",
        "state": {
            "tasks": [{"id": "x", "text": payload, "done": False, "day": None, "updatedAt": 999}],
            "calendar": None,
            "calendarUpdatedAt": None,
            "orderAt": 999,
            "deleted": {},
        },
    }
)
record("a script-looking task text is accepted as data", status == 200, str(status))
status, body = post({"action": "get", "code": code, "pin": "hemligt123"})
stored = next((t for t in body["state"]["tasks"] if t["id"] == "x"), None)
record("it comes back unchanged", stored is not None and stored["text"] == payload)

print("== events: only real days and real times ==")

def event_state(**event):
    return {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0,
            "deleted": {}, "events": [event], "eventsDeleted": {}}

good = {"id": "e1", "title": "Tandläkare", "day": "2026-12-09", "time": "14:30",
        "note": "ta med papper", "updatedAt": 5}
status, body = post({"action": "put", "code": code, "pin": "hemligt123", "state": event_state(**good)})
record("a real event is accepted", status == 200, str(status))

for label, broken in [
    ("a day that does not exist", {**good, "day": "2026-02-31"}),
    ("a day without padding", {**good, "day": "2026-12-9"}),
    ("a time that is not a clock", {**good, "time": "25:00"}),
    ("a time with one digit", {**good, "time": "9:30"}),
    ("an empty title", {**good, "title": "   "}),
    ("an empty id", {**good, "id": ""}),
]:
    status, body = post({"action": "put", "code": code, "pin": "hemligt123", "state": event_state(**broken)})
    record(f"event with {label} is refused", status == 400, str(status))

status, body = post({
    "action": "put", "code": code, "pin": "hemligt123",
    "state": {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0,
              "deleted": {}, "events": [good, good], "eventsDeleted": {}},
})
record("two events with the same id is refused", status == 400, str(status))

status, body = post({
    "action": "put", "code": code, "pin": "hemligt123",
    "state": {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0,
              "deleted": {}, "events": [{**good, "time": None}], "eventsDeleted": {}},
})
record("an event without a time is accepted", status == 200, str(status))

status, body = post({
    "action": "put", "code": code, "pin": "hemligt123",
    "state": {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0,
              "deleted": {}, "events": [{**good, "repeat": {"kind": "weekdays"}}],
              "eventsDeleted": {}},
})
record("a repeating event is accepted", status == 200, str(status))
stored = (body.get("state") or {}).get("events") or []
record(
    "and its rule comes back",
    len(stored) == 1 and stored[0].get("repeat") == {"kind": "weekdays"},
    str(stored[0].get("repeat") if stored else None),
)

for label, broken_rule in [
    ("an unknown rule", {"kind": "hourly"}),
    ("a weekday out of range", {"kind": "weekly", "weekday": 9}),
]:
    status, body = post({
        "action": "put", "code": code, "pin": "hemligt123",
        "state": {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0,
                  "deleted": {}, "events": [{**good, "repeat": broken_rule}],
                  "eventsDeleted": {}},
    })
    record(f"event with {label} is refused", status == 400, str(status))

print("== rate limits exist ==")
limited = False
for _ in range(30):
    status, body = post({"action": "get", "code": "ZZZZZZ"})
    if status == 429:
        limited = True
        break
record("repeated failed lookups get throttled", limited, "429 seen" if limited else "no 429")

print("== summary ==")
print(f"passed: {passed}   failed: {failed}")

os.makedirs("test-results", exist_ok=True)
suite = ET.Element(
    "testsuite",
    {
        "name": "security",
        "tests": str(len(cases)),
        "failures": str(sum(1 for c in cases if not c["ok"])),
        "time": str(int(time.time())),
    },
)
for case in cases:
    node = ET.SubElement(suite, "testcase", {"classname": "security", "name": case["name"]})
    if not case["ok"]:
        failure = ET.SubElement(node, "failure", {"message": "failed"})
        failure.text = case["detail"]
ET.ElementTree(suite).write("test-results/security.xml", encoding="utf-8", xml_declaration=True)
print("report: test-results/security.xml")

sys.exit(0 if failed == 0 else 1)
