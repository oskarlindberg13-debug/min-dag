import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BOARD_COLORS,
  BOARD_DESKTOP,
  BOARD_GRID_AREA_LABELS,
  BOARD_GRID_COVERAGES,
  BOARD_GRID_PAD,
  BOARD_HEIGHT,
  BOARD_PHONE_WIDTH,
  BOARD_SNAP,
  BOARD_SWATCH,
  BOARD_TEXT_SIZES,
  BOARD_WIDTH,
  DEFAULT_GRID_AREA,
  DEFAULT_GRID_COVERAGE,
  MAX_BOARD_GRIDS,
  MAX_BOARD_IMAGE_CHARS,
  MAX_BOARD_IMAGE_TOTAL,
  MIN_BOARD_SIZE,
  MIN_GRID_SIZE,
  boardGridCoverage,
  boardGridPlace,
  cellBox,
  clampBoardGrid,
  clampBoardItem,
  gridCoverageLabel,
  gridsCellAt,
  imageBox,
  moveBoardItem,
  moveGridWithItems,
  movedInLabel,
  settleBoard,
  settleBoardGrids,
  settleBoardItem,
  newBoardItem,
  raiseBoardItem,
  resizeBoardItem,
  sizedBoardGrid,
  snapBoardBox,
  snapBoardItem,
  snapBoxToGrids,
  snapItemToGrids,
  snapRotation,
  turnBoardItem,
  type BoardCell,
  type BoardFrame,
  type BoardGridArea,
  type BoardGridCoverage,
  type BoardGridItem,
  type BoardItem,
  type BoardTextSize,
  boardFrameFor,
  boardFitView,
  boardFitsAt,
  placeBoardItem,
  isPhoneFrame,
} from '../lib/board'
import { shrinkImage } from '../lib/image'
import { CheckIcon, PlusIcon, TrashIcon } from './Icons'
import { Sheet } from './Sheet'

type Props = {
  items: BoardItem[]
  onChange: (items: BoardItem[]) => void
  /** The grids on the board. They follow the account with the items. */
  grids: BoardGridItem[]
  onGridsChange: (grids: BoardGridItem[]) => void
  /** Goes up each time the page asks the board to leave its editing state. */
  resetSignal?: number
  /** True while something is chosen or its words are open, so back can wait. */
  onBusyChange?: (busy: boolean) => void
}

type View = { scale: number; tx: number; ty: number }

type Pointer = { x: number; y: number; itemId: string | null }

type Gesture =
  | { kind: 'pan'; pointerId: number; startX: number; startY: number; tx: number; ty: number }
  | {
      kind: 'move'
      pointerId: number
      id: string
      startX: number
      startY: number
      scale: number
      wasSelected: boolean
      origin: BoardItem
    }
  | {
      kind: 'resize'
      pointerId: number
      id: string
      corner: string
      boardX: number
      boardY: number
      origin: BoardItem
    }
  | {
      kind: 'pinch-board'
      startDist: number
      startMid: { x: number; y: number }
      scale: number
      tx: number
      ty: number
    }
  | {
      kind: 'pinch-item'
      id: string
      startDist: number
      startAngle: number
      origin: BoardItem
    }
  | {
      kind: 'move-grid'
      pointerId: number
      id: string
      startX: number
      startY: number
      scale: number
      origin: BoardGridItem
      /** The things as they were when the drag started, so it cannot drift. */
      items: BoardItem[]
    }
  | {
      kind: 'resize-grid'
      pointerId: number
      id: string
      corner: string
      boardX: number
      boardY: number
      origin: BoardGridItem
    }

const COLOR_NAME: Record<string, string> = {
  sten: 'Sten',
  mossa: 'Mossa',
  honung: 'Honung',
  ljus: 'Ljus',
  sand: 'Sand',
  ros: 'Ros',
}

const MIN_SCALE = 0.2
const MAX_SCALE = 3

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `board-${Date.now()}-${Math.round(Math.random() * 1e6)}`
}

function distance(a: Pointer, b: Pointer): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function angle(a: Pointer, b: Pointer): number {
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
}

function clampView(
  view: View,
  width: number,
  height: number,
  frame: BoardFrame = BOARD_DESKTOP,
): View {
  const boardW = frame.w * view.scale
  const boardH = frame.h * view.scale
  /* A side where the whole board fits stays put in the middle: there is nothing
     to pan to, so a drag cannot push the board off-centre and no scrollbar is
     ever needed. A side that is zoomed in may show air up to half the surface,
     so a thing near the board's edge can sit in the middle; half the screen
     always shows the board. */
  const tx =
    boardW <= width + 0.5
      ? (width - boardW) / 2
      : Math.min(Math.max(view.tx, width / 2 - boardW), width / 2)
  const ty =
    boardH <= height + 0.5
      ? (height - boardH) / 2
      : Math.min(Math.max(view.ty, height / 2 - boardH), height / 2)
  return { scale: view.scale, tx, ty }
}

/**
 * The vision board. A free surface you can zoom and move with two fingers, a
 * mouse or the keyboard, with pictures, words and goal cards on it.
 *
 * The board itself is one list in the saved state. Everything on it is drawn in
 * board pixels, and the view around it (zoom and offset) is never saved: it
 * belongs to the screen, not to the account. `background` and more boards are
 * the next steps; they belong in the saved state beside `items`.
 */
export function VisionBoard({
  items,
  onChange,
  grids,
  onGridsChange,
  resetSignal = 0,
  onBusyChange,
}: Props) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const pointers = useRef(new Map<number, Pointer>())
  const gesture = useRef<Gesture | null>(null)
  const interacted = useRef(false)
  /* The space key, and whether the pointer is over the surface right now. */
  const space = useRef(false)
  const hovered = useRef(false)
  const [panReady, setPanReady] = useState(false)
  /* The frame a picture is waiting for when the file picker is open. */
  const pendingCell = useRef<BoardCell | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const gridsRef = useRef(grids)
  gridsRef.current = grids

  /* A phone gets its own, smaller board, so the whole surface fits the screen.
     The frame follows the window, and a turn of the phone refits the view. */
  const [frame, setFrame] = useState<BoardFrame>(() =>
    boardFrameFor(typeof window === 'undefined' ? 0 : window.innerWidth),
  )
  const phone = isPhoneFrame(frame)
  const frameRef = useRef(frame)
  frameRef.current = frame
  const [view, setView] = useState<View>({ scale: 0.4, tx: 0, ty: 0 })
  /* The view as it is right now. A picture read from a file is placed after an
     await, so it must not use the view from the render that started it. */
  const viewRef = useRef(view)
  viewRef.current = view
  const [selected, setSelected] = useState<string | null>(null)
  const [selectedGrid, setSelectedGrid] = useState<string | null>(null)
  const [draft, setDraft] = useState<BoardItem | null>(null)
  const [notice, setNotice] = useState('')
  const [announce, setAnnounce] = useState('')
  /* The small menu at a frame, and its place in the surface. */
  const [cellMenu, setCellMenu] = useState<{
    cell: BoardCell
    left: number
    top: number
  } | null>(null)
  const [gridSheet, setGridSheet] = useState(false)
  /* The three choices for the next grid: size, frames and place. The sheet
     keeps them between openings, and they start on the old board's grid, so
     the button always makes a large 3 × 2 grid over the whole board. */
  const [gridCoverage, setGridCoverage] = useState<BoardGridCoverage>(DEFAULT_GRID_COVERAGE)
  const [gridArea, setGridArea] = useState<BoardGridArea>(DEFAULT_GRID_AREA)
  const [gridSize, setGridSize] = useState<{ cols: number; rows: number }>({ cols: 3, rows: 2 })

  /* The calm state: nothing chosen, no handles, no half-finished gesture. It is
     the way out of the editing mode with one tap, and the phone's back button
     does the same thing through `resetSignal`. */
  const resetMode = useCallback(() => {
    pointers.current.clear()
    gesture.current = null
    setSelected(null)
    setSelectedGrid(null)
    setDraft(null)
    setCellMenu(null)
    setGridSheet(false)
    setAnnounce('Inget är valt. Dra för att flytta ytan.')
    /* The item that had focus would otherwise choose itself again. */
    const active = document.activeElement
    if (active instanceof HTMLElement) active.blur()
  }, [])

  useEffect(() => {
    if (!resetSignal) return
    resetMode()
  }, [resetSignal, resetMode])

  /* ---------- view ---------- */

  /* The first view is the whole board, on a phone and on a wide screen alike:
     everything on the board is seen at once, so the board never has to be
     panned to be read. A wide screen had a 2400 × 1600 surface shown at its
     corner, with the view framing whatever lay there; that is the state the
     owner called strange on 2026-12-14. Zoom and pan stay as choices. */
  const fit = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    setView(boardFitView(rect.width, rect.height, frameRef.current))
  }, [])

  /* Follow the window: a narrow screen gets the phone board, a wide one the
     big board, and the view is refitted when the frame changes. */
  useEffect(() => {
    const sync = () => setFrame(boardFrameFor(window.innerWidth))
    const media = window.matchMedia(`(max-width: ${BOARD_PHONE_WIDTH}px)`)
    sync()
    media.addEventListener('change', sync)
    window.addEventListener('resize', sync)
    return () => {
      media.removeEventListener('change', sync)
      window.removeEventListener('resize', sync)
    }
  }, [])

  useEffect(() => {
    fit()
    const stage = stageRef.current
    if (!stage || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!interacted.current) fit()
      else {
        const rect = stage.getBoundingClientRect()
        const board = frameRef.current
        setView((current) => clampView(current, rect.width, rect.height, board))
      }
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [fit, frame])

  /* Space is the pan key on a wide screen: it turns a drag into panning even
     when the pointer is over a thing, the way a drawing app does. It only
     matters when the view is zoomed in; when the whole board fits, a drag
     would move nothing, so the key does nothing then. */
  const canPan = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return false
    const rect = stage.getBoundingClientRect()
    return !boardFitsAt(viewRef.current.scale, rect.width, rect.height, frameRef.current)
  }, [])

  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const stage = stageRef.current
    if (!stage) return
    /* The phone board is always shown whole, so there is nothing to zoom. */
    if (isPhoneFrame(frameRef.current)) return
    const rect = stage.getBoundingClientRect()
    interacted.current = true
    setView((current) => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current.scale * factor))
      const px = clientX - rect.left
      const py = clientY - rect.top
      const worldX = (px - current.tx) / current.scale
      const worldY = (py - current.ty) / current.scale
      return clampView(
        { scale, tx: px - worldX * scale, ty: py - worldY * scale },
        rect.width,
        rect.height,
        frameRef.current,
      )
    })
  }, [canPan])

  /* The pan cursor follows the zoom: it is only offered while a pan is needed. */
  useEffect(() => {
    if (space.current) setPanReady(canPan())
  }, [view, canPan])

  /* A native listener, so the page does not scroll while the board zooms. */
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.0016))
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  useEffect(() => {
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    const down = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || typing(event.target)) return
      /* The page must not scroll while the space key pans the board. */
      if (hovered.current) event.preventDefault()
      space.current = true
      setPanReady(canPan())
    }
    const up = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return
      space.current = false
      setPanReady(false)
    }
    const blur = () => {
      space.current = false
      setPanReady(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [canPan])

  const centerZoom = (factor: number) => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
  }

  /* ---------- items ---------- */

  const update = useCallback(
    (item: BoardItem) => {
      const board = frameRef.current
      onChange(
        itemsRef.current.map((row) => (row.id === item.id ? clampBoardItem(item, board) : row)),
      )
    },
    [onChange],
  )

  const add = useCallback(
    (item: BoardItem) => {
      onChange([...itemsRef.current, item])
      setSelected(item.id)
    },
    [onChange],
  )

  /* A board saved by an older version, or by a device that put a picture half
     outside, is put right when it opens — and says so, instead of moving the
     user's things without a word. Never while a finger is down: a drag may
     hang over the edge until it is let go. */
  useEffect(() => {
    if (items.length === 0) return
    if (pointers.current.size > 0 || gesture.current) return
        const { items: fixed, moved } = settleBoard(items, frame)
    if (moved.length === 0) return
    onChange(fixed)
    const message = movedInLabel(moved)

    setNotice(message)
    setAnnounce(message)
  }, [items, onChange, frame])

  /* A grid saved on a wide board is put inside the phone board as well, so no
     line is drawn outside the surface when the board opens on a phone. */
  useEffect(() => {
    if (grids.length === 0) return
    if (pointers.current.size > 0 || gesture.current) return
    const { grids: fixed, moved } = settleBoardGrids(grids, frame)
    if (moved.length === 0) return
    onGridsChange(fixed)
    setNotice('Ett rutnät flyttades in i tavlan.')
  }, [grids, onGridsChange, frame])

  /* Back leaves the editing state first; the page needs to know when there is
     something to leave. */
  const busy =
    selected !== null ||
    selectedGrid !== null ||
    draft !== null ||
    cellMenu !== null ||
    gridSheet
  useEffect(() => {
    onBusyChange?.(busy)
  }, [busy, onBusyChange])

  const remove = useCallback(
    (id: string) => {
      onChange(itemsRef.current.filter((row) => row.id !== id))
      setSelected((current) => (current === id ? null : current))
      setDraft((current) => (current?.id === id ? null : current))
      setAnnounce('Borttagen från tavlan.')
    },
    [onChange],
  )

  /* ---------- grids ---------- */

/** True when another grid may be added. */
  const roomForGrid = () => {
    if (gridsRef.current.length < MAX_BOARD_GRIDS) return true
    setNotice(`Högst ${MAX_BOARD_GRIDS} rutnät på en tavla. Ta bort ett först.`)
    return false
  }

  /**
   * The one way to add a grid: the sheet's size, frames and place make it. The
   * order in the sheet is the whole flow, so nobody has to guess what to press
   * first. The sheet stays open, so the list below shows what was added.
   */
  const addGrid = () => {
    if (!roomForGrid()) return
    const grid = sizedBoardGrid(
      newId(),
      gridSize.cols,
      gridSize.rows,
      gridCoverage,
      gridArea,
      frameRef.current,
    )
    onGridsChange([...gridsRef.current, grid])
    setSelected(null)
    setSelectedGrid(grid.id)
    setCellMenu(null)
    setAnnounce(`Ett rutnät ${grid.cols}×${grid.rows} lades till.`)
  }

  const removeGrid = useCallback(
    (id: string) => {
      onGridsChange(gridsRef.current.filter((grid) => grid.id !== id))
      setSelectedGrid((current) => (current === id ? null : current))
      setCellMenu(null)
      setAnnounce('Rutnätet togs bort. Sakerna ligger kvar på tavlan.')
    },
    [onGridsChange],
  )

  /** One grid list with one row replaced, so React sees a change. */
  const replaceGrid = (grid: BoardGridItem) =>
    gridsRef.current.map((row) => (row.id === grid.id ? grid : row))

  const raise = (id: string) => {
    onChange(raiseBoardItem(itemsRef.current, id))
    setAnnounce('Ligger överst.')
  }

  /* The middle of what the user is looking at, in board pixels. A new card
     must appear where the eye is, not in the middle of a 2400 px board. */
  const viewCenter = () => {
    const stage = stageRef.current
    const board = frameRef.current
    if (!stage) return { x: board.w / 2, y: board.h / 2 }
    const rect = stage.getBoundingClientRect()
    return {
      x: (rect.width / 2 - viewRef.current.tx) / viewRef.current.scale,
      y: (rect.height / 2 - viewRef.current.ty) / viewRef.current.scale,
    }
  }

  /* A new thing lands where the eye is, and fully inside the board, even when
     the view is close to an edge or the thing is bigger than a card. */
  const placeNew = (item: BoardItem): BoardItem =>
    placeBoardItem(item, viewCenter(), itemsRef.current.length, frameRef.current)

  const addText = () => {
    const item = placeNew(newBoardItem('text', newId(), itemsRef.current.length, frameRef.current))
    add(item)
    setDraft(item)
    setAnnounce('Ett textkort lades till.')
  }

  const addCard = () => {
    const item = placeNew(newBoardItem('card', newId(), itemsRef.current.length, frameRef.current))
    add(item)
    setDraft(item)
    setAnnounce('Ett kort lades till.')
  }

  /* ---------- frames ---------- */

  /** A text or a card that fills one frame, with its words in the middle. */
  const placeInCell = (kind: 'text' | 'card', cell: BoardCell) => {
    const box = cellBox(cell)
    const base = newBoardItem(kind, newId(), itemsRef.current.length, frameRef.current)
    const item = clampBoardItem(
      {
        ...base,
        ...box,
        size:
          kind === 'text'
            ? Math.min(64, Math.max(18, Math.round(box.h * 0.2)))
            : base.size,
      },
      frameRef.current,
    )
    add(item)
    setDraft(item)
    setCellMenu(null)
    setAnnounce(kind === 'text' ? 'En text lades i rutan.' : 'Ett kort lades i rutan.')
  }

  /** The frame menu sits by the frame, but always fully on the surface. */
  const openCellMenu = (cell: BoardCell) => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    const current = viewRef.current
    const centerX = current.tx + (cell.x + cell.w / 2) * current.scale
    const centerY = current.ty + (cell.y + cell.h / 2) * current.scale
    setCellMenu({
      cell,
      left: Math.max(8, Math.min(centerX - 110, rect.width - 228)),
      top: Math.max(8, Math.min(centerY - 88, rect.height - 208)),
    })
  }

  /** "Välj bild" remembers the frame and opens the same picker as before. */
  const chooseCellImage = () => {
    if (!cellMenu) return
    pendingCell.current = cellMenu.cell
    setCellMenu(null)
    fileRef.current?.click()
  }

  /* A picture is scaled down before it is saved. Two pictures that do not both
     fit are refused with a sentence instead of quietly making the save fail. */
  const addFiles = useCallback(
    async (files: Blob[]) => {
      const room = () => MAX_BOARD_IMAGE_TOTAL - itemsRef.current.reduce(
        (sum, row) => sum + (row.kind === 'image' ? row.src.length : 0),
        0,
      )
      for (const file of files) {
        /* Only the first picture goes into the frame the menu was opened at. */
        const target = pendingCell.current
        pendingCell.current = null
        const budget = Math.min(MAX_BOARD_IMAGE_CHARS, room())
        if (budget < 20_000) {
          setNotice('Tavlan är full av bilder. Ta bort en bild för att lägga till en ny.')
          return
        }
        const shrunk = await shrinkImage(file, budget)
        if (!shrunk) {
          setNotice('Bilden kunde inte läsas. Prova en annan bild.')
          continue
        }
        if (shrunk.src.length > budget) {
          setNotice('Bilden är för stor för tavlan. Prova en mindre bild.')
          continue
        }
        const box = target ? cellBox(target) : imageBox(shrunk.width, shrunk.height)
        const name = file instanceof File ? file.name.replace(/\.[a-z0-9]+$/i, '') : ''
        /* The box is set before the place, so a tall picture is clamped with
           its real height and never hangs over the board's bottom edge. */
        const base = placeNew({
          ...newBoardItem('image', newId(), itemsRef.current.length, frameRef.current),
          ...box,
        })
        onChange([
          ...itemsRef.current,
          { ...base, src: shrunk.src, text: name.slice(0, 80) },
        ])
        setAnnounce('En bild lades till på tavlan.')
      }
    },
    [onChange],
  )

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
        file.type.startsWith('image/'),
      )
      if (files.length === 0) return
      event.preventDefault()
      void addFiles(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [addFiles])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  /* A pointer that ends outside the surface, or is cancelled by the browser,
     must not stay in the map: two stale fingers would look like a pinch and
     leave the board stuck in a mode the user cannot leave. */
  useEffect(() => {
    const clear = (event: PointerEvent) => {
      pointers.current.delete(event.pointerId)
      if (pointers.current.size === 0) gesture.current = null
    }
    window.addEventListener('pointerup', clear)
    window.addEventListener('pointercancel', clear)
    return () => {
      window.removeEventListener('pointerup', clear)
      window.removeEventListener('pointercancel', clear)
    }
  }, [])

  /* ---------- pointer gestures ---------- */

  const toBoard = (clientX: number, clientY: number) => {
    const stage = stageRef.current
    if (!stage) return { x: 0, y: 0 }
    const rect = stage.getBoundingClientRect()
    return { x: (clientX - rect.left - view.tx) / view.scale, y: (clientY - rect.top - view.ty) / view.scale }
  }

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current
    if (!stage) return
    const target = event.target as HTMLElement
    /* The frame menu's own buttons must not start a pan or a new tap. */
    if (target.closest('[data-board-menu]')) return
    setCellMenu(null)
    /* Space turns the drag into a pan, even when the pointer lies on a thing. */
    const spacePan = space.current && canPan()
    const itemEl = target.closest<HTMLElement>('[data-board-item]')
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle
    const id = itemEl?.dataset.boardItem ?? null
    /* A grid is chosen and moved by its grip, and resized by its corners. The
       frames themselves let every tap through, so a cell still opens its menu
       and a drag on the lines still pans the surface. */
    const gridHandleEl = target.closest<HTMLElement>('[data-grid-handle]')
    const gridEl = target.closest<HTMLElement>('[data-board-grid]')
    const gridId = gridHandleEl?.dataset.gridId ?? gridEl?.dataset.boardGrid ?? null
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY, itemId: id })
    try {
      stage.setPointerCapture(event.pointerId)
    } catch {
      /* A captured pointer that is already gone is not an error here. */
    }
    interacted.current = true

    if (pointers.current.size === 1) {
      if (spacePan) {
        gesture.current = {
          kind: 'pan',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          tx: view.tx,
          ty: view.ty,
        }
        return
      }
      if (gridId) {
        const grid = gridsRef.current.find((row) => row.id === gridId)
        if (!grid) return
        setSelected(null)
        setSelectedGrid(gridId)
        if (gridHandleEl) {
          const board = toBoard(event.clientX, event.clientY)
          gesture.current = {
            kind: 'resize-grid',
            pointerId: event.pointerId,
            id: gridId,
            corner: gridHandleEl.dataset.gridHandle ?? 'se',
            boardX: board.x,
            boardY: board.y,
            origin: grid,
          }
        } else {
          gesture.current = {
            kind: 'move-grid',
            pointerId: event.pointerId,
            id: gridId,
            startX: event.clientX,
            startY: event.clientY,
            scale: view.scale,
            origin: grid,
            items: itemsRef.current,
          }
        }
        return
      }
      if (id) {
        const item = itemsRef.current.find((row) => row.id === id)
        if (!item) return
        setSelected(id)
        setSelectedGrid(null)
        if (handle) {
          const board = toBoard(event.clientX, event.clientY)
          gesture.current = {
            kind: 'resize',
            pointerId: event.pointerId,
            id,
            corner: handle,
            boardX: board.x,
            boardY: board.y,
            origin: item,
          }
        } else {
          gesture.current = {
            kind: 'move',
            pointerId: event.pointerId,
            id,
            startX: event.clientX,
            startY: event.clientY,
            scale: view.scale,
            wasSelected: selected === id,
            origin: item,
          }
        }
      } else {
        setSelected(null)
        setSelectedGrid(null)
        gesture.current = {
          kind: 'pan',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          tx: view.tx,
          ty: view.ty,
        }
      }
      return
    }

    if (pointers.current.size === 2) {
      const entries = [...pointers.current.values()]
      const [a, b] = entries
      const startDist = Math.max(1, distance(a, b))
      const bothOnItem = a.itemId && a.itemId === b.itemId ? a.itemId : null
      const item = bothOnItem ? itemsRef.current.find((row) => row.id === bothOnItem) : null
      /* The phone board is shown whole; two fingers on the surface may resize
         a thing, but never zoom the board. */
      if (!item && isPhoneFrame(frameRef.current)) return
      if (item) {
        setSelected(item.id)
        gesture.current = {
          kind: 'pinch-item',
          id: item.id,
          startDist,
          startAngle: angle(a, b),
          origin: item,
        }
      } else {
        const rect = stage.getBoundingClientRect()
        gesture.current = {
          kind: 'pinch-board',
          startDist,
          startMid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top },
          scale: view.scale,
          tx: view.tx,
          ty: view.ty,
        }
      }
    }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const pointer = pointers.current.get(event.pointerId)
    if (!pointer) return
    pointer.x = event.clientX
    pointer.y = event.clientY
    const current = gesture.current
    if (!current) return

    if (current.kind === 'pan' && current.pointerId === event.pointerId) {
      const stage = stageRef.current
      if (!stage) return
      const rect = stage.getBoundingClientRect()
      const board = frameRef.current
      setView((v) =>
        clampView(
          {
            scale: v.scale,
            tx: current.tx + (event.clientX - current.startX),
            ty: current.ty + (event.clientY - current.startY),
          },
          rect.width,
          rect.height,
          board,
        ),
      )
      return
    }

    if (current.kind === 'move' && current.pointerId === event.pointerId) {
      const dx = (event.clientX - current.startX) / current.scale
      const dy = (event.clientY - current.startY) / current.scale
      /* The edge is hard while the finger is down, and a soft pull lands the
         item exactly on the board's edge, its middle or a neighbour's edge. */
      const board = frameRef.current
      const threshold = BOARD_SNAP / current.scale
      const moved = moveBoardItem(current.origin, dx, dy, board)
      /* The board's edge and a frame's edge both pull, so a thing can be put
         exactly on the board and exactly inside a frame. */
      update(
        snapItemToGrids(
          snapBoardItem(moved, itemsRef.current, threshold, board),
          gridsRef.current,
          threshold,
          board,
        ),
      )
      return
    }

    if (current.kind === 'move-grid' && current.pointerId === event.pointerId) {
      const dx = (event.clientX - current.startX) / current.scale
      const dy = (event.clientY - current.startY) / current.scale
      const board = frameRef.current
      /* The things inside the frames follow, so a picture stays in its cell. */
      const result = moveGridWithItems(current.origin, current.items, dx, dy, board)
      onGridsChange(
        gridsRef.current.map((row) => (row.id === current.id ? result.grid : row)),
      )
      if (result.followers > 0) onChange(result.items)
      return
    }

    if (current.kind === 'resize-grid' && current.pointerId === event.pointerId) {
      const point = toBoard(event.clientX, event.clientY)
      const dx = point.x - current.boardX
      const dy = point.y - current.boardY
      const corner = current.corner
      const origin = current.origin
      let x = origin.x
      let y = origin.y
      let w = origin.w
      let h = origin.h
      if (corner.includes('e')) w = origin.w + dx
      if (corner.includes('w')) {
        w = origin.w - dx
        x = origin.x + dx
      }
      if (corner.includes('s')) h = origin.h + dy
      if (corner.includes('n')) {
        h = origin.h - dy
        y = origin.y + dy
      }
      w = Math.max(MIN_GRID_SIZE, w)
      h = Math.max(MIN_GRID_SIZE, h)
      const next = clampBoardGrid({ ...origin, x, y, w, h }, frameRef.current)
      onGridsChange(replaceGrid(next))
      return
    }

    if (current.kind === 'resize' && current.pointerId === event.pointerId) {
      const point = toBoard(event.clientX, event.clientY)
      const dx = point.x - current.boardX
      const dy = point.y - current.boardY
      const corner = current.corner
      const origin = current.origin
      let w = origin.w
      let h = origin.h
      if (corner.includes('e')) w = origin.w + dx
      if (corner.includes('w')) w = origin.w - dx
      if (corner.includes('s')) h = origin.h + dy
      if (corner.includes('n')) h = origin.h - dy
      w = Math.max(MIN_BOARD_SIZE, w)
      h = Math.max(MIN_BOARD_SIZE, h)
      if (origin.kind === 'image') {
        const ratio = origin.w / origin.h
        if (corner === 'n' || corner === 's') w = h * ratio
        else h = w / ratio
      }
      const board = frameRef.current
      const threshold = BOARD_SNAP / view.scale
      const snapped = snapBoxToGrids(
        snapBoardBox(resizeBoardItem(origin, w, h, board), itemsRef.current, threshold, board),
        gridsRef.current,
        threshold,
        board,
      )
      /* A picture keeps its own shape even after the edge pulled it. */
      update(
        origin.kind === 'image'
          ? resizeBoardItem(snapped, snapped.w, snapped.w / (origin.w / origin.h), board)
          : snapped,
      )
      return
    }

    if (current.kind === 'pinch-board' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const stage = stageRef.current
      if (!stage) return
      const rect = stage.getBoundingClientRect()
      const rectLeft = rect.left
      const rectTop = rect.top
      const ratio = Math.max(1, distance(a, b)) / current.startDist
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current.scale * ratio))
      const midX = (a.x + b.x) / 2 - rectLeft
      const midY = (a.y + b.y) / 2 - rectTop
      const worldX = (current.startMid.x - current.tx) / current.scale
      const worldY = (current.startMid.y - current.ty) / current.scale
      const board = frameRef.current
      setView(
        clampView(
          { scale, tx: midX - worldX * scale, ty: midY - worldY * scale },
          rect.width,
          rect.height,
          board,
        ),
      )
      return
    }

    if (current.kind === 'pinch-item' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const ratio = Math.min(5, Math.max(0.2, Math.max(1, distance(a, b)) / current.startDist))
      const turn = snapRotation(current.origin.rotation + (angle(a, b) - current.startAngle))
      const origin = current.origin
      let next: BoardItem
      const board = frameRef.current
      if (origin.kind === 'text') {
        const size = Math.min(MAX_SCALE * 60, Math.max(10, origin.size * ratio))
        next = {
          ...resizeBoardItem(origin, origin.w * ratio, origin.h * ratio, board),
          size: Math.round(size),
        }
      } else {
        next = resizeBoardItem(origin, origin.w * ratio, origin.h * ratio, board)
      }
      update(turnBoardItem(next, turn, board))
    }
  }

  const endPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = gesture.current
    /* A tap on an empty frame opens its small menu. A drag never does, so the
       surface still pans with a finger on it. */
    if (current?.kind === 'pan' && current.pointerId === event.pointerId && grids.length > 0) {
      const moved = Math.hypot(event.clientX - current.startX, event.clientY - current.startY)
      const stage = stageRef.current
      if (moved < 8 && stage) {
        const rect = stage.getBoundingClientRect()
        /* The topmost grid under the finger owns its frame. */
        const hit = gridsCellAt(
          grids,
          (event.clientX - rect.left - view.tx) / view.scale,
          (event.clientY - rect.top - view.ty) / view.scale,
        )
        if (hit) openCellMenu(hit.cell)
      }
    }
    if (current?.kind === 'move' && current.pointerId === event.pointerId) {
      const moved = Math.hypot(event.clientX - current.startX, event.clientY - current.startY)
      const item = itemsRef.current.find((row) => row.id === current.id)
      /* A tap on the item that is already chosen opens its words. A drag does
         not, so moving a card never pops a keyboard up. */
      if (moved < 6 && item && current.wasSelected && item.kind !== 'image') setDraft(item)
    }
    /* Letting go puts the whole thing back inside the board, if it fits. */
    if (current && current.kind !== 'pan' && current.kind !== 'pinch-board') {
      const item = itemsRef.current.find((row) => row.id === current.id)
      const settled = item ? settleBoardItem(item, frameRef.current) : null
      if (item && settled && settled.x !== item.x) update(settled)
      else if (item && settled && settled.y !== item.y) update(settled)
      else if (item && settled && settled.w !== item.w) update(settled)
      else if (item && settled && settled.h !== item.h) update(settled)
    }
    pointers.current.delete(event.pointerId)
    if (pointers.current.size === 0) gesture.current = null
  }

  /* ---------- keyboard ---------- */

  const onItemKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, item: BoardItem) => {
    const step = event.shiftKey ? 24 : 8
    const board = frameRef.current
    /* The keyboard moves and resizes inside the board, never half outside it. */
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      update(settleBoardItem(moveBoardItem(item, -step, 0, board), board))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      update(settleBoardItem(moveBoardItem(item, step, 0, board), board))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      update(settleBoardItem(moveBoardItem(item, 0, -step, board), board))
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      update(settleBoardItem(moveBoardItem(item, 0, step, board), board))
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      remove(item.id)
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      update(settleBoardItem(resizeBoardItem(item, item.w * 1.1, item.h * 1.1, board), board))
    } else if (event.key === '-') {
      event.preventDefault()
      update(settleBoardItem(resizeBoardItem(item, item.w / 1.1, item.h / 1.1, board), board))
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (item.kind === 'image') return
      event.preventDefault()
      setSelected(item.id)
      setDraft(item)
    }
  }

  /* A grid is moved with the arrow keys like a thing, and deleted the same
     way. The things inside its frames come along. */
  const onGridKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    grid: BoardGridItem,
  ) => {
    const step = event.shiftKey ? 24 : 8
    const board = frameRef.current
    let dx = 0
    let dy = 0
    if (event.key === 'ArrowLeft') dx = -step
    else if (event.key === 'ArrowRight') dx = step
    else if (event.key === 'ArrowUp') dy = -step
    else if (event.key === 'ArrowDown') dy = step
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      removeGrid(grid.id)
      return
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setSelectedGrid(null)
      return
    } else return
    event.preventDefault()
    const result = moveGridWithItems(grid, itemsRef.current, dx, dy, board)
    onGridsChange(replaceGrid(result.grid))
    if (result.followers > 0) onChange(result.items)
  }

  const chosen = items.find((item) => item.id === selected) ?? null
  const chosenGrid = grids.find((grid) => grid.id === selectedGrid) ?? null
  /* The tool shows the size of the newest grid, the way it showed the one
     grid's size before several could lie on the board. */
  const lastGrid = grids.length > 0 ? grids[grids.length - 1] : null
  /* Hela tavlan has no place, so the place row is off and says why. */
  const wholeCoverage = gridCoverage === 'whole'
  const full = grids.length >= MAX_BOARD_GRIDS

  return (
    <section className="board" aria-label="Vision board">
      <div className="board__tools">
        <div className="board__group">
          {/* One input for both needs: the phone opens photos, the desktop
              opens the file picker. Paste works anywhere on the board. */}
          <button
            type="button"
            className="board__tool"
            onClick={() => fileRef.current?.click()}
          >
            <PlusIcon size={15} />
            Bild
          </button>
          <button type="button" className="board__tool" onClick={addText}>
            <PlusIcon size={15} />
            Text
          </button>
          <button type="button" className="board__tool" onClick={addCard}>
            <PlusIcon size={15} />
            Kort
          </button>
          {/* The frames: one tap on a chosen frame gives it a picture, a word
              or a card. The button shows when the grid is on. */}
          <button
            type="button"
            className={`board__tool board__tool--grid${lastGrid ? ' board__tool--on' : ''}`}
            aria-pressed={Boolean(lastGrid)}
            onClick={() => setGridSheet(true)}
          >
            <span className="board__tool-mark" aria-hidden="true">
              ▦
            </span>
            Rutnät
            {lastGrid && (
              <span className="board__tool-count">
                {lastGrid.cols}×{lastGrid.rows}
              </span>
            )}
          </button>
          {/* Always in the top row, whatever is chosen: one tap out of the
              editing state, so the board is calm and the tabs are reachable. */}
          <button
            type="button"
            className="board__tool board__tool--done"
            onClick={resetMode}
            aria-label="Klar – avmarkera och lämna redigeringsläget"
            title="Avmarkera och lämna redigeringsläget"
          >
            <CheckIcon size={15} />
            Klar
          </button>
        </div>
        <div className="board__group board__group--zoom">
          <button
            type="button"
            className="board__zoom"
            onClick={() => centerZoom(1 / 1.2)}
            aria-label="Zooma ut"
          >
            −
          </button>
          <button
            type="button"
            className="board__zoom"
            onClick={() => centerZoom(1.2)}
            aria-label="Zooma in"
          >
            +
          </button>
          <button
            type="button"
            className="board__zoom board__zoom--text"
            onClick={() => {
              interacted.current = false
              fit()
            }}
          >
            Passa
          </button>
        </div>
      </div>

      {notice && (
        <p className="board__notice" role="status">
          {notice}
        </p>
      )}
      <p className="visually-hidden" role="status">
        {announce}
      </p>

      <div
        className="board__stage"
        ref={stageRef}
        data-pan={panReady ? 'true' : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerEnter={() => {
          hovered.current = true
        }}
        onPointerLeave={() => {
          hovered.current = false
        }}
      >
        <div
          className="board__world"
          style={{
            width: frame.w,
            height: frame.h,
            transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`,
          }}
        >
          {/* Every grid is its own layer of quiet lines with its own box. The
              lines follow the board's zoom and let every tap through, so a
              drag still pans and a cell still opens its menu. The width is
              divided by the zoom, which keeps one calm screen pixel at every
              level; otherwise a 1 px line nearly vanishes when fitted. */}
          {grids.map((grid) => {
            const chosen = grid.id === selectedGrid
            const line = Math.max(1, 1.2 / view.scale)
            return (
              <div
                key={grid.id}
                className="board__grid"
                data-grid-chosen={chosen ? 'true' : undefined}
                aria-hidden="true"
                style={{
                  left: grid.x,
                  top: grid.y,
                  width: grid.w,
                  height: grid.h,
                  borderWidth: line,
                  backgroundImage: `linear-gradient(to right, var(--grid-line) ${line}px, transparent ${line}px), linear-gradient(to bottom, var(--grid-line) ${line}px, transparent ${line}px)`,
                  backgroundSize: `calc(100% / ${grid.cols}) calc(100% / ${grid.rows})`,
                }}
              />
            )
          })}
          {/* The grip is the way to pick up a grid: a small tag in its corner
              that stays one screen size at every zoom. The frames themselves
              take no tap, so nothing on the board is blocked by the lines. */}
          {grids.map((grid) => (
            <button
              type="button"
              key={`grip-${grid.id}`}
              className="board__grid-grip"
              data-board-grid={grid.id}
              data-selected={grid.id === selectedGrid ? 'true' : undefined}
              aria-pressed={grid.id === selectedGrid}
              aria-label={`Rutnät ${grid.cols}×${grid.rows}. Dra för att flytta, piltangenter flyttar stegvis.`}
              title={`Rutnät ${grid.cols}×${grid.rows}`}
              style={{
                left: grid.x,
                top: grid.y,
                transform: `scale(${1 / view.scale})`,
              }}
              onKeyDown={(event) => onGridKeyDown(event, grid)}
              onFocus={() => {
                setSelected(null)
                setSelectedGrid(grid.id)
              }}
            >
              {/* A small dot marks the grid's corner, so it never hides what
                  lies in the first frame. The size shows when it is chosen. */}
              <span className="board__grid-grip-dot" aria-hidden="true" />
              <span className="board__grid-grip-label" aria-hidden="true">
                {grid.cols}×{grid.rows}
              </span>
            </button>
          ))}
          {chosenGrid && (
            <div
              className="board__grid-frame"
              aria-hidden="true"
              style={{
                left: chosenGrid.x,
                top: chosenGrid.y,
                width: chosenGrid.w,
                height: chosenGrid.h,
              }}
            >
              {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                <span
                  key={corner}
                  className={`board__handle board__handle--${corner}`}
                  data-grid-handle={corner}
                  data-grid-id={chosenGrid.id}
                />
              ))}
            </div>
          )}
          {items.map((item, index) => {
            const isChosen = item.id === selected
            const label =
              item.kind === 'image'
                ? `Bild${item.text ? `: ${item.text}` : ''}`
                : item.kind === 'text'
                  ? `Text: ${item.text.slice(0, 60)}`
                  : `Kort: ${item.text.slice(0, 60)}`
            return (
              <button
                type="button"
                key={item.id}
                data-board-item={item.id}
                className={`board__item board__item--${item.kind}`}
                data-selected={isChosen ? 'true' : undefined}
                aria-pressed={isChosen}
                aria-label={label}
                title={item.kind === 'image' ? 'Bild' : item.text.slice(0, 80)}
                style={{
                  left: item.x,
                  top: item.y,
                  width: item.w,
                  height: item.h,
                  transform: `rotate(${item.rotation}deg)`,
                  zIndex: index + 1,
                  color: BOARD_SWATCH[item.color],
                }}
                onKeyDown={(event) => onItemKeyDown(event, item)}
                onFocus={() => setSelected(item.id)}
              >
                {item.kind === 'image' ? (
                  <img src={item.src} alt={item.text} draggable={false} />
                ) : item.kind === 'text' ? (
                  <span
                    className="board__words"
                    style={{ fontSize: item.size, fontWeight: item.bold ? 700 : 400 }}
                  >
                    {item.text || 'Tom text'}
                  </span>
                ) : (
                  <span className="board__card">
                    <strong>{item.text || 'Rubrik'}</strong>
                    <span>{item.body}</span>
                  </span>
                )}
                {isChosen && (
                  <>
                    {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                      <span
                        key={corner}
                        className={`board__handle board__handle--${corner}`}
                        data-handle={corner}
                        aria-hidden="true"
                      />
                    ))}
                  </>
                )}
              </button>
            )
          })}
        </div>

        {cellMenu && (
          <div
            className="board__cell-menu"
            data-board-menu="true"
            role="menu"
            aria-label={`Ruta ${cellMenu.cell.col + 1} i ${cellMenu.cell.row + 1}`}
            style={{ left: cellMenu.left, top: cellMenu.top }}
          >
            <button
              type="button"
              className="board__cell-action"
              role="menuitem"
              onClick={chooseCellImage}
            >
              Välj bild
            </button>
            <button
              type="button"
              className="board__cell-action"
              role="menuitem"
              onClick={() => placeInCell('text', cellMenu.cell)}
            >
              Text
            </button>
            <button
              type="button"
              className="board__cell-action"
              role="menuitem"
              onClick={() => placeInCell('card', cellMenu.cell)}
            >
              Kort
            </button>
            <button
              type="button"
              className="board__cell-action board__cell-action--quiet"
              role="menuitem"
              onClick={() => setCellMenu(null)}
            >
              Avbryt
            </button>
          </div>
        )}

        {items.length === 0 && (
          <div className="board__empty">
            <p className="board__empty-note">En tom tavla. Lägg upp det du vill sträva mot.</p>
            <div className="board__empty-actions">
              <button
                type="button"
                className="button button--primary"
                onClick={() => fileRef.current?.click()}
              >
                Lägg till bild
              </button>
              <button type="button" className="button" onClick={addText}>
                Lägg till text
              </button>
            </div>
            <p className="board__hint">
              Dra för att flytta ytan. Rulla eller nyp för att zooma.
            </p>
          </div>
        )}
      </div>

      {chosenGrid && !chosen && (
        <div className="board__actions" role="toolbar" aria-label="Valt rutnät">
          <span className="board__grid-note">
            Rutnät {chosenGrid.cols}×{chosenGrid.rows}
          </span>
          <button
            type="button"
            className="board__action board__action--danger"
            onClick={() => removeGrid(chosenGrid.id)}
          >
            <TrashIcon size={15} />
            Ta bort rutnät
          </button>
        </div>
      )}

      {chosen && (
        <div className="board__actions" role="toolbar" aria-label="Valt objekt">
          {chosen.kind !== 'image' && (
            <button type="button" className="board__action" onClick={() => setDraft(chosen)}>
              Ändra
            </button>
          )}
          <button type="button" className="board__action" onClick={() => raise(chosen.id)}>
            Lägg överst
          </button>
          <button
            type="button"
            className="board__action board__action--danger"
            onClick={() => remove(chosen.id)}
          >
            <TrashIcon size={15} />
            Ta bort
          </button>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="board__file"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ''
          if (files.length > 0) void addFiles(files)
        }}
      />

      {gridSheet && (
        <Sheet
          titleId="board-grid-title"
          title="Rutnät"
          onClose={() => setGridSheet(false)}
        >
          <p className="board-grid__hint">
            Välj storlek, rutor och plats. Tryck sedan på knappen.
          </p>

          <p className="board-grid__label" id="board-grid-size">
            1. Storlek
          </p>
          <div className="board-grid__quick" role="group" aria-labelledby="board-grid-size">
            {BOARD_GRID_COVERAGES.map((row) => (
              <button
                key={row.id}
                type="button"
                className="board-grid__quick-button"
                aria-pressed={gridCoverage === row.id}
                onClick={() => setGridCoverage(row.id)}
              >
                {row.label}
              </button>
            ))}
          </div>
          <p className="board-grid__note">Liten är en niondel av tavlan.</p>

          <p className="board-grid__label" id="board-grid-cells">
            2. Rutor
          </p>
          <div className="board-grid__quick" role="group" aria-labelledby="board-grid-cells">
            {([
              [2, 2],
              [3, 2],
              [3, 3],
              [4, 3],
            ] as const).map(([cols, rows]) => (
              <button
                key={`${cols}x${rows}`}
                type="button"
                className="board-grid__quick-button"
                aria-pressed={gridSize.cols === cols && gridSize.rows === rows}
                onClick={() => setGridSize({ cols, rows })}
              >
                {cols}×{rows}
              </button>
            ))}
          </div>
          <p className="board-grid__note">Fler rutor ger mindre rutor.</p>

          <p className="board-grid__label" id="board-grid-place">
            3. Plats
          </p>
          <div className="board-grid__pad" role="group" aria-labelledby="board-grid-place">
            {BOARD_GRID_PAD.map(({ area, short }) => (
              <button
                key={area}
                type="button"
                className="board-grid__area"
                aria-label={BOARD_GRID_AREA_LABELS[area]}
                aria-pressed={!wholeCoverage && gridArea === area}
                disabled={wholeCoverage}
                onClick={() => setGridArea(area)}
              >
                {short}
              </button>
            ))}
          </div>
          <p className="board-grid__note">
            {wholeCoverage ? 'Hela tavlan behöver ingen plats.' : 'Rutnätet läggs på den valda platsen.'}
          </p>

          <button
            type="button"
            className="button button--primary board-grid__all"
            disabled={full}
            onClick={addGrid}
          >
            Lägg till rutnät
          </button>
          {full && (
            <p className="board-grid__note">Högst {MAX_BOARD_GRIDS} rutnät. Ta bort ett först.</p>
          )}

          <p className="board-grid__label">Rutnät på tavlan</p>
          {grids.length === 0 ? (
            <p className="board-grid__note board-grid__empty">Inga rutnät än.</p>
          ) : (
            <ul className="board-grid__list">
              {grids.map((grid) => {
                const coverage = boardGridCoverage(grid, frame)
                const place = boardGridPlace(grid, frame)
                const placeShort = BOARD_GRID_PAD.find((row) => row.area === place)?.short ?? ''
                return (
                  <li key={grid.id} className="board-grid__row">
                    <span className="board-grid__row-text">
                      <strong>
                        {grid.cols}×{grid.rows}
                      </strong>
                      {' · '}
                      {gridCoverageLabel(coverage)}
                      {coverage === 'small' && placeShort ? ` · ${placeShort}` : ''}
                    </span>
                    <button
                      type="button"
                      className="board-grid__remove"
                      onClick={() => removeGrid(grid.id)}
                      aria-label={`Ta bort rutnät ${grid.cols}×${grid.rows}`}
                    >
                      <TrashIcon size={15} />
                      Ta bort
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          <div className="board-grid__actions">
            <button
              type="button"
              className="button button--primary"
              onClick={() => setGridSheet(false)}
            >
              Klar
            </button>
          </div>
        </Sheet>
      )}

      {draft && (
        <BoardEditor
          item={draft}
          onClose={() => {
            setDraft(null)
            window.setTimeout(() => {
              document.querySelector<HTMLElement>(`[data-board-item="${draft.id}"]`)?.focus()
            }, 0)
          }}
          onChange={(next) => {
            setDraft(next)
            update(next)
          }}
          onRemove={() => remove(draft.id)}
        />
      )}
    </section>
  )
}

type EditorProps = {
  item: BoardItem
  onChange: (item: BoardItem) => void
  onRemove: () => void
  onClose: () => void
}

/** The words of one item. Every keystroke is saved, so nothing is lost if the
 * sheet is closed with a tap outside. */
function BoardEditor({ item, onChange, onRemove, onClose }: EditorProps) {
  const title = item.kind === 'card' ? 'Kortet' : 'Texten'
  /* A color and "Fet" can be tapped before React has drawn the first change.
     Patches go through this ref, so the second tap builds on the first. */
  const latest = useRef(item)
  latest.current = item
  const patch = (next: Partial<BoardItem>) => {
    const merged = { ...latest.current, ...next }
    latest.current = merged
    onChange(merged)
  }
  return (
    <div
      className="board-sheet"
      role="dialog"
      aria-modal="true"
      aria-label={`Ändra ${title.toLowerCase()}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="board-sheet__card">
        <span className="sheet__grip" aria-hidden="true" />
        <h2 className="board-sheet__heading">Ändra {title.toLowerCase()}</h2>

        {item.kind === 'card' ? (
          <>
            <label className="board-sheet__label" htmlFor="board-title">
              Rubrik
            </label>
            <input
              id="board-title"
              className="board-sheet__input"
              value={item.text}
              maxLength={200}
              onChange={(event) => patch({ text: event.target.value })}
            />
            <label className="board-sheet__label" htmlFor="board-body">
              En rad
            </label>
            <input
              id="board-body"
              className="board-sheet__input"
              value={item.body}
              maxLength={280}
              onChange={(event) => patch({ body: event.target.value })}
            />
          </>
        ) : (
          <>
            <label className="board-sheet__label" htmlFor="board-text">
              Texten
            </label>
            <textarea
              id="board-text"
              className="board-sheet__input board-sheet__textarea"
              value={item.text}
              rows={3}
              maxLength={2000}
              onChange={(event) => patch({ text: event.target.value })}
            />
            <div className="board-sheet__row" role="group" aria-label="Textstorlek">
              {(Object.keys(BOARD_TEXT_SIZES) as BoardTextSize[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="board-sheet__chip"
                  aria-pressed={item.size === BOARD_TEXT_SIZES[key]}
                  onClick={() => patch({ size: BOARD_TEXT_SIZES[key] })}
                >
                  {key === 'liten' ? 'Liten' : key === 'mellan' ? 'Mellan' : 'Stor'}
                </button>
              ))}
              <button
                type="button"
                className="board-sheet__chip board-sheet__chip--bold"
                aria-pressed={item.bold}
                onClick={() => patch({ bold: !latest.current.bold })}
              >
                Fet
              </button>
            </div>
          </>
        )}

        <div className="board-sheet__row" role="group" aria-label="Färg">
          {BOARD_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className="board-sheet__color"
              style={{ background: BOARD_SWATCH[color] }}
              aria-label={COLOR_NAME[color]}
              aria-pressed={item.color === color}
              onClick={() => patch({ color })}
            />
          ))}
        </div>

        <div className="board-sheet__actions">
          <button type="button" className="button button--primary" onClick={onClose}>
            Klar
          </button>
          <button type="button" className="button board-sheet__remove" onClick={onRemove}>
            Ta bort
          </button>
        </div>
      </div>
    </div>
  )
}
