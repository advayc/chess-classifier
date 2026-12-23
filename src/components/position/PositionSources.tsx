import { useEffect, useRef, useState } from 'react'
import { MIN_CROP_SIZE } from '../../crop'
import { fromFenInput } from '../../position'
import type { ScanResult } from '../../screenshot'
import type { Position } from '../../types'
import { ScanLoop } from '../ScanLoop'
import { Arrow } from '../landing/Marks'
import { IconButton } from '../Icon'
import type { PositionFiles, Tab } from './usePositionFiles'
import type { Scanner } from './useScanner'

const sources = ['screenshot', 'setup', 'fen', 'pgn'] as const
const labels = { screenshot: 'Screenshot / photo', setup: 'Set up', fen: 'FEN', pgn: 'PGN' }

function scanInstructions(result: ScanResult, example: boolean) {
  const instructions = [example ? 'This example follows 3.Bc4. Black moves next.' : 'Confirm who moves next and check castling rights in Position details.']
  if (result.orientationUncertain) instructions.unshift('Use “Correct orientation” if the wrong side is at the bottom.')
  else instructions.unshift('Check the board orientation.')
  if (result.unknown?.length) instructions.unshift('Part of the board was outside the photo. Check the visible pieces too.')
  else if (result.clipped) instructions.unshift('Widen the crop to include all four edges.')
  else if (result.detection.rectified) instructions.unshift('Check every piece against the corrected photo, especially highlighted squares.')
  else if (!result.reliable) instructions.unshift('Check the highlighted squares.')
  return instructions.join(' ')
}

function Screenshot({ scan, files, onRemove, linked, preview, variation }: {
  scan: Scanner; files: PositionFiles; onRemove: () => void; linked: boolean; preview: boolean; variation: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [decoded, setDecoded] = useState('')
  const { source, accepted, cropping, held, progress, replacing, error } = scan
  const label = progress ? 'Cancel scan' : replacing ? 'Dismiss failed scan' : 'Remove image'
  const guidance = !accepted || !linked || held ? '' :
    preview ? 'Return to the start of the line to check your image.' :
      variation ? 'Choose Start in the move history to check your image.' : scanInstructions(accepted.result, accepted.example)

  function choose() {
    files.cancelExample()
    scan.prepare()
    input.current?.click()
  }

  function showDetection() {
    const overlay = document.querySelector<HTMLDetailsElement>('#detection')
    if (!overlay) return
    overlay.open = true
    overlay.querySelector('summary')?.focus({ preventScroll: true })
    overlay.scrollIntoView({ block: 'start' })
  }

  return (
    <>
      <input id="file-input" type="file" ref={input} accept="image/png,image/jpeg,image/webp,image/bmp,image/gif" hidden
        onChange={event => {
          const file = event.currentTarget.files?.[0]
          if (file) files.openFile(file)
          event.currentTarget.value = ''
        }} />
      <label className="photo-mode">
        <input type="checkbox" checked={scan.photo} disabled={Boolean(progress || cropping || files.loading || source?.example)}
          onChange={event => { files.cancelExample(); scan.setPhoto(event.currentTarget.checked) }} />
        Physical board photo
      </label>
      {scan.photo && <p className="photo-help">An overhead view works best. For a tilted or incomplete board, choose Align corners after uploading.</p>}
      {source ? (
        <div id="source-preview" className="source-preview">
          <img id="source-thumbnail" key={source.url} src={source.url} alt="" decoding="async"
            onLoad={event => {
              const { naturalWidth, naturalHeight } = event.currentTarget
              setDecoded(Math.min(naturalWidth, naturalHeight) >= MIN_CROP_SIZE ? source.url : '')
            }} />
          <div className="source-description">
            <strong id="source-name" title={source.file.name}>{source.file.name || 'Pasted image'}</strong>
            {accepted && !held && (
              <span title="Elapsed time from sending the image to receiving the worker’s result, including startup.">
                Read in {accepted.duration < 1000 ? `${Math.round(accepted.duration)} ms` : `${(accepted.duration / 1000).toFixed(2)} s`}
              </span>
            )}
          </div>
          <IconButton id="replace-button" name="upload" label="Replace image" disabled={cropping || files.loading} onClick={choose} />
          <IconButton id="remove-button" name="close" label={label} disabled={cropping || files.loading} onClick={onRemove} />
          <div className="source-actions">
            <button id="crop-button" type="button" className="text-button" onClick={scan.startCrop}
              disabled={Boolean(progress || cropping || files.loading || decoded !== source.url)}>{source.photo ? 'Align corners' : 'Crop & rescan'}</button>
            {!held && accepted && (
              <button id="show-detection" type="button" className="text-button" onClick={showDetection} aria-controls="detection">View detection</button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="dropzone">
            <div className="scan-loop"><ScanLoop key={scan.photo ? 'photo' : 'scan'} photo={scan.photo} /></div>
            <button id="dropzone" type="button" onClick={choose} disabled={files.loading}>
              <strong>{files.dragging ? 'Drop to scan' : scan.photo ? 'Drop a board photo' : 'Drop a screenshot'}</strong>
              <span>Paste a board image or</span>
              <span className="choose-image">Choose a file <Arrow /></span>
            </button>
          </div>
          <div className="scan-privacy">
            <span>Processed on this device</span>
            <button type="button" className="text-button" disabled={files.loading || files.exampleLoading} onClick={() => files.openExample(scan.photo)}>
              {files.exampleLoading ? 'Opening…' : scan.photo ? 'Try a sample photo' : 'Scan an example'}
            </button>
          </div>
        </>
      )}
      {progress && <div className="scan-progress" role="status">{progress}<progress aria-label="Image processing" /></div>}
      <p id="scan-message" role="status" className="inline-message" hidden={!guidance}>{guidance}</p>
      <p id="scan-error" role="alert" className="inline-message error" hidden={!error}>{error}</p>
    </>
  )
}

function FenForm({ fen, disabled, onLoad }: { fen?: string; disabled: boolean; onLoad: (position: Position) => void }) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { setMessage('') }, [fen])

  async function copy() {
    if (!fen || !input.current) return
    setError('')
    try {
      await navigator.clipboard.writeText(fen)
      setMessage('FEN copied.')
    } catch {
      if (!input.current) return
      input.current.value = fen
      input.current.select()
      setMessage('FEN selected. Copy it with your keyboard.')
    }
  }

  return (
    <form className="source-form" onSubmit={event => {
      event.preventDefault()
      if (disabled) return
      const result = fromFenInput(input.current?.value ?? '')
      setError(result.error ?? '')
      if (result.position) onLoad(result.position)
    }}>
      <label htmlFor="fen-input">Position in FEN notation</label>
      <input id="fen-input" type="text" ref={input} spellCheck={false} autoComplete="off" placeholder="Paste a complete FEN" />
      <div className="source-actions">
        <button id="load-fen" type="submit" className="small-button" disabled={disabled}>Load FEN</button>
        <button id="copy-fen" type="button" className="text-button" disabled={!fen || disabled} onClick={copy}>Copy current FEN</button>
      </div>
      {error ? <p className="inline-message error" role="alert">{error}</p> : <p className="inline-message" role="status">{message}</p>}
    </form>
  )
}

function PgnForm({ files, disabled }: { files: PositionFiles; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const [another, setAnother] = useState(false)
  useEffect(() => { setAnother(false) }, [files.games])
  return (
    <div className="source-form">
      <div hidden={Boolean(files.games.length) && !another}>
        <label htmlFor="pgn-input">Game in PGN notation</label>
        <textarea id="pgn-input" ref={text} rows={4} spellCheck={false} placeholder="Paste a game or an archive of games" />
        <input id="pgn-file" type="file" ref={input} accept=".pgn,.txt,application/x-chess-pgn,text/plain" hidden
          onChange={event => {
            const file = event.currentTarget.files?.[0]
            if (file) void files.openPgn(file)
            event.currentTarget.value = ''
          }} />
        <div className="source-actions">
          <button id="load-pgn" type="button" className="small-button" disabled={disabled} onClick={() => files.openPgn(text.current?.value ?? '')}>Load PGN</button>
          <button id="choose-pgn" type="button" className="text-button" disabled={disabled} onClick={() => input.current?.click()}>Choose a PGN file</button>
        </div>
      </div>
      {files.games.length > 0 && (
        <>
          <label htmlFor="game-select">Game</label>
          <select id="game-select" disabled={disabled} value={files.selected} onChange={event => files.chooseGame(Number(event.target.value))}>
            {files.games.map((game, index) => <option key={index} value={index}>{game.title || `Game ${index + 1}`}</option>)}
          </select>
          <div className="source-actions">
            <button id="open-game" type="button" className="text-button" disabled={disabled} onClick={() => files.chooseGame(files.selected)}>Back to game start</button>
            <button id="import-another" type="button" className="text-button" disabled={disabled}
              onClick={() => {
                setAnother(true)
                if (text.current) text.current.value = ''
                requestAnimationFrame(() => text.current?.focus())
              }}>Import another PGN</button>
          </div>
        </>
      )}
      {files.error ? <p className="inline-message error" role="alert">{files.error}</p> : <p className="inline-message" role="status">{files.message}</p>}
      {files.loading && <button type="button" className="text-button" onClick={files.cancelPgn}>Cancel import</button>}
    </div>
  )
}

export function PositionSources({ hidden, scan, files, fen, linked, preview, variation, onRemove, reset, load }: {
  hidden: boolean; scan: Scanner; files: PositionFiles; fen?: string; linked: boolean; preview: boolean; variation: boolean
  onRemove: () => void; reset: (empty?: boolean) => void; load: (position: Position) => void
}) {
  const disabled = Boolean(scan.progress || scan.cropping || files.loading)
  const pane = (name: Tab) => ({
    role: 'tabpanel', id: `source-${name}`, 'aria-labelledby': `tab-${name}`, hidden: files.tab !== name,
  })
  return (
    <section hidden={hidden} className="panel upload-panel" aria-labelledby="upload-heading" data-dragging={files.dragging}>
      <div className="workspace-intro">
        <h2 id="upload-heading">Position analysis<span>.</span></h2>
        <p>Scan a board with BetterTile, then find the best move with Stockfish.</p>
      </div>
      <div className="source-tabs" role="tablist" aria-label="Position source"
        onKeyDown={event => {
          const i = sources.indexOf(files.tab)
          const next = ({ ArrowRight: (i + 1) % 4, ArrowLeft: (i + 3) % 4, Home: 0, End: 3 } as Record<string, number>)[event.key]
          if (next === undefined) return
          event.preventDefault()
          files.selectTab(sources[next])
          event.currentTarget.querySelectorAll('button')[next].focus()
        }}>
        {sources.map(name => (
          <button type="button" role="tab" key={name} id={`tab-${name}`} aria-controls={`source-${name}`}
            aria-selected={files.tab === name} tabIndex={files.tab === name ? 0 : -1}
            onClick={() => files.selectTab(name)}>{labels[name]}</button>
        ))}
      </div>
      <div {...pane('screenshot')}>
        <Screenshot {...{ scan, files, linked, preview, variation, onRemove }} />
      </div>
      <div {...pane('setup')}>
        <p>Start with all the pieces or place them by hand.</p>
        <div className="source-actions">
          <button id="setup-start" type="button" className="small-button" disabled={disabled} onClick={() => reset()}>Starting position</button>
          <button id="setup-empty" type="button" className="small-button" disabled={disabled} onClick={() => reset(true)}>Empty board</button>
        </div>
      </div>
      <div {...pane('fen')}><FenForm fen={fen} disabled={disabled} onLoad={load} /></div>
      <div {...pane('pgn')}><PgnForm files={files} disabled={disabled} /></div>
    </section>
  )
}
