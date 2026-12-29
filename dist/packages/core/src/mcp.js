import { teamGate, teamEnabled } from './team.js';
import { readJson, pathOf } from './io.js';
const tools = ['project_status', 'blockers', 'evidence_summary', 'approval_progress'];
export async function query(root, name) {
    if (!teamEnabled() || !tools.includes(name))
        throw Error('未绑定项目或不支持的工具');
    const state = await readJson(pathOf(root, '.ai-engineering/state.json'));
    const gate = await teamGate(root, state);
    if (gate.status === 'unknown')
        return gate;
    if (name === 'project_status')
        return { stage: state.currentStage, status: gate.status, ok: gate.ok };
    if (name === 'blockers')
        return { reasons: gate.reasons };
    if (name === 'evidence_summary')
        return { localCount: state.evidence.length, localFailed: state.evidence.filter(e => e.exitCode !== 0).length };
    return { approved: gate.approved, required: gate.required };
}
export async function serve(root) {
    if (!teamEnabled())
        throw Error('MCP 需要绑定团队项目');
    let buffer = '', ready = false;
    for await (const chunk of process.stdin.setEncoding('utf8')) {
        buffer += chunk;
        let at;
        while ((at = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, at);
            buffer = buffer.slice(at + 1);
            let id = null;
            try {
                if (line.length > 16384)
                    throw Error();
                const req = JSON.parse(line);
                if (req.jsonrpc !== '2.0')
                    throw Error();
                if (req.id === undefined)
                    continue;
                if (typeof req.id !== 'number' && typeof req.id !== 'string')
                    throw Error();
                id = req.id;
                let result;
                if (req.method === 'initialize') {
                    ready = true;
                    result = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'aek', version: '0.3.0-rc.0' } };
                }
                else if (!ready)
                    throw Error();
                else if (req.method === 'ping')
                    result = {};
                else if (req.method === 'tools/list')
                    result = { tools: tools.map(name => ({ name, description: name, inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } })) };
                else if (req.method === 'tools/call' && !Object.keys(req.params.arguments ?? {}).length) {
                    const text = JSON.stringify(await query(root, req.params.name));
                    if (text.length > 8192)
                        throw Error();
                    result = { content: [{ type: 'text', text }] };
                }
                else
                    throw Error();
                console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
            }
            catch {
                console.log(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32600, message: '请求无效或无权访问' } }));
            }
        }
        if (buffer.length > 16384)
            throw Error('MCP 消息过长');
    }
}
