#!/usr/bin/env node
// UserPromptSubmit hook: when a request sounds like frontend work, remind the session to run the
// foundation-site-design skill. Prints context (stdout) only; never blocks.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORDS = /\b(ui|ux|pages?|home ?page|landing|website|site|hub|pack hub|pack (?:list|page|card)s?|browse|search (?:page|box|results)|upload (?:page|flow|form)|publish (?:page|flow)|pack creator|creator page|docs? page|nav(?:igation)?|header|footer|hero|menus?|layout|buttons?|forms?|design|redesign|revamp|restyle|style|styling|css|looks?|colou?rs?|fonts?|typography|spacing|badges?|cards?|screenshots?|tabs?|panels?|icons?|mobile|phone|responsive|visual|prettier|ugly|polish|templates?)\b/i;

export function looksFrontend(prompt) {
  return WORDS.test(String(prompt || ''));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
  if (looksFrontend(input.prompt)) {
    process.stdout.write('Foundation site design workflow: this request may change what visitors see on the site. If it does, invoke the `foundation-site-design` skill before editing (it decides the short or full path and runs the design-director / design-reviewer agents and screenshots itself). If it does not touch the interface, ignore this note.\n');
  }
}
