/**
 * The vision board: a free surface of pictures, words and goal cards.
 *
 * This is the foundation. Everything here is one board in one room, saved with
 * the rest of the state, so it follows the account and works offline. More
 * boards, a background picture and sharing come later; they belong beside
 * `board` in `SyncState`, not inside an item.
 */

export type BoardKind = 'image' | 'text' | 'card'

/** The palette is small on purpose: six calm colors from the app's own paper. */
export const BOARD_COLORS = ['sten', 'mossa', 'honung', 'ljus', 'sand', 'ros'] as const
export type BoardColor = (typeof BOARD_COLORS)[number]

/** What a color looks like on the light board. */
export const BOARD_SWATCH: Record<BoardColor, string> = {
  sten: '#2f3730',
  mossa: '#4f6b4a',
  honung: '#8a6a1f',
  ljus: '#6b6656',
  sand: '#8a5a2b',
  ros: '#8a4a55',
}

/** Font sizes a text card offers, in board pixels. */
export const BOARD_TEXT_SIZES = { liten: 18, mellan: 26, stor: 40 } as const
export type BoardTextSize = keyof typeof BOARD_TEXT_SIZES

export type BoardItem = {
  id: string
  kind: BoardKind
  /** Top-left corner on the board, in board pixels. */
  x: number
  y: number
  w: number
  h: number
  /** Degrees, -180 to 180. A small turn is enough; 0 is straight. */
  rotation: number
  /** The words: a text card's text, a card's title, an image's description. */
  text: string
  /** The second line of a card. Empty for text and images. */
  body: string
  /** Font size in board pixels for a text card. Cards keep their own scale. */
  size: number
  bold: boolean
  color: BoardColor
  /** A data URL for an image, empty for text and cards. */
  src: string
}

/** The board is larger than any screen, so there is room to breathe. */
export const BOARD_WIDTH = 2400
export const BOARD_HEIGHT = 1600

/**
 * The size of the surface, in board pixels. A wide screen gets the big board;
 * a phone gets its own portrait board, so everything on it fits the screen at
 * once and nothing has to be panned sideways. Saved items keep their board
 * pixels, and `clampBoardItem` pulls any item that was placed on the wide board
 * back inside the phone board when it opens there.
 */
export type BoardFrame = { w: number; h: number }

export const BOARD_DESKTOP: BoardFrame = { w: BOARD_WIDTH, h: BOARD_HEIGHT }
export const BOARD_PHONE: BoardFrame = { w: 800, h: 1200 }
/** The width where the phone board takes over, the same as the phone layout. */
export const BOARD_PHONE_WIDTH = 620

export function boardFrameFor(viewportWidth: number): BoardFrame {
  return viewportWidth > 0 && viewportWidth <= BOARD_PHONE_WIDTH ? BOARD_PHONE : BOARD_DESKTOP
}

export function isPhoneFrame(frame: BoardFrame): boolean {
  return frame.w === BOARD_PHONE.w && frame.h === BOARD_PHONE.h
}
/**
 * How much of the surface the board may use when the whole board is shown. A
 * wide screen leaves a calm margin around the board, so its edge is seen.
 */
export const BOARD_FIT_MARGIN = 0.96

/**
 * The scale that shows the whole board in a surface of this size, and never
 * more than 1: the board is not blown up on a very large screen.
 */
export function boardFitScale(
  width: number,
  height: number,
  frame: BoardFrame = BOARD_DESKTOP,
): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 0
  return Math.min(1, Math.min(width / frame.w, height / frame.h) * BOARD_FIT_MARGIN)
}

/** True when the whole board is inside the surface at this scale. */
export function boardFitsAt(
  scale: number,
  width: number,
  height: number,
  frame: BoardFrame = BOARD_DESKTOP,
): boolean {
  return frame.w * scale <= width + 0.5 && frame.h * scale <= height + 0.5
}

/** The view that shows the whole board in the middle of the surface. */
export function boardFitView(
  width: number,
  height: number,
  frame: BoardFrame = BOARD_DESKTOP,
): { scale: number; tx: number; ty: number } {
  const scale = boardFitScale(width, height, frame)
  return {
    scale,
    tx: (width - frame.w * scale) / 2,
    ty: (height - frame.h * scale) / 2,
  }
}

export const MIN_BOARD_SIZE = 48
export const MAX_BOARD_ITEMS = 60
export const MAX_BOARD_TEXT = 2000
export const MAX_BOARD_BODY = 280
export const MAX_BOARD_FONT = 200
/** One picture, after the phone has scaled it down. */
export const MAX_BOARD_IMAGE_CHARS = 300_000
/**
 * All pictures together. The sync body is read against 1 MB, so the board keeps
 * a clear margin under it: the same number is checked in `sync.ts` and in the
 * Worker, and the editor refuses a picture that would pass it.
 */
export const MAX_BOARD_IMAGE_TOTAL = 700_000

export function isBoardColor(value: unknown): value is BoardColor {
  return typeof value === 'string' && (BOARD_COLORS as readonly string[]).includes(value)
}

export function isBoardItem(value: unknown): value is BoardItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as Partial<BoardItem>
  if (typeof item.id !== 'string' || item.id.length === 0 || item.id.length > 100) return false
  if (item.kind !== 'image' && item.kind !== 'text' && item.kind !== 'card') return false
  for (const key of ['x', 'y', 'w', 'h', 'rotation'] as const) {
    const number = item[key]
    if (typeof number !== 'number' || !Number.isFinite(number)) return false
  }
  if ((item.w as number) < MIN_BOARD_SIZE || (item.h as number) < MIN_BOARD_SIZE) return false
  if ((item.w as number) > BOARD_WIDTH * 2 || (item.h as number) > BOARD_HEIGHT * 2) return false
  if (!isBoardColor(item.color)) return false
  if (typeof item.text !== 'string' || item.text.length > MAX_BOARD_TEXT) return false
  if (typeof item.body !== 'string' || item.body.length > MAX_BOARD_BODY) return false
  if (typeof item.bold !== 'boolean') return false
  if (
    typeof item.size !== 'number' ||
    !Number.isFinite(item.size) ||
    item.size < 10 ||
    item.size > MAX_BOARD_FONT
  ) {
    return false
  }
  if (item.kind === 'image') {
    if (typeof item.src !== 'string' || !item.src.startsWith('data:image/')) return false
    if (item.src.length > MAX_BOARD_IMAGE_CHARS) return false
  } else if (item.src !== '') {
    return false
  }
  return true
}

/** How much room the pictures take in the saved state. */
export function boardImageChars(items: BoardItem[]): number {
  return items.reduce((sum, item) => sum + (item.kind === 'image' ? item.src.length : 0), 0)
}

/**
 * How close an edge must be before it pulls the item the last few pixels, in
 * board pixels. The board looks up the threshold so it stays a few screen
 * pixels at every zoom.
 */
export const BOARD_SNAP = 12

/**
 * Keep an item inside the board and its turn within half a circle.
 *
 * The edge is hard: nothing may hang over the side, not even while a finger is
 * down. An item can lie flush with the edge, and it can grow to the whole board
 * (never bigger), so a picture can fill the surface exactly.
 */
export function clampBoardItem(item: BoardItem, frame: BoardFrame = BOARD_DESKTOP): BoardItem {
  const w = Math.min(Math.max(item.w, MIN_BOARD_SIZE), frame.w)
  const h = Math.min(Math.max(item.h, MIN_BOARD_SIZE), frame.h)
  const x = Math.min(Math.max(item.x, 0), frame.w - w)
  const y = Math.min(Math.max(item.y, 0), frame.h - h)
  let rotation = ((item.rotation % 360) + 360) % 360
  if (rotation > 180) rotation -= 360
  return { ...item, x, y, w, h, rotation }
}

/** Kept for older callers: a clamped item is already inside the board. */
export function settleBoardItem(item: BoardItem, frame: BoardFrame = BOARD_DESKTOP): BoardItem {
  return clampBoardItem(item, frame)
}

/** The closest of the targets, if one is within the threshold. */
function nearest(value: number, targets: number[], threshold: number): number | null {
  let best: number | null = null
  let bestDistance = threshold
  for (const target of targets) {
    const distance = Math.abs(value - target)
    if (distance <= bestDistance) {
      bestDistance = distance
      best = target
    }
  }
  return best
}

/**
 * Pull an item the last few pixels onto a line: the board's four edges, the
 * middle of the board, and the edges of the other things on it. Only a small
 * distance is bridged, so a picture can be put exactly on the edge but is never
 * dragged there by accident.
 */
export function snapBoardItem(
  item: BoardItem,
  others: BoardItem[] = [],
  threshold = BOARD_SNAP,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  const xs = [0, (frame.w - item.w) / 2, frame.w - item.w]
  const ys = [0, (frame.h - item.h) / 2, frame.h - item.h]
  for (const other of others) {
    if (other.id === item.id) continue
    xs.push(other.x, other.x + other.w, other.x - item.w, other.x + other.w - item.w)
    ys.push(other.y, other.y + other.h, other.y - item.h, other.y + other.h - item.h)
  }
  const x = nearest(item.x, xs, threshold)
  const y = nearest(item.y, ys, threshold)
  return clampBoardItem(
    {
      ...item,
      x: x === null ? item.x : x,
      y: y === null ? item.y : y,
    },
    frame,
  )
}

/**
 * The same pull for a resize: the right and bottom edges jump to the board's
 * edge, its middle or the middle of the other things, so a box can fill the
 * board exactly instead of stopping three pixels short.
 */
export function snapBoardBox(
  item: BoardItem,
  others: BoardItem[] = [],
  threshold = BOARD_SNAP,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  const rightTargets = [frame.w, frame.w / 2, frame.w / 2]
  const bottomTargets = [frame.h, frame.h / 2]
  for (const other of others) {
    if (other.id === item.id) continue
    rightTargets.push(other.x, other.x + other.w, other.x - item.x)
    bottomTargets.push(other.y, other.y + other.h, other.y - item.y)
  }
  const right = nearest(item.x + item.w, rightTargets, threshold)
  const bottom = nearest(item.y + item.h, bottomTargets, threshold)
  return clampBoardItem(
    {
      ...item,
      w: right === null ? item.w : right - item.x,
      h: bottom === null ? item.h : bottom - item.y,
    },
    frame,
  )
}

/**
 * Every item inside the board. Items that were already fine keep their object,
 * so a caller can tell what moved and say so instead of doing it silently.
 */
export function settleBoard(
  items: BoardItem[],
  frame: BoardFrame = BOARD_DESKTOP,
): { items: BoardItem[]; moved: BoardItem[] } {
  const moved: BoardItem[] = []
  const next = items.map((item) => {
    const settled = settleBoardItem(item, frame)
    if (settled.x === item.x && settled.y === item.y && settled.w === item.w && settled.h === item.h) {
      return item
    }
    moved.push(settled)
    return settled
  })
  return { items: moved.length ? next : items, moved }
}

/** "En bild flyttades in i tavlan." for the notice after a repair. */
export function movedInLabel(items: BoardItem[]): string {
  if (items.length === 0) return ''
  if (items.length === 1) {
    const kind = items[0].kind
    return kind === 'image'
      ? 'En bild flyttades in i tavlan.'
      : kind === 'text'
        ? 'En text flyttades in i tavlan.'
        : 'Ett kort flyttades in i tavlan.'
  }
  if (items.every((item) => item.kind === 'image')) {
    return `${items.length} bilder flyttades in i tavlan.`
  }
  return `${items.length} saker flyttades in i tavlan.`
}

export function moveBoardItem(
  item: BoardItem,
  dx: number,
  dy: number,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  return clampBoardItem({ ...item, x: item.x + dx, y: item.y + dy }, frame)
}

/* ---------- the grid: chosen frames on the board ---------- */

/**
 * Where a new grid is put when it is added. `t1`..`b3` are the nine places of a
 * 3 × 3 layout, so a grid can sit at the top right and another at the bottom
 * right. The older halves and quarters stay so a board saved before 2026-12-14
 * keeps the frames it had.
 */
export const BOARD_GRID_AREAS = [
  'all',
  'left',
  'right',
  'top',
  'bottom',
  'tl',
  'tr',
  'bl',
  'br',
  't1',
  't2',
  't3',
  'm1',
  'm2',
  'm3',
  'b1',
  'b2',
  'b3',
] as const
export type BoardGridArea = (typeof BOARD_GRID_AREAS)[number]

/** The names in the grid sheet, in the order they are read. */
export const BOARD_GRID_AREA_LABELS: Record<BoardGridArea, string> = {
  all: 'Hela tavlan',
  left: 'Vänster halva',
  right: 'Höger halva',
  top: 'Övre halvan',
  bottom: 'Nedre halvan',
  tl: 'Övre vänstra fjärdedelen',
  tr: 'Övre högra fjärdedelen',
  bl: 'Nedre vänstra fjärdedelen',
  br: 'Nedre högra fjärdedelen',
  t1: 'Högst upp till vänster',
  t2: 'Högst upp i mitten',
  t3: 'Högst upp till höger',
  m1: 'Mitten till vänster',
  m2: 'I mitten',
  m3: 'Mitten till höger',
  b1: 'Längst ner till vänster',
  b2: 'Längst ner i mitten',
  b3: 'Längst ner till höger',
}

/** The nine places in the sheet, in the order of a 3 × 3 pad, with a short
 * word for each button so a thumb can read it. */
export const BOARD_GRID_PAD: Array<{ area: BoardGridArea; short: string }> = [
  { area: 't1', short: 'Uppe vänster' },
  { area: 't2', short: 'Uppe' },
  { area: 't3', short: 'Uppe höger' },
  { area: 'm1', short: 'Vänster' },
  { area: 'm2', short: 'I mitten' },
  { area: 'm3', short: 'Höger' },
  { area: 'b1', short: 'Nere vänster' },
  { area: 'b2', short: 'Nere' },
  { area: 'b3', short: 'Nere höger' },
]

/** How many frames one side can have. Six is enough for a calm phone screen. */
export const MAX_GRID_SIDE = 6

export type BoardGrid = {
  /** False means no lines are drawn and a tap opens nothing. */
  on: boolean
  cols: number
  rows: number
  area: BoardGridArea
}

export const DEFAULT_BOARD_GRID: BoardGrid = { on: false, cols: 3, rows: 2, area: 'all' }

function isGridSide(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_GRID_SIDE
}

export function isBoardGrid(value: unknown): value is BoardGrid {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const grid = value as Partial<BoardGrid>
  return (
    typeof grid.on === 'boolean' &&
    isGridSide(grid.cols) &&
    isGridSide(grid.rows) &&
    (BOARD_GRID_AREAS as readonly string[]).includes(grid.area as string)
  )
}

/** The part of the board the grid covers, in board pixels. */
export function gridAreaRect(
  area: BoardGridArea,
  frame: BoardFrame = BOARD_DESKTOP,
): { x: number; y: number; w: number; h: number } {
  const halfW = frame.w / 2
  const halfH = frame.h / 2
  const thirdW = frame.w / 3
  const thirdH = frame.h / 3
  switch (area) {
    case 'left':
      return { x: 0, y: 0, w: halfW, h: frame.h }
    case 'right':
      return { x: halfW, y: 0, w: halfW, h: frame.h }
    case 'top':
      return { x: 0, y: 0, w: frame.w, h: halfH }
    case 'bottom':
      return { x: 0, y: halfH, w: frame.w, h: halfH }
    case 'tl':
      return { x: 0, y: 0, w: halfW, h: halfH }
    case 'tr':
      return { x: halfW, y: 0, w: halfW, h: halfH }
    case 'bl':
      return { x: 0, y: halfH, w: halfW, h: halfH }
    case 'br':
      return { x: halfW, y: halfH, w: halfW, h: halfH }
    case 't1':
      return { x: 0, y: 0, w: thirdW, h: thirdH }
    case 't2':
      return { x: thirdW, y: 0, w: thirdW, h: thirdH }
    case 't3':
      return { x: 2 * thirdW, y: 0, w: thirdW, h: thirdH }
    case 'm1':
      return { x: 0, y: thirdH, w: thirdW, h: thirdH }
    case 'm2':
      return { x: thirdW, y: thirdH, w: thirdW, h: thirdH }
    case 'm3':
      return { x: 2 * thirdW, y: thirdH, w: thirdW, h: thirdH }
    case 'b1':
      return { x: 0, y: 2 * thirdH, w: thirdW, h: thirdH }
    case 'b2':
      return { x: thirdW, y: 2 * thirdH, w: thirdW, h: thirdH }
    case 'b3':
      return { x: 2 * thirdW, y: 2 * thirdH, w: thirdW, h: thirdH }
    default:
      return { x: 0, y: 0, w: frame.w, h: frame.h }
  }
}

/** One frame in the grid. */
export type BoardCell = { col: number; row: number; x: number; y: number; w: number; h: number }

/** Every frame of the chosen grid, left to right and top to bottom. */
export function gridCells(grid: BoardGrid, frame: BoardFrame = BOARD_DESKTOP): BoardCell[] {
  const rect = gridAreaRect(grid.area, frame)
  const cellW = rect.w / grid.cols
  const cellH = rect.h / grid.rows
  const cells: BoardCell[] = []
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      cells.push({
        col,
        row,
        x: rect.x + col * cellW,
        y: rect.y + row * cellH,
        w: cellW,
        h: cellH,
      })
    }
  }
  return cells
}

/** The frame under a point on the board, or null when the point is outside it. */
export function gridCellAt(
  grid: BoardGrid,
  x: number,
  y: number,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardCell | null {
  const rect = gridAreaRect(grid.area, frame)
  if (x < rect.x || y < rect.y || x >= rect.x + rect.w || y >= rect.y + rect.h) return null
  const cellW = rect.w / grid.cols
  const cellH = rect.h / grid.rows
  const col = Math.min(grid.cols - 1, Math.max(0, Math.floor((x - rect.x) / cellW)))
  const row = Math.min(grid.rows - 1, Math.max(0, Math.floor((y - rect.y) / cellH)))
  return { col, row, x: rect.x + col * cellW, y: rect.y + row * cellH, w: cellW, h: cellH }
}

/** The item that fills a frame: exactly the frame's box, never outside it. */
export function cellBox(cell: BoardCell): { x: number; y: number; w: number; h: number } {
  return {
    x: Math.round(cell.x),
    y: Math.round(cell.y),
    w: Math.round(cell.w),
    h: Math.round(cell.h),
  }
}

/* ---------- grids as their own things on the board ---------- */

/**
 * A grid on the board: one thin frame with its own box, like a picture but only
 * lines. Several can lie on one board at the same time, and each is moved and
 * resized on its own. `grid` (above) is the older, single choice; a board saved
 * with it opens with one grid with the same frames.
 */
export type BoardGridItem = {
  id: string
  cols: number
  rows: number
  /** The grid's box on the board, in board pixels. */
  x: number
  y: number
  w: number
  h: number
}

/** A grid smaller than this is hard to hit with a finger and holds no frame. */
export const MIN_GRID_SIZE = 160
/** Enough for a plan of several parts without filling the board. */
export const MAX_BOARD_GRIDS = 12
/** The id a grid saved before this version gets when it is read. */
export const LEGACY_GRID_ID = 'grid-1'

export function isBoardGridItem(value: unknown): value is BoardGridItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const grid = value as Partial<BoardGridItem>
  if (typeof grid.id !== 'string' || grid.id.length === 0 || grid.id.length > 100) return false
  if (!isGridSide(grid.cols) || !isGridSide(grid.rows)) return false
  for (const key of ['x', 'y', 'w', 'h'] as const) {
    const number = grid[key]
    if (typeof number !== 'number' || !Number.isFinite(number)) return false
  }
  if ((grid.w as number) < MIN_GRID_SIZE || (grid.h as number) < MIN_GRID_SIZE) return false
  if ((grid.w as number) > BOARD_WIDTH * 2 || (grid.h as number) > BOARD_HEIGHT * 2) return false
  return true
}

/** Keep a grid inside the board, with a size a frame can still be tapped in. */
export function clampBoardGrid(
  grid: BoardGridItem,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardGridItem {
  const w = Math.min(Math.max(grid.w, MIN_GRID_SIZE), frame.w)
  const h = Math.min(Math.max(grid.h, MIN_GRID_SIZE), frame.h)
  const x = Math.min(Math.max(grid.x, 0), frame.w - w)
  const y = Math.min(Math.max(grid.y, 0), frame.h - h)
  return { ...grid, x, y, w, h }
}

/**
 * The grid a board saved before several grids had: one grid over the part of
 * the board the old choice covered, with the same rows and columns. An old
 * board without a grid gives no grids at all, so it looks exactly as before.
 */
export function gridsFromLegacy(grid: BoardGrid | undefined | null): BoardGridItem[] {
  if (!isBoardGrid(grid) || !grid.on) return []
  const rect = gridAreaRect(grid.area, BOARD_DESKTOP)
  return [
    clampBoardGrid(
      { id: LEGACY_GRID_ID, cols: grid.cols, rows: grid.rows, ...rect },
      BOARD_DESKTOP,
    ),
  ]
}

/** The grids a saved board has, whether they were saved as a list or as one. */
export function readGrids(
  grids: BoardGridItem[] | undefined,
  legacy: BoardGrid | undefined | null,
): BoardGridItem[] {
  if (Array.isArray(grids)) return grids.filter(isBoardGridItem).slice(0, MAX_BOARD_GRIDS)
  return gridsFromLegacy(legacy)
}

/**
 * A new grid over the whole board, with the chosen number of frames. This is
 * the grid the board had before several grids existed, so its frames are the
 * same size as before: 3 × 2 over the board is six large frames, never six
 * small ones in a corner.
 */
export function newBoardGrid(
  id: string,
  cols: number,
  rows: number,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardGridItem {
  return clampBoardGrid(
    {
      id,
      cols: Math.min(MAX_GRID_SIDE, Math.max(1, Math.round(cols))),
      rows: Math.min(MAX_GRID_SIDE, Math.max(1, Math.round(rows))),
      x: 0,
      y: 0,
      w: Math.round(frame.w),
      h: Math.round(frame.h),
    },
    frame,
  )
}

/**
 * A grid over one part of the board. This is its own, smaller choice: its
 * frames are smaller, because it covers less of the board. It is never what a
 * new grid is by default.
 */
export function smallBoardGrid(
  id: string,
  cols: number,
  rows: number,
  area: BoardGridArea,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardGridItem {
  const rect = gridAreaRect(area, frame)
  return clampBoardGrid(
    {
      id,
      cols: Math.min(MAX_GRID_SIDE, Math.max(1, Math.round(cols))),
      rows: Math.min(MAX_GRID_SIDE, Math.max(1, Math.round(rows))),
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      w: Math.round(rect.w),
      h: Math.round(rect.h),
    },
    frame,
  )
}

/**
 * Put a grid in one of the places without changing its size: the place moves
 * the grid and anchors it there. A grid that fills the board has nowhere to
 * go, so it stays over the whole board.
 */
export function moveBoardGridTo(
  grid: BoardGridItem,
  area: BoardGridArea,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardGridItem {
  const rect = gridAreaRect(area, frame)
  return clampBoardGrid(
    {
      ...grid,
      x: rect.x + (rect.w - grid.w) / 2,
      y: rect.y + (rect.h - grid.h) / 2,
    },
    frame,
  )
}

/** True when the grid already covers the whole board. */
export function gridFillsBoard(
  grid: BoardGridItem,
  frame: BoardFrame = BOARD_DESKTOP,
): boolean {
  return grid.w >= frame.w - 0.5 && grid.h >= frame.h - 0.5
}

/* ---------- the size choices in the grid sheet ---------- */

/**
 * How much of the board a new grid covers. The first one is the size the board
 * had before several grids existed: the whole board, so its frames are large.
 * Half covers half the area with the same shape as the board, and a small grid
 * covers one ninth. A place then puts the grid in a ninth.
 */
export const BOARD_GRID_COVERAGES = [
  { id: 'whole', label: 'Hela tavlan', scale: 1 },
  { id: 'half', label: 'Halva tavlan', scale: Math.SQRT1_2 },
  { id: 'small', label: 'Liten', scale: 1 / 3 },
] as const
export type BoardGridCoverage = (typeof BOARD_GRID_COVERAGES)[number]['id']

/** The choice the sheet starts on, so the button always makes a large grid. */
export const DEFAULT_GRID_COVERAGE: BoardGridCoverage = 'whole'
/** The place the sheet starts on, so the button always works. */
export const DEFAULT_GRID_AREA: BoardGridArea = 'm2'

/** The share of the board's width and height a size covers. */
export function gridCoverageScale(coverage: BoardGridCoverage): number {
  const row = BOARD_GRID_COVERAGES.find((choice) => choice.id === coverage)
  return row ? row.scale : 1
}

/** The words for a size, for the list of the grids already on the board. */
export function gridCoverageLabel(coverage: BoardGridCoverage): string {
  const row = BOARD_GRID_COVERAGES.find((choice) => choice.id === coverage)
  return row ? row.label : BOARD_GRID_COVERAGES[0].label
}

/**
 * The grid one press of the sheet's button makes: the chosen size of the board,
 * with the chosen number of frames, on the chosen place. Hela tavlan needs no
 * place, so the place is ignored there and the grid covers the board.
 */
export function sizedBoardGrid(
  id: string,
  cols: number,
  rows: number,
  coverage: BoardGridCoverage = DEFAULT_GRID_COVERAGE,
  area: BoardGridArea = DEFAULT_GRID_AREA,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardGridItem {
  const scale = gridCoverageScale(coverage)
  const w = Math.round(frame.w * scale)
  const h = Math.round(frame.h * scale)
  const rect = gridAreaRect(area, frame)
  return clampBoardGrid(
    {
      id,
      cols: Math.min(MAX_GRID_SIDE, Math.max(1, Math.round(cols))),
      rows: Math.min(MAX_GRID_SIDE, Math.max(1, Math.round(rows))),
      x: Math.round(rect.x + (rect.w - w) / 2),
      y: Math.round(rect.y + (rect.h - h) / 2),
      w,
      h,
    },
    frame,
  )
}

/** Which size a grid on the board has now, from its box. */
export function boardGridCoverage(
  grid: BoardGridItem,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardGridCoverage {
  if (gridFillsBoard(grid, frame)) return 'whole'
  const scale = Math.min(grid.w / frame.w, grid.h / frame.h)
  return Math.abs(scale - Math.SQRT1_2) <= Math.abs(scale - 1 / 3) ? 'half' : 'small'
}

/**
 * The place a grid sits in, read from its box: the ninth nearest its middle.
 * A grid over the whole board has no place, so it answers `all`.
 */
export function boardGridPlace(
  grid: BoardGridItem,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardGridArea {
  if (gridFillsBoard(grid, frame)) return 'all'
  const x = grid.x + grid.w / 2
  const y = grid.y + grid.h / 2
  let best: BoardGridArea = DEFAULT_GRID_AREA
  let bestDistance = Number.POSITIVE_INFINITY
  for (const { area } of BOARD_GRID_PAD) {
    const rect = gridAreaRect(area, frame)
    const distance = Math.hypot(rect.x + rect.w / 2 - x, rect.y + rect.h / 2 - y)
    if (distance < bestDistance) {
      bestDistance = distance
      best = area
    }
  }
  return best
}

/** Every grid inside the board. The ones that were fine keep their object. */
export function settleBoardGrids(
  grids: BoardGridItem[],
  frame: BoardFrame = BOARD_DESKTOP,
): { grids: BoardGridItem[]; moved: BoardGridItem[] } {
  const moved: BoardGridItem[] = []
  const next = grids.map((grid) => {
    const settled = clampBoardGrid(grid, frame)
    if (settled.x === grid.x && settled.y === grid.y && settled.w === grid.w && settled.h === grid.h) {
      return grid
    }
    moved.push(settled)
    return settled
  })
  return { grids: moved.length ? next : grids, moved }
}

/** The frames of one grid, left to right and top to bottom. */
export function gridCellsOf(grid: BoardGridItem): BoardCell[] {
  const cellW = grid.w / grid.cols
  const cellH = grid.h / grid.rows
  const cells: BoardCell[] = []
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      cells.push({
        col,
        row,
        x: grid.x + col * cellW,
        y: grid.y + row * cellH,
        w: cellW,
        h: cellH,
      })
    }
  }
  return cells
}

/** The frame of one grid under a point, or null when the point is outside it. */
export function gridCellIn(grid: BoardGridItem, x: number, y: number): BoardCell | null {
  if (x < grid.x || y < grid.y || x >= grid.x + grid.w || y >= grid.y + grid.h) return null
  const cellW = grid.w / grid.cols
  const cellH = grid.h / grid.rows
  const col = Math.min(grid.cols - 1, Math.max(0, Math.floor((x - grid.x) / cellW)))
  const row = Math.min(grid.rows - 1, Math.max(0, Math.floor((y - grid.y) / cellH)))
  return { col, row, x: grid.x + col * cellW, y: grid.y + row * cellH, w: cellW, h: cellH }
}

/**
 * The frame under a point, and the grid it belongs to. The last grid is drawn
 * on top, so it is asked first: a point in two grids belongs to the one the
 * user sees above.
 */
export function gridsCellAt(
  grids: BoardGridItem[],
  x: number,
  y: number,
): { grid: BoardGridItem; cell: BoardCell } | null {
  for (let index = grids.length - 1; index >= 0; index -= 1) {
    const cell = gridCellIn(grids[index], x, y)
    if (cell) return { grid: grids[index], cell }
  }
  return null
}

/** True when the middle of an item lies inside the grid's box. */
export function gridHolds(grid: BoardGridItem, item: BoardItem): boolean {
  const x = item.x + item.w / 2
  const y = item.y + item.h / 2
  return x >= grid.x && x <= grid.x + grid.w && y >= grid.y && y <= grid.y + grid.h
}

/** The items that follow a grid when it is moved: the ones in its frames. */
export function gridFollowers(
  grid: BoardGridItem,
  items: BoardItem[],
): string[] {
  return items.filter((item) => gridHolds(grid, item)).map((item) => item.id)
}

/**
 * Move a grid and the things inside it by the same number of board pixels. A
 * grid that is stopped by the board's edge moves the things with it by the
 * distance it actually went, so a picture never leaves its frame.
 */
export function moveGridWithItems(
  grid: BoardGridItem,
  items: BoardItem[],
  dx: number,
  dy: number,
  frame: BoardFrame = BOARD_DESKTOP,
): { grid: BoardGridItem; items: BoardItem[]; followers: number } {
  const next = clampBoardGrid({ ...grid, x: grid.x + dx, y: grid.y + dy }, frame)
  const stepX = next.x - grid.x
  const stepY = next.y - grid.y
  const ids = new Set(gridFollowers(grid, items))
  if (stepX === 0 && stepY === 0) return { grid: next, items, followers: ids.size }
  return {
    grid: next,
    items: items.map((item) =>
      ids.has(item.id)
        ? clampBoardItem({ ...item, x: item.x + stepX, y: item.y + stepY }, frame)
        : item,
    ),
    followers: ids.size,
  }
}

/**
 * Pull a thing the last few pixels onto a frame line: its left and top edges
 * jump to the frame's edges. The board's own snapping runs first, so both the
 * board's edge and a frame's edge stay reachable.
 */
export function snapItemToGrids(
  item: BoardItem,
  grids: BoardGridItem[],
  threshold = BOARD_SNAP,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  if (grids.length === 0) return item
  const hit = gridsCellAt(grids, item.x + item.w / 2, item.y + item.h / 2)
  if (!hit) return item
  const { cell } = hit
  const x = nearest(item.x, [cell.x, cell.x + cell.w - item.w], threshold)
  const y = nearest(item.y, [cell.y, cell.y + cell.h - item.h], threshold)
  return clampBoardItem(
    { ...item, x: x === null ? item.x : x, y: y === null ? item.y : y },
    frame,
  )
}

/** The same pull for a resize: the right and bottom edges jump to a frame. */
export function snapBoxToGrids(
  item: BoardItem,
  grids: BoardGridItem[],
  threshold = BOARD_SNAP,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  if (grids.length === 0) return item
  const hit = gridsCellAt(grids, item.x + item.w / 2, item.y + item.h / 2)
  if (!hit) return item
  const { cell } = hit
  const right = nearest(item.x + item.w, [cell.x, cell.x + cell.w], threshold)
  const bottom = nearest(item.y + item.h, [cell.y, cell.y + cell.h], threshold)
  return clampBoardItem(
    {
      ...item,
      w: right === null ? item.w : right - item.x,
      h: bottom === null ? item.h : bottom - item.y,
    },
    frame,
  )
}

/** A pinch sets the box directly; the picture keeps its own shape outside. */
export function resizeBoardItem(
  item: BoardItem,
  w: number,
  h: number,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  return clampBoardItem({ ...item, w, h }, frame)
}

export function turnBoardItem(
  item: BoardItem,
  degrees: number,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  return clampBoardItem({ ...item, rotation: degrees }, frame)
}

/** Put the item last in the list: it draws on top of the others. */
export function raiseBoardItem(items: BoardItem[], id: string): BoardItem[] {
  const item = items.find((row) => row.id === id)
  if (!item) return items
  return [...items.filter((row) => row.id !== id), item]
}

/** Keep a turn small: two fingers rarely mean a full circle. */
export function snapRotation(degrees: number): number {
  return Math.abs(degrees) < 3 ? 0 : Math.round(degrees)
}

/** A starting box for a new picture, scaled to fit the board nicely. */
export function imageBox(width: number, height: number): { w: number; h: number } {
  const max = 380
  if (width <= 0 || height <= 0) return { w: max, h: max }
  const scale = Math.min(max / width, max / height, 1)
  return { w: Math.round(width * scale), h: Math.round(height * scale) }
}

/** New items land in the middle of the board, a little apart from each other. */
export function newBoardItem(
  kind: BoardKind,
  id: string,
  count: number,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  const offset = (count % 6) * 32
  const base: BoardItem = {
    id,
    kind,
    x: frame.w / 2 - 190 + offset,
    y: frame.h / 2 - 130 + offset,
    w: 380,
    h: 260,
    rotation: 0,
    text: '',
    body: '',
    size: BOARD_TEXT_SIZES.mellan,
    bold: false,
    color: 'sten',
    src: '',
  }
  if (kind === 'text') return { ...base, w: 420, h: 120, text: 'Skriv din dröm', size: BOARD_TEXT_SIZES.stor }
  if (kind === 'card') return { ...base, w: 360, h: 220, text: 'Mitt mål', body: 'En rad om varför det spelar roll' }
  return base
}

/**
 * Put a new thing where the eye is, but never outside the board. The caller
 * passes the middle of the view in board pixels, so a new card lands under the
 * user's eyes even when the view sits close to an edge.
 */
export function placeBoardItem(
  item: BoardItem,
  center: { x: number; y: number },
  count: number,
  frame: BoardFrame = BOARD_DESKTOP,
): BoardItem {
  return clampBoardItem(
    {
      ...item,
      x: center.x - item.w / 2 + ((count % 5) - 2) * 46,
      y: center.y - item.h / 2 + ((count % 4) - 1.5) * 46,
    },
    frame,
  )
}
