import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson } from './io.js';

const bundledTechnologyProfilesDirectory = fileURLToPath(
  new URL('../../../../profiles/technology/', import.meta.url),
);
const maxGuideBytes = 8192;

export interface TechnologyPack {
  id: string;
  name: string;
  summary: string;
  guide: string;
}

export async function loadTechnologyCatalog(
  directory = bundledTechnologyProfilesDirectory,
): Promise<TechnologyPack[]> {
  const indexPath = join(directory, 'index.json');
  const index = await readJson<unknown>(indexPath).catch(cause => {
    throw new Error(`Cannot read technology profile index: ${indexPath}`, { cause });
  });
  const entries = validateTechnologyIndex(index, indexPath);

  return Promise.all(entries.map(async entry => {
    const guidePath = join(directory, entry.id + '.md');
    const guide = await readFile(guidePath, 'utf8');
    if (!guide.trim()) {
      throw new Error(`Technology profile guide is empty: ${guidePath}`);
    }
    if (Buffer.byteLength(guide, 'utf8') > maxGuideBytes) {
      throw new Error(`Technology profile guide exceeds ${maxGuideBytes} UTF-8 bytes: ${guidePath}`);
    }
    return { ...entry, guide };
  }));
}

function validateTechnologyIndex(
  index: unknown,
  indexPath: string,
): Omit<TechnologyPack, 'guide'>[] {
  if (!Array.isArray(index)) {
    throw new Error(`Technology profile index must be an array: ${indexPath}`);
  }

  const seenIds = new Set<string>();
  return index.map((entry: unknown, position) => {
    const location = `${indexPath} entry ${position + 1}`;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`Invalid technology profile entry: ${location}`);
    }

    const { id, name, summary } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id)) {
      throw new Error(`Invalid technology profile ID: ${location}`);
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate technology profile ID "${id}": ${location}`);
    }
    if (typeof name !== 'string' || !name.trim() || typeof summary !== 'string' || !summary.trim()) {
      throw new Error(`Technology profile "${id}" needs a nonempty name and summary: ${location}`);
    }

    seenIds.add(id);
    return { id, name, summary };
  });
}
