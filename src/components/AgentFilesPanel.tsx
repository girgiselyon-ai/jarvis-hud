import { useCallback, useEffect, useState } from 'react';
import { authHeaders, draftItem } from '../lib/projects';
import { EMPTY_AGENT, guidedAgent, serializeAgent, type AgentForm } from '../lib/creation';
import { RunsPanel } from './RunsPanel';
import { TasksPanel } from './TasksPanel';
interface Agent { id:string; name:string; description:string; provider:string; status:string; source:string; maxSteps:number; maxUsd:number }
type Kind='agent'|'skill'|'plugin'|'runner'|'task';
const post=async(body:Record<string,unknown>)=>(await fetch('/api/tasks',{method:'POST',headers:{'content-type':'application/json',...authHeaders()},body:JSON.stringify(body)})).json();
const PROVIDERS=['gemini','groq','openai','openrouter','anthropic','manus'];
export function AgentFilesPanel(){
 const [agents,setAgents]=useState<Agent[]>([]),[kind,setKind]=useState<Kind>('agent');
 const [form,setForm]=useState<AgentForm>({...EMPTY_AGENT}),[advanced,setAdvanced]=useState(false),[source,setSource]=useState('');
 const [editId,setEditId]=useState<string>(),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[deleteId,setDeleteId]=useState('');
 const load=useCallback(async()=>{try{const r=await fetch('/api/tasks',{headers:authHeaders()});if(r.ok)setAgents((await r.json()).agents??[]);}catch{setMsg('Agent store unreachable. Your draft stays on screen.');}},[]);
 useEffect(()=>{void load();},[load]);
 const patch=(key:keyof AgentForm,value:string|number)=>setForm(f=>({...f,[key]:value}));
 const reset=()=>{setForm({...EMPTY_AGENT});setSource('');setAdvanced(false);setEditId(undefined);setDeleteId('');};
 const changeKind=(next:Kind)=>{if(editId){setMsg('Save or discard the current edit before choosing another type.');return;}if(advanced){const f=guidedAgent(source);if(!f){setMsg('Keep Advanced mode or discard this draft before changing type.');return;}setForm(f);setAdvanced(false);}setKind(next);setMsg('');};
 const toggleAdvanced=()=>{if(advanced){const f=guidedAgent(source);if(!f){setMsg('Custom markdown cannot be converted without losing fields. Keep Advanced mode or discard this draft.');return;}setForm(f);}else setSource(serializeAgent(form));setAdvanced(!advanced);setMsg('');};
 const save=async()=>{
  setMsg('');if(busy)return;
  if(kind!=='agent'){
   if(!form.name.trim()||!form.instructions.trim()){setMsg('Add a name and instructions first.');return;}
   if(kind==='skill'||kind==='plugin'){draftItem({kind,name:form.name,description:[form.description,form.instructions].filter(Boolean).join('\n\n')});setMsg(`Saved ${kind} as DRAFT in REGISTRY. It is inactive until you approve it. No connection was created.`);reset();}return;
  }
  if(!advanced&&(!Number.isFinite(form.maxUsd)||form.maxUsd<0||form.maxUsd>1||!Number.isInteger(form.maxSteps)||form.maxSteps<1||form.maxSteps>8)){setMsg('Use 1-8 steps and a cost cap from $0 to $1.');return;}
  const src=advanced?source:serializeAgent(form);
  if(src.length>6000){setMsg('Agent file must be 6000 characters or less.');return;}
  setBusy(true);try{const j=await post({action:'agent_save',source:src,id:editId});setMsg(j.ok?'Saved as DRAFT. Review the saved file below before approving.':String(j.error??'Save failed'));if(j.ok){reset();await load();}}catch{setMsg('Save could not be confirmed. Reload the list before trying again.');}finally{setBusy(false);}
 };
 const act=async(action:string,id:string)=>{if(busy)return;setBusy(true);try{const r=await post({action,id});setMsg(r.ok?'Updated.':String(r.error??'Update failed'));setDeleteId('');await load();}catch{setMsg('Update could not be confirmed.');}finally{setBusy(false);}};
 const edit=(a:Agent)=>{setKind('agent');setEditId(a.id);setSource(a.source);const f=guidedAgent(a.source);if(f){setForm(f);setAdvanced(false);}else setAdvanced(true);setMsg('Editing creates a new DRAFT and removes the previous approval.');};
 const field='min-w-0 w-full bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2 font-mono-tech text-xs text-[var(--text-main)] outline-none';
 const btn='hud-btn px-3 py-1.5 font-orbitron text-[10px] tracking-widest';
 const label='flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]';
 return <div className="flex flex-col gap-3">
  <div className={kind==='agent'?'grid grid-cols-1 lg:grid-cols-2 gap-3 items-start':'flex flex-col gap-3'}>
  <div className="order-2 lg:order-1 hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
   <div className="panel-header pb-2 flex flex-wrap justify-between gap-2"><span className="font-orbitron text-xs text-[var(--primary)]">CREATE . GUIDED SETUP</span><span className="font-mono-tech text-[11px] text-[var(--text-dim)]">Choose a type. Nothing runs just by choosing it.</span></div>
   <label className={label}>1 . WHAT DO YOU WANT TO CREATE?<select aria-label="Creation type" className={field} value={kind} onChange={e=>changeKind(e.target.value as Kind)}><option value="agent">Agent file . reusable instructions for tasks</option><option value="skill">Skill . an instruction draft in Registry</option><option value="plugin">Plugin . a Registry draft, not a connection</option><option value="runner">Runner job . open the multi-step runner</option><option value="task">Task . open the one-off task form</option></select></label>
   {(kind==='runner'||kind==='task')?<p className="font-mono-tech text-xs text-[var(--text-dim)]">{kind==='runner'?'Set a goal, choose an approved agent and review the mode in the runner below.':'Set a goal and optionally choose an approved agent in the task form below.'} A separate START button begins work and may use provider quota or money under the existing approval rules. Choosing this type does not start anything.</p>:<>
    <div className="flex flex-wrap items-center gap-3"><span className="font-mono-tech text-xs text-[var(--text-dim)]">2 . {editId?'EDIT THE AGENT':'ADD THE DETAILS'} . Save creates an inactive draft.</span>{kind==='agent'&&<button className={btn} type="button" aria-pressed={advanced} onClick={toggleAdvanced}>{advanced?'GUIDED FORM':'ADVANCED MARKDOWN'}</button>}</div>
    {advanced&&kind==='agent'?<label className={label}>ADVANCED SOURCE<textarea aria-label="Advanced markdown" className={`${field} min-h-[220px]`} value={source} maxLength={6000} onChange={e=>setSource(e.target.value)}/></label>:<>
     <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className={label}>NAME<input className={field} value={form.name} maxLength={60} placeholder="e.g. Research helper" onChange={e=>patch('name',e.target.value)}/></label>
      <label className={label}>PURPOSE<input className={field} value={form.description} maxLength={200} placeholder="What should it help with?" onChange={e=>patch('description',e.target.value)}/></label>
     </div>
     {kind==='agent'&&<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <label className={label}>PROVIDER<select className={field} value={form.provider} onChange={e=>patch('provider',e.target.value)}>{!PROVIDERS.includes(form.provider)&&<option value={form.provider}>{form.provider} (custom)</option>}{PROVIDERS.map(p=><option key={p}>{p}</option>)}</select></label>
      <label className={label}>MAX STEPS<select className={field} value={form.maxSteps} onChange={e=>patch('maxSteps',Number(e.target.value))}>{[1,2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}</select></label>
      <label className={label}>COST CAP (USD)<input type="number" className={field} min="0" max="1" step="0.01" value={form.maxUsd} onChange={e=>patch('maxUsd',Number(e.target.value))}/></label>
      <label className={`${label} sm:col-span-3`}>TOOL HINT<select className={field} value={form.tools} onChange={e=>patch('tools',e.target.value)}>{!['','web'].includes(form.tools)&&<option value={form.tools}>{form.tools} (from saved file)</option>}<option value="">None</option><option value="web">Web research hint</option></select><span>Metadata only. This does not connect a tool or grant permission. Provider use still needs configured access and any required spending approval.</span></label>
     </div>}
     <label className={label}>INSTRUCTIONS<textarea className={`${field} min-h-[135px]`} value={form.instructions} maxLength={5000} placeholder="Describe the job, useful steps and limits. Do not put passwords or API keys here." onChange={e=>patch('instructions',e.target.value)}/></label>
    </>}
    <div className="flex flex-wrap gap-2 items-center"><button type="button" disabled={busy} className={btn} onClick={()=>void save()}>{busy?'SAVING...':editId?'SAVE EDIT AS DRAFT':'SAVE AS DRAFT'}</button>{editId&&<button type="button" className={btn} onClick={reset}>DISCARD EDIT</button>}<span className="font-mono-tech text-[10px] text-[var(--text-dim)]">3 . REVIEW AND APPROVE SEPARATELY . Edits return to DRAFT.</span></div>
   </>}
   {msg&&<p role="status" className="font-mono-tech text-xs text-[var(--primary)]">{msg}</p>}
  </div>
  {kind==='agent'&&<div className="order-1 lg:order-2 hud-panel p-3.5 flex flex-col gap-3"><span className="font-orbitron text-xs text-[var(--primary)]">SAVED AGENT FILES . {agents.length}</span>{!agents.length&&<p className="font-mono-tech text-xs text-[var(--text-dim)]">No agent files yet. Start with the form above.</p>}{agents.map(a=><div key={a.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-3 flex flex-col gap-2"><div className="flex flex-wrap gap-2 items-center justify-between"><div className="font-mono-tech text-xs text-[var(--text-main)]">{a.name}<span className="text-[var(--text-dim)]"> . {a.provider} . {a.maxSteps} steps . ${a.maxUsd}</span><p className="text-[var(--text-dim)]">{a.description}</p></div><span className="font-mono-tech text-[11px] text-[var(--primary)]">{a.status.toUpperCase()}</span></div><details className="font-mono-tech text-xs text-[var(--text-dim)]"><summary className="cursor-pointer">Review exact saved instructions</summary><pre className="whitespace-pre-wrap break-words mt-2">{a.source}</pre></details><div className="flex flex-wrap gap-2"><button disabled={busy} className={btn} onClick={()=>void act(a.status==='approved'?'agent_unapprove':'agent_approve',a.id)}>{a.status==='approved'?'REVOKE':'APPROVE SAVED DRAFT'}</button><button className={btn} onClick={()=>edit(a)}>EDIT</button><button className={btn} onClick={()=>setDeleteId(a.id)}>DELETE...</button></div>{deleteId===a.id&&<div className="font-mono-tech text-xs text-[var(--alert)]">Delete agent file "{a.name}"? This cannot be undone. <button className={btn} onClick={()=>void act('agent_delete',a.id)}>CONFIRM DELETE THIS FILE</button> <button className={btn} onClick={()=>setDeleteId('')}>CANCEL</button></div>}</div>)}</div>}
  </div>
  {kind==='runner'&&<RunsPanel/>}{kind==='task'&&<TasksPanel autoAdvance={false}/>}
 </div>;
}
