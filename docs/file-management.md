# Event covers and organizer proofs

## Local demo

1. Run Docker Compose with the API and frontend rebuilt from this branch. API startup applies the managed-image and draft-proof removal migrations. The existing `event_images` volume stores cover files.
2. As an approved organizer, open or create an event draft. Upload a PNG, JPEG, or WebP image up to 5 MB. The editor displays upload progress and previews the uploaded cover.
3. Save the draft and record its cover URL. Replace the cover and save again. A fresh request to the old URL returns 404 if no other event uses it.
4. Remove the new cover and save. The event returns with no image URL and renders its fallback. A fresh request to the removed cover URL returns 404.
5. Try a mismatched image file or one above the size limit. The editor rejects it and keeps the current preview. The upload API validates size and file signatures independently.
6. As another approved organizer, call `DELETE /api/organizer-event-images/:filename` for a cover owned by the first organizer. The API returns 404. With the owner's session, a cover still linked to an event returns 409.
7. Register an organizer without a proof, verify their email, and check that the application enters review with the **No proof document was provided** message. An otherwise complete editable application can also be saved and submitted without a proof.
8. On an editable application, upload a PDF and save the draft. Check the upload indicator and saved filename. Select **Remove saved proof**, then **Save draft**. The uploaded draft file is deleted from PostgreSQL. A file renamed to `.pdf` without a PDF signature is rejected.
9. Upload a valid PDF again, save, and submit. As an authorized admin, open the submitted proof. The proof URL rejects signed-out requests and organizer sessions, and a proof from a different application returns 404.

## What happens to files

New covers are registered with the uploader's account ID. Saving, replacing, or clearing the cover commits the new event reference before attempting cleanup of the old one. Deleting a draft also checks its cover for cleanup after the draft is gone. The API locks the managed file record while checking and writing an event reference or retiring a cover, so an editor cannot attach a file concurrently with its removal.

A retired filename stays in the registry. If a storage error interrupts cleanup after retirement, the save remains successful. The owner can retry the delete endpoint. Disk files already missing produce a successful retry. The editor uses that endpoint to retire a new upload when you remove its preview, replace it before saving, or discard your changes. Uploads abandoned by closing the browser can still be removed through that endpoint.

Existing uploads have no inferred owner and are preserved. External URLs remain ordinary event references. Proofs are stored separately in PostgreSQL and served through the private application review endpoint. The submitted proof stays available for review until the organizer resubmits with a replacement or an explicit removal.
