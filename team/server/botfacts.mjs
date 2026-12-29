// What the bot says about itself: the command lists, from the one source the hub reads too (server/data/telegram-bot.json,
// in the image by team/Dockerfile).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const FACTS = JSON.parse(fs.readFileSync(path.join(here, '../../server/data/telegram-bot.json'), 'utf8'))
const does = new Map([...FACTS.commands, FACTS.groupFirst, ...FACTS.team.member, FACTS.team.portal].map((c) => [c.command, c.does]))
const list = (names) => Object.freeze(names.map((command) => Object.freeze({ command, description: does.get(command) })))
/** A linked person's own chat: the team's commands beside the bot's own, so nothing the bot does is lost by linking. */
export const CHAT_COMMANDS = list(FACTS.team.private)
/** The team's own group, that one chat only. */
export const GROUP_COMMANDS = list(FACTS.team.group)
