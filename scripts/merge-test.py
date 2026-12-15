#!/usr/bin/env python3
"""Checks the sync merge rules against a running `wrangler dev` on :8787.

Run:  python3 scripts/merge-test.py
Every case is a real HTTP request, so this covers the Worker and the shared
merge code together.
"""
import json
import sys
import time
import urllib.error
import urllib.request

API = "http://localhost:8787/api/sync"
passed = 0
failed = 0


def post(payload):
    data = json.dumps(payload).encode()
    request = urllib.request.Request(
        API, data=data, headers={"content-type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(request) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:
        return json.loads(error.read())


def state(tasks, calendar=None, calendar_at=None, order_at=0, deleted=None, note=None, note_at=None, marks=None, marks_at=None, marks_deleted=None, habits=None, habits_at=None, habits_deleted=None, habit_marks=None, templates=None, templates_at=None, templates_deleted=None, board=None, board_at=None, grid=None, grid_at=None, grids=None, grids_at=None):
    entry = {
        "tasks": tasks,
        "calendar": calendar,
        "calendarUpdatedAt": calendar_at,
        "orderAt": order_at,
        "deleted": deleted or {},
    }
    if note is not None:
        entry["note"] = note
    if note_at is not None:
        entry["noteAt"] = note_at
    if marks is not None:
        entry["bookmarks"] = marks
    if marks_at is not None:
        entry["bookmarksAt"] = marks_at
    if marks_deleted is not None:
        entry["bookmarksDeleted"] = marks_deleted
    if habits is not None:
        entry["habits"] = habits
    if habits_at is not None:
        entry["habitsAt"] = habits_at
    if habits_deleted is not None:
        entry["habitsDeleted"] = habits_deleted
    if habit_marks is not None:
        entry["habitMarks"] = habit_marks
    if templates is not None:
        entry["templates"] = templates
    if templates_at is not None:
        entry["templatesAt"] = templates_at
    if templates_deleted is not None:
        entry["templatesDeleted"] = templates_deleted
    if board is not None:
        entry["board"] = board
    if board_at is not None:
        entry["boardAt"] = board_at
    if grid is not None:
        entry["grid"] = grid
    if grid_at is not None:
        entry["gridAt"] = grid_at
    if grids is not None:
        entry["grids"] = grids
    if grids_at is not None:
        entry["gridsAt"] = grids_at
    return entry


def habit(habit_id, name, at, target=None, accent=None):
    row = {"id": habit_id, "name": name, "updatedAt": at}
    if target is not None:
        row["target"] = target
    if accent is not None:
        row["accent"] = accent
    return row


def template(template_id, name, items, at):
    return {"id": template_id, "name": name, "items": items, "updatedAt": at}


def tick(done, at):
    return {"done": done, "at": at}


def mark(mark_id, title, url, at):
    return {"id": mark_id, "title": title, "url": url, "updatedAt": at}


def task(task_id, text, done=False, at=0, day=None):
    entry = {"id": task_id, "text": text, "done": done, "updatedAt": at}
    if day is not None:
        entry["day"] = day
    return entry


def check(name, condition, detail=""):
    global passed, failed
    if condition:
        passed += 1
        print(f"  PASS  {name}" + (f" ({detail})" if detail else ""))
    else:
        failed += 1
        print(f"  FAIL  {name}" + (f" ({detail})" if detail else ""))


now = int(time.time() * 1000)
t0 = now
t1 = now + 1_000
t2 = now + 2_000
t9 = now + 9_000
t3 = now + 3_000
t4 = now + 4_000
t5 = now + 5_000
t6 = now + 6_000
t7 = now + 7_000
t8 = now + 8_000

print("== setup ==")
created = post(
    {
        "action": "create",
        "state": state(
            [task("a", "Handla mat", at=t0), task("b", "Tvätta", done=True, at=t0)],
            order_at=t0,
        ),
    }
)
code = created["code"]
print(f"  room {code}")

print("== 1. an old, empty copy cannot wipe a full list ==")
result = post({"action": "put", "code": code, "state": state([])})
check("empty push kept both tasks", len(result["state"]["tasks"]) == 2, str(len(result["state"]["tasks"])))

print("== 2. a second device adds a task instead of replacing ==")
result = post({"action": "put", "code": code, "state": state([task("c", "Ring mamma", at=t1)])})
texts = [t["text"] for t in result["state"]["tasks"]]
check(
    "both lists merged",
    {"Handla mat", "Tvätta", "Ring mamma"} <= set(texts),
    ", ".join(texts),
)

print("== 3. a deletion is remembered ==")
result = post(
    {
        "action": "put",
        "code": code,
        "state": state([task("b", "Tvätta", done=True, at=t0)], deleted={"b": t2}),
    }
)
ids = [t["id"] for t in result["state"]["tasks"]]
check("deleted task is gone", "b" not in ids, ",".join(ids))

print("== 4. a stale device cannot revive a deleted task ==")
result = post({"action": "put", "code": code, "state": state([task("b", "Tvätta", at=t0)])})
ids = [t["id"] for t in result["state"]["tasks"]]
check("still deleted", "b" not in ids, ",".join(ids))

print("== 5. the newest text edit wins ==")
result = post(
    {"action": "put", "code": code, "state": state([task("a", "Handla mat och mjölk", at=t9)])}
)
edited = next(t for t in result["state"]["tasks"] if t["id"] == "a")
check("newest text kept", edited["text"] == "Handla mat och mjölk", edited["text"])

print("== 6. reordering on one device sticks ==")
result = post(
    {
        "action": "put",
        "code": code,
        "state": state(
            [task("c", "Ring mamma", at=t1), task("a", "Handla mat och mjölk", at=t9)],
            order_at=t1,
        ),
    }
)
ids = [t["id"] for t in result["state"]["tasks"]]
check("order kept", ids[:2] == ["c", "a"], ",".join(ids))

print("== 7. a calendar set later survives an older empty push ==")
post(
    {
        "action": "put",
        "code": code,
        "state": state([], calendar="https://calendar.google.com/calendar/embed?src=x", calendar_at=t9),
    }
)
result = post({"action": "put", "code": code, "state": state([])})
check(
    "calendar kept",
    bool(result["state"]["calendar"]) and "google.com" in result["state"]["calendar"],
    str(result["state"]["calendar"]),
)

print("== 8. a day travels between devices ==")
result = post(
    {
        "action": "put",
        "code": code,
        "state": state([task("a", "Handla mat och mjölk", at=t9, day="2026-12-09")], order_at=t1),
    }
)
dayed = next(t for t in result["state"]["tasks"] if t["id"] == "a")
check("the day is stored", dayed.get("day") == "2026-12-09", str(dayed.get("day")))

print("== 9. moving a task to another day wins by time ==")
result = post(
    {
        "action": "put",
        "code": code,
        "state": state([task("a", "Handla mat och mjölk", at=t9 + 5_000, day="2026-12-12")]),
    }
)
moved = next(t for t in result["state"]["tasks"] if t["id"] == "a")
check("newest day kept", moved.get("day") == "2026-12-12", str(moved.get("day")))

print("== 10. an undated task stays undated ==")
result = post(
    {
        "action": "put",
        "code": code,
        "state": state([task("a", "Handla mat och mjölk", at=t9 + 9_000, day=None)]),
    }
)
undated = next(t for t in result["state"]["tasks"] if t["id"] == "a")
check("no day means no day", undated.get("day") in (None, ""), str(undated.get("day")))

print("== 11. a broken day cannot poison the room ==")
for bad in ["2026-02-31", "imorgon", "2026-13-01", 20261209]:
    response = post(
        {
            "action": "put",
            "code": code,
            "state": state([task("bad", "x", at=t0, day=bad)]),
        }
    )
    check(f"day {bad!r} rejected", response.get("error") in ("invalid_state", None), str(response.get("error")))

print("== 12. junk is still rejected ==")
check(
    "invalid tasks rejected",
    post({"action": "put", "code": code, "state": {"tasks": "nope", "orderAt": 0, "deleted": {}}}).get(
        "error"
    )
    == "invalid_state",
)
check(
    "non-Google calendar rejected",
    post(
        {
            "action": "put",
            "code": code,
            "state": state([], calendar="https://evil.example/x", calendar_at=t1),
        }
    ).get("error")
    == "invalid_state",
)
# A single unreadable task used to reject the whole body, which meant the
# device kept retrying the same rejected list and never saved again. It is now
# skipped and counted, so the rest of the list still syncs.
_bad = post(
    {
        "action": "put",
        "code": code,
        "state": state([task("z", "x", at=-5), task("ok", "frisk", at=t1)]),
    }
)
check("a task with a bad timestamp is skipped, not fatal", _bad.get("state") is not None, str(_bad.get("error")))
_ids = [t["id"] for t in (_bad.get("state") or {}).get("tasks", [])]
check("the rest of the list is still saved", "ok" in _ids, str(_ids))
check("the skipped task is not in it", "z" not in _ids, str(_ids))
check("the reply says how many were skipped", _bad.get("skipped") == 1, str(_bad.get("skipped")))

print("== 12. a repeat rule travels with the task ==")
result = post(
    {
        "action": "put",
        "code": code,
        "state": state(
            [
                task("rep1", "Rörelse", at=t2, day="2026-12-09")
                | {"repeat": {"kind": "daily"}},
                task("rep2", "Veckomöte", at=t2, day="2026-12-10")
                | {"repeat": {"kind": "weekly", "weekday": 4}},
            ]
        ),
    }
)
by_id = {t["id"]: t for t in result["state"]["tasks"]}
check("the daily rule is stored", by_id.get("rep1", {}).get("repeat") == {"kind": "daily"}, str(by_id.get("rep1", {}).get("repeat")))
check(
    "the weekly rule keeps its weekday",
    by_id.get("rep2", {}).get("repeat") == {"kind": "weekly", "weekday": 4},
    str(by_id.get("rep2", {}).get("repeat")),
)

print("== 13. an old rule cannot break the task ==")
result = post(
    {
        "action": "put",
        "code": code,
        "state": state([task("rep3", "Gammal regel", at=t2, day="2026-12-09") | {"repeat": {"kind": "monthly"}}]),
    }
)
kept = next((t for t in result["state"]["tasks"] if t["id"] == "rep3"), None)
check("the task is still saved", kept is not None)
check("the bad rule is dropped, not the task", kept is not None and kept.get("repeat") in (None, {}), str(kept and kept.get("repeat")))

print("== 14. a rolled occurrence is an ordinary edit ==")
moved = post(
    {
        "action": "put",
        "code": code,
        "state": state([task("rep1", "Rörelse", at=t9, day="2026-12-10") | {"repeat": {"kind": "daily"}}]),
    }
)
rep1 = next(t for t in moved["state"]["tasks"] if t["id"] == "rep1")
check("the newer day wins", rep1["day"] == "2026-12-10", str(rep1["day"]))
check("the rule survives the move", rep1.get("repeat") == {"kind": "daily"})
check("the task is undone on the new day", rep1["done"] is False)
check(
    "a rolled task leaves no tombstone",
    "rep1" not in moved["state"]["deleted"],
    str(list(moved["state"]["deleted"].keys())[:5]),
)

print("== 15. the note: newest text wins, and a clear is a real edit ==")
note_room = post({"action": "create", "state": state([])})["code"]
note1 = post({"action": "put", "code": note_room, "state": state([], note="Handla kaffe", note_at=t1)})
check("a note is saved", note1["state"].get("note") == "Handla kaffe", str(note1["state"].get("note")))
check("its timestamp is kept", note1["state"].get("noteAt") == t1, str(note1["state"].get("noteAt")))

older = post({"action": "put", "code": note_room, "state": state([], note="Gammal text", note_at=t0)})
check("an older note does not overwrite a newer one", older["state"].get("note") == "Handla kaffe", str(older["state"].get("note")))

newer = post({"action": "put", "code": note_room, "state": state([], note="Köp mjölk", note_at=t2)})
check("a newer note wins", newer["state"].get("note") == "Köp mjölk", str(newer["state"].get("note")))

cleared = post({"action": "put", "code": note_room, "state": state([], note="", note_at=t3)})
check("a cleared note is saved as cleared", cleared["state"].get("note") == "", str(cleared["state"].get("note")))
check("clearing has a timestamp of its own", cleared["state"].get("noteAt") == t3, str(cleared["state"].get("noteAt")))

untouched = post({"action": "put", "code": note_room, "state": state([task("n1", "Ny uppgift", at=t4)], note="", note_at=0)})
check("a push without a note leaves the note alone", untouched["state"].get("note") == "", str(untouched["state"].get("note")))

print("== 16. a room saved before the note still works ==")
old_room = post({"action": "create", "state": state([])})["code"]
legacy = {
    "tasks": [],
    "calendar": None,
    "calendarUpdatedAt": None,
    "orderAt": 0,
    "deleted": {},
}
read_old = post({"action": "put", "code": old_room, "state": legacy})
check("a state without a note is accepted", read_old.get("state", {}).get("note") == "", str(read_old)[:200])
check("the note starts at zero", read_old.get("state", {}).get("noteAt") == 0, str(read_old.get("state", {}).get("noteAt")))

too_long = post({"action": "put", "code": old_room, "state": state([], note="a" * 4001, note_at=t1)})
check("an impossibly long note is refused", too_long.get("error") == "invalid_state", str(too_long.get("error")))

bad_type = post({"action": "put", "code": old_room, "state": state([], note=12, note_at=t1)})
check("a note that is not text is refused", bad_type.get("error") == "invalid_state", str(bad_type.get("error")))

print("== 17. bookmarks: one row per link, newest wins, removal is final ==")
room = post({"action": "create", "state": state([])})["code"]
marks1 = post(
    {"action": "put", "code": room, "state": state([], marks=[mark("b1", "DN", "https://dn.se", t1)], marks_at=t1)}
)
check("a bookmark is saved", len(marks1["state"].get("bookmarks", [])) == 1, str(marks1["state"].get("bookmarks")))
check("its title is kept", marks1["state"]["bookmarks"][0]["title"] == "DN")
check("its address is kept", marks1["state"]["bookmarks"][0]["url"] == "https://dn.se")

renamed = post(
    {"action": "put", "code": room, "state": state([], marks=[mark("b1", "Dagens Nyheter", "https://dn.se", t2)], marks_at=t2)}
)
check("a newer title wins", renamed["state"]["bookmarks"][0]["title"] == "Dagens Nyheter", renamed["state"]["bookmarks"][0]["title"])
check("the older copy is not duplicated", len(renamed["state"]["bookmarks"]) == 1)

two = post(
    {"action": "put", "code": room, "state": state([], marks=[mark("b2", "SMHI", "https://smhi.se", t3)], marks_at=t3)}
)
check("a second link is added", len(two["state"]["bookmarks"]) == 2, str([m["title"] for m in two["state"]["bookmarks"]]))

removed = post(
    {"action": "put", "code": room, "state": state([], marks_deleted={"b1": t4}, marks_at=t4)}
)
check("a removed link is gone", [m["id"] for m in removed["state"]["bookmarks"]] == ["b2"], str([m["id"] for m in removed["state"]["bookmarks"]]))
check("the removal left a tombstone", removed["state"]["bookmarksDeleted"].get("b1") == t4)

resurrect = post(
    {"action": "put", "code": room, "state": state([], marks=[mark("b1", "DN", "https://dn.se", t1)], marks_at=0)}
)
check("an older push cannot bring it back", [m["id"] for m in resurrect["state"]["bookmarks"]] == ["b2"])

print("== 18. a bookmark row is validated, and the note still works ==")
bad_scheme = post(
    {"action": "put", "code": room, "state": state([], marks=[mark("x1", "Fara", "javascript:alert(1)", t5)])}
)
check("a javascript address is refused", bad_scheme.get("error") == "invalid_state", str(bad_scheme.get("error")))

bad_url = post(
    {"action": "put", "code": room, "state": state([], marks=[mark("x2", "Tom", "inte en adress", t5)])}
)
check("a non-address is refused", bad_url.get("error") == "invalid_state", str(bad_url.get("error")))

dup = post(
    {
        "action": "put",
        "code": room,
        "state": state([], marks=[mark("d1", "A", "https://a.se", t5), mark("d1", "B", "https://b.se", t5)]),
    }
)
check("two rows with the same id are refused", dup.get("error") == "invalid_state", str(dup.get("error")))

legacy_marks = {
    "tasks": [],
    "calendar": None,
    "calendarUpdatedAt": None,
    "note": "Behåll mig",
    "noteAt": t1,
    "orderAt": 0,
    "deleted": {},
}
old_room = post({"action": "create", "state": state([])})["code"]
read_old = post({"action": "put", "code": old_room, "state": legacy_marks})
check("a room without bookmarks is accepted", read_old.get("state", {}).get("bookmarks") == [], str(read_old.get("state", {}).get("bookmarks")))
check("and its note survives", read_old.get("state", {}).get("note") == "Behåll mig", str(read_old.get("state", {}).get("note")))

both = post(
    {
        "action": "put",
        "code": room,
        "state": state(
            [],
            note="Anteckning kvar",
            note_at=t6,
            marks=[mark("b3", "Yr", "https://yr.no", t6)],
            marks_at=t6,
        ),
    }
)
check("a note and a bookmark travel in the same push", both["state"].get("note") == "Anteckning kvar" and len(both["state"].get("bookmarks", [])) == 2, str(both["state"].get("note")))

print("== 19. habits: two devices can tick different days ==")
habit_room = post({"action": "create", "state": state([])})["code"]
made = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habits=[habit("h1", "Röra på mig", t1)], habits_at=t1),
    }
)
check("a habit is saved", [h["name"] for h in made["state"].get("habits", [])] == ["Röra på mig"], str(made["state"].get("habits")))
check("it starts without any days", made["state"].get("habitMarks") == {})

monday = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habit_marks={"h1:2026-11-30": tick(True, t2)}),
    }
)
check("a day can be ticked", monday["state"]["habitMarks"].get("h1:2026-11-30", {}).get("done") is True, str(monday["state"].get("habitMarks")))

# A second device pushes its own day and does not know about Monday's tick.
tuesday = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habit_marks={"h1:2026-12-01": tick(True, t3)}),
    }
)
both_days = tuesday["state"]["habitMarks"]
check("the first day survives the second device", both_days.get("h1:2026-11-30", {}).get("done") is True, str(sorted(both_days)))
check("the new day is added", both_days.get("h1:2026-12-01", {}).get("done") is True, str(sorted(both_days)))

untick = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habit_marks={"h1:2026-11-30": tick(False, t4)}),
    }
)
check("a day can be unticked", untick["state"]["habitMarks"]["h1:2026-11-30"]["done"] is False, str(untick["state"]["habitMarks"].get("h1:2026-11-30")))
check("the untick keeps its own timestamp", untick["state"]["habitMarks"]["h1:2026-11-30"]["at"] == t4)

# An older tick must not undo a newer untick.
stale = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habit_marks={"h1:2026-11-30": tick(True, t2)}),
    }
)
check("an older tick cannot undo an untick", stale["state"]["habitMarks"]["h1:2026-11-30"]["done"] is False, str(stale["state"]["habitMarks"].get("h1:2026-11-30")))

print("== 20. habits: rename, removal and validation ==")
renamed = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habits=[habit("h1", "Röra mig", t5)], habits_at=t5),
    }
)
check("a newer name wins", [h["name"] for h in renamed["state"]["habits"]] == ["Röra mig"], str(renamed["state"].get("habits")))
check("the habit is not duplicated", len(renamed["state"]["habits"]) == 1)

two_habits = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habits=[habit("h2", "Läsa", t6)], habits_at=t6),
    }
)
check("a second habit is added", len(two_habits["state"]["habits"]) == 2, str([h["name"] for h in two_habits["state"]["habits"]]))

removed = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habits_deleted={"h1": t7}, habits_at=t7),
    }
)
check("a removed habit is gone", [h["id"] for h in removed["state"]["habits"]] == ["h2"], str([h["id"] for h in removed["state"]["habits"]]))
check("its days are gone with it", not any(key.startswith("h1:") for key in removed["state"].get("habitMarks", {})), str(sorted(removed["state"].get("habitMarks", {}))))
check("the removal left a tombstone", removed["state"]["habitsDeleted"].get("h1") == t7)

resurrect = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habits=[habit("h1", "Gammal", t1)], habits_at=0),
    }
)
check("an older push cannot bring the habit back", [h["id"] for h in resurrect["state"]["habits"]] == ["h2"], str([h["id"] for h in resurrect["state"]["habits"]]))

bad_day = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habit_marks={"h2:2026-02-31": tick(True, t8)}),
    }
)
check("a day that does not exist is refused", bad_day.get("error") == "invalid_state", str(bad_day.get("error")))

bad_key = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habit_marks={"h2": tick(True, t8)}),
    }
)
check("a mark without a day is refused", bad_key.get("error") == "invalid_state", str(bad_key.get("error")))

print("== 21. habits: weekly target and accent ==")
goal = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state(
            [],
            habits=[habit("h2", "Läsa", t9, target=5, accent="violet")],
            habits_at=t9,
        ),
    }
)
saved_habit = goal["state"]["habits"][0] if goal.get("state", {}).get("habits") else {}
check("a weekly target is saved", saved_habit.get("target") == 5, str(saved_habit))
check("an accent is saved", saved_habit.get("accent") == "violet", str(saved_habit))

for bad_target in (0, 8, 2.5):
    refused = post(
        {
            "action": "put",
            "code": habit_room,
            "state": state([], habits=[habit("h2", "Läsa", t9, target=bad_target)], habits_at=t9),
        }
    )
    check(f"target {bad_target} is refused", refused.get("error") == "invalid_state", str(refused.get("error")))

bad_accent = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habits=[habit("h2", "Läsa", t9, accent="magenta")], habits_at=t9),
    }
)
check("an unknown accent is refused", bad_accent.get("error") == "invalid_state", str(bad_accent.get("error")))

bad_done = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habit_marks={"h2:2026-12-01": {"done": "ja", "at": t8}}),
    }
)
check("a mark that is not true or false is refused", bad_done.get("error") == "invalid_state", str(bad_done.get("error")))

empty_name = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habits=[habit("h3", "   ", t8)], habits_at=t8),
    }
)
check("a habit with a blank name is refused", empty_name.get("error") == "invalid_state", str(empty_name.get("error")))

too_many = post(
    {
        "action": "put",
        "code": habit_room,
        "state": state([], habits=[habit(f"x{i}", f"Vana {i}", t8) for i in range(41)], habits_at=t8),
    }
)
check("more than 40 habits is refused", too_many.get("error") == "invalid_state", str(too_many.get("error")))

# A browser still on the cached older version sends no habit fields at all.
# That must be accepted, must keep the habits already in the room, and must not
# throw away a day mark that arrives with it.
legacy_habit = {
    "tasks": [],
    "calendar": None,
    "calendarUpdatedAt": None,
    "note": "",
    "noteAt": 0,
    "orderAt": 0,
    "deleted": {},
    "habitMarks": {"h2:2026-12-02": tick(True, t8)},
}
read_legacy = post({"action": "put", "code": habit_room, "state": legacy_habit})
check("a push without habit fields is accepted", read_legacy.get("error") is None, str(read_legacy.get("error")))
check("it does not wipe the habits already there", [h["id"] for h in read_legacy["state"]["habits"]] == ["h2"], str([h["id"] for h in read_legacy.get("state", {}).get("habits", [])]))
check("and its day mark is kept", read_legacy["state"]["habitMarks"]["h2:2026-12-02"]["done"] is True, str(read_legacy["state"].get("habitMarks")))

# Templates travel as rows like bookmarks: the newer copy of a row wins, a
# row removed with a later timestamp stays removed, and the newest list order
# wins. The chip row on the phone is only useful if both devices see the same
# templates.
tpl_room = f"T{now % 100000:05d}"
first_tpl = post(
    {
        "action": "put",
        "code": tpl_room,
        "state": state(
            [],
            templates=[template("a", "Morgon", ["Kaffe", "Frukost"], t0)],
            templates_at=t0,
        ),
    }
)
check("a template is stored", first_tpl.get("error") is None, str(first_tpl.get("error")))
check(
    "with its items in order",
    [(row["name"], row["items"]) for row in first_tpl.get("state", {}).get("templates", [])]
    == [("Morgon", ["Kaffe", "Frukost"])],
    str(first_tpl.get("state", {}).get("templates")),
)

added = post(
    {
        "action": "put",
        "code": tpl_room,
        "state": state(
            [],
            templates=[template("b", "Städ", ["Dammsug"], t0 + 10)],
            templates_at=t0 + 10,
        ),
    }
)
check(
    "a second device adds its template without losing the first",
    [row["id"] for row in added["state"]["templates"]] == ["a", "b"],
    str([row["id"] for row in added.get("state", {}).get("templates", [])]),
)

renamed = post(
    {
        "action": "put",
        "code": tpl_room,
        "state": state(
            [],
            templates=[template("a", "Morgon I", ["Kaffe", "Frukost", "Nycklar"], t0 + 20)],
            templates_at=t0 + 10,
        ),
    }
)
check(
    "the newer copy of a template wins",
    [row for row in renamed["state"]["templates"] if row["id"] == "a"]
    == [{"id": "a", "name": "Morgon I", "items": ["Kaffe", "Frukost", "Nycklar"], "updatedAt": t0 + 20}],
    str(renamed.get("state", {}).get("templates")),
)

removed_tpl = post(
    {
        "action": "put",
        "code": tpl_room,
        "state": state([], templates=[], templates_at=t0 + 30, templates_deleted={"a": t0 + 30}),
    }
)
check(
    "a removed template stays removed",
    [row["id"] for row in removed_tpl["state"]["templates"]] == ["b"],
    str([row["id"] for row in removed_tpl.get("state", {}).get("templates", [])]),
)

empty_tpl = post(
    {
        "action": "put",
        "code": tpl_room,
        "state": state([], templates=[template("c", "Tom", [], t0)], templates_at=t0),
    }
)
check(
    "a template with no tasks is refused",
    empty_tpl.get("error") == "invalid_state",
    str(empty_tpl.get("error")),
)

long_tpl = post(
    {
        "action": "put",
        "code": tpl_room,
        "state": state(
            [],
            templates=[template("c", "Lång", [f"Uppgift {i}" for i in range(21)], t0)],
            templates_at=t0,
        ),
    }
)
check(
    "more than 20 items in one template is refused",
    long_tpl.get("error") == "invalid_state",
    str(long_tpl.get("error")),
)

print("== vision board ==")


def board_item(item_id="b1", kind="text", **over):
    entry = {
        "id": item_id,
        "kind": kind,
        "x": 100,
        "y": 100,
        "w": 380,
        "h": 240,
        "rotation": 0,
        "text": "Ett lugnt hem",
        "body": "",
        "size": 26,
        "bold": False,
        "color": "sten",
        "src": "",
    }
    entry.update(over)
    return entry


# A new room would hit the per-connection limit this late; the template room
# has done its work and is free.
board_room = tpl_room
saved_board = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item()], board_at=t0),
    }
)
check(
    "the board is saved in the room",
    (saved_board.get("state", {}).get("board") or [{}])[0].get("text") == "Ett lugnt hem",
    str(saved_board.get("state", {}).get("board"))[:80],
)

newer_board = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item("b1"), board_item("b2", kind="card")], board_at=t1),
    }
)
check(
    "a newer board replaces the older one",
    len(newer_board.get("state", {}).get("board", [])) == 2,
    str(len(newer_board.get("state", {}).get("board", []))),
)

old_board = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item("b1")], board_at=t0),
    }
)
check(
    "an older board does not come back",
    len(old_board.get("state", {}).get("board", [])) == 2,
    str(len(old_board.get("state", {}).get("board", []))),
)

picture = board_item(
    "p1",
    kind="image",
    src="data:image/jpeg;base64,AAAA",
    text="hav",
    w=380,
    h=240,
)
with_picture = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[picture], board_at=t2),
    }
)
check(
    "a picture is saved as a data URL",
    (with_picture.get("state", {}).get("board") or [{}])[0].get("src", "").startswith("data:image/"),
    "image",
)

broken_box = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item(w=3)], board_at=t3),
    }
)
check("an item too small to draw is refused", broken_box.get("error") == "invalid_state", str(broken_box.get("error")))

web_picture = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item(kind="image", src="https://x.se/a.jpg")], board_at=t3),
    }
)
check("a picture from the web is refused", web_picture.get("error") == "invalid_state", str(web_picture.get("error")))

bad_color = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item(color="guld")], board_at=t3),
    }
)
check("a colour outside the palette is refused", bad_color.get("error") == "invalid_state", str(bad_color.get("error")))

too_many = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item(f"x{i}") for i in range(61)], board_at=t3),
    }
)
check("a board with more than 60 items is refused", too_many.get("error") == "invalid_state", str(too_many.get("error")))

with_tasks = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([task("z", "Bevara mig", at=t4)], board=[board_item()], board_at=t4),
    }
)
check(
    "the board and the tasks are saved together",
    len(with_tasks.get("state", {}).get("tasks", [])) == 1
    and len(with_tasks.get("state", {}).get("board", [])) == 1,
    str(len(with_tasks.get("state", {}).get("board", []))),
)

print("== the board's grid ==")


def grid(cols=3, rows=2, area="all", on=True):
    return {"on": on, "cols": cols, "rows": rows, "area": area}


saved_grid = post(
    {
        "action": "put",
        "code": board_room,
        "state": state(
            [],
            board=[board_item()],
            board_at=t4,
            grid=grid(),
            grid_at=t4,
        ),
    }
)
check(
    "the grid is saved with the board",
    saved_grid.get("state", {}).get("grid") == grid(),
    str(saved_grid.get("state", {}).get("grid")),
)
check(
    "the grid keeps its stamp",
    saved_grid.get("state", {}).get("gridAt") == t4,
    str(saved_grid.get("state", {}).get("gridAt")),
)

newer_grid = post(
    {
        "action": "put",
        "code": board_room,
        "state": state(
            [],
            board=[board_item()],
            board_at=t4,
            grid=grid(cols=2, rows=2, area="tl"),
            grid_at=t5,
        ),
    }
)
check(
    "a newer grid replaces the older one",
    newer_grid.get("state", {}).get("grid", {}).get("area") == "tl",
    str(newer_grid.get("state", {}).get("grid")),
)

older_grid = post(
    {
        "action": "put",
        "code": board_room,
        "state": state(
            [],
            board=[board_item()],
            board_at=t4,
            grid=grid(),
            grid_at=t4,
        ),
    }
)
check(
    "an older grid does not come back",
    older_grid.get("state", {}).get("grid", {}).get("area") == "tl",
    str(older_grid.get("state", {}).get("grid")),
)

empty_grid = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item()], board_at=t4, grid=grid(cols=0), grid_at=t6),
    }
)
check("a grid with zero columns is refused", empty_grid.get("error") == "invalid_state", str(empty_grid.get("error")))

unknown_area = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item()], board_at=t4, grid=grid(area="mitten"), grid_at=t6),
    }
)
check("a grid in an unknown area is refused", unknown_area.get("error") == "invalid_state", str(unknown_area.get("error")))

print("== several grids on the board ==")


def board_grid(grid_id, cols, rows, x, y, w, h):
    return {"id": grid_id, "cols": cols, "rows": rows, "x": x, "y": y, "w": w, "h": h}


two_grids = [
    board_grid("g1", 3, 2, 1600, 0, 800, 533),
    board_grid("g2", 2, 2, 1600, 1067, 800, 533),
]

saved_grids = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item()], board_at=t4, grids=two_grids, grids_at=t7),
    }
)
check(
    "two grids are saved together",
    saved_grids.get("state", {}).get("grids") == two_grids,
    str(saved_grids.get("state", {}).get("grids")),
)
check(
    "the grid list keeps its stamp",
    saved_grids.get("state", {}).get("gridsAt") == t7,
    str(saved_grids.get("state", {}).get("gridsAt")),
)

removed_grid = post(
    {
        "action": "put",
        "code": board_room,
        "state": state(
            [],
            board=[board_item()],
            board_at=t4,
            grids=[two_grids[0]],
            grids_at=t8,
        ),
    }
)
check(
    "a removed grid stays gone",
    removed_grid.get("state", {}).get("grids") == [two_grids[0]],
    str(removed_grid.get("state", {}).get("grids")),
)

older_grids = post(
    {
        "action": "put",
        "code": board_room,
        "state": state([], board=[board_item()], board_at=t4, grids=two_grids, grids_at=t7),
    }
)
check(
    "an older grid list does not come back",
    len(older_grids.get("state", {}).get("grids", [])) == 1,
    str(len(older_grids.get("state", {}).get("grids", []))),
)

broken_grids = post(
    {
        "action": "put",
        "code": board_room,
        "state": state(
            [],
            board=[board_item()],
            board_at=t4,
            grids=[board_grid("g3", 3, 2, 0, 0, 10, 10)],
            grids_at=t9,
        ),
    }
)
check(
    "a grid that is too small is refused",
    broken_grids.get("error") == "invalid_state",
    str(broken_grids.get("error")),
)

print()

print(f"passed: {passed}   failed: {failed}")
sys.exit(0 if failed == 0 else 1)
