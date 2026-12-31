interface Motion { frames: Keyframe[]; origin: string; ms: number; part?: string }

const TURN = 'cubic-bezier(.35, 0, .2, 1)'

/** What each menu icon does when it's clicked. Positions are in the icon's own 24 by 24 drawing. */
const motions: Record<string, Motion> = {
  // the house hops and lands
  home: { origin: '12px 20px', ms: 520, frames: [{ transform: 'none' }, { transform: 'scale(1.12, .84)', offset: .2 }, { transform: 'translateY(-5px) scale(.95, 1.07)', offset: .5 }, { transform: 'scale(1.06, .93)', offset: .78 }, { transform: 'none' }] },
  // the sheet tips like a page being picked up
  register: { origin: '4px 21px', ms: 520, frames: [{ transform: 'none' }, { transform: 'rotate(-14deg) translateY(-2px)', offset: .35 }, { transform: 'rotate(6deg)', offset: .7 }, { transform: 'none' }] },
  // the case swings from its handle
  briefcase: { origin: '12px 4px', ms: 600, frames: [{ transform: 'none' }, { transform: 'rotate(16deg)', offset: .25 }, { transform: 'rotate(-11deg)', offset: .5 }, { transform: 'rotate(5deg)', offset: .75 }, { transform: 'none' }] },
  // the page flips up from its rings
  calendar: { origin: '12px 5px', ms: 480, frames: [{ transform: 'none' }, { transform: 'scaleY(.12)', offset: .4 }, { transform: 'scaleY(1.08)', offset: .78 }, { transform: 'none' }] },
  // the hands go once around
  clock: { origin: '12px 12px', ms: 900, part: '[data-part=hands]', frames: [{ transform: 'none' }, { transform: 'rotate(360deg)' }] },
  // the slip feeds out of a printer
  receipt: { origin: '12px 3px', ms: 560, frames: [{ transform: 'scaleY(.15)' }, { transform: 'scaleY(.5)', offset: .3 }, { transform: 'scaleY(.62)', offset: .45 }, { transform: 'scaleY(1.06)', offset: .8 }, { transform: 'none' }] },
  // the cart rolls ahead, tips back and returns
  cart: { origin: '9px 19px', ms: 600, frames: [{ transform: 'none' }, { transform: 'translateX(-2px)', offset: .18 }, { transform: 'translateX(5px) rotate(-9deg)', offset: .5 }, { transform: 'translateX(-1px)', offset: .82 }, { transform: 'none' }] },
  // the building rises from the ground
  building: { origin: '12px 20px', ms: 560, frames: [{ transform: 'scaleY(.2)' }, { transform: 'scaleY(1.12)', offset: .6 }, { transform: 'scaleY(.97)', offset: .82 }, { transform: 'none' }] },
  // the gear turns
  gear: { origin: '12px 12px', ms: 600, frames: [{ transform: 'none' }, { transform: 'rotate(180deg)' }] },
}
/** For any icon added later without a movement of its own. */
const pop: Motion = { origin: '12px 12px', ms: 420, frames: [{ transform: 'none' }, { transform: 'scale(.8)', offset: .3 }, { transform: 'scale(1.12)', offset: .7 }, { transform: 'none' }] }

/** Plays the clicked item's icon once. */
export function playIcon(item: Element) {
  const icon = item.querySelector<SVGElement>('.ui-icon')
  if (!icon || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const { frames, origin, ms, part = 'path' } = motions[icon.dataset.icon ?? ''] ?? pop
  icon.style.overflow = 'visible'
  icon.querySelectorAll<SVGElement>(part).forEach(shape => {
    shape.getAnimations().forEach(a => a.cancel())
    shape.style.transformBox = 'view-box'
    shape.style.transformOrigin = origin
    shape.animate(frames.map(frame => ({ ...frame, easing: frames.length > 2 ? 'ease-in-out' : TURN })), { duration: ms })
  })
}
