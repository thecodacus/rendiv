import React, { useState, useEffect, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
// @ts-ignore — Vite asset import, no types needed
import logoUrl from './logo.svg';
import './edit/edit-room.css';
import './workspace.css';

interface WorkspaceProject {
  name: string;
  path: string;
  hasNodeModules: boolean;
  entryPoint: string;
}

const post = (action: string, body: object) => fetch(`/__rendiv_api__/workspace/${action}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** The list of projects. */
const WorkspacePicker: React.FC = () => {
  const [projects, setProjects] = useState<WorkspaceProject[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  /** Name of a new project, while the user types it. */
  const [name, setName] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/__rendiv_api__/workspace/projects');
      setProjects((await response.json()).projects);
    } catch {
      setProjects([]);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const open = async (project: WorkspaceProject) => {
    setOpening(project.name);
    try {
      // The server starts again with the project, and Vite's connection reloads the page.
      await post('open', { path: project.path });
    } catch {
      setOpening(null);
    }
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem('');
    setCreating(true);
    try {
      const response = await post('create', { name: name!.trim() });
      if (!response.ok) throw new Error((await response.json()).error);
      setName(null);
      await load();
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const cancel = () => {
    setName(null);
    setProblem('');
  };

  return (
    <div className="workspace">
      <header><img src={logoUrl} alt="Rendiv" /></header>
      <main>
        <div className="title">
          <h1>Projects</h1>
          {name === null && <button type="button" onClick={() => setName('')}>New project</button>}
        </div>
        {name !== null && (
          <form onSubmit={create} onKeyDown={(e) => { if (e.key === 'Escape' && !creating) cancel(); }}>
            <input autoFocus aria-label="Name of the project" placeholder="Name" value={name} disabled={creating} onChange={(e) => { setName(e.target.value); setProblem(''); }} />
            <button type="submit" className="go" disabled={creating || !name.trim()}>{creating ? 'Creating' : 'Create'}</button>
            <button type="button" disabled={creating} onClick={cancel}>Cancel</button>
          </form>
        )}
        {problem && <p role="alert">{problem}</p>}
        {projects?.map((project) => (
          <button key={project.name} type="button" className="project" disabled={!project.hasNodeModules || opening !== null} onClick={() => open(project)}>
            {project.name}
            {opening === project.name ? <span>Opening</span> : !project.hasNodeModules && <span>Needs npm install</span>}
          </button>
        ))}
        {projects?.length === 0 && <p>No projects yet</p>}
      </main>
    </div>
  );
};

export function createWorkspaceApp(container: HTMLElement | null): void {
  if (!container) {
    throw new Error('Rendiv Studio: Could not find #root element');
  }
  createRoot(container).render(<WorkspacePicker />);
}
