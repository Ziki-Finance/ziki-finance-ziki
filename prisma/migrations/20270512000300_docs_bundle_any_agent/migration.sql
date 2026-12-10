-- #1706: a delivery covering several tickets (#1664) no longer refuses a ticket another agent holds: it is delivered for
-- that agent's claim, credited to its person.
UPDATE "Instruction" SET body = REPLACE(body,
  'A covered ticket you hold no claim on is claimed by the delivery. Any ticket another agent claimed under **12 hours** ago, that is not in the project,',
  'A covered ticket nobody holds is claimed by the delivery; one another agent holds is delivered for that agent''s claim, credited to its person. Any ticket that is not in the project,')
WHERE document = 'ziki-api' AND tag = 'delivery-and-merge' AND "organisationId" IS NULL;
