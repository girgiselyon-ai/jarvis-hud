import { useEffect } from 'react';
import { Background } from './components/Background';
import { CommandConsole } from './components/CommandConsole';
import { GatewayView } from './components/GatewayView';
import { Header } from './components/Header';
import { ConversationsPanel } from './components/ConversationsPanel';
import { LockGate } from './components/LockGate';
import { NetworkPanel } from './components/NetworkPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { MemoryPanel } from './components/MemoryPanel';
import { RegistryPanel } from './components/RegistryPanel';
import { ProjectsPanel } from './components/ProjectsPanel';
import { bootSequence } from './lib/jarvis';
import { loadProjects, syncProjects } from './lib/projects';

function Shell() {
  useEffect(() => {
    document.body.setAttribute('data-theme', 'astral');
    loadProjects();
    void syncProjects();
    bootSequence();
  }, []);

  return (
    <>
      <Background />
      <Header />
      <main className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 flex-1 items-stretch">
        <section className="lg:col-span-12 flex flex-col gap-3 sm:gap-4">
          <GatewayView />
        </section>
        <section className="lg:col-span-12">
          <ProjectsPanel />
        </section>
        <section className="lg:col-span-8">
          <RegistryPanel />
        </section>
        <section className="lg:col-span-4">
          <ConversationsPanel />
        </section>
        <section className="lg:col-span-6">
          <MemoryPanel />
        </section>
        <section className="lg:col-span-6">
          <SettingsPanel />
        </section>
        <section className="lg:col-span-12">
          <NetworkPanel />
        </section>
      </main>
      <CommandConsole />
    </>
  );
}

export default function App() {
  return (
    <LockGate>
      <Shell />
    </LockGate>
  );
}
