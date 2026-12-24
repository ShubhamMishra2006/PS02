-- Look up only the user's form notices, even with a large meeting mail queue.
CREATE INDEX form_notices_by_recipient ON email_jobs(recipient COLLATE NOCASE, reference_id)
  WHERE category IN ('invite','remind');
