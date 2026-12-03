import { continuousSetup, deferPrepare } from '../core/instances.js'
import type { SetupResult } from '../core/instances.js'
import { SUBTREE_CHANNEL } from '../core/types.js'
import type { EffectParams, PrepareContext, Preset } from '../core/types.js'
import { withTimingContract } from '../effects/shared.js'
import { isFlipFaceActive, trackFlipPlayer, untrackFlipPlayer } from '../effects/three-d/flip-parts.js'
import { YOUTUBE_DEFAULT_TITLE, YOUTUBE_PRESET_DESCRIPTORS, youtubePlayerUrl, youtubePosterUrl } from '../shared/showcase/controls.js'
import { isYouTubeId } from './media-source.js'
import { widgetPrimitive } from './shared.js'

function prepareYouTube(el: Element, params: EffectParams, { doc, warn }: PrepareContext): SetupResult {
  const id = params.text('id')
  if (!isYouTubeId(id)) {
    warn('youtube requires a valid YouTube id:')
    return () => {}
  }
  const title = params.text('title', YOUTUBE_DEFAULT_TITLE)
  const frame = el as Element & { __restore?: () => void }
  const poster = doc.createElement('img')
  poster.className = 'kui-youtube-poster'
  poster.alt = title
  poster.loading = 'lazy'
  poster.src = youtubePosterUrl(id)

  const play = doc.createElement('button')
  play.className = 'kui-youtube-play'
  play.type = 'button'
  play.setAttribute('aria-label', `Play: ${title}`)
  play.innerHTML = '<svg viewBox="0 0 68 48" aria-hidden="true">' +
    '<rect width="68" height="48" rx="14"/><path d="M27 15 L45 24 L27 33 Z"/></svg>'

  let player: HTMLIFrameElement | undefined
  const restore = (): void => {
    if (!player) return
    untrackFlipPlayer(player)
    player.remove()
    player = undefined
    frame.append(poster, play)
  }
  const activate = (): void => {
    if (player || !isFlipFaceActive(frame)) return
    player = doc.createElement('iframe')
    player.className = 'kui-youtube-player'
    player.title = title
    player.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture'
    player.allowFullscreen = true
    player.src = youtubePlayerUrl(id)
    trackFlipPlayer(player, restore)
    poster.replaceWith(player)
    play.remove()
  }
  const previousRestore = frame.__restore
  frame.__restore = restore
  play.addEventListener('click', activate)
  frame.append(poster, play)
  return continuousSetup(() => {
    play.removeEventListener('click', activate)
    if (player) untrackFlipPlayer(player)
    player?.remove()
    player = undefined
    poster.remove()
    play.remove()
    if (frame.__restore !== restore) return
    if (previousRestore) frame.__restore = previousRestore
    else delete frame.__restore
  })
}

export const YOUTUBE_PRIMITIVE = widgetPrimitive('youtube', {
  channels: [SUBTREE_CHANNEL],
  parameters: {
    id: { type: 'text', default: '', cssProperty: '' },
    title: { type: 'text', default: YOUTUBE_DEFAULT_TITLE, cssProperty: '' },
  },
  perfClass: 'layout',
}, withTimingContract(
  'youtube',
  { because: 'the play button loads the video on click and the player owns its playback' },
  deferPrepare(prepareYouTube),
))

export const YOUTUBE_PRESETS: Preset[] = YOUTUBE_PRESET_DESCRIPTORS.map(({ name, primitive }) => ({
  name,
  primitive,
  requiresOwnSubtree: true,
}))
