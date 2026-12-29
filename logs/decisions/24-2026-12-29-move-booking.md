# 2026-12-29 — Moving a booking to another time

## D137 — Staff can move a booking in the back office (asked for by user 2026-12-29)

Someone books online for 5 pm, then calls to make it 8 pm.

- Back office → Bookings → open the booking → **Move to another time**: choose a date and a free start time.
- It is the **same booking**: same code, same link, same length, same payment. The old time is free again at once.
- A group moves together. If a simulator is taken at the new time, the booking takes another free one of the same kind.
- The customer is emailed the new time, with an updated calendar invite. Without an email address, staff are told to let them know.
- Who moved it, from when and to when, is in the audit log.

Defaults chosen while building, **not yet confirmed by the owner**:

- **The price doesn't change**, even between happy hour and normal hours. Nothing is charged or refunded.
- The 24-hour cancellation rule counts from the **new** time.
- Staff can move a booking into a time closed to online booking (D132); the screen says so.
- Only confirmed bookings, and only in the back office (superadmin), not at the till.
