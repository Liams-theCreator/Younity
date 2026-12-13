"""Run only on the disposable compatibility stack with JWT_TTL_SECONDS=40."""
import os
import sys
from datetime import datetime, timedelta, timezone

from journeys import BASE, MEETING, button, enter, go, login
from playwright.sync_api import expect, sync_playwright


def exercise(page):
    login(page, "organizer@younity.test", os.environ["DEMO_ACCOUNT_PASSWORD"])
    api = page.context.request
    events = BASE + "/api/organizer-events"
    now = datetime.now(timezone.utc)
    created = api.post(events, data=dict(
        title="Session fixture", description="Temporary test event", format="ONLINE",
        onlineUrl=MEETING, registrationMode="AUTOMATIC",
        startDate=(now + timedelta(days=2)).isoformat(),
        endDate=(now + timedelta(days=3)).isoformat()))
    assert created.status == 201, created.status
    event = created.json()
    path = "/organizer/events/" + event["id"] + "/edit"
    go(page, path)
    title = page.get_by_label("Event title", exact=True)
    expect(title).to_have_value("Session fixture")
    enter(title, "Unsaved session edit")
    other = page.context.new_page()
    go(other, "/organizer/events")
    page.bring_to_front()
    dialog = page.get_by_role("alertdialog")
    expect(dialog).to_be_visible(timeout=20000)
    expect(other.get_by_role("alertdialog")).to_be_visible()
    remaining = int(api.get(BASE + "/api/auth/me").headers["x-session-remaining"])
    assert remaining >= 20000
    print("warning ms", remaining, flush=True)
    expect(button(page, "Extend session")).to_be_focused()
    page.keyboard.press("Enter")
    expect(dialog).to_be_hidden()
    expect(other.get_by_role("alertdialog")).to_be_hidden()
    expect(title).to_have_value("Unsaved session edit")
    assert api.get(BASE + "/api/auth/me").headers["x-session-extensions"] == "9"
    print("keyboard extension and second tab PASS", flush=True)
    expect(dialog).to_be_visible(timeout=20000)
    page.keyboard.press("Escape")
    page.wait_for_url("**/login", timeout=40000)
    other.wait_for_url("**/login")
    other.close()
    assert api.patch(events + "/" + event["id"], data={"title": "Expired"}).status == 401
    enter(page.get_by_label("Email Address", exact=True), "organizer@younity.test")
    enter(page.get_by_label("Password", exact=True), os.environ["DEMO_ACCOUNT_PASSWORD"])
    button(page, "Sign In to Younity").click()
    page.wait_for_url(BASE + path)
    expect(title).to_have_value("Unsaved session edit")
    assert api.get(events + "/" + event["id"]).json()["title"] == "Session fixture"
    button(page, "Save draft from action dock").click()
    expect(page.get_by_text("Draft saved.", exact=True)).to_be_visible()
    assert api.get(events + "/" + event["id"]).json()["title"] == "Unsaved session edit"
    stale = api.patch(events + "/" + event["id"], data={"title": "Overwritten"},
                      headers={"If-Match": '"' + event["updatedAt"] + '"'})
    assert stale.status == 409
    print("expiry, denied save, reauthentication, restore, explicit save, conflict PASS")
    enter(title, "Discard on logout")
    second = page.context.new_page()
    go(second, "/organizer/events")
    second.locator("header details summary").first.click()
    button(second, "Sign out").click()
    page.wait_for_url("**/login")
    expect(title).to_have_count(0)
    enter(page.get_by_label("Email Address", exact=True), "student@younity.test")
    enter(page.get_by_label("Password", exact=True), os.environ["DEMO_ACCOUNT_PASSWORD"])
    button(page, "Sign In to Younity").click()
    page.wait_for_url("**/student/dashboard")
    expect(page.get_by_text("Discard on logout")).to_have_count(0)
    assert api.get(events + "/" + event["id"]).status == 403
    print("cross-tab logout and different account isolation PASS")


if __name__ == "__main__":
    with sync_playwright() as pw:
        product = sys.argv[1]
        binary = os.environ[product.upper() + "_BIN"]
        browser = (pw.firefox.launch(channel="moz-firefox", executable_path=binary)
                   if product == "firefox" else pw.chromium.launch(executable_path=binary))
        print(product, browser.version, flush=True)
        p = browser.new_context(ignore_https_errors=True).new_page()
        diagnostics = []
        p.on("pageerror", lambda e: diagnostics.append(("pageerror", str(e).split("https:")[0][:110])))
        p.on("console", lambda m: diagnostics.append((m.type, m.text.split("https:")[0][:150])) if m.type in ("warning", "error") else None)
        p.on("response", lambda r: diagnostics.append(r.status) if r.status >= 400 else None)
        p.on("requestfailed", lambda r: diagnostics.append((r.resource_type, r.failure)))
        try:
            exercise(p)
        finally:
            print("diagnostics", diagnostics)
            browser.close()
