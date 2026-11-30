import type { RegistryItem, RegistryKind } from './projects';
export interface RegistryFilters { query: string; status: string; provider: string; readiness: string; license: string }
export function filterRegistry(items: RegistryItem[], kind: RegistryKind, f: RegistryFilters): RegistryItem[] {
  const words=f.query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return items.filter(x=>x.kind===kind && (!f.status||x.status===f.status) && (!f.provider||(x.provider||'none')===f.provider)
    && (!f.license||(x.license||'not listed')===f.license)
    && (!f.readiness||(f.readiness==='needs'?!!x.needs:!x.needs))
    && words.every(w=>[x.name,x.description,x.provider,x.model,x.license,x.catalogId,x.source].filter(Boolean).join(' ').toLocaleLowerCase().includes(w)));
}
export interface AgentForm { name:string; description:string; provider:string; maxSteps:number; maxUsd:number; tools:string; instructions:string }
export const EMPTY_AGENT: AgentForm={name:'',description:'',provider:'gemini',maxSteps:4,maxUsd:0.05,tools:'',instructions:''};
export function serializeAgent(f:AgentForm):string {
  const line=(s:string)=>s.replace(/[\r\n]/g,' ').trim();
  return `---\nname: ${line(f.name)}\ndescription: ${line(f.description)}\nprovider: ${line(f.provider)}\nmaxSteps: ${f.maxSteps}\nmaxUsd: ${f.maxUsd}\ntools: ${line(f.tools)}\n---\n${f.instructions.trim()}`;
}
/** Refuse guided conversion when a custom front-matter key would be lost. */
export function guidedAgent(source:string):AgentForm|null {
  const m=/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(source.replace(/\r\n/g,'\n'));if(!m)return null;
  const meta:Record<string,string>={};
  for(const l of m[1].split('\n')){const p=/^([A-Za-z_]+)\s*:\s*(.*)$/.exec(l.trim());if(!p||!['name','description','provider','maxsteps','maxusd','tools'].includes(p[1].toLowerCase()))return null;meta[p[1].toLowerCase()]=p[2];}
  return {name:meta.name||'',description:meta.description||'',provider:meta.provider||'groq',maxSteps:Number(meta.maxsteps)||5,maxUsd:meta.maxusd===''?0.1:Number(meta.maxusd??0.1),tools:meta.tools||'',instructions:m[2]};
}
