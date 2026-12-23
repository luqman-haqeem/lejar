# Lejar

A vehicle owner's own service book: the record of what was done to a car or motorbike, when, where and for how much, kept so it can be shown to a buyer.

## Language

### Service record

**Service**:
One workshop visit on a date, with a total paid, and optionally an Odometer reading and its receipt photo. A Service whose km the owner doesn't know has no Odometer reading; that's an honest blank, not a missing field.
_Avoid_: Visit, job, invoice

**Odometer reading**:
The km shown on a vehicle's odometer on a date, recorded either with a Service or on its own.
_Avoid_: Mileage, odo

**Service line**:
One item on a Service, such as a part fitted or a labour charge, with an optional cost.
_Avoid_: Line item, entry, row

**Category**:
A label saying what a Service line is about, so its lines can be found together later: one from the built-in list (Engine, Filters, Brakes, Tyres, Battery, Wipers, Suspension, Electrical, Body, Other) or one of the owner's own, which they name, rename and delete, and share across all their vehicles. A line has at most one. Unlike a Schedule item, which a line resets and which drives reminders, a Category never reminds: a line can have a Category with no Reminder (wiper blades, a DIY part). A line that resets a Schedule item takes that item's Category unless the owner picks another.
_Avoid_: Tag, type, group

**Part details**:
Optional facts about the part a Service line fitted: its brand, spec, position on the vehicle and warranty until date. A Service line without them is still complete.
_Avoid_: Part info, fitment, component

**Fitted tyre**:
A Tyres Service line with a position and a brand or size: the tyre put on at that position on that Service's date. The latest one at each position is what the vehicle's Tyres card shows. Rotations aren't tracked.
_Avoid_: Tyre log, tyre record

**Warranty until**:
The date a fitted part's warranty ends, as stated by the workshop or maker. Lejar records it and does not remind about it.
_Avoid_: Protection, guarantee

**Vehicle photo**:
The one photo an owner chooses to represent a vehicle.
_Avoid_: Car photo, cover photo, gallery

### Schedule and reminders

**Schedule item**:
One recurring job on a vehicle's schedule, such as Engine oil or Brake fluid, due every so many km and/or months from its baseline or from the last Service line that reset it. Each vehicle has its own.
_Avoid_: Service item, task, maintenance item

**Baseline**:
The owner's rough recollection of when a Schedule item was last done, as a date, a km, or both. It counts only until a Service line resets the item. It is never a Service and never appears in the history.
_Avoid_: Estimate, starting point, initial service

**Renewal**:
A road tax or insurance period on a vehicle, known only by its expiry date. The owner renews it by recording the new expiry date; no Service line resets it. Not a Schedule item, even when listed alongside them.
_Avoid_: Expiry, document, schedule item

**Due point**:
When a Schedule item or Renewal next falls due: a date, a km, or both, whichever comes first. A new Service line that resets the item, or a new expiry date, sets the next Due point.
_Avoid_: Due date (when km may also apply), deadline

**Due status**:
How close something is to its Due point: Overdue, Due soon, OK, or Unknown when there's not enough to tell. A km Due point is compared against the estimated current km, so the status can change without the owner doing anything.
_Avoid_: State, urgency

**Last call**:
A Renewal's final reminder point, 3 days before it lapses. Schedule items have none.
_Avoid_: Final warning

**Reminder**:
The one message a day an owner receives, without opening Lejar, listing what entered Due soon, became Overdue or reached its Last call since the last one. It goes to every device the owner turned reminders on for, up to five: turning on a sixth replaces the oldest, and signing out turns them all off. Each status is told once per Due point, and only when it changed out of the owner's sight: one already showing when reminders were turned on, or when the Due point was set, is not told. Archived vehicles and Unknown items never appear.
_Avoid_: Notification, alert, push

### Owner and their data

**Owner**:
The person who signed in with Google and whose vehicles, Services and reminders these are. Every record in Lejar belongs to exactly one Owner, and no Owner sees another's.
_Avoid_: User, account holder, customer

**Data export**:
A download an Owner takes of everything they entered: every vehicle (archived ones too) with its Services, Service lines, Odometer readings, Schedule items, Baselines, Renewals and own Categories, plus every receipt photo and Vehicle photo. It doesn't include usage analytics, which hold nothing the Owner entered.
_Avoid_: Backup, download, takeout

**Account deletion**:
An Owner permanently removing themselves and everything that belongs to them, usage analytics included. It takes effect at once and can't be undone; signing in again with the same Google account starts a new, empty Owner. The one thing kept is the day's scan count, under a pseudonymous key and only until the next morning (ADR 0005).
_Avoid_: Closing the account, deactivation
