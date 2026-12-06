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
import { $, Glob } from 'bun'

const REPO = 'GoogleChrome/modern-web-guidance'
const COMMIT = '9eb7c2884b645e85d6da1731fcaa96f5146f01a6'
const FOLDER = 'skills/modern-web-guidance/guides'
const TO = `${import.meta.dir}/../.claude/skills/modern-web-guidance`

const work = `${Bun.env.TMPDIR ?? '/tmp'}/guides-${crypto.randomUUID()}`
await $`mkdir -p ${work}`
const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: work, stdout: 'ignore', stderr: 'inherit' }).success
// One commit, by its full hash: no branch, no tag, no package manager.
if (
  !git('init', '-q') ||
  !git('fetch', '-q', '--depth', '1', `https://github.com/${REPO}.git`, COMMIT) ||
  !git('checkout', '-q', 'FETCH_HEAD')
) {
  console.error(`✘ ${REPO}@${COMMIT.slice(0, 10)}`)
  process.exit(1)
}

// Markdown files only (links are not followed): a guide is text to read, never a script or an image.
const files = [...new Glob('**/*.md').scanSync({ cwd: `${work}/${FOLDER}`, onlyFiles: true })].sort()
await $`rm -rf ${TO}/guides`
for (const file of files) await Bun.write(`${TO}/guides/${file}`, Bun.file(`${work}/${FOLDER}/${file}`))
await Bun.write(`${TO}/LICENSE`, Bun.file(`${work}/LICENSE`))

const titles = await Promise.all(
  files.map(async (file) => /^# (.+)$/m.exec(await Bun.file(`${TO}/guides/${file}`).text())?.[1]?.trim() ?? file),
)
await Bun.write(
  `${TO}/INDEX.md`,
  [
    '# The guides, by folder',
    '',
    'Written by `scripts/update-web-guidance.ts`. Never edit by hand.',
    '',
    ...files.map((file, index) => `- \`guides/${file}\`: ${titles[index]}`),
    '',
  ].join('\n'),
)
await Bun.write(
  `${TO}/NOTICE.md`,
  [
    '# Where these files come from',
    '',
    `- \`guides/\` and \`LICENSE\`: copied without changes from https://github.com/${REPO}, folder \`${FOLDER}\`, commit \`${COMMIT}\`. By the Chrome team (the GoogleChrome organisation on GitHub). Licensed under the Apache License, Version 2.0 (see \`LICENSE\`).`,
    "- Left out on purpose: that repository's own `SKILL.md` and its command-line tool.",
    '- `SKILL.md`, `INDEX.md` and this file are ours.',
    '',
  ].join('\n'),
)
await $`rm -rf ${work}`
console.log(`✓ ${REPO}@${COMMIT.slice(0, 10)}: ${files.length} guides`)
