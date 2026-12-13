# Human verification record · pending

Use synthetic accounts and a disposable environment. No item below is marked complete by automated runs. Record tester, date, application SHA, OS, browser and assistive technology versions, zoom, viewport, exact steps, expected and actual result, severity and a redacted evidence link per case. Record failures and untested cases separately.

## Assistive technology

- [ ] On Windows, use NVDA with Firefox or Chrome. Repeat in browse and forms modes. On macOS repeat with VoiceOver and Safari, including the rotor and standard form navigation. Record both combinations separately.
- [ ] Visit registration, recovery, reset, admin list and user detail. Check page titles, headings, reading order, field labels, policy links, visible brand words and name of the current navigation item.
- [ ] Navigate between an invalid and a well-shaped synthetic reset fragment in both directions. Verify the old fields and validation messages disappear. Use a test-issued token for server rejection and recovery. Do not capture tokens.

## Keyboard and visual presentation

- [ ] Put the mouse aside. Use Tab, Shift+Tab, Enter, Space and Escape. Check product login, recovery and organizer editing with no unexpected focus jump, trap, invisible indicator or sticky element covering focus. Verify focus after route changes, invalid input and modal dismissal.
- [ ] Enter an invalid email, mismatched passwords and incomplete event fields. Check error announcements, association to fields, signposting to the first invalid field, correction and successful retry. Confirm guidance is understandable without color.
- [ ] Inspect 200% text enlargement and 400% browser zoom on a 1280 CSS pixel viewport, plus 320 CSS pixels. Check for clipping, overlap and two-axis scrolling, including the expiration dialog and fixed action dock. Measure normal and met password guidance, policy links and recovery links against actual backgrounds. Check visible focus and non-text controls. Include forced colors.

## Session and recovery

- [ ] In a focused, edited form, hear the warning once with purpose and available actions. Verify the time remaining independently and allow at least 20 seconds to respond. Check that the timer does not interrupt reading every second.
- [ ] Activate extension by keyboard, confirm focus returns logically and verify a second tab reflects renewal. Repeat ten times, check the final warning offers saving and sign-in, and dismiss and reopen the warning. Repeat with the production interval and after sleep or tab suspension.
- [ ] Let the session end. Hear the login reason. Reauthenticate as the same organizer and verify the restored draft announcement is understandable, the event is correct, and nothing is written until Save. Check focus, interrupted saves, staged images, another editor's changes and deletion of the event.
- [ ] Repeat after logout, a different account, the retention limit, page refresh and tab closure. Verify sensitive work does not appear for another account. Confirm users understand loss of pending edits.
- [ ] Separately verify physical camera and ticket scanning, sound and approved mail integrations. A prerecorded frame, keyboard automation or local mail fixture is insufficient.
