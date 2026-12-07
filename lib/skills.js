/**
 * Bundled skill provider.
 *
 * Reads `<package>/skills/<dir>/SKILL.md` and registers the same names as the
 * upstream superpowers package at a lower precedence (rank 560 vs 550), so an
 * installed @jasonfreelab/dsh-superpowers keeps winning while this plugin can
 * still provide the skills on its own.
 */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const DEFAULT_RANK = 560;

function parseFrontmatter(raw) {
  let text = raw;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return { data: {}, body: text };
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!pair) continue;
    let value = pair[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    data[pair[1]] = value;
  }
  return { data, body: text.slice(match[0].length) };
}

export function createSkillProvider({ skillDir, providerName, rank = DEFAULT_RANK }) {
  const invocation = { modelInvocable: true, userInvocable: true };

  return {
    name: providerName,
    async list() {
      let entries;
      try {
        entries = await readdir(skillDir, { withFileTypes: true });
      } catch {
        return { candidates: [], complete: false };
      }
      const candidates = [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const dir = join(skillDir, entry.name);
        const file = join(dir, 'SKILL.md');
        try {
          const raw = await readFile(file, 'utf8');
          const { data } = parseFrontmatter(raw);
          const name = data.name || entry.name;
          if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) continue;
          candidates.push({
            name,
            description: data.description || '',
            rank,
            source: 'bundled',
            provider: providerName,
            invocation,
            resourceBase: { kind: 'directory', path: dir },
            locator: { file, dir },
          });
        } catch {
          // A broken skill directory must not take the whole catalog down.
        }
      }
      return { candidates, complete: true };
    },
    async get(candidate) {
      const raw = await readFile(candidate.locator.file, 'utf8');
      const { body } = parseFrontmatter(raw);
      return {
        name: candidate.name,
        description: candidate.description,
        content: body,
        source: 'bundled',
        provider: providerName,
        invocation,
        resourceBase: candidate.resourceBase,
        metadata: {},
      };
    },
  };
}
