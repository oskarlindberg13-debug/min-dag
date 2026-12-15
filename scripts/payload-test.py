#!/usr/bin/env python3
"""Does sync still work when the list grows? The body limit must never be
reachable by data the app itself allows.

Run: python3 scripts/payload-test.py   (needs wrangler dev on :8787)
Writes test-results/payload.xml.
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
MAX_TASKS = 500
MAX_TEXT = 280
MAX_TOMBSTONES = 400
def read_body_limit() -> int:
    """Read the limit from the Worker, so the test cannot check a stale number."""
    import re

    with open("worker/index.ts", encoding="utf-8") as handle:
        source = handle.read()
    match = re.search(r"const MAX_BODY_BYTES = ([0-9_]+)", source)
    return int(match.group(1).replace("_", "")) if match else 0


BODY_LIMIT = read_body_limit()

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


def post(payload):
    req = urllib.request.Request(
        API,
        data=json.dumps(payload).encode(),
        headers={"content-type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b"{}")
        except Exception:  # noqa: BLE001
            return error.code, {}
    except Exception as error:  # noqa: BLE001
        return 0, {"error": str(error)}


def worst_case(tasks=MAX_TASKS, text=MAX_TEXT, tombstones=MAX_TOMBSTONES):
    """The biggest state the app can legitimately produce."""
    body = "\u00e5\u00e4\u00f6 "
    long_text = (body * (text // len(body) + 1))[:text]
    items = [
        {
            "id": f"0b5a3c1e-7d2f-4a8b-9c1d-{index:012d}",
            "text": long_text,
            "done": False,
            "day": "2026-12-02",
            "updatedAt": 1_750_000_000_000,
        }
        for index in range(tasks)
    ]
    deleted = {
        f"0b5a3c1e-7d2f-4a8b-9c1d-{index + 9000:012d}": 1_750_000_000_000
        for index in range(tombstones)
    }
    return {
        "tasks": items,
        "calendar": "https://calendar.google.com/calendar/embed?src=" + "x" * 120,
        "calendarUpdatedAt": 1_750_000_000_000,
        "orderAt": 1_750_000_000_000,
        "deleted": deleted,
    }


print("== how big can a legal state get? ==")
for tasks, text, tombs in [
    (MAX_TASKS, MAX_TEXT, MAX_TOMBSTONES),
    (MAX_TASKS, MAX_TEXT, 0),
    (MAX_TASKS, 80, 0),
    (250, MAX_TEXT, MAX_TOMBSTONES),
]:
    payload = json.dumps({"action": "put", "code": "ABCDEF", "state": worst_case(tasks, text, tombs)}).encode()
    size = len(payload)
    label = f"{tasks} tasks x{text} chars + {tombs} tombstones"
    record(
        f"{label} fits in the body limit",
        size <= BODY_LIMIT,
        f"{size} / {BODY_LIMIT} bytes",
    )

print("== the server accepts the largest legal state ==")
state = worst_case()
status, body = post({"action": "create", "state": state})
code = body.get("code", "")
record("a full list can be created", status == 200 and len(code) == 6, f"{status} {body.get('error', '')}")
if code:
    status, got = post({"action": "get", "code": code})
    record("it reads back intact", status == 200 and len(got.get("state", {}).get("tasks", [])) == MAX_TASKS, str(status))

print("== a state the app would never build is still refused ==")
too_many = {"tasks": [], "calendar": None, "calendarUpdatedAt": None, "orderAt": 0, "deleted": {}}
big = {"action": "put", "code": "ABCDEF", "state": too_many}
raw = json.dumps(big).encode().replace(b'"tasks": []', b'"tasks": [' + b",".join(
    [json.dumps({"id": f"t{i}", "text": "x" * 280, "done": False, "day": None, "updatedAt": 1}).encode() for i in range(600)]
) + b"]")
status, _ = post(json.loads(raw.decode()))
record("more than 500 tasks is refused", status == 400, str(status))

print("== summary ==")
print(f"passed: {passed}   failed: {failed}")
os.makedirs("test-results", exist_ok=True)
suite = ET.Element("testsuite", {"name": "payload", "tests": str(len(cases)),
                                "failures": str(sum(1 for c in cases if not c["ok"])),
                                "time": str(int(time.time()))})
for case in cases:
    node = ET.SubElement(suite, "testcase", {"classname": "payload", "name": case["name"]})
    if not case["ok"]:
        ET.SubElement(node, "failure", {"message": "failed"}).text = case["detail"]
ET.ElementTree(suite).write("test-results/payload.xml", encoding="utf-8", xml_declaration=True)
print("report: test-results/payload.xml")
sys.exit(0 if failed == 0 else 1)
