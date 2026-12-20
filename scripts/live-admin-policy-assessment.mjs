import { readFile } from 'node:fs/promises';
import { isServerSuperAdmin } from '../api/_lib/admin-status.js';

const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const rulesHasUid = rules.includes("X5WFM4C88cecVqry3wr4luIIVAv1");
const rulesHasEmail = rules.toLowerCase().includes('softcrafta@gmail.com');
const env = {
  SUPER_ADMIN_UIDS: process.env.SUPER_ADMIN_UIDS || '',
  SUPER_ADMIN_EMAILS: process.env.SUPER_ADMIN_EMAILS || '',
};
const serverDefaultsAligned = isServerSuperAdmin({ uid: 'X5WFM4C88cecVqry3wr4luIIVAv1', email: 'softcrafta@gmail.com' }, env);

console.log(JSON.stringify({
  status: 'assessment',
  rulesContainDocumentedUidPolicy: rulesHasUid,
  rulesContainDocumentedEmailPolicy: rulesHasEmail,
  serverDefaultsIncludeDocumentedPolicy: serverDefaultsAligned,
  uidEnvironmentOverrideConfigured: Boolean(env.SUPER_ADMIN_UIDS),
  emailEnvironmentOverrideConfigured: Boolean(env.SUPER_ADMIN_EMAILS),
  note: 'Environment override values are intentionally not printed.',
}, null, 2));
