"""
Lost & Found Tracker - Milestone 2
Bennett University | Computational Thinking and Programming (2026CSAE100)

Upgrades over Milestone 1:
  * Data is saved in a SQLite database (survives restarts)
  * Code split into small functions
  * Input validation (date, contact, IDs, empty fields)
  * Smarter matching: similar names/colours/places + nearby dates (difflib)
  * Matches show contact details; found-before-lost pairs are rejected
  * Edit / delete, filter + sort, returned history, richer summary
"""
import re
import sqlite3
from datetime import datetime, date
from difflib import SequenceMatcher

DB_FILE = "lost_found.db"
DATE_FMT = "%d-%m-%Y"
CATEGORIES = ["electronics", "wallet/cards", "bag", "clothing",
              "books/stationery", "keys", "accessories", "other"]
MATCH_THRESHOLD = 6          # out of MAX_SCORE
MAX_SCORE = 11               # 3 + 3 + 2 + 2 + 1


# ---------------------------------------------------------------- database
def connect(path=DB_FILE):
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("""CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL CHECK (type IN ('Lost', 'Found')),
        category TEXT, name TEXT, colour TEXT, place TEXT,
        date TEXT, contact TEXT,
        status TEXT NOT NULL DEFAULT 'Open',
        returned_on TEXT)""")
    conn.commit()
    return conn


# -------------------------------------------------------------- validation
def valid_date(text):
    """DD-MM-YYYY, and not in the future. Returns a date or None."""
    try:
        d = datetime.strptime(text.strip(), DATE_FMT).date()
    except ValueError:
        return None
    return d if d <= date.today() else None


def valid_contact(text):
    text = text.strip()
    email = re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", text)
    phone = re.fullmatch(r"\+?\d{7,15}", re.sub(r"[\s\-()]", "", text))
    return bool(email or phone)


def ask(prompt, check=None, error="Invalid input, try again."):
    """Keep asking until the answer is non-empty and passes `check`."""
    while True:
        answer = input(prompt).strip()
        if answer and (check is None or check(answer)):
            return answer
        print(error)


def ask_category():
    print("Categories:", ", ".join(f"{i}. {c}" for i, c in enumerate(CATEGORIES, 1)))
    pick = ask("Category (number or name): ",
               lambda a: a.lower() in CATEGORIES or (a.isdigit() and 1 <= int(a) <= len(CATEGORIES)),
               "Pick a listed category.")
    return CATEGORIES[int(pick) - 1] if pick.isdigit() else pick.lower()


# ----------------------------------------------------------------- matching
def similarity(a, b):
    """0..1 similarity; one text containing the other counts as 0.9."""
    a, b = a.strip().lower(), b.strip().lower()
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    if a in b or b in a:
        return 0.9
    return SequenceMatcher(None, a, b).ratio()


def match_score(lost, found):
    """Return (score out of 11, list of reasons). Pure function - easy to test."""
    score, reasons = 0, []

    if lost["category"] == found["category"]:
        score += 3; reasons.append("same category (+3)")

    s = similarity(lost["name"], found["name"])
    if s >= 0.8:
        score += 3; reasons.append("same/similar name (+3)")
    elif s >= 0.6:
        score += 2; reasons.append("partly similar name (+2)")

    for field, label in (("colour", "colour"), ("place", "place")):
        s = similarity(lost[field], found[field])
        if s >= 0.8:
            score += 2; reasons.append(f"same {label} (+2)")
        elif s >= 0.6:
            score += 1; reasons.append(f"similar {label} (+1)")

    days = abs((datetime.strptime(lost["date"], DATE_FMT)
                - datetime.strptime(found["date"], DATE_FMT)).days)
    if days <= 2:
        score += 1; reasons.append("dates within 2 days (+1)")
    return score, reasons


def find_matches(conn):
    """All open Lost x open Found pairs scoring >= threshold, best first."""
    lost_items = conn.execute("SELECT * FROM items WHERE type='Lost' AND status='Open'").fetchall()
    found_items = conn.execute("SELECT * FROM items WHERE type='Found' AND status='Open'").fetchall()
    results = []
    for lost in lost_items:
        for found in found_items:
            # an item cannot be found before it was lost
            if datetime.strptime(found["date"], DATE_FMT) < datetime.strptime(lost["date"], DATE_FMT):
                continue
            score, reasons = match_score(lost, found)
            if score >= MATCH_THRESHOLD:
                results.append((score, reasons, lost, found))
    return sorted(results, key=lambda r: r[0], reverse=True)


# --------------------------------------------------------------- operations
def add_item(conn, kind, category, name, colour, place, date_text, contact):
    cur = conn.execute(
        "INSERT INTO items (type, category, name, colour, place, date, contact) VALUES (?,?,?,?,?,?,?)",
        (kind, category.lower(), name.lower(), colour.lower(), place.lower(), date_text, contact))
    conn.commit()
    return cur.lastrowid


def get_item(conn, item_id):
    return conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()


def list_items(conn, kind=None, status=None, category=None, keyword=None, sort="id"):
    sql, args = "SELECT * FROM items WHERE 1=1", []
    for column, value in (("type", kind), ("status", status), ("category", category)):
        if value:
            sql += f" AND {column}=?"; args.append(value)
    if keyword:
        sql += " AND (name LIKE ? OR category LIKE ? OR colour LIKE ? OR place LIKE ?)"
        args += [f"%{keyword.lower()}%"] * 4
    order = {"id": "id", "name": "name", "place": "place"}.get(sort, "id")
    return conn.execute(sql + f" ORDER BY {order}", args).fetchall()


def mark_returned(conn, ids):
    """Returns (updated, skipped) - unknown or already-returned IDs are skipped."""
    updated, skipped = [], []
    for i in ids:
        item = get_item(conn, i)
        if item and item["status"] == "Open":
            conn.execute("UPDATE items SET status='Returned', returned_on=? WHERE id=?",
                         (date.today().strftime(DATE_FMT), i))
            updated.append(i)
        else:
            skipped.append(i)
    conn.commit()
    return updated, skipped


def update_item(conn, item_id, **fields):
    allowed = {"category", "name", "colour", "place", "date", "contact"}
    fields = {k: v for k, v in fields.items() if k in allowed and v}
    if not fields or not get_item(conn, item_id):
        return False
    sets = ", ".join(f"{k}=?" for k in fields)
    conn.execute(f"UPDATE items SET {sets} WHERE id=?", [*fields.values(), item_id])
    conn.commit()
    return True


def delete_item(conn, item_id):
    cur = conn.execute("DELETE FROM items WHERE id=?", (item_id,))
    conn.commit()
    return cur.rowcount > 0


def summary(conn):
    count = lambda where="1=1": conn.execute(f"SELECT COUNT(*) FROM items WHERE {where}").fetchone()[0]
    total = count()
    stats = {"total": total, "lost": count("type='Lost'"), "found": count("type='Found'"),
             "open": count("status='Open'"), "returned": count("status='Returned'")}
    stats["return_rate"] = round(100 * stats["returned"] / total) if total else 0
    stats["top_categories"] = conn.execute(
        "SELECT category, COUNT(*) c FROM items GROUP BY category ORDER BY c DESC LIMIT 3").fetchall()
    stats["hotspots"] = conn.execute(
        "SELECT place, COUNT(*) c FROM items GROUP BY place ORDER BY c DESC LIMIT 3").fetchall()
    return stats


# ------------------------------------------------------------------ display
def show_item(item, show_contact=False):
    line = (f"#{item['id']:<3} {item['type']:<5} {item['status']:<8} {item['category']:<16}"
            f"{item['name']} ({item['colour']}) @ {item['place']} on {item['date']}")
    if show_contact:
        line += f"  | contact: {item['contact']}"
    print(line)


def show_items(items, show_contact=False):
    if not items:
        print("No items found.")
    for item in items:
        show_item(item, show_contact)


def show_matches(matches):
    if not matches:
        print("No possible matches.")
    for score, reasons, lost, found in matches:
        print(f"\nPossible match  (score {score}/{MAX_SCORE})")
        print(f"  Lost  #{lost['id']}: {lost['name']} ({lost['colour']}) @ {lost['place']}  -> {lost['contact']}")
        print(f"  Found #{found['id']}: {found['name']} ({found['colour']}) @ {found['place']}  -> {found['contact']}")
        print("  Why:", ", ".join(reasons))


def ask_ids(prompt):
    ids = []
    for token in input(prompt).split():
        if token.isdigit():
            ids.append(int(token))
        else:
            print(f"Ignoring '{token}' (not a number).")
    return ids


# --------------------------------------------------------------------- menu
def report_flow(conn, kind):
    print(f"\n-- Report {kind.lower()} item --")
    category = ask_category()
    name = ask("Item name: ")
    colour = ask("Colour: ")
    place = ask("Place: ")
    when = ask("Date (DD-MM-YYYY): ", valid_date, "Use DD-MM-YYYY, not a future date.")
    contact = ask("Phone/email: ", valid_contact, "Enter a valid phone (7+ digits) or email.")
    item_id = add_item(conn, kind, category, name, colour, place, when, contact)
    print("Item saved! ID =", item_id)


def edit_flow(conn):
    item_id = ask("Item ID to edit: ", str.isdigit, "Enter a number.")
    item = get_item(conn, int(item_id))
    if not item:
        print("No such item.")
        return
    show_item(item, True)
    print("Press Enter to keep the current value.")
    new = {}
    for field in ("category", "name", "colour", "place"):
        new[field] = input(f"{field} [{item[field]}]: ").strip()
    when = input(f"date [{item['date']}]: ").strip()
    contact = input(f"contact [{item['contact']}]: ").strip()
    if when and not valid_date(when):
        print("Bad date - date not changed."); when = ""
    if contact and not valid_contact(contact):
        print("Bad contact - contact not changed."); contact = ""
    update_item(conn, item["id"], date=when, contact=contact, **new)
    print("Item updated.")


def browse_flow(conn):
    kind = input("Type (Lost/Found/Enter for all): ").strip().capitalize() or None
    status = input("Status (Open/Returned/Enter for all): ").strip().capitalize() or None
    sort = input("Sort by (id/name/place): ").strip().lower() or "id"
    show_items(list_items(conn, kind if kind in ("Lost", "Found") else None,
                          status if status in ("Open", "Returned") else None, sort=sort))


def summary_flow(conn):
    s = summary(conn)
    if not s["total"]:
        print("No data yet.")
        return
    print(f"Total: {s['total']} | Lost: {s['lost']} | Found: {s['found']} | "
          f"Open: {s['open']} | Returned: {s['returned']} ({s['return_rate']}%)")
    print("Top categories:", ", ".join(f"{r['category']} ({r['c']})" for r in s["top_categories"]))
    print("Hotspots:", ", ".join(f"{r['place']} ({r['c']})" for r in s["hotspots"]))


MENU = """
--- LOST AND FOUND TRACKER (Milestone 2) ---
1. Report lost item        7. Edit item
2. Report found item       8. Delete item
3. Browse / filter / sort  9. Returned history
4. Search keyword         10. Summary
5. Find possible matches  11. Exit
6. Mark item(s) returned"""


def main():
    conn = connect()
    while True:
        print(MENU)
        choice = input("Enter choice (1-11): ").strip()
        if choice in ("1", "2"):
            report_flow(conn, "Lost" if choice == "1" else "Found")
        elif choice == "3":
            browse_flow(conn)
        elif choice == "4":
            show_items(list_items(conn, keyword=ask("Search keyword: ")))
        elif choice == "5":
            show_matches(find_matches(conn))
        elif choice == "6":
            done, skipped = mark_returned(conn, ask_ids("Item IDs (space separated): "))
            print(len(done), "item(s) marked as returned.", f"Skipped: {skipped}" if skipped else "")
        elif choice == "7":
            edit_flow(conn)
        elif choice == "8":
            i = ask("Item ID to delete: ", str.isdigit, "Enter a number.")
            ok = input("Type YES to confirm: ").strip() == "YES" and delete_item(conn, int(i))
            print("Deleted." if ok else "Nothing deleted.")
        elif choice == "9":
            show_items(list_items(conn, status="Returned"), show_contact=True)
        elif choice == "10":
            summary_flow(conn)
        elif choice == "11":
            print("Thank you!")
            break
        else:
            print("Invalid choice!")
    conn.close()


if __name__ == "__main__":
    main()
