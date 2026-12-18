# Decisions 19 — 2026-12-15: the website update quotation (RG-2026-002)

The quotation's seven items, with the answers given before and during the build. Built in steps 70–72.

## D121 — Gift cards: printed, posted, sold as sessions ✅ owner 2026-12-15

- The only product the site posts. **Physical cards only**, no emailed code.
- Sold as a **session** (1 h, 1 h 30, 2 h on a simulator), shown at a dollar price. Not a dollar balance.
- A gift card **is a referral code** of its own kind: 100% off, one use, one person, for a simulator session up to the card's length. Time not used is not kept.
- Codes are made and printed in bulk and **do nothing until staff scan them into a paid order**, so a stolen blank card is worthless.
- The card works for **3 years from the day it is posted**.
- Cancelling or voiding what a card was used on gives the card back. A promotional code stays used, as before.

## D122 — A gift card's price is typed in, or follows the session price ✅ owner 2026-12-15

"make gift card prices optionally either following the race price sessions OR manual input." A switch per card. Manual at launch: $58 / $93 / $116. When following, the price is what that length costs on the website that day at the normal price. Cards already sold are not affected.

## D123 — The customer pays the card price plus Australia Post's postage ✅ owner 2026-12-15

- Postage comes from Australia Post's free calculator (Parcel Post, our postcode to theirs). **The estimate is the fee.**
- Needs `AUSPOST_API_KEY`. With no key, or when Australia Post doesn't answer, the fallback price is charged so checkout never fails.
- ⚠️ **To confirm:** the fallback ($12.00) is our guess. The sender postcode (2015) was worked out from the address found online, 8–18 Bowden Street, Alexandria. Both are in the back office.

## D124 — A member using a gift card books as a guest would ⚠️ our choice, tell the owner

Membership and referral codes never combine (D25). A gift card is a code, but a member may well be given one, so they can use it: that booking uses the card instead of their member price or free play.

## D125 — Our own tracking link; labels made on MyPost Business ✅ owner 2026-12-15

- Australia Post's label API needs an eParcel contract, and the service in between (Starshipit) has a yearly fee. The owner chose neither.
- After payment the customer is emailed: confirmed, on its way, with **our link**. Staff make the label on MyPost Business by hand and scan its barcode in the back office. From then on the same link opens Australia Post's tracking.
- **This differs from the quotation's item 1**, which reads as automatic labels.

## D126 — Front page: no "Happy Hour", an Events / Tournaments section ✅ owner 2026-12-15

Happy hour is removed **from the front page only**. The prices, the booking panel and the other pages still show it. D117's happy-hour wording for the front page no longer applies.

## D127 — Events and tournaments follow the owner's designs ✅ owner 2026-12-15

- Both live in one list, each with its own page. No brackets, heats or lap times.
- A date or fee may be "to be announced"; then people **register their interest** (name and email), which reserves nothing.
- The three in the designs (Racegrounds Cup, Community Race Night, Hot Lap Challenge) are created by the migration, published, with details to come.

## D128 — Winners: first name only ✅ owner 2026-12-15

Place, first name, optional prize and photo. Public once the tournament is published. The database refuses a name with a space in it.

## D129 — Bulk referral codes ✅ owner 2026-12-15

Up to 1000 at once, random and unique, single-use or not, exported as a CSV file. The same screen makes blank gift cards.

## D130 — Billiards happy hour starts at 12:00 pm ✅ owner 2026-12-15

It was saved as 12:00 am. The migration corrects only a window running 00:00–15:00 on billiards or on every kind of table, so one already fixed by hand is left alone. (The live one, read on 2026-12-16, is for every kind: 10% off, Mon–Fri. The first version of the migration would have missed it.)

**Left as it is** (user, 2026-12-16): live billiards has both a $20 happy hour rate (every day 12:00–15:00) and this 10% off, so Mon–Fri they add up to $18.00/hr. Asked whether it should be a flat $20 as D74 says; the answer was to leave it.
