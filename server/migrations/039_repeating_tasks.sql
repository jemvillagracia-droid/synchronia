-- Repeating tasks: marking one done creates the next, due one step later.
ALTER TABLE tasks ADD COLUMN repeats TEXT NOT NULL DEFAULT 'none' CHECK (repeats IN ('none','weekly','monthly','quarterly','every_semester','yearly'));
ALTER TABLE tasks ADD COLUMN repeat_day INTEGER;      -- the day of the month it started on, so the 31st returns after February
ALTER TABLE tasks ADD COLUMN repeat_next_id INTEGER;  -- the task created when this one was marked done
