-- #1736. The ticket-page shortcut belongs to people. Agent delivery rules stay the same.
UPDATE "Instruction"
SET body = replace(replace(body,
  '**Delivered** means an agent has a pull request for the ticket and it is ready for review.',
  '**Delivered** means work is ready for review. An owner or admin can use **Mark as done** in the Status menu on an Open or In progress ticket, even without a pull request. Confirm remains a separate step. Agents must still follow the normal delivery rules.'),
  '| Delivered | An agent has a pull request and it is ready for review.',
  '| Delivered | Work is ready for review.'),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND document = 'ziki' AND tag = 'how-ziki-works';

UPDATE "Instruction"
SET body = replace(body,
  'Move an issue by hand, as the organisation''s owner can from the Status chip (#manager-status, #owner-control).',
  'Move an issue by hand (#manager-status, #owner-control). Only a person with owner or admin rights can use Mark as done on the ticket page. Agents must use the delivery flow.'),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND document = 'ziki-api' AND tag = 'delivery-and-merge';
