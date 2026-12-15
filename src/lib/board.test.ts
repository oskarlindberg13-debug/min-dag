/**
 * Checks the vision board's data and its saving, without a browser.
 *
 * Run: bun src/lib/board.test.ts
 *
 * The picture scaling itself needs a canvas, so it is checked by hand in the
 * app; everything the account stores is checked here.
 */
import {
  BOARD_DESKTOP,
  BOARD_GRID_AREAS,
  BOARD_GRID_PAD,
  BOARD_HEIGHT,
  BOARD_PHONE,
  BOARD_PHONE_WIDTH,
  BOARD_SNAP,
  BOARD_WIDTH,
  DEFAULT_BOARD_GRID,
  MAX_GRID_SIDE,
  boardFitScale,
  boardFitView,
  boardFitsAt,
  boardFrameFor,
  isPhoneFrame,
  placeBoardItem,
  MAX_BOARD_GRIDS,
  MAX_BOARD_TEXT,
  LEGACY_GRID_ID,
  MIN_GRID_SIZE,
  boardGridCoverage,
  boardGridPlace,
  boardImageChars,
  cellBox,
  clampBoardItem,
  clampBoardGrid,
  gridAreaRect,
  gridCellAt,
  gridCellIn,
  gridCells,
  gridCellsOf,
  gridFillsBoard,
  gridFollowers,
  gridsCellAt,
  gridsFromLegacy,
  imageBox,
  isBoardGrid,
  isBoardGridItem,
  gridCoverageLabel,
  gridCoverageScale,
  sizedBoardGrid,
  BOARD_GRID_COVERAGES,
  DEFAULT_GRID_AREA,
  DEFAULT_GRID_COVERAGE,
  moveBoardGridTo,
  moveGridWithItems,
  newBoardGrid,
  readGrids,
  settleBoardGrids,
  smallBoardGrid,
  snapBoxToGrids,
  snapItemToGrids,
  isBoardItem,
  movedInLabel,
  moveBoardItem,
  newBoardItem,
  raiseBoardItem,
  resizeBoardItem,
  settleBoard,
  settleBoardItem,
  snapBoardBox,
  snapBoardItem,
  snapRotation,
  turnBoardItem,
  type BoardFrame,
  type BoardItem,
} from './board'
import { deltaState, emptyState, mergeStates, normalizeState } from './merge'
import { isValidState } from './sync'

let passed = 0
let failed = 0

function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  PASS  ${name}${detail ? ` (${detail})` : ''}`)
  } else {
    failed += 1
    console.log(`  FAIL  ${name}${detail ? ` (${detail})` : ''}`)
  }
}

const PIC = 'data:image/jpeg;base64,AAAA'

/** True when a box lies fully inside a board frame. */
function insideFrame(box: { x: number; y: number; w: number; h: number }, frame: BoardFrame): boolean {
  return (
    box.x >= 0 &&
    box.y >= 0 &&
    box.w <= frame.w &&
    box.h <= frame.h &&
    box.x + box.w <= frame.w + 1e-6 &&
    box.y + box.h <= frame.h + 1e-6
  )
}

function text(id = 'a'): BoardItem {
  return { ...newBoardItem('text', id, 0), text: 'Ett lugn' }
}

function image(id = 'b'): BoardItem {
  return { ...newBoardItem('image', id, 0), ...imageBox(800, 600), src: PIC, text: 'hav' }
}

/* ---------- the item shape ---------- */

check('a text card is a valid item', isBoardItem(text()))
check('a picture is a valid item', isBoardItem(image()))
check('a card is a valid item', isBoardItem(newBoardItem('card', 'c', 0)))
check('an unknown kind is refused', !isBoardItem({ ...text(), kind: 'video' }))
check('a missing corner is refused', !isBoardItem({ ...text(), x: Number.NaN }))
check('a box smaller than the minimum is refused', !isBoardItem({ ...text(), w: 10 }))
check('a colour outside the palette is refused', !isBoardItem({ ...text(), color: 'guld' }))
check(
  'text longer than the limit is refused',
  !isBoardItem({ ...text(), text: 'a'.repeat(MAX_BOARD_TEXT + 1) }),
)
check('a picture without a data URL is refused', !isBoardItem({ ...image(), src: '' }))
check('a picture from the web is refused', !isBoardItem({ ...image(), src: 'https://x.se/a.jpg' }))
check('a text card cannot carry a picture', !isBoardItem({ ...text(), src: PIC }))
check('a number as text is refused', !isBoardItem({ ...text(), text: 42 }))
check('an id is required', !isBoardItem({ ...text(), id: '' }))

/* ---------- moving, resizing, turning ---------- */

const moved = moveBoardItem({ ...text(), x: 100, y: 100 }, 40, -20)
check('a drag moves in board pixels', moved.x === 140 && moved.y === 80)
/* The edge is hard while the finger is down: nothing hangs over it. */
const farLeft = moveBoardItem({ ...text(), x: 10, y: 10 }, -9999, -9999)
check('a drag stops exactly at the edge', farLeft.x === 0 && farLeft.y === 0, `${farLeft.x}, ${farLeft.y}`)
const farRight = moveBoardItem({ ...text(), x: 0, y: 0 }, 99999, 99999)
check(
  'a drag stops at the far edge',
  farRight.x === BOARD_WIDTH - farRight.w && farRight.y === BOARD_HEIGHT - farRight.h,
  `${farRight.x}, ${farRight.y}`,
)
check('a small drag near the edge is not snapped', moveBoardItem({ ...text(), x: 40, y: 40 }, 5, 5).x === 45)

/* ---------- the magnetic pull to the edges ---------- */

const nearLeft = snapBoardItem({ ...text(), x: 5, y: 300 })
check('an item a few pixels from the edge lands on 0', nearLeft.x === 0, String(nearLeft.x))
check('an item far from the edge stays put', snapBoardItem({ ...text(), x: 200, y: 300 }).x === 200)
const nearCenter = snapBoardItem({ ...text(), x: (BOARD_WIDTH - text().w) / 2 + 3, y: 200 })
check(
  'an item near the middle is pulled to the middle',
  nearCenter.x === (BOARD_WIDTH - text().w) / 2,
  String(nearCenter.x),
)
const nearRight = snapBoardItem({ ...text(), x: BOARD_WIDTH - text().w - 4, y: 200 })
check('an item near the far edge lands flush', nearRight.x === BOARD_WIDTH - nearRight.w)
const neighbour = { ...text('n'), x: 600, y: 200 }
check(
  'an item snaps to a neighbour edge',
  snapBoardItem({ ...text('m'), x: 603, y: 500 }, [neighbour]).x === 600,
)
check(
  'a snap never pushes an item outside',
  snapBoardItem({ ...text(), x: BOARD_WIDTH - text().w + 2, y: 10 }).x + text().w <= BOARD_WIDTH,
)
const filled = snapBoardBox({ ...text(), x: 0, y: 0, w: BOARD_WIDTH - 6, h: 400 })
check('a resize can fill the board edge to edge', filled.w === BOARD_WIDTH, String(filled.w))
check('a resize snaps the height too', snapBoardBox({ ...text(), x: 0, y: 0, w: 300, h: BOARD_HEIGHT - 5 }).h === BOARD_HEIGHT)
check('a box far from an edge is not snapped', snapBoardBox({ ...text(), x: 0, y: 0, w: 300, h: 400 }).w === 300)
check('the snap distance is a few board pixels', BOARD_SNAP > 0 && BOARD_SNAP <= 24)

/* Letting go puts the whole thing back inside, if it fits. */
const settled = settleBoardItem({ ...text(), x: -200, y: -150 })
check('a released item is fully inside', settled.x === 0 && settled.y === 0, `${settled.x}, ${settled.y}`)
const settledFar = settleBoardItem({ ...text(), x: 99999, y: 99999 })
check(
  'a released item stops at the far corner',
  settledFar.x === BOARD_WIDTH - settledFar.w && settledFar.y === BOARD_HEIGHT - settledFar.h,
  `${settledFar.x}, ${settledFar.y}`,
)
const huge = settleBoardItem({ ...text(), w: BOARD_WIDTH + 400, h: BOARD_HEIGHT + 200, x: 900, y: 700 })
check(
  'an item wider than the board is cut to the board',
  huge.w === BOARD_WIDTH && huge.h === BOARD_HEIGHT && huge.x === 0 && huge.y === 0,
  `${huge.w}x${huge.h}`,
)
check('a settled item stays put', settleBoardItem(settled).x === settled.x && settleBoardItem(settled).y === settled.y)
const alreadyFine = [{ ...text('fine'), x: 100, y: 100 }]
const untouched = settleBoard(alreadyFine)
check('a board already inside is not touched', untouched.items === alreadyFine && untouched.moved.length === 0)
const insideItem = { ...text('ok'), x: 200, y: 200 }
const repaired = settleBoard([{ ...text('left'), x: -400, y: 50 }, insideItem])
check(
  'a repair moves only what is outside',
  repaired.moved.length === 1 && repaired.items[1] === insideItem,
  String(repaired.moved.length),
)
check('a repair keeps every item', repaired.items.length === 2)
check(
  'a repair brings an item inside',
  repaired.items.every((item) => item.x >= 0 && item.y >= 0 && item.x + item.w <= BOARD_WIDTH),
)
check('the notice names one picture', movedInLabel([image()]) === 'En bild flyttades in i tavlan.', movedInLabel([image()]))
check('the notice names one text', movedInLabel([text()]) === 'En text flyttades in i tavlan.')
check('the notice counts two pictures', movedInLabel([image('a'), image('b')]) === '2 bilder flyttades in i tavlan.')
check('the notice counts mixed things', movedInLabel([image(), text()]) === '2 saker flyttades in i tavlan.')
check('an empty repair says nothing', movedInLabel([]) === '')
check('a resize keeps the new box', resizeBoardItem(text(), 600, 300).w === 600)
check('a resize cannot go below the minimum', resizeBoardItem(text(), 2, 2).w >= 48)
check('a turn is kept', turnBoardItem(text(), 12).rotation === 12)
check('a turn over half a circle turns back', turnBoardItem(text(), 190).rotation === -170)
check('a turn below zero comes back', turnBoardItem(text(), -190).rotation === 170)
check('a tiny turn snaps straight', snapRotation(2) === 0)
check('a real turn is kept', snapRotation(7) === 7)
check('a clamp leaves a good item alone', clampBoardItem(text()).x === text().x)

/* ---------- stacking ---------- */

const stack = [text('one'), text('two'), text('three')]
check('raising moves the item last', raiseBoardItem(stack, 'one').at(-1)?.id === 'one')
check('raising keeps every item', raiseBoardItem(stack, 'one').length === 3)
check('raising an unknown id changes nothing', raiseBoardItem(stack, 'nope') === stack)

/* ---------- pictures ---------- */

const wide = imageBox(1600, 800)
check('a wide picture keeps its shape', Math.abs(wide.w / wide.h - 2) < 0.01, `${wide.w}x${wide.h}`)
check('a picture is capped at 380 px', wide.w <= 380 && wide.h <= 380)
check('a tall picture keeps its shape', imageBox(600, 1800).h <= 380)
check('a broken picture still gets a box', imageBox(0, 0).w === 380)
check('one picture counts its bytes', boardImageChars([image()]) === PIC.length)
check('text counts nothing', boardImageChars([text()]) === 0)

/* ---------- saving and merging ---------- */

const blank = emptyState()
check('a new state has an empty board', Array.isArray(blank.board) && blank.board.length === 0)
check('a new state has a board stamp', blank.boardAt === 0)
check('an empty board passes validation', isValidState(blank))

const oneItem = { ...blank, board: [text()], boardAt: 100 }
check('a board passes validation', isValidState(oneItem))
check(
  'a board with a duplicate id fails validation',
  !isValidState({ ...blank, board: [text('x'), text('x')], boardAt: 100 }),
)
check(
  'a board with a broken item fails validation',
  !isValidState({ ...blank, board: [{ ...text(), w: 3 }], boardAt: 100 }),
)
check('a board stamp must be a number', !isValidState({ ...blank, board: [], boardAt: 'sent' }))

/* A room saved before the board existed opens with an empty board, not a hole. */
const old = { ...blank } as Record<string, unknown>
delete old.board
delete old.boardAt
const opened = normalizeState(old as never)
check('an old room opens with an empty board', Array.isArray(opened.board) && opened.board.length === 0)
check('an old room gets a zero stamp', opened.boardAt === 0)

/* The whole board wins or loses together. */
const deviceA = { ...blank, board: [text('a')], boardAt: 200 }
const deviceB = { ...blank, board: [text('a'), text('b')], boardAt: 300 }
const merged = mergeStates(deviceA, deviceB)
check('the newer board wins', merged.board?.length === 2)
check('the board keeps the newer stamp', merged.boardAt === 300)
check('the older board does not come back', mergeStates(deviceB, deviceA).board?.length === 2)

/* A push that does not touch the board carries nothing, so it cannot overwrite
   a board that another device just changed. */
const remote = { ...blank, board: [text()], boardAt: 500 }
const quiet = deltaState({ ...blank, board: [text()], boardAt: 500 }, remote)
check('an unchanged board is not sent', (quiet.board ?? []).length === 0 && quiet.boardAt === 0)
const changed = deltaState({ ...blank, board: [text(), image()], boardAt: 600 }, remote)
check('a changed board is sent', changed.board?.length === 2)
check('a changed board carries its stamp', changed.boardAt === 600)

/* Offline first: the board is in the state that is written to the device, so a
   reload without a network keeps it. */
const roundTrip = JSON.parse(JSON.stringify(oneItem))
check('a saved board survives a JSON round trip', isValidState(roundTrip))
check('the items come back in order', roundTrip.board[0].id === text().id)

/* ---------- the grid ---------- */

check('the default grid is off', DEFAULT_BOARD_GRID.on === false)
check('the default grid covers the whole board', DEFAULT_BOARD_GRID.area === 'all')
check('a 3x2 grid is valid', isBoardGrid({ on: true, cols: 3, rows: 2, area: 'all' }))
check('zero columns are refused', !isBoardGrid({ on: true, cols: 0, rows: 2, area: 'all' }))
check('seven columns are refused', !isBoardGrid({ on: true, cols: 7, rows: 2, area: 'all' }))
check('an unknown area is refused', !isBoardGrid({ on: true, cols: 3, rows: 2, area: 'mitten' }))
check('a grid without on is refused', !isBoardGrid({ cols: 3, rows: 2, area: 'all' }))
check(
  'a quarter is a fourth of the board',
  gridAreaRect('tl').w === BOARD_WIDTH / 2 && gridAreaRect('br').h === BOARD_HEIGHT / 2,
)
check(
  'the right half starts in the middle',
  gridAreaRect('right').x === BOARD_WIDTH / 2 &&
    gridAreaRect('bottom').y === BOARD_HEIGHT / 2,
)

const threeByTwo = { on: true, cols: 3, rows: 2, area: 'all' as const }
const cells = gridCells(threeByTwo)
check('3x2 has six frames', cells.length === 6, String(cells.length))
check(
  'the frames cover the board edge to edge',
  cells[0].x === 0 &&
    cells[0].y === 0 &&
    cells[2].x + cells[2].w === BOARD_WIDTH &&
    cells[5].y + cells[5].h === BOARD_HEIGHT,
)
check('every frame has the same size', cells.every((cell) => cell.w === BOARD_WIDTH / 3))
check(
  'a half grid keeps the chosen number of frames',
  gridCells({ ...threeByTwo, area: 'left' }).length === 6,
)
check(
  'a quarter grid fills its own quarter',
  (() => {
    const quarter = gridCells({ ...threeByTwo, area: 'br' })
    return quarter[0].x === BOARD_WIDTH / 2 && quarter.at(-1)!.y + quarter.at(-1)!.h === BOARD_HEIGHT
  })(),
)
const picked = gridCellAt(threeByTwo, BOARD_WIDTH / 2 + 5, BOARD_HEIGHT / 2 + 5)
check('a point picks its frame', picked?.col === 1 && picked?.row === 1, JSON.stringify(picked))
check(
  'a point outside the chosen area picks nothing',
  gridCellAt({ ...threeByTwo, area: 'tl' }, BOARD_WIDTH * 0.75, 10) === null,
)
check('a tap at the far edge picks the last frame', gridCellAt(threeByTwo, BOARD_WIDTH - 1, 2)?.col === 2)
const cell = cellBox(picked!)
check('a frame is a whole number of pixels', Number.isInteger(cell.x) && Number.isInteger(cell.w))
check(
  'a thing placed in a frame stays inside it',
  cell.x === BOARD_WIDTH / 3 && cell.w === BOARD_WIDTH / 3 && cell.y + cell.h <= BOARD_HEIGHT,
)

/* ---------- the wide board fits the window ---------- */

/* The surface inside the page is a little smaller than the window: 1280 × 800
   and 1440 × 900 are the two sizes the owner sees, and 900 × 500 is a small
   laptop. All three must show the whole board at once. */
const surfaces: Array<[number, number]> = [
  [1256, 600],
  [1408, 700],
  [900, 500],
]

check(
  'the whole board fits a 1280 px window',
  boardFitsAt(boardFitScale(1256, 600), 1256, 600),
  boardFitScale(1256, 600).toFixed(3),
)
check(
  'the whole board fits a 1440 px window',
  boardFitsAt(boardFitScale(1408, 700), 1408, 700),
  boardFitScale(1408, 700).toFixed(3),
)
check(
  'every surface size shows the whole board',
  surfaces.every(([width, height]) => boardFitsAt(boardFitScale(width, height), width, height)),
)
check(
  'the fitted board is at most the authored size',
  boardFitScale(4000, 3000) === 1,
  String(boardFitScale(4000, 3000)),
)
check('a surface without a size gets no scale', boardFitScale(0, 0) === 0)

const fitted = boardFitView(1256, 600)
const fittedBox = {
  x: fitted.tx,
  y: fitted.ty,
  w: BOARD_WIDTH * fitted.scale,
  h: BOARD_HEIGHT * fitted.scale,
}
check(
  'a fitted board is centred in the surface',
  Math.abs(fittedBox.x - (1256 - fittedBox.w) / 2) < 0.001 &&
    Math.abs(fittedBox.y - (600 - fittedBox.h) / 2) < 0.001,
  `${fittedBox.x.toFixed(1)}, ${fittedBox.y.toFixed(1)}`,
)
check(
  'a fitted board lies inside its surface with air around it',
  fittedBox.x > 0 && fittedBox.y > 0 && fittedBox.x + fittedBox.w < 1256 && fittedBox.y + fittedBox.h < 600,
  `${Math.round(fittedBox.w)}x${Math.round(fittedBox.h)}`,
)
check(
  'zooming in means the whole board no longer fits',
  !boardFitsAt(fitted.scale * 1.6, 1256, 600),
  (fitted.scale * 1.6).toFixed(3),
)

/* A 3×2 grid is drawn from the board, so no frame lies outside the edge, and
   every frame is seen when Passa shows the whole board. */
const deskCells = gridCells(threeByTwo)
const deskBoxes = deskCells.map((cell) => cellBox(cell))
check(
  'a 3x2 grid on the wide board lies inside its edge',
  deskBoxes.every((box) => insideFrame(box, BOARD_DESKTOP)),
)
check(
  'every frame of a 3x2 grid is seen when the board is fitted',
  deskBoxes.every(
    (box) =>
      fitted.tx + box.x * fitted.scale >= -0.001 &&
      fitted.ty + box.y * fitted.scale >= -0.001 &&
      fitted.tx + (box.x + box.w) * fitted.scale <= 1256 + 0.001 &&
      fitted.ty + (box.y + box.h) * fitted.scale <= 600 + 0.001,
  ),
  `${deskBoxes.length}`,
)
check(
  'a frame fills a third of the wide board',
  deskBoxes[0].w === BOARD_WIDTH / 3 && deskBoxes[5].h === BOARD_HEIGHT / 2,
  `${deskBoxes[0].w}x${deskBoxes[5].h}`,
)
const everyGrid = (() => {
  for (let cols = 1; cols <= MAX_GRID_SIDE; cols += 1) {
    for (let rows = 1; rows <= MAX_GRID_SIDE; rows += 1) {
      for (const area of BOARD_GRID_AREAS) {
        for (const frame of [BOARD_DESKTOP, BOARD_PHONE]) {
          const rowsOfCells = gridCells({ on: true, cols, rows, area }, frame)
          if (rowsOfCells.length !== cols * rows) return false
          if (!rowsOfCells.every((cell) => insideFrame(cellBox(cell), frame))) return false
        }
      }
    }
  }
  return true
})()
check('every grid size and area lies inside the board', everyGrid)

/* A new thing lands inside the board at every corner and with every offset. */
const corners = [
  { x: 0, y: 0 },
  { x: BOARD_WIDTH, y: 0 },
  { x: 0, y: BOARD_HEIGHT },
  { x: BOARD_WIDTH, y: BOARD_HEIGHT },
]
check(
  'a text card made at any corner stays inside the wide board',
  corners.every((corner) => insideFrame(placeBoardItem(text('p'), corner, 0), BOARD_DESKTOP)),
)
check(
  'a picture made near the bottom corner is pulled inside',
  insideFrame(
    placeBoardItem({ ...image('big'), ...imageBox(3000, 1500) }, corners[3], 0),
    BOARD_DESKTOP,
  ),
)
check(
  'the count offset never pushes a picture outside',
  [0, 1, 2, 3, 4, 5].every((count) =>
    insideFrame(
      placeBoardItem({ ...image(), ...imageBox(2400, 2400) }, corners[3], count),
      BOARD_DESKTOP,
    ),
  ),
)
check(
  'a picture made at the very middle is not moved',
  placeBoardItem(
    { ...image(), ...imageBox(800, 600) },
    { x: BOARD_WIDTH / 2, y: BOARD_HEIGHT / 2 },
    4,
  ).x > 0,
)

/* ---------- the phone board ---------- */

check('a phone gets the small board', boardFrameFor(390) === BOARD_PHONE)
check('the phone board is portrait', BOARD_PHONE.w < BOARD_PHONE.h, `${BOARD_PHONE.w}x${BOARD_PHONE.h}`)
check('a wide screen keeps the big board', boardFrameFor(1024) === BOARD_DESKTOP)
check('the phone board ends at 620 px', boardFrameFor(BOARD_PHONE_WIDTH) === BOARD_PHONE)
check('621 px is already the big board', boardFrameFor(621) === BOARD_DESKTOP)
check('the phone frame is known as the phone frame', isPhoneFrame(BOARD_PHONE))
check('the big board is not the phone frame', !isPhoneFrame(BOARD_DESKTOP))

const wideImage = clampBoardItem({ ...image(), x: 2200, y: 1500 }, BOARD_PHONE)
check(
  'a picture saved on a wide screen is pulled inside the phone board',
  wideImage.x + wideImage.w <= BOARD_PHONE.w && wideImage.y + wideImage.h <= BOARD_PHONE.h,
  `${wideImage.x},${wideImage.y} ${wideImage.w}x${wideImage.h}`,
)
const wideText = clampBoardItem({ ...text(), x: -40, y: 2400 }, BOARD_PHONE)
check(
  'a text saved outside the phone board lands on its edge',
  wideText.x === 0 && wideText.y + wideText.h === BOARD_PHONE.h,
  `${wideText.x},${wideText.y}`,
)
const repairedPhone = settleBoard(
  [
    { ...image(), x: 2100, y: 100, w: 400, h: 300 },
    { ...text(), x: 1900, y: 1300 },
  ],
  BOARD_PHONE,
)
check(
  'opening a wide board on a phone repairs every thing',
  repairedPhone.moved.length === 2 &&
    repairedPhone.items.every(
      (item) =>
        item.x >= 0 &&
        item.y >= 0 &&
        item.x + item.w <= BOARD_PHONE.w &&
        item.y + item.h <= BOARD_PHONE.h,
    ),
  `${repairedPhone.moved.length}`,
)
check('the repair says what happened', movedInLabel(repairedPhone.moved).endsWith('flyttades in i tavlan.'))

const phoneSnap = snapBoardItem({ ...image(), x: BOARD_PHONE.w - image().w - 4, y: 600 }, [], BOARD_SNAP, BOARD_PHONE)
check(
  'snapping still reaches the phone edge',
  phoneSnap.x + phoneSnap.w === BOARD_PHONE.w,
  `${phoneSnap.x}`,
)
const phoneFill = snapBoardBox(
  { ...text(), x: 0, y: 0, w: BOARD_PHONE.w - 6, h: BOARD_PHONE.h - 5 },
  [],
  BOARD_SNAP,
  BOARD_PHONE,
)
check(
  'a thing can fill the phone board edge to edge',
  phoneFill.w === BOARD_PHONE.w && phoneFill.h === BOARD_PHONE.h,
  `${phoneFill.w}x${phoneFill.h}`,
)

const phoneCells = gridCells(threeByTwo, BOARD_PHONE)
check(
  'the phone grid covers the phone board, not the wide one',
  phoneCells.length === 6 &&
    phoneCells[0].x === 0 &&
    phoneCells[0].y === 0 &&
    phoneCells[2].x + phoneCells[2].w === BOARD_PHONE.w &&
    phoneCells[5].y + phoneCells[5].h === BOARD_PHONE.h,
)
check(
  'every phone frame fits the screen',
  phoneCells.every((cell) => cell.x + cell.w <= BOARD_PHONE.w && cell.y + cell.h <= BOARD_PHONE.h),
)
check(
  'a tap in the last phone frame picks it',
  gridCellAt(threeByTwo, BOARD_PHONE.w - 1, BOARD_PHONE.h - 1, BOARD_PHONE)?.col === 2,
)
check(
  'a point outside the phone board picks nothing',
  gridCellAt(threeByTwo, BOARD_PHONE.w + 20, 40, BOARD_PHONE) === null,
)
const phoneBox = cellBox(phoneCells[5])
check(
  'a picture in a phone frame stays inside the board',
  phoneBox.x >= 0 && phoneBox.y >= 0 &&
    phoneBox.x + phoneBox.w <= BOARD_PHONE.w &&
    phoneBox.y + phoneBox.h <= BOARD_PHONE.h,
  `${phoneBox.x},${phoneBox.y} ${phoneBox.w}x${phoneBox.h}`,
)

const phoneNew = newBoardItem('image', 'n1', 0, BOARD_PHONE)
check(
  'a new thing starts in the middle of the phone board',
  phoneNew.x > 0 && phoneNew.y > 0 &&
    phoneNew.x + phoneNew.w <= BOARD_PHONE.w &&
    phoneNew.y + phoneNew.h <= BOARD_PHONE.h,
  `${phoneNew.x},${phoneNew.y}`,
)
const phoneMoved = moveBoardItem({ ...image(), x: 10, y: 10 }, -200, -200, BOARD_PHONE)
check('a drag on the phone stops at the corner', phoneMoved.x === 0 && phoneMoved.y === 0)
const phoneQuarter = gridCells({ ...threeByTwo, area: 'br' }, BOARD_PHONE)
check(
  'a quarter grid on the phone still lies inside it',
  phoneQuarter.every(
    (cell) =>
      cell.x + cell.w <= BOARD_PHONE.w + 0.001 && cell.y + cell.h <= BOARD_PHONE.h + 0.001,
  ) &&
    phoneQuarter[0].x === BOARD_PHONE.w / 2,
)

/* ---------- the grid is saved with the board ---------- */

const gridState = {
  ...blank,
  grid: { on: true, cols: 3, rows: 2, area: 'left' as const },
  gridAt: 50,
}
check('a state with a grid passes validation', isValidState(gridState))
check(
  'a broken grid fails validation',
  !isValidState({ ...gridState, grid: { on: true, cols: 0, rows: 2, area: 'left' } }),
)
check('a grid stamp must be a number', !isValidState({ ...gridState, gridAt: 'nu' }))
const gridA = { ...blank, grid: { on: true, cols: 3, rows: 2, area: 'left' as const }, gridAt: 100 }
const gridB = { ...blank, grid: { on: true, cols: 2, rows: 2, area: 'all' as const }, gridAt: 200 }
check('the newer grid wins', mergeStates(gridA, gridB).grid?.cols === 2)
check('the older grid does not come back', mergeStates(gridB, gridA).grid?.cols === 2)
check('the grid keeps the newer stamp', mergeStates(gridA, gridB).gridAt === 200)
check('an unchanged grid is not sent', deltaState(gridB, gridB).gridAt === 0)
const changedGrid = deltaState(gridA, gridB)
check('a changed grid is sent', changedGrid.grid?.area === 'left' && changedGrid.gridAt === 100)
const oldGrid = { ...blank } as Record<string, unknown>
delete oldGrid.grid
delete oldGrid.gridAt
const openedGrid = normalizeState(oldGrid as never)
check('an old room gets a grid that is off', openedGrid.grid?.on === false)
check('an old room gets a zero grid stamp', openedGrid.gridAt === 0)
check('the grid survives a JSON round trip', JSON.parse(JSON.stringify(gridState)).grid.cols === 3)

/* ---------- several grids on the board ---------- */

/* A grid is its own thing now: a box on the board with its own frames. The
   place in the sheet decides where it starts, and it can then be moved and
   resized like a picture. */
/* A new grid is the grid the board had before several existed: it covers the
   whole board, so 3 × 2 gives six large frames and never six small ones. */
const wholeGrid = newBoardGrid('g1', 3, 2)
const smallRight = smallBoardGrid('g2', 2, 2, 'br')
check('a grid is a valid thing on the board', isBoardGridItem(wholeGrid))
check(
  'a new grid covers the whole board',
  wholeGrid.x === 0 &&
    wholeGrid.y === 0 &&
    wholeGrid.w === BOARD_WIDTH &&
    wholeGrid.h === BOARD_HEIGHT,
  `${wholeGrid.w}x${wholeGrid.h}`,
)
check(
  'a new 3x2 grid has the old frame size',
  wholeGrid.w / wholeGrid.cols === 800 && wholeGrid.h / wholeGrid.rows === 800,
  `${wholeGrid.w / wholeGrid.cols}x${wholeGrid.h / wholeGrid.rows}`,
)
check(
  'a new grid on the phone covers the phone board',
  (() => {
    const phone = newBoardGrid('pg', 3, 2, BOARD_PHONE)
    return phone.w === BOARD_PHONE.w && phone.h === BOARD_PHONE.h && insideFrame(phone, BOARD_PHONE)
  })(),
)
check(
  'a small grid is its own choice and covers a part',
  smallRight.x === BOARD_WIDTH / 2 &&
    smallRight.y === BOARD_HEIGHT / 2 &&
    smallRight.w === BOARD_WIDTH / 2 &&
    smallRight.h === BOARD_HEIGHT / 2 &&
    !gridFillsBoard(smallRight),
  `${smallRight.x},${smallRight.y} ${smallRight.w}x${smallRight.h}`,
)
check('a grid with zero columns is refused', !isBoardGridItem({ ...wholeGrid, cols: 0 }))
check('a grid without an id is refused', !isBoardGridItem({ ...wholeGrid, id: '' }))
check(
  'a grid smaller than the minimum is refused',
  !isBoardGridItem({ ...wholeGrid, w: MIN_GRID_SIZE - 1 }),
)
check('the whole board grid is valid', isBoardGridItem(newBoardGrid('g3', 4, 3)))
check(
  'the nine places all lie inside both boards',
  BOARD_GRID_PAD.every(({ area }) =>
    [BOARD_DESKTOP, BOARD_PHONE].every((frame) =>
      insideFrame(smallBoardGrid(`p-${area}`, 2, 2, area, frame), frame),
    ),
  ),
)
check(
  'a 4x3 grid covers the whole board edge to edge',
  (() => {
    const whole = newBoardGrid('g4', 4, 3)
    return whole.x === 0 && whole.y === 0 && whole.w === BOARD_WIDTH && whole.h === BOARD_HEIGHT
  })(),
)
check(
  'a place moves a small grid and keeps its size',
  (() => {
    const moved = moveBoardGridTo(smallRight, 't1')
    return (
      moved.w === smallRight.w &&
      moved.h === smallRight.h &&
      moved.x === 0 &&
      Math.abs(moved.y) < 1
    )
  })(),
)
check(
  'a place does not shrink a grid',
  moveBoardGridTo(smallRight, 'm1').w === smallRight.w,
)
check(
  'a grid that fills the board has nowhere to go',
  gridFillsBoard(wholeGrid) && moveBoardGridTo(wholeGrid, 'b3').x === 0,
)
check('a small grid does not fill the board', !gridFillsBoard(smallRight))

/* One flow in the sheet: size, frames and place make the grid, and the button
   always has a choice, so it can always be pressed. */
check(
  'the sheet starts on the old grid: whole board, 3x2, middle',
  DEFAULT_GRID_COVERAGE === 'whole' && DEFAULT_GRID_AREA === 'm2',
)
check(
  'the default press makes a whole 3x2 grid with large frames',
  (() => {
    const grid = sizedBoardGrid('d1', 3, 2)
    return (
      grid.x === 0 &&
      grid.y === 0 &&
      grid.w === BOARD_WIDTH &&
      grid.h === BOARD_HEIGHT &&
      grid.w / grid.cols === 800 &&
      grid.h / grid.rows === 800
    )
  })(),
  (() => {
    const grid = sizedBoardGrid('d1', 3, 2)
    return `${grid.w}x${grid.h}`
  })(),
)
check(
  'Hela tavlan ignores the place',
  ([
    't1',
    'm2',
    'b3',
  ] as const).every((area) => {
    const grid = sizedBoardGrid(`w-${area}`, 3, 2, 'whole', area)
    return grid.x === 0 && grid.y === 0 && grid.w === BOARD_WIDTH
  }),
)
check(
  'Halva tavlan covers half the area with the board shape',
  (() => {
    const grid = sizedBoardGrid('h1', 3, 2, 'half', 'm2')
    return (
      gridCoverageScale('half') === Math.SQRT1_2 &&
      grid.w === Math.round(BOARD_WIDTH * Math.SQRT1_2) &&
      grid.w * grid.h < BOARD_WIDTH * BOARD_HEIGHT * 0.51 &&
      grid.w * grid.h > BOARD_WIDTH * BOARD_HEIGHT * 0.49 &&
      Math.abs(grid.w / grid.cols - grid.h / grid.rows) < 2 &&
      insideFrame(grid, BOARD_DESKTOP)
    )
  })(),
)
check(
  'Liten covers one ninth in the chosen place',
  (() => {
    const grid = sizedBoardGrid('s1', 2, 2, 'small', 'b3')
    const rect = gridAreaRect('b3')
    return (
      Math.abs(grid.x - rect.x) < 1 &&
      Math.abs(grid.y - rect.y) < 1 &&
      Math.abs(grid.w - rect.w) < 1 &&
      Math.abs(grid.h - rect.h) < 1 &&
      grid.w === Math.round(BOARD_WIDTH / 3) &&
      grid.h === Math.round(BOARD_HEIGHT / 3)
    )
  })(),
)
check(
  'every place holds a small grid in both frames',
  BOARD_GRID_PAD.every(({ area }) =>
    [BOARD_DESKTOP, BOARD_PHONE].every((frame) =>
      insideFrame(sizedBoardGrid(`q-${area}`, 2, 2, 'small', area, frame), frame),
    ),
  ),
)
check(
  'a small grid reads back as Liten in its place',
  (() => {
    const grid = sizedBoardGrid('r1', 2, 2, 'small', 't1')
    return boardGridCoverage(grid) === 'small' && boardGridPlace(grid) === 't1'
  })(),
)
check(
  'a half grid reads back as Halva tavlan',
  boardGridCoverage(sizedBoardGrid('r2', 3, 2, 'half', 'm2')) === 'half',
)
check(
  'a whole grid reads back as Hela tavlan without a place',
  boardGridCoverage(sizedBoardGrid('r3', 4, 3)) === 'whole' &&
    boardGridPlace(sizedBoardGrid('r3', 4, 3)) === 'all',
)
check(
  'the list says the size and the place with words',
  gridCoverageLabel('whole') === 'Hela tavlan' &&
    gridCoverageLabel('half') === 'Halva tavlan' &&
    gridCoverageLabel('small') === 'Liten' &&
    BOARD_GRID_COVERAGES.length === 3,
)
check(
  'the default grid stays inside the phone board',
  insideFrame(sizedBoardGrid('p1', 3, 2, 'whole', 'm2', BOARD_PHONE), BOARD_PHONE) &&
    insideFrame(sizedBoardGrid('p2', 2, 2, 'half', 'b3', BOARD_PHONE), BOARD_PHONE),
)

const topCells = gridCellsOf(wholeGrid)
check('a 3x2 grid has six frames', topCells.length === 6, String(topCells.length))
check(
  'every frame of a grid stays inside the grid',
  topCells.every(
    (cell) =>
      cell.x >= wholeGrid.x - 0.001 &&
      cell.y >= wholeGrid.y - 0.001 &&
      cell.x + cell.w <= wholeGrid.x + wholeGrid.w + 0.001 &&
      cell.y + cell.h <= wholeGrid.y + wholeGrid.h + 0.001,
  ),
)
check(
  'a point picks the frame of its grid',
  gridCellIn(wholeGrid, 10, 10)?.col === 0 &&
    gridCellIn(wholeGrid, BOARD_WIDTH - 1, BOARD_HEIGHT - 1)?.row === 1,
)
check('a point outside a grid picks nothing', gridCellIn(smallRight, 10, 10) === null)
check(
  'the topmost grid owns a point they share',
  gridsCellAt([wholeGrid, { ...wholeGrid, id: 'g9' }], 10, 10)?.grid.id === 'g9',
)
check('a point outside every grid picks nothing', gridsCellAt([smallRight], 5, 5) === null)

/* A thing dropped in a frame pulls the last pixels onto the frame's edge. */
const gridBox = { id: 'snap', cols: 2, rows: 2, x: 1000, y: 400, w: 800, h: 600 }
const nearCorner = { ...text('s1'), x: gridBox.x + 6, y: gridBox.y + 5, w: 120, h: 80 }
const snappedIn = snapItemToGrids(nearCorner, [gridBox], BOARD_SNAP)
check(
  'a thing near a frame edge snaps to it',
  snappedIn.x === gridBox.x && snappedIn.y === gridBox.y,
  `${snappedIn.x},${snappedIn.y}`,
)
const farInFrame = { ...text('s2'), x: gridBox.x + 60, y: gridBox.y + 60, w: 120, h: 80 }
check(
  'a thing in the middle of a frame is not pulled',
  snapItemToGrids(farInFrame, [gridBox], BOARD_SNAP).x === farInFrame.x,
)
const outsideFrame = { ...text('s3'), x: 100, y: 100, w: 120, h: 80 }
check(
  'a thing outside every frame is not pulled',
  snapItemToGrids(outsideFrame, [gridBox], BOARD_SNAP).x === 100,
)
const sizeNearEdge = { ...text('s4'), x: gridBox.x, y: gridBox.y, w: 390, h: 290 }
const resizedIn = snapBoxToGrids(sizeNearEdge, [gridBox], BOARD_SNAP)
check(
  'a resize snaps its right and bottom edge to the frame',
  resizedIn.w === 400 && resizedIn.h === 300,
  `${resizedIn.w}x${resizedIn.h}`,
)
check(
  'the board edge still pulls when a grid is present',
  (() => {
    const item = { ...text('s5'), x: BOARD_WIDTH - 124, y: 10, w: 120, h: 80 }
    const boardSnapped = snapBoardItem(item, [], BOARD_SNAP)
    return snapItemToGrids(boardSnapped, [gridBox], BOARD_SNAP).x + 120 === BOARD_WIDTH
  })(),
)

/* A grid carries the things in its frames when it moves. */
const inFrame = { ...text('m1'), x: gridBox.x + 100, y: gridBox.y + 100, w: 120, h: 80 }
const outFrame = { ...text('m2'), x: 40, y: 40, w: 120, h: 80 }
check('only the things in the frames follow', gridFollowers(gridBox, [inFrame, outFrame]).join() === 'm1')
const carried = moveGridWithItems(gridBox, [inFrame, outFrame], 100, 50)
check(
  'the grid moves by the drag',
  carried.grid.x === gridBox.x + 100 && carried.grid.y === gridBox.y + 50,
  `${carried.grid.x},${carried.grid.y}`,
)
check(
  'the thing in the frame follows the grid',
  carried.items[0].x === inFrame.x + 100 && carried.items[0].y === inFrame.y + 50,
)
check('the thing outside stays where it is', carried.items[1].x === outFrame.x)
const stopped = moveGridWithItems(
  { ...gridBox, x: 1600 },
  [{ ...inFrame, x: 1700 }],
  2000,
  0,
)
check(
  'a grid that stops at the board edge takes the things only as far as it goes',
  stopped.grid.x === BOARD_WIDTH - gridBox.w && stopped.items[0].x === 1700 + (BOARD_WIDTH - gridBox.w - 1600),
  `${stopped.grid.x}, ${stopped.items[0].x}`,
)
check(
  'a grid saved on a wide board is pulled inside the phone board',
  insideFrame(
    settleBoardGrids([{ ...gridBox, x: 1600, y: 1000 }], BOARD_PHONE).grids[0],
    BOARD_PHONE,
  ),
)

/* A board saved with one grid opens with the same grid, and a board without a
   grid is unchanged. */
const legacyGrid = { on: true, cols: 3, rows: 2, area: 'br' as const }
const migrated = gridsFromLegacy(legacyGrid)
check('an old grid becomes one grid', migrated.length === 1, String(migrated.length))
check(
  'the old grid keeps its place and size',
  migrated[0].x === BOARD_WIDTH / 2 &&
    migrated[0].y === BOARD_HEIGHT / 2 &&
    migrated[0].w === BOARD_WIDTH / 2 &&
    migrated[0].h === BOARD_HEIGHT / 2,
  `${migrated[0].x},${migrated[0].y} ${migrated[0].w}x${migrated[0].h}`,
)
check('the old grid keeps its frames', migrated[0].cols === 3 && migrated[0].rows === 2)
check('the migrated grid has a stable id', migrated[0].id === LEGACY_GRID_ID)
check('an old grid that was off gives no grids', gridsFromLegacy({ ...legacyGrid, on: false }).length === 0)
check('a missing legacy grid gives no grids', gridsFromLegacy(undefined).length === 0)
check(
  'a saved list is read as it is',
  readGrids([{ ...gridBox }], legacyGrid).length === 1,
)
check(
  'an empty saved list stays empty, even with an old grid',
  readGrids([], legacyGrid).length === 0,
)
check(
  'a broken row in the saved list is dropped',
  readGrids([{ ...gridBox }, { ...gridBox, id: '' }], undefined).length === 1,
)

/* A room saved before this version has no `grids` field at all, only the one
   `grid`. An empty list means "no grids" and is kept as it is. */
const oldBoard = { ...blank, grid: legacyGrid, gridAt: 70 } as Record<string, unknown>
delete oldBoard.grids
delete oldBoard.gridsAt
const openedOldBoard = normalizeState(oldBoard as never)
check('an old board opens with its grid', openedOldBoard.grids?.length === 1)
check(
  'the opened grid has the same frames',
  openedOldBoard.grids?.[0].cols === 3 && openedOldBoard.grids?.[0].rows === 2,
)
check('a board without a grid opens with none', normalizeState({ ...blank }).grids?.length === 0)

/* ---------- several grids are saved and read back ---------- */
const twoGrids = {
  ...blank,
  grids: [wholeGrid, smallRight],
  gridsAt: 300,
}
check('a state with two grids passes validation', isValidState(twoGrids))
check(
  'a grid with a bad size fails validation',
  !isValidState({ ...twoGrids, grids: [{ ...wholeGrid, cols: 0 }] }),
)
check(
  'too many grids fail validation',
  !isValidState({
    ...twoGrids,
    grids: Array.from({ length: MAX_BOARD_GRIDS + 1 }, (_, index) => ({
      ...wholeGrid,
      id: `many-${index}`,
    })),
  }),
)
check('a grid list stamp must be a number', !isValidState({ ...twoGrids, gridsAt: 'nu' }))
const gridListA = { ...blank, grids: [wholeGrid], gridsAt: 400 }
const gridListB = { ...blank, grids: [wholeGrid, smallRight], gridsAt: 500 }
check('the newer list of grids wins', mergeStates(gridListA, gridListB).grids?.length === 2)
check('the older list does not come back', mergeStates(gridListB, gridListA).grids?.length === 2)
check('the grid list keeps the newer stamp', mergeStates(gridListA, gridListB).gridsAt === 500)
const deletedGrids = { ...blank, grids: [], gridsAt: 600 }
check(
  'a newer empty list removes the grids',
  mergeStates(gridListB, deletedGrids).grids?.length === 0,
)
check(
  'a push without grids does not empty the list',
  mergeStates(gridListB, { ...blank }).grids?.length === 2,
)
check('an unchanged grid list is not sent', deltaState(gridListB, gridListB).gridsAt === 0)
const sentGrids = deltaState(gridListB, gridListA)
check(
  'a changed grid list is sent whole',
  sentGrids.grids?.length === 2 && sentGrids.gridsAt === 500,
  String(sentGrids.grids?.length),
)
check(
  'two grids survive a JSON round trip',
  (() => {
    const read = JSON.parse(JSON.stringify(twoGrids))
    return isValidState(read) && read.grids?.length === 2 && read.grids[1].id === 'g2'
  })(),
)
check(
  'clamping a grid on the board leaves a big one alone',
  clampBoardGrid(wholeGrid).w === wholeGrid.w,
)
check(
  'a new grid always has the same frame size as the old 3x2',
  (() => {
    const cells = gridCellsOf(newBoardGrid('z', 3, 2))
    return cells.every((cell) => cell.w === 800 && cell.h === 800)
  })(),
)

console.log(`passed: ${passed}   failed: ${failed}`)
if (failed > 0) process.exit(1)
