-- For each Schedule item and Renewal on a vehicle: its current Due point, and the most urgent Due status the
-- owner has already seen or been told for it (0 OK, 1 Due soon, 2 Last call, 3 Overdue). A Reminder tells only
-- a status more urgent than this; a new Due point starts the record again.
CREATE TABLE reminder_marks (
  vehicle_id INTEGER NOT NULL REFERENCES vehicles (id) ON DELETE CASCADE,
  -- 'roadtax', 'insurance' or 'item:<service_items.id>'
  subject TEXT NOT NULL,
  due_point TEXT NOT NULL,
  level INTEGER NOT NULL,
  PRIMARY KEY (vehicle_id, subject)
);

-- The devices an owner turned reminders on for: one Web Push subscription each. An owner with none has reminders off.
CREATE TABLE reminder_devices (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX reminder_devices_by_user ON reminder_devices (user_id);

-- The last day (Asia/Kuala_Lumpur) each owner was handled by a Reminder run, so the morning's runs share them out.
CREATE TABLE reminder_runs (
  user_id INTEGER PRIMARY KEY REFERENCES users (id),
  last_day TEXT NOT NULL
);
