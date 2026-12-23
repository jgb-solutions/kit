import { updates } from '../../../../../src/update'

declare const BUILD: string
/** The player is the browser's: on the server nothing plays. */
export const player = typeof Audio === 'undefined' ? null : new Audio('/silence.wav')
if (player) player.loop = true
export const site = updates({ version: BUILD, url: '/_app/version.json', busy: () => player?.paused === false })
