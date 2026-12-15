#!/usr/bin/env python3
"""Checks the account path: sign-in, session cookies, account state and the
one-time import of an old sync code.

Run: python3 scripts/account-test.py   (needs the Worker with DEV_LOGIN=1 on
:8790; scripts/account-test.sh starts it)

The Google flow itself cannot run here (it needs a real client ID and a
browser), so the test uses the local-only /api/auth/dev sign-in. Everything
downstream of it — session cookie, /api/state, merge, import — is the same code
the Google callback uses.
"""
import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

BASE = os.environ.get("ACCOUNT_BASE", "http://localhost:8790")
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


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(jar), NoRedirect
)


def call(method, path, body=None, headers=None):
    data = None
    hdrs = dict(headers or {})
    if body is not None:
        data = json.dumps(body).encode()
        hdrs.setdefault("content-type", "application/json")
    request = urllib.request.Request(BASE + path, data=data, headers=hdrs, method=method)
    try:
        with opener.open(request, timeout=15) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read()


def as_json(raw):
    try:
        return json.loads(raw)
    except Exception:  # noqa: BLE001
        return {}


def state(tasks, note=None):
    entry = {
        "tasks": tasks,
        "calendar": None,
        "calendarUpdatedAt": None,
        "orderAt": 0,
        "deleted": {},
    }
    if note is not None:
        entry["note"] = note
    return entry


def task(task_id, text, at=1):
    return {"id": task_id, "text": text, "done": False, "day": None, "updatedAt": at}


print("== not signed in ==")
status, _, raw = call("GET", "/api/auth/me")
me = as_json(raw)
record("me answers without a session", status == 200 and me.get("user") is None, str(status))
record("the server says whether Google is configured", "configured" in me, str(me))

status, _, _ = call("GET", "/api/state")
record("account state needs a session", status == 401, str(status))

status, _, _ = call("POST", "/api/auth/logout")
record("signing out without a session is harmless", status == 200, str(status))

print("== local sign-in ==")
status, headers, _ = call("POST", "/api/auth/dev")
cookie = headers.get("Set-Cookie", "")
record("the test sign-in redirects back to the app", status == 302 and headers.get("Location") == "/", str(status))
record("a session cookie is set", "md_session=" in cookie, cookie.split(";")[0])
record("the session cookie is HttpOnly", "HttpOnly" in cookie)
record("the session cookie is SameSite=Lax", "SameSite=Lax" in cookie)
record("the session cookie lasts 90 days", "Max-Age=7776000" in cookie, cookie)

status, _, raw = call("GET", "/api/auth/me")
me = as_json(raw)
record(
    "the session identifies the account",
    status == 200 and me.get("user", {}).get("email") == "dev@localhost",
    str(me.get("user")),
)

print("== account state ==")
status, _, raw = call("GET", "/api/state")
first = as_json(raw)
record("a new account starts empty", status == 200 and first.get("state", {}).get("tasks") == [], str(status))
record("a new account reports version 0", first.get("version") == 0, str(first.get("version")))

status, _, raw = call("PUT", "/api/state", {"state": state([task("a1", "Köp mjölk")])})
saved = as_json(raw)
record("a state can be saved", status == 200, str(status))
record("the saved task comes back", [t["text"] for t in saved.get("state", {}).get("tasks", [])] == ["Köp mjölk"])

status, _, raw = call("GET", "/api/state")
again = as_json(raw)
record("it is read back on the next request", [t["text"] for t in again.get("state", {}).get("tasks", [])] == ["Köp mjölk"])

status, _, raw = call("PUT", "/api/state", {"state": state([task("b1", "Ring mamma")])})
merged = as_json(raw)
texts = [t["text"] for t in merged.get("state", {}).get("tasks", [])]
record("a device with an older copy adds instead of replacing", sorted(texts) == ["Köp mjölk", "Ring mamma"], str(texts))

status, _, raw = call("PUT", "/api/state", {"state": {"tasks": "inte en lista"}})
record("a broken state is refused", status == 400 and as_json(raw).get("error") == "invalid_state", str(status))

status, _, raw = call("PUT", "/api/state", {"state": state([], note="Anteckning")})
record("a note travels with the state", as_json(raw).get("state", {}).get("note") == "Anteckning", str(as_json(raw).get("state", {}).get("note")))

print("== import of an old sync code ==")
status, _, raw = call(
    "POST",
    "/api/sync",
    {"action": "create", "state": state([task("r1", "Från gamla synken")])},
)
room = as_json(raw)
record("an old room can be created", status == 200 and len(room.get("code", "")) == 6, room.get("code", ""))
code = room.get("code", "")

status, _, raw = call("POST", "/api/import", {"code": code})
imported = as_json(raw)
texts = [t["text"] for t in imported.get("state", {}).get("tasks", [])]
record("the room is imported into the account", status == 200 and "Från gamla synken" in texts, str(texts))
record("the account keeps what it already had", all(t in texts for t in ["Köp mjölk", "Ring mamma"]), str(texts))

status, _, raw = call("POST", "/api/import", {"code": "ZZZZZZ"})
record("an unknown code is a clean 404", status == 404 and as_json(raw).get("error") == "not_found", str(status))

status, _, _ = call("POST", "/api/import", {"code": "fel"})
record("a malformed code is refused", status == 400, str(status))

print("== signing out ==")
status, _, _ = call("POST", "/api/auth/logout")
record("signing out works", status == 200, str(status))
status, _, raw = call("GET", "/api/auth/me")
record("the account is gone from this device", as_json(raw).get("user") is None, str(as_json(raw).get("user")))
status, _, _ = call("GET", "/api/state")
record("the state is closed after sign-out", status == 401, str(status))

print(f"\n== summary ==\npassed: {passed}   failed: {failed}")
os.makedirs("test-results", exist_ok=True)
suite = ET.Element("testsuite", name="account", tests=str(len(cases)), failures=str(failed))
for case in cases:
    element = ET.SubElement(suite, "testcase", classname="account", name=case["name"])
    if not case["ok"]:
        failure = ET.SubElement(element, "failure", message="failed")
        failure.text = case["detail"]
ET.ElementTree(suite).write("test-results/account.xml", encoding="utf-8", xml_declaration=True)
print("report: test-results/account.xml")
sys.exit(0 if failed == 0 else 1)
