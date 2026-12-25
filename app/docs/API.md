# Roomly API and consistency model

The application serves the built interface and JSON API on the same host. Use ISO 8601 UTC timestamps ending in Z. Write requests require the X-Roomly header with value 1. Browser origins must match PUBLIC_ORIGIN when configured, or the protocol and host passed by the trusted proxy. Keep the HttpOnly cookie returned by login. Its lifetime is eight hours. A successful sign-out deletes the corresponding shared session record.

| Method and path | Access | Body or result |
| --- | --- | --- |
| GET /health | ALB and local checks | 200 when a query against rooms succeeds, 503 otherwise |
| GET /api/session | Public | Current user or null, local demo flag |
| POST /api/login | Public | email, password. Returns id, name, email and role with a session cookie |
| POST /api/logout | Any session | Revokes the session and clears the cookie, 204 |
| GET /api/rooms | Signed in | Active rooms. Set from and to together to include anonymous busy periods over at most three days. Admins may use all=1 to include archived rooms |
| GET /api/rooms/:id | Signed in | Room details with an application photo URL |
| POST /api/rooms | Admin | name, location, capacity, amenities. Returns room, 201 |
| PUT /api/rooms/:id | Admin | Replace the same four editable fields |
| PATCH /api/rooms/:id | Admin | active boolean to archive or restore, 204 |
| PUT /api/rooms/:id/image | Admin | Raw JPEG, PNG or WebP body, matching Content-Type, up to 5 MiB and 24 MP. Returns room and updated URL |
| GET /api/rooms/:id/image | Signed in | Private WebP. Archived rooms are accessible only to admins |
| GET /api/bookings | Signed in | Only bookings belonging to the current user |
| POST /api/bookings | Signed in | roomId, start, end and optional title. Returns booking, 201 |
| DELETE /api/bookings/:id | Owner | Cancels a future reservation, retains its history, returns 204 |

The room capacity range is 1–500. Supported amenities are Display, Whiteboard, Video call, Projector and Speakerphone. A booking must start in the future within 366 days, use whole minutes, and last 15 minutes to 8 hours. The UI uses 15-minute increments. These limits are application choices. No self-registration or email delivery is required for this employee system. A designated operator provisions accounts.

## Example request body

```json
{
  "roomId": 1,
  "title": "Product review",
  "start": "2027-01-20T02:00:00.000Z",
  "end": "2027-01-20T03:00:00.000Z"
}
```

Replace the dates with a future interval. Error payloads include error and generally requestId. A 400 means the shape failed validation. A 401 requires sign-in. A 403 indicates a disallowed action or request origin. A 404 can also mean a booking is outside the caller's scope. A 409 reports a conflict. A 413 or 415 indicates a file size or type problem. A 422 indicates an invalid interval or invalid image. A 429 limits repeated sign-in failures.

## Why two EC2 instances cannot accept the same slot through this API

1. Begin a MySQL transaction at READ COMMITTED. Resolve the user's identity from the cookie digest in sessions. Booking ownership is always taken from the authenticated user.
2. Lock the selected rooms row with SELECT ... FOR UPDATE. Every writer for that room waits on the same row regardless of which application instance receives the request.
3. Check only confirmed intervals using existing.start_time < proposed.end_time AND existing.end_time > proposed.start_time. The end of a booking can equal the following start. The query is a locking read.
4. If any interval conflicts, roll back and return 409. Otherwise insert the row and commit. The next waiting writer checks the newly committed data. Archiving uses the same room lock before checking for remaining reservations.
5. Cancellation is a conditional single-statement update with user ID, status and future start time in its predicate. Unauthorized cancellation reveals no other user's event details.

Direct writes from another service must follow the same locking convention. The SQL schema by itself cannot enforce arbitrary overlapping ranges. Timestamps are stored as UTC DATETIME values. The interface converts using the browser timezone. The intended office is in Malaysia. In daylight-saving regions an ambiguous repeated hour has no separate offset selector.

## Shared state and photo handling

Sessions are random opaque cookies. Only their SHA-256 digests are stored in MySQL. Passwords use independently salted scrypt. Health checks do not test S3. Room photos are decoded and re-encoded as WebP. A new immutable object key is written first, then the database reference is swapped under a room lock. The old object is removed after commit. Failed cleanup produces image_cleanup_failed in the logs. A hard interruption between S3 and SQL may leave an orphaned object, so C should reconcile private objects with room keys when reviewing storage. Room details and the photo upload use separate requests. If the photo fails, the UI reports that details were saved and allows a retry.
