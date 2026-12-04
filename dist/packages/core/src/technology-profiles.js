import { lstat, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathOf, withLock, writeAtomic } from './io.js';
const bundledTechnologyProfilesDirectory = fileURLToPath(new URL('../../../../profiles/technology/', import.meta.url));
const maxGuideBytes = 8192;
export const profileConfigPath = '.ai-engineering/config.json';
export async function listTechnologyProfiles(root) {
    const catalog = await loadTechnologyCatalog();
    const project = await readProfileConfig(pathOf(root, profileConfigPath));
    const enabled = new Set(resolveTechnologyProfiles(catalog, project?.ids ?? []).map(pack => pack.id));
    return catalog.map(({ id, name, summary }) => ({ id, name, summary, enabled: enabled.has(id) }));
}
export async function getEnabledTechnologyProfiles(root, options = {}) {
    const project = await readProfileConfig(pathOf(root, profileConfigPath));
    if (!project) {
        if (options.requireProject)
            throw uninitializedProject();
        return [];
    }
    return resolveTechnologyProfiles(await loadTechnologyCatalog(), project.ids);
}
export async function enableTechnologyProfiles(root, ids) {
    const configPath = pathOf(root, profileConfigPath);
    if (!(await hasSafeProfileConfig(configPath)))
        throw uninitializedProject();
    const catalog = await loadTechnologyCatalog();
    resolveTechnologyProfiles(catalog, ids);
    return withLock(root, async () => {
        const project = await readProfileConfig(configPath);
        if (!project)
            throw uninitializedProject();
        resolveTechnologyProfiles(catalog, project.ids);
        const enabled = [...new Set([...project.ids, ...ids])];
        const changed = enabled.length !== project.ids.length;
        if (changed) {
            await writeAtomic(configPath, JSON.stringify({ ...project.config, technologyProfiles: enabled }, null, 2) + '\n');
        }
        return { enabled, changed };
    });
}
function resolveTechnologyProfiles(catalog, ids) {
    return ids.map(id => {
        const pack = catalog.find(entry => entry.id === id);
        if (!pack)
            throw new Error(`Unknown technology profile ID: ${id}`);
        return pack;
    });
}
function uninitializedProject() {
    return new Error(`Project is not initialized. Run \`aek init\` to create ${profileConfigPath}.`);
}
async function hasSafeProfileConfig(path) {
    const directory = dirname(path);
    try {
        const directoryInfo = await lstat(directory);
        if (directoryInfo.isSymbolicLink() || !directoryInfo.isDirectory()) {
            throw new Error(`Unsafe project configuration directory (expected a regular directory): ${directory}`);
        }
        const configInfo = await lstat(path);
        if (configInfo.isSymbolicLink() || !configInfo.isFile()) {
            throw new Error(`Unsafe project configuration path (expected a regular file): ${path}`);
        }
        return true;
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return false;
        throw error;
    }
}
async function readProfileConfig(path) {
    if (!(await hasSafeProfileConfig(path)))
        return undefined;
    let text;
    try {
        text = await readFile(path, 'utf8');
    }
    catch (cause) {
        if (cause.code === 'ENOENT')
            return undefined;
        throw cause;
    }
    return parseTechnologyProfileConfig(text, path);
}
export function parseTechnologyProfileConfig(text, path) {
    let data;
    try {
        data = JSON.parse(text);
    }
    catch (cause) {
        throw new Error(`Cannot parse project configuration JSON: ${path}`, { cause });
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        throw new Error(`Project configuration must be an object: ${path}`);
    }
    const config = data;
    const ids = config.technologyProfiles === undefined ? [] : config.technologyProfiles;
    if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) {
        throw new Error(`technologyProfiles must be an array of strings: ${path}`);
    }
    return { config, ids: [...new Set(ids)] };
}
export async function loadTechnologyCatalog(directory = bundledTechnologyProfilesDirectory) {
    const indexPath = join(directory, 'index.json');
    const indexBytes = await readFile(indexPath).catch(cause => {
        throw new Error(`Cannot read technology profile index: ${indexPath}`, { cause });
    });
    const indexText = decodeResource(indexBytes, indexPath);
    let index;
    try {
        index = JSON.parse(indexText);
    }
    catch (cause) {
        throw new Error(`Cannot parse technology profile index JSON: ${indexPath}`, { cause });
    }
    const entries = validateTechnologyIndex(index, indexPath);
    return Promise.all(entries.map(async (entry) => {
        const guidePath = join(directory, entry.id + '.md');
        const guide = decodeResource(await readFile(guidePath), guidePath);
        if (!guide.trim()) {
            throw new Error(`Technology profile guide is empty: ${guidePath}`);
        }
        if (Buffer.byteLength(guide, 'utf8') > maxGuideBytes) {
            throw new Error(`Technology profile guide exceeds ${maxGuideBytes} UTF-8 bytes: ${guidePath}`);
        }
        return { ...entry, guide };
    }));
}
function decodeResource(bytes, path) {
    try {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    }
    catch (cause) {
        throw new Error(`Invalid UTF-8 technology profile resource: ${path}`, { cause });
    }
}
function validateTechnologyIndex(index, indexPath) {
    if (!Array.isArray(index)) {
        throw new Error(`Technology profile index must be an array: ${indexPath}`);
    }
    const seenIds = new Set();
    return index.map((entry, position) => {
        const location = `${indexPath} entry ${position + 1}`;
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
            throw new Error(`Invalid technology profile entry: ${location}`);
        }
        const { id, name, summary } = entry;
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
