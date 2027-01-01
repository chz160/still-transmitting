-- Play statistics, in a database of their own (`PLAYS`), away from the copies of saves. One row for each game on each phone, under a random number that means nothing anywhere else.
-- `first` and `last` are the hours of its first and its latest message, counted from 1970. `body` is that message (src/platform/playsBody.ts).
CREATE TABLE plays (
  id TEXT PRIMARY KEY,
  first INTEGER NOT NULL,
  last INTEGER NOT NULL,
  n INTEGER NOT NULL,
  body TEXT NOT NULL
) WITHOUT ROWID;
-- How many messages, and how many that began a new row, were let in on each day, for the limits of a day.
CREATE TABLE days (
  day INTEGER PRIMARY KEY,
  messages INTEGER NOT NULL,
  fresh INTEGER NOT NULL
);
