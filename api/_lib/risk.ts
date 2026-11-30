// Three risk levels for everything the model can do.
//   READ     runs on its own (still audited, DLP'd, truncated).
//   WRITE    only proposed; Elyon must APPROVE the exact payload (hash).
//   Money and deletion are WRITE too (Elyon's decision 11:56): proposed, never done without his approval.
export type Risk = 'READ' | 'WRITE';

const MONEY = /(pay|purchase|buy|checkout|charge|invoice|refund|transfer|wire|withdraw|deposit|subscri|order|billing|payout|donat|tip\b)/i;
const DELETE = /(delete|remove|drop|destroy|trash|erase|wipe|purge|truncate|unlink|revoke|terminate|cancel)/i;
const READ = /^(get|list|read|search|find|fetch|query|lookup|describe|show|view|check|status|count|ls|stat|head|ping|echo)/i;

/** Classify an MCP tool by its name. Unknown names are treated as WRITE (ask first), never as READ. */
export function classifyTool(name: string): Risk {
  const n = String(name ?? '');
  if (MONEY.test(n) || DELETE.test(n)) return 'WRITE';
  if (READ.test(n)) return 'READ';
  return 'WRITE';
}

export const RISK_TABLE: Array<{ what: string; risk: Risk; how: string }> = [
  { what: 'Web search, page fetch, knowledge/wiki/core search, Drive read, MCP read-style tools', risk: 'READ', how: 'Runs on its own. Audited, DLP, truncated, untrusted data.' },
  { what: 'Create a Drive file or folder inside JARVIS', risk: 'READ', how: 'Create-only and auto (Settings toggle). Cannot replace anything.' },
  { what: 'Drive overwrite or move', risk: 'WRITE', how: 'Proposal. Elyon approves the exact hashed payload.' },
  { what: 'Pull request, core memory edit, wiki edit, device command, MCP write-style tool', risk: 'WRITE', how: 'Proposal. Elyon approves the exact payload.' },
  { what: 'Anything with money (pay, buy, charge, transfer, order...)', risk: 'WRITE', how: 'Only with your approval of the exact payload. Free tiers only, nothing is paid by default.' },
  { what: 'Deleting (Drive trash, device file delete, delete-style MCP tools)', risk: 'WRITE', how: 'Proposal. You approve the exact hashed payload first.' },
];

