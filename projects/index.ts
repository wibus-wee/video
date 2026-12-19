import type { FrameManifest, ProjectDefinition } from '../src/engine/types';

interface ProjectModule {
  default: ProjectDefinition;
}

const modules = import.meta.glob<ProjectModule>('./*/project.ts', {
  eager: true,
});

const manifests = import.meta.glob<FrameManifest>('./*/frames/manifest.json', {
  eager: true,
  import: 'default',
});

export function getProjectManifest(projectId: string): FrameManifest | null {
  return manifests[`./${projectId}/frames/manifest.json`] ?? null;
}

const allProjects: ProjectDefinition[] = Object.values(modules)
  .map((mod) => mod.default)
  .filter((proj): proj is ProjectDefinition => Boolean(proj && proj.id))
  .sort((a, b) => {
    // Keep real user projects ahead of the built-in `_template` calibration project
    if (Boolean(a.isTemplate) !== Boolean(b.isTemplate)) {
      return a.isTemplate ? 1 : -1;
    }
    return a.id.localeCompare(b.id);
  });

export function listProjects(): ProjectDefinition[] {
  return allProjects;
}

export function getProjectById(id: string | null | undefined): ProjectDefinition {
  if (id) {
    const found = allProjects.find((p) => p.id === id);
    if (found) return found;
  }
  if (allProjects.length === 0) {
    throw new Error('No projects found under projects/*/project.ts.');
  }
  return allProjects[0];
}
