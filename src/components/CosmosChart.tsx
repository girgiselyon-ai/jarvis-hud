import { useEffect, useRef } from 'react';
import { addRenderer } from '../lib/frameLoop';
import { authHeaders } from '../lib/projects';

interface Node { id: string; name: string; kind: 'provider' | 'agent'; tone: 'live' | 'mock' | 'off' | 'draft'; r: number; speed: number; phase: number }

const COLORS: Record<Node['tone'], string> = { live: '#46f0c8', mock: '#a78bfa', off: '#5b5670', draft: '#8b86a8' };

export function CosmosChart() {
  const cv = useRef<HTMLCanvasElement>(null);
  const nodes = useRef<Node[]>([]);
  const busy = useRef(false);
  const label = useRef('loading');

  useEffect(() => {
    const load = async () => {
      try {
        const [n, t] = await Promise.all([
          fetch('/api/network', { headers: authHeaders() }).then((r) => r.json()),
          fetch('/api/tasks', { headers: authHeaders() }).then((r) => r.json()),
        ]);
        const provs: Node[] = (n.providers ?? []).map((p: any, i: number) => ({
          id: p.id, name: p.name, kind: 'provider' as const,
          tone: !p.policy.enabled ? 'off' : p.state === 'ready' ? 'live' : p.state === 'mock_ready' ? 'mock' : 'off',
          r: 0.52, speed: 0.00018, phase: (i / Math.max(1, (n.providers ?? []).length)) * Math.PI * 2,
        }));
        const ags: Node[] = (t.agents ?? []).map((a: any, i: number) => ({
          id: a.id, name: a.name, kind: 'agent' as const,
          tone: a.status === 'approved' ? 'live' : 'draft', r: 0.84, speed: -0.00011, phase: (i / Math.max(1, (t.agents ?? []).length)) * Math.PI * 2 + 0.6,
        }));
        busy.current = (t.tasks ?? []).some((x: any) => ['queued', 'running'].includes(x.status));
        nodes.current = [...provs, ...ags];
        label.current = `${provs.length} providers . ${ags.length} agents`;
      } catch {
        label.current = 'link unavailable';
      }
    };
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    return addRenderer((now) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; }
      const g = c.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 18;
      const pulse = 0.5 + 0.5 * Math.sin(now / 500);
      // orbit rings
      g.lineWidth = 1;
      for (const k of [0.52, 0.84]) {
        g.strokeStyle = 'rgba(167,139,250,0.16)';
        g.beginPath(); g.ellipse(cx, cy, R * k * 1.15, R * k * 0.78, 0, 0, Math.PI * 2); g.stroke();
      }
      // stars
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4 + now / 9000, d = ((i * 37) % 100) / 100;
        g.fillStyle = `rgba(200,190,255,${0.15 + 0.2 * Math.sin(now / 700 + i)})`;
        g.fillRect(cx + Math.cos(a) * R * (0.25 + d) * 1.1, cy + Math.sin(a) * R * (0.25 + d) * 0.75, 1.4, 1.4);
      }
      const pos = nodes.current.map((n) => {
        const a = n.phase + now * n.speed;
        return { n, x: cx + Math.cos(a) * R * n.r * 1.15, y: cy + Math.sin(a) * R * n.r * 0.78 };
      });
      // links with traveling pulses
      pos.forEach(({ n, x, y }, i) => {
        if (n.tone === 'off') return;
        g.strokeStyle = `${COLORS[n.tone]}33`;
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke();
        const f = busy.current ? ((now / 900 + i * 0.23) % 1) : ((now / 2600 + i * 0.37) % 1);
        g.fillStyle = COLORS[n.tone];
        g.beginPath(); g.arc(cx + (x - cx) * f, cy + (y - cy) * f, busy.current ? 2.6 : 1.6, 0, Math.PI * 2); g.fill();
      });
      // core
      const gr = g.createRadialGradient(cx, cy, 2, cx, cy, 30 + pulse * 6);
      gr.addColorStop(0, 'rgba(190,170,255,0.95)'); gr.addColorStop(1, 'rgba(120,90,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 30 + pulse * 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = '9px Orbitron, monospace'; g.textAlign = 'center';
      g.fillText('J.A.R.V.I.S', cx, cy + 3);
      // nodes
      g.font = '9px monospace';
      pos.forEach(({ n, x, y }) => {
        const col = COLORS[n.tone];
        g.shadowColor = col; g.shadowBlur = n.tone === 'off' ? 0 : 10;
        g.fillStyle = col;
        g.beginPath();
        if (n.kind === 'provider') g.arc(x, y, 5, 0, Math.PI * 2);
        else { g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); }
        g.fill();
        g.shadowBlur = 0;
        g.fillStyle = n.tone === 'off' || n.tone === 'draft' ? '#8b86a8' : '#e7e2ff';
        g.fillText(n.name.length > 14 ? n.name.slice(0, 13) + '…' : n.name, x, y + 16);
      });
    });
  }, []);

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2 flex-1">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">04 // NEURAL COSMOS</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">live from gateway</span>
      </div>
      <canvas ref={cv} className="w-full flex-1 min-h-[300px] block" aria-label="Providers and agents orbiting JARVIS" />
      <div className="font-mono-tech text-[10px] text-[var(--text-dim)] flex flex-wrap gap-x-3">
        <span style={{ color: COLORS.live }}>● live</span><span style={{ color: COLORS.mock }}>● mock</span><span>● off</span><span>◆ agent (dim = draft)</span>
      </div>
    </div>
  );
}
