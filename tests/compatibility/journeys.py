"""Live acceptance checks. Start using run.sh on a disposable Linux test stack."""
import argparse
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import time
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

expect.set_options(timeout=15000)

BASE = os.environ.get("FRONTEND_ORIGIN", "https://localhost:19463")
assert urlsplit(BASE).hostname == "localhost" and urlsplit(BASE).scheme == "https"
MAIL = Path(os.environ["VERIFICATION_TEST_MAIL_DIR"])
MEETING = "https://example.test/compat-meeting"
COVER = Path("apps/web/public/images/reference-event-cover.jpg")
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGgAAACEAIHJde6SAAAAAElFTkSuQmCC")


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def collapse_organizer_sidebar(page):
    collapse = button(page, "Collapse sidebar")
    if collapse.is_visible():
        collapse.click()


def enter(control, value):
    control.click()
    if control.page.context.browser.browser_type.name == "firefox":
        # Firefox BiDi fill can leave controlled inputs and FormData out of sync.
        control.evaluate("""(el, value) => {
          const prototype = el instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(prototype, 'value').set.call(el, value);
          el.dispatchEvent(new Event('input', {bubbles: true}));
          el.dispatchEvent(new Event('change', {bubbles: true}));
        }""", value)
    else:
        control.fill(value)
    expect(control).to_have_value(value)


def go(page, path):
    page.goto(BASE + path)
    page.evaluate("document.fonts.ready")


def login(page, email, password):
    go(page, "/login")
    enter(page.get_by_label("Email Address", exact=True), email)
    enter(page.get_by_label("Password", exact=True), password)
    button(page, "Sign In to Younity").click()
    page.wait_for_url(lambda url: urlsplit(url).path != "/login")
    cookie = next(c for c in page.context.cookies() if c["name"] == "access_token")
    assert cookie["httpOnly"] and cookie["secure"]


def upload(page, name):
    page.locator('input[type=file]').set_input_files({"name": name, "mimeType": "image/png", "buffer": PNG})
    expect(page.get_by_text("Selected: " + name)).to_be_visible()


def register(page, role, email, password, organization):
    go(page, "/register/" + role)
    if role == "organizer":
        enter(page.locator("#organizationName"), organization)
        page.locator("#category").select_option("STUDENT_CLUB")
        enter(page.locator("#representativeName"), "Sam Campus")
        enter(page.locator("#position"), "Coordinator")
        enter(page.locator("#phone"), "612345678")
        upload(page, "proof.png")
    else:
        enter(page.locator("#firstName"), "Sam")
        enter(page.locator("#lastName"), "Campus")
        page.locator("#university").select_option(index=1)
    for field, value in [("email", email), ("password", password), ("confirmPassword", password)]:
        enter(page.locator("#" + field), value)
    page.locator("#acceptedPolicies").check()
    page.locator('button[type=submit]').click()
    page.wait_for_url("**/verify-email*")
    page.wait_for_load_state("networkidle")
    code = (MAIL / hashlib.sha256(email.encode()).hexdigest()).read_text()
    assert re.fullmatch(r"[0-9]{6}", code), "Verification email lacks a six-digit code"
    enter(page.get_by_label("Verification code"), code)
    button(page, "Verify email").click()
    page.wait_for_url("**/student/preferences" if role == "student" else "**/organizer/pending")


def student_setup(page, email, password, organization):
    register(page, "student", email, password, organization)
    choices = page.locator('input[name=interests]')
    for i in (0, 1):
        choices.nth(i).locator("..").click()
    page.locator('button[type=submit]').click()
    page.wait_for_url("**/events")
    go(page, "/student/profile")
    enter(page.get_by_label("First name", exact=True), "Taylor")
    button(page.get_by_role("region", name="Personal details"), "Save changes").click()
    expect(page.get_by_role("region", name="Personal details").get_by_role("status")).to_contain_text("Name saved.")
    sections = page.get_by_role("navigation", name="Student profile sections")
    sections.get_by_role("link", name="Discovery", exact=True).click()
    discovery_panel = page.get_by_role("region", name="Discovery preferences")
    choice = discovery_panel.get_by_role("checkbox").nth(2)
    choice.locator("..").click()
    button(discovery_panel, "Save changes").click()
    expect(discovery_panel.get_by_text("Preferences saved.", exact=True)).to_be_visible()
    page.reload()
    expect(choice).to_be_checked()
    sections.get_by_role("link", name="Profile", exact=True).click()
    expect(page.get_by_label("First name", exact=True)).to_have_value("Taylor")


def decision(admin, org, value, proof):
    go(admin, "/admin/applications")
    enter(admin.locator("#review-search"), org)
    review = admin.get_by_role("link", name="Review application for " + org, exact=True)
    review.wait_for()
    with admin.expect_download() as export:
        button(admin, "Export page").click()
    assert org in Path(export.value.path()).read_text(encoding="utf-8-sig")
    review.click()
    expect(admin.get_by_text(proof, exact=True)).to_be_visible()
    with admin.expect_popup() as opened:
        admin.get_by_role("link", name="Preview proof").click()
    popup = opened.value
    popup.wait_for_load_state()
    popup.wait_for_function("document.images[0]?.complete && document.images[0].naturalWidth === 1")
    popup.close()
    with admin.expect_download() as download:
        admin.get_by_role("link", name="Download proof").click()
    assert Path(download.value.path()).read_bytes() == PNG
    admin.locator('input[value="' + value + '"]').check()
    enter(admin.locator("#decision-reason"), "Please update the proof." if value == "request-changes" else "Affiliation verified.")
    admin.get_by_role("button", name=re.compile("^Confirm:")).click()
    expect(admin.get_by_text("Decision saved.", exact=True)).to_be_visible()


def organization_setup(page, admin, org, email, password):
    register(page, "organizer", email, password, org)
    decision(admin, org, "request-changes", "proof.png")
    page.reload()
    page.get_by_role("link", name="Update application").click()
    upload(page, "corrected.png")
    button(page, "Save draft").click()
    button(page, "Resubmit application").click()
    page.wait_for_url("**/organizer/pending")
    decision(admin, org, "approve", "corrected.png")
    page.reload()
    button(page, "Enter organizer dashboard").click()
    page.wait_for_url("**/organizer/")


def create_event(page, title):
    go(page, "/organizer/events/new")
    collapse_organizer_sidebar(page)
    enter(page.get_by_label("Event Title", exact=False), title)
    enter(page.get_by_label("Description", exact=False), "Browser compatibility workshop.")
    picker = page.get_by_role("checkbox", name="AI and Data", exact=True)
    if not picker.is_visible():
        button(page, "Add Category").click()
    picker.check()
    button(page, "Continue").click()
    page.get_by_role("radio", name="Online", exact=True).check()
    enter(page.get_by_label("Online event link"), MEETING)
    start = datetime.now(timezone.utc).date() + timedelta(days=7)
    for field in ("Start date", "End date"):
        page.get_by_label(field, exact=True).fill(start.isoformat())
    button(page, "Apply Schedule").click()
    button(page, "Continue").click()
    page.get_by_role("button", name=re.compile(r"^Registration deadline\b")).click()
    day = (start - timedelta(days=1)).isoformat()
    page.locator(f'[data-day="{day}"]:visible').last.click()
    enter(page.get_by_label("Capacity (Max attendees)", exact=False), "10")
    button(page, "Continue").click()
    page.locator('input[type=file]').set_input_files(COVER)
    expect(button(page, "Change photo")).to_be_visible()
    button(page, "Save draft").click()
    page.wait_for_url("**/organizer/events")
    page.get_by_role("link", name="Continue editing " + title).click()
    expect(page.get_by_label("Event Title", exact=False)).to_have_value(title)
    expect(page.get_by_alt_text("Selected event banner")).to_be_visible()
    button(page, "Publish event from action dock").click()
    expect(page.get_by_role("heading", name="Event published!")).to_be_visible()


def fixture_events(page, prefix):
    api = page.context.request
    categories = api.get(BASE + "/api/categories").json()["categories"]
    now = datetime.now(timezone.utc)
    payload = dict(description="Disposable pagination fixture", format="HYBRID",
                   location="Campus hall", onlineUrl=MEETING, capacity=10,
                   categoryIds=[categories[0]["id"]], registrationMode="AUTOMATIC",
                   startDate=(now + timedelta(minutes=45)).isoformat(),
                   endDate=(now + timedelta(hours=3)).isoformat(),
                   registrationDeadline=(now + timedelta(minutes=30)).isoformat())
    for i in range(13):
        response = api.post(BASE + "/api/organizer-events/publish",
                            data=dict(payload, title=f"{prefix} fixture {i:02}"))
        assert response.ok, f"Event fixture creation failed ({response.status})"
        if i == 0:
            physical = response.json()["id"]
    draft = api.post(BASE + "/api/organizer-events", data=dict(payload, title=prefix + " unused draft"))
    assert draft.ok
    external = dict(payload, title=prefix + " external", registrationMode="EXTERNAL",
                    externalRegistrationUrl="https://example.test/event-registration")
    external.pop("registrationDeadline")
    response = api.post(BASE + "/api/organizer-events/publish", data=external)
    assert response.ok
    return physical, response.json()["id"]


def public_event_history(page, event_id, title, organization):
    # Publish through the organizer API first, then advance the fixture into the past.
    subprocess.run(
        ["docker", "exec", "-i", os.environ["COMPAT_DB_CONTAINER"],
         "psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-v", f"event_id={event_id}",
         "-U", "checks", "-d", "compat_browser_test"],
        input="""UPDATE events
SET start_date = now() - interval '4 days', end_date = now() - interval '3 days'
WHERE id = :'event_id'::uuid;
""",
        text=True, check=True, capture_output=True,
    )
    go(page, "/events")
    search(page, title)
    result = page.get_by_role("article").filter(has=page.get_by_role("heading", name=title, exact=True))
    expect(result.get_by_text("Ended", exact=True)).to_be_visible()
    event_link = re.compile(r"^View event\b")
    result.get_by_role("link", name=event_link).click()
    expect(page).to_have_url(BASE + "/events/" + event_id)
    expect(page.get_by_text("Registration closed", exact=True)).to_be_visible()
    expect(page.get_by_role("link", name=re.compile("open external registration", re.I))).to_have_count(0)
    page.get_by_role("link", name=organization, exact=True).click()
    history = page.get_by_role("region", name="Past events")
    archived = history.get_by_role("article").filter(has=page.get_by_role("heading", name=title, exact=True))
    expect(archived.get_by_role("link", name=event_link)).to_have_attribute("href", "/events/" + event_id)


def workspace(org, visitor, title, prefix, external):
    go(org, "/organizer/events")
    button(org, "Delete event: " + prefix + " unused draft").click()
    button(org, "Delete draft").click()
    expect(org.get_by_role("status").get_by_text("Draft deleted", exact=True)).to_be_visible()
    org.reload()
    expect(org.get_by_role("heading", name="No drafts in progress", exact=False)).to_be_visible()
    go(org, "/organizer/events?view=published")
    org.get_by_role("link", name="Edit " + title, exact=True).click()
    enter(org.get_by_label("Description", exact=False), "Updated campus workshop.")
    button(org, "Save changes from action dock").click()
    expect(org.get_by_role("status").get_by_text("Event updated", exact=True)).to_be_visible()
    go(visitor, "/events/" + external)
    link = visitor.get_by_role("link", name="Open external registration (new tab)")
    with visitor.expect_popup() as popup:
        visitor.context.route("https://example.test/event-registration",
                              lambda route: route.fulfill(body="External signup", content_type="text/plain"))
        link.click()
    expect(popup.value.get_by_text("External signup")).to_be_visible()
    popup.value.close()


def recovery(page, email):
    go(page, "/verify-email")
    expect(page.get_by_role("heading", name="Enter verification code")).to_be_visible()
    enter(page.locator("#verification-email"), email)
    button(page, "Resend code").click()
    expect(page.get_by_role("status").filter(has_text="check your inbox")).to_be_visible()


def search(page, value):
    enter(page.get_by_placeholder("Event or organizer"), value)
    button(page, "Search events").click()


def discovery(page, prefix, title):
    go(page, "/events")
    search(page, prefix + " fixture")
    button(page, "Next").click()
    expect(page.get_by_text("Page 2", exact=True)).to_be_visible()
    button(page, "Previous").click()
    expect(page.get_by_text("Page 1", exact=True)).to_be_visible()
    search(page, prefix + " absent")
    expect(page.get_by_role("heading", name="No events found")).to_be_visible()
    search(page, title)
    card = page.get_by_role("article").filter(
        has=page.get_by_role("heading", name=title, exact=True))
    link = card.get_by_role("link", name=re.compile(r"^View event\b"))
    link.wait_for()
    page.get_by_role("combobox", name=re.compile("Format", re.I)).select_option("ONLINE")
    page.get_by_role("combobox", name=re.compile("Category", re.I)).select_option(label="AI and Data")
    page.route(re.compile(r"/api/events\?"), lambda route: route.fulfill(status=503, body="{}"), times=1)
    button(page, "Search events").click()
    button(page, "Retry events").click()
    page.set_viewport_size({"width": 390, "height": 844})
    link.click()
    expect(page.get_by_role("heading", name=title, exact=True)).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    return urlsplit(page.url).path


def book(page, path):
    go(page, path)
    button(page, "Reserve a place").click()
    expect(page.get_by_text("Your place is confirmed.", exact=True)).to_be_visible()


def realtime_notifications(student, org, path, title, password):
    second = student.context.new_page()
    unrelated_context = student.context.browser.new_context(ignore_https_errors=True)
    unrelated = unrelated_context.new_page()
    socket_path = re.compile(r"/api/socket\.io/")
    online = True
    transport = None
    unrelated_frames = []

    def route_second_tab(route):
        nonlocal transport
        if online:
            transport = route
            route.connect_to_server()
        else:
            route.close()

    def route_unrelated(route):
        server = route.connect_to_server()

        def forward(frame):
            unrelated_frames.append(frame)
            route.send(frame)

        server.on_message(forward)

    def open_inbox(page):
        go(page, "/events")
        page.get_by_role("button", name=re.compile(r"^Notifications,")).click()
        inbox = page.get_by_role("region", name="Notification inbox")
        expect(inbox.get_by_role("status")).to_have_count(0)
        return inbox

    try:
        second.route_web_socket(socket_path, route_second_tab)
        unrelated.route_web_socket(socket_path, route_unrelated)
        login(unrelated, "student@younity.test", password)
        stranger_inbox = open_inbox(unrelated)
        first_inbox = open_inbox(student)
        second_inbox = open_inbox(second)
        message = f'The event "{title}" has been updated. Please check the event details.'
        first_updates = first_inbox.get_by_text(message, exact=True)
        second_updates = second_inbox.get_by_text(message, exact=True)
        expect(first_updates).to_have_count(0)
        expect(second_updates).to_have_count(0)

        api = org.context.request
        url = BASE + "/api/organizer-events/" + path.rsplit("/", 1)[1]
        response = api.get(url)
        assert response.ok
        event = response.json()

        def reschedule(minutes):
            dates = {}
            for field in ("startDate", "endDate"):
                current = datetime.fromisoformat(event[field].replace("Z", "+00:00"))
                dates[field] = (current + timedelta(minutes=minutes)).isoformat()
            saved = api.patch(url, data=dates)
            assert saved.ok, f"Reschedule failed ({saved.status})"

        reschedule(5)
        expect(first_updates).to_have_count(1)
        expect(second_updates).to_have_count(1)

        online = False
        assert transport is not None
        transport.close()
        reschedule(10)
        expect(first_updates).to_have_count(2)
        expect(second_updates).to_have_count(1)

        online = True
        expect(second_updates).to_have_count(2)
        expect(stranger_inbox.get_by_text(message, exact=True)).to_have_count(0)
        assert any(frame.startswith("40") for frame in unrelated_frames if isinstance(frame, str))
        assert not any("notification.created" in frame for frame in unrelated_frames if isinstance(frame, str))
    finally:
        second.close()
        unrelated_context.close()


def bookings(page, title):
    go(page, "/student/bookings")
    return page.get_by_role("listitem").filter(has=page.get_by_role("heading", name=title, exact=True))


def ticket(page, title, path):
    row = bookings(page, title)
    download = button(row, "Download ticket")
    expect(download).to_be_visible()
    page.evaluate("""async () => {
      await document.fonts.load('24px "Material Symbols Outlined"');
    }""")
    with page.expect_download() as result:
        download.click()
    result.value.save_as(path)
    assert path.read_bytes().startswith(b"%PDF-")
    content = subprocess.check_output(["pdftotext", str(path), "-"], text=True)
    assert title in content and "Taylor" in content


def check_in(org, title, pdf):
    # A real scanner frame made from the actual ticket PDF; all decoding and
    # check-in requests still run in the released browser application.
    stem = str(pdf.with_suffix(""))
    subprocess.run(["pdftoppm", "-scale-to", "950", "-png", "-singlefile", str(pdf), stem], check=True)
    frame = base64.b64encode(Path(stem + ".png").read_bytes()).decode()
    go(org, "/organizer/events?view=published")
    button(org, "Scan tickets for " + title).click()
    org.evaluate("""async (frame) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + frame;
      await img.decode();
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        const stream = canvas.captureStream(10);
        const timer = setInterval(() => ctx.drawImage(img, 0, 0), 80);
        stream.getTracks()[0].addEventListener('ended', () => clearInterval(timer));
        return stream;
      };
    }""", frame)
    button(org, "Start camera").click()
    expect(org.get_by_text("Ticket accepted.", exact=True)).to_be_visible()
    button(org, "Scan another ticket").click()
    expect(org.get_by_text("Already checked in.", exact=True)).to_be_visible()
    button(org, "Close scanner").click()
    go(org, "/organizer/bookings")
    guest = org.get_by_role("row").filter(has=org.get_by_role("cell", name=title, exact=True))
    expect(guest.get_by_role("cell", name=re.compile(r"^Checked in ·"))).to_be_visible()


def moderation(admin, visitor, student, title):
    go(admin, "/admin/events")
    enter(admin.get_by_placeholder("Search events"), title)
    button(admin, "Review details for " + title).click()
    button(admin, "Remove event").click()
    enter(admin.get_by_label("Removal reason"), "Duplicate campus listing.")
    button(admin, "Review removal").click()
    button(admin, "Confirm removal").click()
    expect(admin.get_by_text("Duplicate campus listing.", exact=True)).to_be_visible()
    go(visitor, "/events")
    search(visitor, title)
    expect(visitor.get_by_role("heading", name="No events found")).to_be_visible()
    expect(bookings(student, title).get_by_text("Event removed", exact=True)).to_be_visible()


def users(admin, email):
    go(admin, "/admin/users")
    enter(admin.get_by_role("searchbox"), email)
    button(admin, "Search").click()
    admin.get_by_role("row").filter(has_text=email).get_by_role("link").click()
    enter(admin.get_by_label("Last name"), "Reviewer")
    button(admin, "Save names").click()
    expect(admin.get_by_text("Account updated.", exact=True)).to_be_visible()
    admin.reload()
    expect(admin.get_by_label("Last name")).to_have_value("Reviewer")
    for action, confirm, done in [("Deactivate", "deactivation", "deactivated"),
                                   ("Reactivate", "reactivation", "reactivated")]:
        button(admin, action + " account").click()
        button(admin, "Confirm " + confirm).click()
        expect(admin.get_by_text("Account " + done + ".", exact=True)).to_be_visible()
    button(admin, "Change role to Organizer").click()
    button(admin, "Change role to Student").click()
    expect(button(admin, "Change role to Organizer")).to_be_visible()
    # This seeded account has no booking or audit history.
    go(admin, "/admin/users")
    enter(admin.get_by_role("searchbox"), "student@younity.test")
    button(admin, "Search").click()
    admin.get_by_role("row").filter(has_text="student@younity.test").get_by_role("link").click()
    button(admin, "Delete account").click()
    button(admin, "Confirm deletion").click()
    expect(admin.get_by_text("Account deleted.", exact=True)).to_be_visible()


def run(pw, product):
    if product == "firefox":
        browser = pw.firefox.launch(channel="moz-firefox", executable_path=os.getenv("FIREFOX_BIN"))
    else:
        path = os.getenv(product.upper() + "_BIN")
        browser = pw.chromium.launch(executable_path=path, channel=None if path else
                                     ("msedge" if product == "edge" else "chrome"))
    print(product, browser.version, flush=True)
    prefix = "Compat-" + secrets.token_hex(4)
    password = os.environ["DEMO_ACCOUNT_PASSWORD"]
    org_name = "Campus " + prefix
    title = prefix + " workshop"
    email = prefix.lower() + "-student@example.test"
    pages = {}
    stage = "startup"
    diagnostics = []
    no_content_responses = set()

    def record(kind, url, detail):
        path = urlsplit(url).path if url else ""
        detail = re.sub(r'https?://[^\s]+', lambda m: urlsplit(m[0]).path, detail)
        detail = re.sub(r'[\w.+-]+@[\w.-]+|[a-fA-F0-9]{32,}', '[redacted]', detail)
        diagnostics.append((stage, kind, path, detail[:250]))

    def step(name, fn, *args):
        nonlocal stage
        stage = name
        result = fn(*args)
        print("PASS", product, name, flush=True)
        return result

    def observe_response(response):
        if response.status == 204:
            no_content_responses.add(response.request)
        if response.status >= 400:
            record("http", response.url, str(response.status))

    def observe_failure(request):
        # Some browser builds report an abort after receiving the complete 204 response.
        if request in no_content_responses and request.failure in (
            "net::ERR_ABORTED", "NS_BINDING_ABORTED"
        ):
            return
        record("network", request.url, request.method + " " + (request.failure or "failed"))

    try:
        for role in ("visitor", "student", "organizer", "admin"):
            context = browser.new_context(ignore_https_errors=True, timezone_id="UTC", locale="en-US")
            page = context.new_page()
            page.set_default_timeout(7000)
            page.on("pageerror", lambda e, p=page: record("javascript", p.url, str(e)))
            page.on("console", lambda msg: record("console", msg.location.get("url"), msg.text)
                    if msg.type in ("warning", "error") else None)
            page.on("requestfailed", observe_failure)
            page.on("response", observe_response)
            pages[role] = page
        visitor, student, org, admin = pages.values()
        step("admin login", login, admin, "admin@younity.test", password)
        step("student registration, verification, onboarding and profile", student_setup,
             student, email, password, org_name)
        # Use the actual logout menu before re-authenticating.
        go(student, "/events")
        button(student, "Account menu").click()
        with student.expect_response(
            lambda response: urlsplit(response.url).path == "/api/auth/logout"
        ) as logout:
            student.get_by_role("button", name=re.compile("Sign out", re.I)).click()
        assert logout.value.status == 204
        expect(student.get_by_role("link", name="Sign in", exact=True)).to_be_visible()
        step("student sign-in", login, student, email, password)
        step("organizer registration, proof review, corrections and approval",
             organization_setup, org, admin, org_name, prefix.lower() + "-org@example.test", password)
        step("event cover, schedule, draft, reopen and publish", create_event, org, title)
        physical, external = step("equivalent event fixtures", fixture_events, org, prefix)
        step("draft deletion, published edit and external registration", workspace,
             org, visitor, title, prefix, external)
        path = step("discovery filters, pagination, failure, retry and mobile details",
                    discovery, visitor, prefix, title)
        expect(visitor.get_by_text("Updated campus workshop.", exact=True)).to_be_visible()
        step("reserve published event", book, student, path)
        step("HTTPS realtime inbox, recipient isolation and reconnect",
             realtime_notifications, student, org, path, title, password)
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "ticket.pdf"
            step("PDF ticket contents", ticket, student, title, pdf)
            student.route(MEETING, lambda route: route.fulfill(body="Fixture meeting", content_type="text/plain"))
            button(bookings(student, title), "Join online").click()
            student.wait_for_url(MEETING)
            go(student, path)
            button(student, "Cancel booking").click()
            expect(student.get_by_text("Your booking is cancelled.", exact=True)).to_be_visible()
            student.reload()
            expect(student.get_by_text("Your booking is cancelled.", exact=True)).to_be_visible()
            history = student.context.new_page()
            try:
                with history.expect_response(
                    lambda response: urlsplit(response.url).path == "/api/student/bookings"
                ) as history_response:
                    cancelled_booking = bookings(history, title)
                assert history_response.value.ok, f"Booking history failed ({history_response.value.status})"
                expect(cancelled_booking.get_by_text("Cancelled", exact=True)).to_be_visible()
            finally:
                history.close()
            physical_title = prefix + " fixture 00"
            step("online meeting, cancellation and new physical booking", book, student, "/events/" + physical)
            go(org, "/organizer/")
            activity = org.get_by_role("region", name="Recent booking activity")
            expect(activity.get_by_role("listitem").filter(has_text=physical_title)).to_contain_text("Confirmed")
            expect(activity.get_by_role("listitem").filter(has_text=title)).to_contain_text("Cancelled")
            org.get_by_role("link", name="View booking directory").click()
            org.wait_for_url("**/organizer/bookings")
            collapse_organizer_sidebar(org)
            expect(org.get_by_role("cell", name=physical_title, exact=True)).to_be_visible()
            org.get_by_role("tab", name="Cancelled", exact=True).click()
            expect(org.get_by_role("cell", name=title, exact=True)).to_be_visible()
            step("physical ticket", ticket, student, physical_title, pdf)
            step("scan actual ticket and detect repeat", check_in, org, physical_title, pdf)
            step("admin removal, public visibility and booking history", moderation,
                 admin, visitor, student, physical_title)
        step("public ended event and organization history", public_event_history,
             visitor, external, prefix + " external", org_name)
        step("admin user management", users, admin, email)
        stage = "organizer registration and rejection"
        # Register a separate applicant for the terminal rejection branch.
        org.context.clear_cookies()
        rejected = org_name + " second"
        register(org, "organizer", prefix.lower() + "-review@example.test", password, rejected)
        decision(admin, rejected, "reject", "proof.png")
        org.reload()
        expect(org.get_by_role("heading", name="Institutional Dossier: Application Not Approved")).to_be_visible()
        step("declined application and verification recovery", recovery, visitor, email)
        unexpected = []
        for item in diagnostics:
            current, kind, path, detail = item
            expected_http = path == "/api/events" and detail == "503" and current.startswith("discovery")
            expected_console = kind == "console" and (
                path == "/api/events" and "503" in detail and current.startswith("discovery"))
            cancelled_read = kind == "network" and detail in (
                "GET net::ERR_ABORTED", "GET NS_BINDING_ABORTED") and re.fullmatch(
                r"/api/(auth/me|categories|notifications(?:/unread-count)?|events(?:/[^/]+(?:/my-booking)?)?|organizations/[^/]+|student/(preferences|profile|bookings|social/(avatar|friends|presence))|organizer-applications/draft|organizer-events(?:/[^/]+)?|organizer/bookings|organizer/dashboard|admin/(applications|events|users)(?:/[^/]+(?:/review)?)?|email-verification/recovery-status)", path)
            cancelled_recovery_read = (
                kind == "network" and path == "/api/email-verification/recovery-status"
                and detail in ("POST net::ERR_ABORTED", "POST NS_BINDING_ABORTED")
                and ("registration" in current or current == "student sign-in"))
            cancelled_logo_read = (
                kind == "network" and detail == "GET NS_BINDING_ABORTED"
                and path in ("/younity-mark.webp", "/younity-wordmark.webp"))
            if not ((kind == "http" and expected_http) or expected_console
                    or cancelled_read or cancelled_recovery_read or cancelled_logo_read):
                unexpected.append(item)
        for item in unexpected:
            print("::error::Unexpected diagnostic " + " | ".join(item), flush=True)
        assert not unexpected, "Unexpected browser diagnostics (see diagnostic records)"
        print("PASS", product, "diagnostic audit", flush=True)
    finally:
        browser.close()
        for item in sorted(set(diagnostics)):
            print("DIAGNOSTIC", product, *item, sep=" | ", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("browsers", choices=["chrome", "firefox", "edge"], nargs="+")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        for browser_name in args.browsers:
            try:
                run(playwright, browser_name)
            except Exception as error:
                # Playwright traces can contain filled passwords or verification codes.
                import traceback
                frames = traceback.extract_tb(error.__traceback__)
                site = next((frame for frame in reversed(frames) if frame.filename == __file__), frames[-1])
                detail = str(error).replace(os.environ.get("DEMO_ACCOUNT_PASSWORD", "unused-secret"), "[redacted]")
                detail = re.sub(r'[a-fA-F0-9]{32,}|[\w.+-]+@[\w.-]+', '[redacted]', detail)
                detail = re.sub(r'https?://[^\s]+', '[url]', detail)
                print("::error::" + detail.replace("%", "%25").replace("\n", "%0A")[:2400], flush=True)
                print("::error::" + browser_name + " " + type(error).__name__ + " in " + site.name + " line " + str(site.lineno), flush=True)
                print("FAIL", browser_name, type(error).__name__, site.name, "line", site.lineno, flush=True)
                raise SystemExit(1) from None
