"""Scan local Younity routes using Playwright and a local copy of axe-core."""
import argparse
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("routes", nargs="+", help="Path or /source=>/expected for an intentional redirect")
    parser.add_argument("--base", default="https://localhost:8443")
    parser.add_argument("--axe", required=True, type=Path)
    parser.add_argument("--chromium", help="Path to an installed Chromium binary")
    args = parser.parse_args()
    origin = urlsplit(args.base)
    if origin.scheme not in {"http", "https"} or origin.hostname not in {"localhost", "127.0.0.1", "::1"}:
        parser.error("Use a local development instance")
    routes = [spec.partition("=>") for spec in args.routes]
    if any(not path.startswith("/") or path.startswith("//") for route, sep, target in routes
           for path in ([route, target] if sep else [route])):
        parser.error("Provide local route paths beginning with a single slash")
    base = args.base.rstrip("/")
    failed = False
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium)
        context = browser.new_context(ignore_https_errors=True)
        if email := os.getenv("AUDIT_EMAIL"):
            response = context.request.post(base + "/api/auth/login", data={
                "email": email, "password": os.environ["AUDIT_PASSWORD"],
            })
            if not response.ok:
                raise RuntimeError(f"Fixture login returned HTTP {response.status}")
        page = context.new_page()
        for route, _, target in routes:
            expected_path = urlsplit(target or route).path
            for width in (1280, 320):
                page.set_viewport_size({"width": width, "height": 900})
                page.goto(base + route, wait_until="networkidle")
                try:
                    page.wait_for_url(lambda url: urlsplit(url).path == expected_path, timeout=5000)
                    page.wait_for_load_state("networkidle")
                except PlaywrightTimeoutError:
                    actual_path = urlsplit(page.url).path
                    print(f"{width}px expected {expected_path}, reached {actual_path}", flush=True)
                    failed = True
                    continue
                page.evaluate("document.fonts.ready")
                page.add_script_tag(path=args.axe)
                violations = page.evaluate("""async () => {
                  const result = await axe.run(document, { runOnly: {
                    type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
                  } });
                  return result.violations.map(v => [v.id, v.nodes.map(n => n.target)]);
                }""")
                overflow = page.evaluate("document.documentElement.scrollWidth > innerWidth")
                print(f"{width}px {urlsplit(page.url).path} [{page.title()}] "
                      f"{len(violations)} rules flagged, horizontal overflow={overflow}", flush=True)
                for rule, targets in violations:
                    print(f"  {rule}: {targets}")
                failed |= bool(violations) or overflow
        browser.close()
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
