import { useState } from 'react';
import {
  createProject,
  deleteProject,
  forgetFact,
  getSyncStatus,
  rememberFact,
  setPasscode,
  switchProject,
  useProjects,
} from '../lib/projects';
import { logTerminal } from '../lib/store';

export function ProjectsPanel() {
  const { projects, active } = useProjects();
  const [newName, setNewName] = useState('');
  const [factText, setFactText] = useState('');
  const [code, setCode] = useState('');
  const status = getSyncStatus();

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">
          02 // PROJECTS
        </span>
        <span className="font-mono-tech text-[10px] text-[var(--primary)]">
          {projects.length} FOLDER{projects.length === 1 ? '' : 'S'}
        </span>
      </div>

      <div className="font-mono-tech text-[10px] tracking-wider text-[var(--text-dim)] flex items-center justify-between">
        <span>
          MEMORY LINK:{' '}
          <span className={status === 'synced' ? 'text-[var(--primary)]' : status === 'locked' ? 'text-[var(--alert)]' : ''}>
            {status === 'synced' ? 'SYNCED' : status === 'locked' ? 'LOCKED' : status === 'offline' ? 'LOCAL ONLY' : 'CHECKING'}
          </span>
        </span>
      </div>
      {status === 'locked' && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!code.trim()) return;
            void setPasscode(code).then(() => setCode(''));
          }}
        >
          <input
            type="password"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="memory passcode"
            autoComplete="off"
            className="flex-1 min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none"
          />
          <button type="submit" className="px-3 rounded-lg border border-[rgba(var(--primary-rgb),0.4)] font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">
            UNLOCK
          </button>
        </form>
      )}

      {projects.length === 0 ? (
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)] leading-relaxed">
          No projects yet. Name one below and JARVIS keeps its own folder and memory for it.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5 font-mono-tech text-xs max-h-40 overflow-y-auto">
          {projects.map((project) => (
            <div
              key={project.id}
              className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border transition-colors ${
                active?.id === project.id
                  ? 'border-[rgba(var(--primary-rgb),0.5)] bg-[rgba(var(--primary-rgb),0.08)]'
                  : 'border-[rgba(var(--primary-rgb),0.15)] bg-black/30'
              }`}
            >
              <button
                type="button"
                className="flex flex-col items-start text-left flex-1"
                onClick={() => {
                  const switched = switchProject(project.id);
                  if (switched) logTerminal(`PROJECT LINK: ${switched.name.toUpperCase()}`, 'info');
                }}
              >
                <span className="font-semibold tracking-wider text-[var(--text-main)]">{project.name}</span>
                <span className="text-[10px] text-[var(--text-dim)]">{project.facts.length} memory entries</span>
              </button>
              <button
                type="button"
                aria-label={`Delete ${project.name}`}
                className="text-[10px] text-[var(--text-dim)] hover:text-[var(--alert)] px-1"
                onClick={() => {
                  if (deleteProject(project.id)) logTerminal(`PROJECT ${project.name.toUpperCase()} REMOVED.`, 'warn');
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!newName.trim()) return;
          const project = createProject(newName);
          logTerminal(`PROJECT CREATED: ${project.name.toUpperCase()}`, 'info');
          setNewName('');
        }}
      >
        <input
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          placeholder="new project name"
          className="flex-1 bg-black/40 border border-[rgba(var(--primary-rgb),0.2)] rounded-lg px-2 py-1.5 font-mono-tech text-[11px] text-[var(--text-main)] outline-none focus:border-[rgba(var(--primary-rgb),0.5)]"
        />
        <button
          type="submit"
          className="px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.35)] font-mono-tech text-[10px] tracking-widest text-[var(--primary)]"
        >
          ADD
        </button>
      </form>

      {active && (
        <div className="flex flex-col gap-1.5 border-t border-[rgba(var(--primary-rgb),0.15)] pt-2">
          <span className="font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)]">
            MEMORY // {active.name.toUpperCase()}
          </span>
          {active.facts.length === 0 ? (
            <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Empty. Say "remember ..." or add below.</span>
          ) : (
            <ul className="flex flex-col gap-1 max-h-28 overflow-y-auto">
              {active.facts.map((fact) => (
                <li key={fact.id} className="flex items-start justify-between gap-2 font-mono-tech text-[10px] text-[var(--text-main)]">
                  <span className="flex-1">{fact.text}</span>
                  <button
                    type="button"
                    aria-label="Forget this"
                    className="text-[var(--text-dim)] hover:text-[var(--alert)]"
                    onClick={() => forgetFact(fact.id)}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (!factText.trim()) return;
              rememberFact(factText);
              setFactText('');
            }}
          >
            <input
              value={factText}
              onChange={(event) => setFactText(event.target.value)}
              placeholder="add to this project's memory"
              className="flex-1 bg-black/40 border border-[rgba(var(--primary-rgb),0.2)] rounded-lg px-2 py-1.5 font-mono-tech text-[11px] text-[var(--text-main)] outline-none focus:border-[rgba(var(--primary-rgb),0.5)]"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.35)] font-mono-tech text-[10px] tracking-widest text-[var(--primary)]"
            >
              SAVE
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
