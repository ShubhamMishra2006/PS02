-- Keep admin-arranged replacement times out of public preference forms.
ALTER TABLE slots ADD COLUMN private_move INTEGER NOT NULL DEFAULT 0;
ALTER TABLE meetings ADD COLUMN cancellation_reason TEXT;
-- A move may take a time being vacated by another meeting in the batch.
-- In live mode, sync the meeting that frees the slot first.
CREATE TABLE bulk_wait (
  waiting INTEGER NOT NULL REFERENCES meetings(id),
  predecessor INTEGER NOT NULL REFERENCES meetings(id),
  PRIMARY KEY(waiting,predecessor)
);
CREATE INDEX bulk_predecessor ON bulk_wait(predecessor);
