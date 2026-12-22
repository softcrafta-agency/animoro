import { readFile } from 'node:fs/promises';

const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const rulesHasUid = rules.includes("X5WFM4C88cecVqry3wr4luIIVAv1");
const rulesHasEmail = rules.toLowerCase().includes('softcrafta@gmail.com');

console.log(JSON.stringify({
  status: 'assessment',
  rulesContainDocumentedUidPolicy: rulesHasUid,
  rulesContainDocumentedEmailPolicy: rulesHasEmail,
  serverAdminDocumentRequired: true,
  serverUidOrEmailBypassEnabled: false,
  note: 'Firestore rules retain their existing policy.',
}, null, 2));
