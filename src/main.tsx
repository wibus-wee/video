import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getProjectById, listProjects } from '../projects';
import { RenderModeApp } from './studio/RenderModeApp';
import { StudioApp } from './studio/StudioApp';
import './studio/styles.css';

const params = new URLSearchParams(window.location.search);
const isRenderMode = params.get('render') === '1';
const projectIdParam = params.get('project');

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root element in index.html');
}

const projects = listProjects();

if (isRenderMode) {
  const project = getProjectById(projectIdParam);
  const width = Number(params.get('width')) || project.film.outputWidth;
  const height = Number(params.get('height')) || project.film.outputHeight;
  const dofTaps = Number(params.get('dofTaps')) || 256;

  createRoot(rootEl).render(
    <StrictMode>
      <RenderModeApp
        project={project}
        initialWidth={width}
        initialHeight={height}
        initialDofTaps={dofTaps}
      />
    </StrictMode>
  );
} else {
  createRoot(rootEl).render(
    <StrictMode>
      <StudioApp projects={projects} initialProjectId={projectIdParam} />
    </StrictMode>
  );
}
