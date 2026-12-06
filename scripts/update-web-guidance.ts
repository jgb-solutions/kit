#!/usr/bin/env bun
/**
 * Copies Chrome's "Modern Web Guidance" guides (Apache-2.0) into .claude/skills/modern-web-guidance,
 * at one pinned commit. Only the guides folder, and only Markdown files: that repository's own
 * SKILL.md is left out, because it tells the agent to run an npm CLI at `@latest` with npx before
 * every web task. Ours (SKILL.md, never overwritten here) reads the guides as plain files.
 *
 *   bun scripts/update-web-guidance.ts
 *
 * To update: read the diff between the two commits on GitHub, change COMMIT, run this, review what
 * changed, commit.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

const REPO = 'GoogleChrome/modern-web-guidance'
const COMMIT = '9eb7c2884b645e85d6da1731fcaa96f5146f01a6'
const FOLDER = 'skills/modern-web-guidance/guides'
const TO = resolve(import.meta.dir, '../.claude/skills/modern-web-guidance')

/** Every Markdown file under a folder, sorted, as paths relative to `root`. */
function markdownFiles(dir: string, root = dir): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return markdownFiles(path, root)
      return entry.isFile() && entry.name.endsWith('.md') ? [relative(root, path)] : []
    })
    .sort()
}

const work = mkdtempSync(join(tmpdir(), 'guides-'))
const git = (...args: string[]) => spawnSync('git', args, { cwd: work, stdio: ['ignore', 'ignore', 'inherit'] }).status === 0
// One commit, by its full hash: no branch, no tag, no package manager.
if (
  !git('init', '-q') ||
  !git('fetch', '-q', '--depth', '1', `https://github.com/${REPO}.git`, COMMIT) ||
  !git('checkout', '-q', 'FETCH_HEAD')
) {
  console.error(`✘ ${REPO}@${COMMIT.slice(0, 10)}`)
  process.exit(1)
}

const files = markdownFiles(join(work, FOLDER))
rmSync(join(TO, 'guides'), { recursive: true, force: true })
for (const file of files) cpSync(join(work, FOLDER, file), join(TO, 'guides', file))
cpSync(join(work, 'LICENSE'), join(TO, 'LICENSE'))

const title = (file: string) => /^# (.+)$/m.exec(readFileSync(join(TO, 'guides', file), 'utf8'))?.[1]?.trim() ?? file
writeFileSync(
  join(TO, 'INDEX.md'),
  [
    '# The guides, by folder',
    '',
    'Written by `scripts/update-web-guidance.ts`. Never edit by hand.',
    '',
    ...files.map((file) => `- \`guides/${file}\`: ${title(file)}`),
    '',
  ].join('\n'),
)
writeFileSync(
  join(TO, 'NOTICE.md'),
  [
    '# Where these files come from',
    '',
    `- \`guides/\` and \`LICENSE\`: copied without changes from https://github.com/${REPO}, folder \`${FOLDER}\`, commit \`${COMMIT}\`. By the Chrome team (the GoogleChrome organisation on GitHub). Licensed under the Apache License, Version 2.0 (see \`LICENSE\`).`,
    "- Left out on purpose: that repository's own `SKILL.md` and its command-line tool.",
    '- `SKILL.md`, `INDEX.md` and this file are ours.',
    '',
  ].join('\n'),
)
rmSync(work, { recursive: true, force: true })
console.log(`✓ ${REPO}@${COMMIT.slice(0, 10)}: ${files.length} guides`)
