import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  askForAccount,
  askForNewEvent,
  askForNewHabit,
  askForNewTask,
  scrollToPanel,
} from '../lib/dock'
import {
  BoardIcon,
  CalendarIcon,
  HouseIcon,
  MenuIcon,
  MessageSquareIcon,
  PlusIcon,
  RepeatIcon,
  UsersIcon,
} from './Icons'

type Props = {
  view: 'day' | 'board'
  onSetView: (view: 'day' | 'board') => void
  /** Focus mode is left when Home goes back to the plain day. */
  focus: boolean
  onToggleFocus: () => void
}

type MenuName = 'add' | 'nav'

/**
 * The floating field at the bottom, built after the 21st.dev floating-navbar:
 * a pill with five round icon buttons — Home, Users, a dark Add button with a
 * dropdown, Messages and Menu.
 *
 * The template's demo buttons are empty; here each one has a real job in Min
 * dag. Home goes to the day, Users opens the account, Messages scrolls to the
 * note, and the two menus collect the actions: Add writes a task, an event or
 * a habit, and Menu moves to the day's surfaces. The pill keeps clear of the
 * home indicator, and the page keeps room for it below the last row.
 */
export function MobileDock({ view, onSetView, focus, onToggleFocus }: Props) {
  const [menu, setMenu] = useState<MenuName | null>(null)
  const dockRef = useRef<HTMLElement>(null)
  const addTriggerRef = useRef<HTMLButtonElement>(null)
  const navTriggerRef = useRef<HTMLButtonElement>(null)
  const addMenuRef = useRef<HTMLDivElement>(null)
  const navMenuRef = useRef<HTMLDivElement>(null)

  function closeMenu() {
    setMenu(null)
  }

  function toggleMenu(name: MenuName) {
    setMenu((current) => (current === name ? null : name))
  }

  /* Escape closes the menu and puts focus back on its button; a tap outside or
     focus moving elsewhere also closes it. */
  useEffect(() => {
    if (!menu) return
    const open = menu
    const onPointerDown = (event: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(event.target as Node)) setMenu(null)
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setMenu(null)
      window.requestAnimationFrame(() => {
        if (open === 'add') addTriggerRef.current?.focus()
        else navTriggerRef.current?.focus()
      })
    }
    const onFocusIn = (event: FocusEvent) => {
      if (dockRef.current && !dockRef.current.contains(event.target as Node)) setMenu(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', onFocusIn)
    }
  }, [menu])

  /* The menu takes focus on its first item when it opens, like Radix does in
     the template. */
  useEffect(() => {
    if (!menu) return
    const element = menu === 'add' ? addMenuRef.current : navMenuRef.current
    window.requestAnimationFrame(() => {
      element?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
    })
  }, [menu])

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>, name: MenuName) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setMenu(name)
    }
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ]
    if (!items.length) return
    const active = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = active < 0 ? 0 : (active + 1) % items.length
      items[next]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const next = active < 0 ? items.length - 1 : (active - 1 + items.length) % items.length
      items[next]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1]?.focus()
    }
  }

  function goHome() {
    closeMenu()
    if (focus) onToggleFocus()
    onSetView('day')
    scrollToPanel('.masthead')
  }

  function openAccount() {
    closeMenu()
    askForAccount()
  }

  function openNote() {
    closeMenu()
    scrollToPanel('.surface--note')
  }

  function runAdd(action: 'task' | 'event' | 'habit') {
    closeMenu()
    if (action === 'task') askForNewTask()
    else if (action === 'event') askForNewEvent()
    else askForNewHabit()
  }

  function runNav(action: 'day' | 'calendar' | 'habits' | 'board') {
    closeMenu()
    if (action === 'day') goHome()
    else if (action === 'calendar') scrollToPanel('.calendar')
    else if (action === 'habits') scrollToPanel('.surface--habits')
    else onSetView('board')
  }

  return (
    <nav className="dock" aria-label="Genvägar" ref={dockRef}>
      <button
        type="button"
        className="dock__button"
        onClick={goHome}
        aria-label="Idag"
        title="Idag"
      >
        <HouseIcon size={16} />
      </button>

      <button
        type="button"
        className="dock__button"
        onClick={openAccount}
        aria-label="Konto"
        title="Konto"
      >
        <UsersIcon size={16} />
      </button>

      <div className="dock__slot">
        <button
          ref={addTriggerRef}
          id="dock-add-button"
          type="button"
          className="dock__button dock__button--primary"
          onClick={() => toggleMenu('add')}
          onKeyDown={(event) => onTriggerKeyDown(event, 'add')}
          aria-label="Lägg till"
          title="Lägg till"
          aria-haspopup="menu"
          aria-expanded={menu === 'add'}
          aria-controls={menu === 'add' ? 'dock-add-menu' : undefined}
        >
          <PlusIcon size={16} strokeWidth={2} />
        </button>

        {menu === 'add' && (
          <div
            ref={addMenuRef}
            id="dock-add-menu"
            className="dock__menu"
            role="menu"
            aria-labelledby="dock-add-button"
            onKeyDown={onMenuKeyDown}
          >
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="dock__menu-item"
              onClick={() => runAdd('task')}
            >
              <PlusIcon size={16} strokeWidth={2} />
              Ny uppgift
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="dock__menu-item"
              onClick={() => runAdd('event')}
            >
              <CalendarIcon size={16} strokeWidth={2} />
              Ny händelse
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="dock__menu-item"
              onClick={() => runAdd('habit')}
            >
              <RepeatIcon size={16} strokeWidth={2} />
              Ny vana
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        className="dock__button"
        onClick={openNote}
        aria-label="Anteckning"
        title="Anteckning"
      >
        <MessageSquareIcon size={16} />
      </button>

      <div className="dock__slot dock__slot--end">
        <button
          ref={navTriggerRef}
          id="dock-menu-button"
          type="button"
          className="dock__button"
          onClick={() => toggleMenu('nav')}
          onKeyDown={(event) => onTriggerKeyDown(event, 'nav')}
          aria-label="Meny"
          title="Meny"
          aria-haspopup="menu"
          aria-expanded={menu === 'nav'}
          aria-controls={menu === 'nav' ? 'dock-menu' : undefined}
        >
          <MenuIcon size={16} />
        </button>

        {menu === 'nav' && (
          <div
            ref={navMenuRef}
            id="dock-menu"
            className="dock__menu"
            role="menu"
            aria-labelledby="dock-menu-button"
            onKeyDown={onMenuKeyDown}
          >
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="dock__menu-item"
              onClick={() => runNav('day')}
            >
              <HouseIcon size={16} />
              Idag
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="dock__menu-item"
              onClick={() => runNav('calendar')}
            >
              <CalendarIcon size={16} strokeWidth={2} />
              Kalender
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="dock__menu-item"
              onClick={() => runNav('habits')}
            >
              <RepeatIcon size={16} strokeWidth={2} />
              Vanor
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="dock__menu-item"
              onClick={() => runNav('board')}
            >
              <BoardIcon size={16} />
              Tavla
            </button>
          </div>
        )}
      </div>
    </nav>
  )
}
