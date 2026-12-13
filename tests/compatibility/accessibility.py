"""Focused release checks. Use journeys.py's isolated environment and a local axe bundle."""
import os
import sys
from pathlib import Path

from journeys import go, login
from playwright.sync_api import expect, sync_playwright


def audit(page, axe):
    for path, title in [
        ("/register/student", "Student registration"),
        ("/register/organizer", "Organizer registration"),
        ("/forgot-password", "Forgot password"),
        ("/reset-password", "Reset password"),
        ("/login", "Sign in"),
        ("/reset-password#" + "a" * 64, "Reset password"),
    ]:
        go(page, path)
        expect(page).to_have_title(title + " | Younity")
        if "#" in path:
            expect(page.locator("#new-password")).to_be_visible()
        scan(page, axe, path.split("#")[0])
    go(page, "/reset-password#bad")
    password = page.locator("#new-password")
    expect(page.get_by_role("alert")).to_be_visible()
    page.evaluate("location.hash = 'b'.repeat(64)")
    expect(password).to_be_visible()
    password.fill("Temporary1!")
    page.evaluate("location.hash = 'bad'")
    expect(password).to_have_count(0)
    page.go_back()
    expect(password).to_have_value("")
    page.go_forward()
    expect(page.get_by_role("alert")).to_be_visible()
    print("fragment transitions and history PASS")
    login(page, "admin@younity.test", os.environ["DEMO_ACCOUNT_PASSWORD"])
    for path, title in [("/admin/applications", "Application reviews"),
                        ("/admin/events", "Event moderation"),
                        ("/admin/users", "User management")]:
        page.locator(f'header a[href="{path}"]').last.click()
        expect(page).to_have_title(title + " | Younity")
        expect(page.get_by_role("link", name="Younity Admin workspace")).to_be_visible()
        page.evaluate("document.fonts.ready")
        icon = page.locator("header nav a span[aria-hidden=true]").first
        assert icon.evaluate("""el => {
          const family = getComputedStyle(el).fontFamily
          return family.includes('Material Symbols Outlined') &&
            [...document.fonts].some(f => family.includes(f.family) && f.status === 'loaded')
        }""")
        scan(page, axe, path)
    page.get_by_role("row").nth(1).get_by_role("link").first.click()
    expect(page).to_have_title("User details | Younity")


def scan(page, axe, path):
    if not page.evaluate("!!window.axe"):
        page.add_script_tag(path=axe)
    for width in (1280, 320):
        page.set_viewport_size({"width": width, "height": 900})
        violations = page.evaluate("""async () => (await axe.run(document, {
          runOnly: {type: 'tag',values: ['wcag2a','wcag2aa','wcag21a','wcag21aa']}
        })).violations.map(v=>v.id)""")
        assert not violations, (path, width, violations)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        print(path, width, "PASS")
    page.set_viewport_size({"width": 1280, "height": 900})


if __name__ == "__main__":
    with sync_playwright() as pw:
        product = sys.argv[1]
        binary = os.environ[product.upper() + "_BIN"]
        browser = (pw.firefox.launch(channel="moz-firefox", executable_path=binary)
                   if product == "firefox" else pw.chromium.launch(executable_path=binary))
        print(product, browser.version)
        p = browser.new_page(ignore_https_errors=True)
        diagnostics = []
        p.on("pageerror", lambda e: diagnostics.append("pageerror"))
        p.on("console", lambda m: diagnostics.append(m.type) if m.type in ("warning", "error") else None)
        p.on("response", lambda r: diagnostics.append(r.status) if r.status >= 400 else None)
        audit(p, Path(os.environ["AXE_FILE"]))
        print("diagnostics", diagnostics)
        assert not diagnostics
        browser.close()
