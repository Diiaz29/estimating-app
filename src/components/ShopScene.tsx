import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { LOOP, shopFrame, transform, type Act, type Frame } from '../lib/shopScene'
import UiIcon from './UiIcon'
import '../shop.css'

/** A busy moment, for the first picture and for anyone who has motion turned off. */
const START = LOOP + 9.9
const PAUSED = 'shop-scene-paused'

/** The shop at work above a project. The part that matches the project's status stands out; the rest carries on behind it. */
export default function ShopScene({ act }: { act: Act }) {
  const svg = useRef<SVGSVGElement>(null)
  const time = useRef(START)
  const [paused, setPaused] = useState(() => { try { return localStorage.getItem(PAUSED) === 'yes' } catch { return false } })
  const [still] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => {
    const parts = new Map([...svg.current!.querySelectorAll<SVGGElement>('[data-m]')].map(el => [el.dataset.m!, el]))
    const last = new Map<string, string>()
    const draw = () => {
      for (const [id, pose] of Object.entries(shopFrame(time.current, act))) {
        const el = parts.get(id)
        if (!el) continue
        const move = transform(pose), key = `${move}|${pose.o ?? 1}`
        if (last.get(id) === key) continue
        last.set(id, key)
        el.setAttribute('transform', move)
        el.setAttribute('opacity', String(Math.round((pose.o ?? 1) * 100) / 100))
      }
    }
    draw()
    if (paused || still) return
    let frame = 0, before = 0
    const step = (now: number) => {
      time.current += Math.min(0.1, before ? (now - before) / 1000 : 0)
      before = now
      draw()
      frame = requestAnimationFrame(step)
    }
    // Nothing to animate while it is scrolled away
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      before = 0
      if (entry.isIntersecting) frame = requestAnimationFrame(step)
    })
    seen.observe(svg.current!)
    return () => { cancelAnimationFrame(frame); seen.disconnect() }
  }, [act, paused, still])

  function toggle() {
    setPaused(!paused)
    try { localStorage.setItem(PAUSED, paused ? 'no' : 'yes') } catch { /* private browsing: lasts until the page reloads */ }
  }

  return <div className={`shop-scene is-${act}`}>
    <Drawing svg={svg} />
    {!still && <button type="button" className="index-secondary shop-pause" aria-label={paused ? 'Play the shop animation' : 'Pause the shop animation'} title={paused ? 'Play' : 'Pause'} onClick={toggle}><UiIcon name={paused ? 'play' : 'pause'} /></button>}
  </div>
}

/** Only a starting picture: from there the effect above moves the pieces itself. */
const FIRST: Frame = shopFrame(START, 'won')
const M = ({ id, children }: { id: string; children: ReactNode }) => <g data-m={id} transform={transform(FIRST[id] ?? {})} opacity={FIRST[id]?.o ?? 1}>{children}</g>
const person = (id: string, look: { shirt: string; skin: string; hat?: boolean; hair?: string; apron?: boolean }, tool?: ReactNode) => <M id={id}>
  <g transform="translate(-1 -43)"><M id={`${id}.armB`}><path className={`arm ${look.shirt}`} d="M0 0V9" /><path className={`fore ${look.skin}`} d="M0 9V17" /></M></g>
  <g transform="translate(-1 -25)"><M id={`${id}.legB`}><path className="leg is-back" d="M0 0V22" /><path className="shoe" d="M-3 25h8a3 3 0 0 0-3-4h-5z" /></M></g>
  <g transform="translate(1 -25)"><M id={`${id}.legA`}><path className="leg" d="M0 0V22" /><path className="shoe" d="M-3 25h8a3 3 0 0 0-3-4h-5z" /></M></g>
  {torso(look)}
  {look.apron && <path className="apron" d="M0-42h8v22H0q-4-11 0-22Z" />}
  {head(look)}
  <g transform="translate(1 -43)"><M id={`${id}.armA`}><path className={`arm ${look.shirt}`} d="M0 0V9" /><path className={`fore ${look.skin}`} d="M0 9V17" />{tool}</M></g>
</M>

const Drawing = memo(function Drawing({ svg }: { svg: React.RefObject<SVGSVGElement | null> }) {
  return <svg ref={svg} viewBox="0 0 1120 172" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <g className="shop-floor">
      {/* The building, with the overhead door rolled up at the dock end */}
      <path className="wall" d="M270 168V54L589 24 908 54v114Z" /><path className="door" d="M886 62h22v106h-22z" /><path className="machine" d="M884 58h24v9h-24z" />
      {[430, 546, 720, 838].map(x => <g key={x} className="lamp"><path className="cord" d={`M${x} 44v14`} /><path className="shade" d={`M${x - 11} 66a11 9 0 0 1 22 0Z`} /><path className="beam" d={`M${x - 10} 66h20l16 46h-52Z`} /></g>)}

      {/* Sheet goods on the rack, and the forklift that fetches them */}
      <path className="machine-dark" d="M322 78h4v90h-4zM366 78h4v90h-4z" /><path className="wood-3" d="M322 102h48v4h-48zM322 136h48v4h-48z" />
      <path className="wood" d="M328 90h36v3h-36zM328 126h36v10h-36zM328 156h36v12h-36z" /><path className="wood-2" d="M328 129h36v2h-36zM328 160h36v2h-36z" />
      <M id="stock"><path className="wood" d="M328 97h36v5h-36z" /></M><path className="wood-2" d="M328 93h36v4h-36z" />
      <M id="forklift">
        <path className="cage" d="M-16-26V-58H8l6 32" /><g transform="translate(-4 11)"><path className="leg" d="M-2-22H8v10" />{torso({ shirt: 'shirt-3' })}{head({ skin: 'skin-2', hat: true })}<path className="arm shirt-3" d="M1-43 7-36" /><path className="fore skin-2" d="M7-36 13-35" /></g>
        <path className="truck" d="M-24-28q0-3 3-3h11v9H8l6-7h2v22h-40z" /><path className="machine-dark" d="M16-72h4v68h-4z" />
        <M id="forks"><path className="dark" d="M18-14h4V2h-4z" /><path className="dark" d="M20 0h34v2.500H20z" /></M>
        {[['liftA', -15], ['liftB', 9]].map(([id, x]) => <g key={id} transform={`translate(${x} -7)`}><M id={String(id)}><circle className="tire" r="7" /><path className="spoke" d="M-3 0h6M0-3v6" /></M></g>)}
      </M>
      <M id="carried"><path className="wood" d="M-18-5h36v5h-36z" /></M>

      {/* The CNC router */}
      <path className="machine-dark" d="M384 140h8v28h-8zM498 140h8v28h-8z" />
      <path className="machine-top" d="M376 132 392 112H530L514 132Z" />
      <clipPath id="shop-bed"><path d="M330 134 346 110H532L516 134Z" /></clipPath>
      <g clipPath="url(#shop-bed)"><M id="lying"><path className="wood" d="M386 130 399 114H520L507 130Z" />
        {['M400 127l8-10h22l-8 10z', 'M430 127l8-10h20l-8 10z', 'M458 127l8-10h16l-8 10z', 'M482 127l8-10h20l-8 10z'].map((d, i) => <M key={i} id={`cut${i}`}><path className="cut" d={d} /></M>)}
      </M></g>
      <path className="machine" d="M376 132h138v10H376z" /><path className="machine-lite" d="M382 135h20v3h-20z" />
      <M id="gantry"><path className="machine-dark" d="M14 114V78h7v36z" /><path className="machine" d="M-4 90 14 72h8L6 90z" /><path className="machine-dark" d="M-4 134V90H6v44z" />
        <M id="spindle"><rect className="machine-lite" x="-4" y="92" width="10" height="18" rx="2" /><path className="dark" d="M0 110h2v13H0z" /></M></M>
      {[0, 1, 2, 3].map(i => <M key={i} id={`dust${i}`}><circle className="dust" r="1.7" /></M>)}


      {/* Its console, then the edge bander with the dust collector behind it */}
      <path className="duct" d="M612 74V60q0-6-6-6H452q-6 0-6 6v12" />
      <path className="machine" d="M600 74h24l-3 20h-18z" /><M id="bag"><rect className="bag" x="602" y="92" width="20" height="38" rx="6" /></M><path className="machine-dark" d="M602 130h20v38h-20z" />
      <path className="machine-dark" d="M523 128h4v40h-4z" /><path className="machine" d="M514 110h15l4 18h-15z" /><path className="glass" d="M518 113h8l2 9h-8z" />
      {person('cutter', { shirt: 'shirt-1', skin: 'skin-3', hair: 'hair-2' })}
      <M id="panel"><path className="wood" d="M-11-3h22v3h-22z" /></M>
      <path className="machine" d="M572 116q0-6 6-6h56q6 0 6 6v13h-68z" /><path className="machine-lite" d="M578 115h30v8h-30z" /><path className="machine-dark" d="M566 129h80v8h-80zM574 137h64v26h-64z" /><path className="dark" d="M578 163h6v5h-6zM628 163h6v5h-6z" /><circle className="tape" cx="626" cy="119" r="4.5" />

      {/* The assembly table */}
      {person('helper', { shirt: 'shirt-2', skin: 'skin-1', hair: 'hair-1' }, <g transform="translate(0 17)"><path className="dark" d="M-1-1h2v10h-2z" /><path className="machine" d="M-5 8H5v4H-5z" /></g>)}
      <path className="wood-3" d="M660 134h122v6H660zM668 140h7v28h-7zM767 140h7v28h-7zM675 154h92v4h-92z" />
      <path className="wood" d="M690 146h26v8h-26zM726 143h18v11h-18z" />

      {/* Staging, by the overhead door */}
      {person('packer', { shirt: 'shirt-3', skin: 'skin-3', hat: true })}
      <path className="machine-dark" d="M796 140h4v22h-4zM872 140h4v22h-4z" /><path className="machine" d="M790 134h92v6h-92z" /><path className="machine" d="M800 154h72v3h-72z" /><circle className="tire" cx="798" cy="164" r="3.5" /><circle className="tire" cx="874" cy="164" r="3.5" />
      <M id="cabinet"><Cabinet>{(i, piece) => <M key={i} id={`part${i}`}>{piece}</M>}</Cabinet></M>
      <M id="packed"><Cabinet>{(i, piece) => <g key={i}>{piece}</g>}</Cabinet></M>
      {person('builder', { shirt: 'shirt-4', skin: 'skin-2', hair: 'hair-2', apron: true }, <g transform="translate(0 16)"><path className="machine" d="M-3-2h5v8h-5z" /><path className="dark" d="M-1 6h1.6v7H-1z" /></g>)}
    </g>

    <g className="shop-dock">
      <M id="truck">
        <path className="truck-in" d="M960 66h108v88H960z" />
        {[[1038, 150], [1038, 111], [994, 150]].map(([x, y], i) => <M key={i} id={`load${i}`}><g transform={`translate(${x} ${y})`}><Box /></g></M>)}
        <path className="truck" d="M956 58h116v12H956zM1064 62h8v92h-8zM956 150h116v7H956z" />
        <path className="truck" d="M1074 92h18q6 0 8 6l7 19q1 3 1 6v34h-34z" /><path className="glass" d="M1081 99h10q3 0 4 3l5 15h-19z" />
        <path className="dark" d="M1102 146h8v6h-8z" />
        {[['wheelA', 986], ['wheelB', 1088]].map(([id, x]) => <g key={id} transform={`translate(${x} 157)`}><M id={String(id)}><circle className="tire" r="11" /><circle className="machine-lite" r="4.5" /><path className="spoke" d="M-4 0h8M0-4v8" /></M></g>)}
      </M>
      <g transform="translate(958 152)"><M id="ramp"><path className="machine" d="M0-2-50 14v2h8L0 3z" /></M></g>
      <M id="box"><M id="boxSides"><Box plain /></M><g transform="translate(0 -19)"><M id="tape"><path className="tape" d="M-20-2.5h40v5h-40z" /></M></g></M>
      {person('loader', { shirt: 'shirt-2', skin: 'skin-2', hair: 'hair-1' })}
    </g>

    <g className="shop-kitchen"><M id="kitchen">
      <path className="wall" d="M916 168V60q0-12 12-12h164q12 0 12 12v108Z" />
      <path className="wood" d="M932 62h38v34h-38zM972 62h38v34h-38zM1052 62h38v34h-38z" /><path className="seam" d="M951 62v34M991 62v34M1071 62v34" />
      <path className="cord" d="M1031 48v16" /><path className="shade" d="M1020 74a11 9 0 0 1 22 0Z" />
      <path className="wood" d="M930 134h162v30H930z" /><path className="seam" d="M970 134v30M1010 134v30M1051 134v30" /><path className="counter" d="M926 128h170v6H926z" /><path className="dark" d="M934 164h154v4H934z" />
      <path className="tap" d="M1024 128v-13q0-6 6-6t6 6" /><path className="pot" d="M1070 128l-2-10h14l-2 10z" /><path className="leaf" d="M1075 118q-12-3-11-14 11 1 11 14 0-14 10-16 3 11-10 16Z" />
      {[[944, 122], [1002, 120], [1058, 124]].map(([x, y], i) => <g key={i} transform={`translate(${x} ${y})`}><M id={`shine${i}`}><path className="shine" d="M0-6 1.4-1.4 6 0 1.4 1.4 0 6-1.4 1.4-6 0-1.4-1.4Z" /></M></g>)}
    </M>
      {person('installer', { shirt: 'shirt-1', skin: 'skin-1', hat: true }, <rect className="paper" x="-5" y="15" width="10" height="5" rx="2" />)}
    </g>

    <g className="shop-office">
      <path className="wall" d="M20 168V62q0-12 12-12h208q12 0 12 12v106Z" />
      <path className="board" d="M56 62h76v48H56z" />
      <g transform="translate(61 66)"><M id="plan"><path className="paper" d="M0 0h42v40H0z" /><path className="ink" d="M5 6h20v13H5zM25 10h11v22H12V19" /></M></g>
      {[0, 1, 2, 3].map(i => <g key={i} transform={`translate(108 ${72 + i * 9})`}><M id={`price${i}`}><path className="price" d={`M0 0h${[17, 12, 19, 15][i]}`} /></M></g>)}
      <g transform="translate(126 104)"><M id="check"><circle className="seal" r="9" /><path className="tick" d="m-4 0 3 3 5-6" /></M></g>
      <path className="cord" d="M196 50v14" /><path className="shade" d="M185 74a11 9 0 0 1 22 0Z" /><path className="beam" d="M186 74h20l16 44h-52Z" />
      {person('visitor', { shirt: 'shirt-1', skin: 'skin-3', hair: 'hair-2' })}
      <M id="roll"><rect className="paper" x="-15" y="-3" width="30" height="6" rx="3" /><path className="ink" d="M-9-3v6M9-3v6" /></M>
      <M id="note"><rect className="paper" x="-7" y="-10" width="15" height="19" rx="1.5" /><path className="ink" d="M-4-5H5M-4-1H5M-4 3h5" /></M>
      <path className="chair" d="M128 128q-3 0-3 3v18h26v-5h-20v-13q0-3-3-3zM136 149h4v13h-4zM127 164q11-6 22 0v3h-22z" />
      <M id="estimator"><g transform="translate(143 0)">
        <path className="leg" d="M0 145h17v17" /><path className="shoe" d="M14 167h9a3 3 0 0 0-3-4h-6z" />
        <g transform="translate(-1 125)"><M id="estimator.armB"><path className="arm shirt-4" d="M0 0V9" /><path className="fore skin-1" d="M0 9V19" /></M></g>
        <rect className="shirt-4" x="-8" y="119" width="16" height="28" rx="7" />
        <g transform="translate(0 119)"><M id="estimator.head"><g transform="translate(0 48)">{head({ skin: 'skin-1', hair: 'hair-1' })}</g></M></g>
        <g transform="translate(1 125)"><M id="estimator.armA"><path className="arm shirt-4" d="M0 0V9" /><path className="fore skin-1" d="M0 9V19" /></M></g>
      </g></M>
      <path className="wood-3" d="M156 136h78v5h-78zM162 141h5v27h-5zM224 141h5v27h-5z" /><path className="wood" d="M206 141h18v13h-18z" />
      <path className="machine-dark" d="M194 129h5v7h-5z" /><rect className="machine-dark" x="193" y="106" width="5" height="25" rx="2" /><path className="mug" d="M212 128h8v8h-8zM220 130h3v4h-3" />
      <path className="machine" d="M167 133h18v3h-18z" />
      <M id="plane"><path className="paper" d="M14 0-12-9-6 0-12 9Z" /><path className="fold" d="M14 0-6 0-9 5Z" /></M>
    </g>
  </svg>
})

const torso = ({ shirt }: { shirt: string }) => <rect className={shirt} x="-8" y="-48" width="16" height="27" rx="7" />

function head({ skin, hat, hair }: { skin: string; hat?: boolean; hair?: string }) {
  return <g><path className={skin} d="M-3-50h6v5h-6z" /><circle className={skin} cx="0" cy="-56" r="7.5" />
    {hat ? <path className="hat" d="M-8-57a8 8 0 0 1 16 0h4v2H-8z" /> : <path className={hair} d="M-8-55q-1-10 8-10 8 0 8 7-6 1-9-2 0 4-3 7z" />}</g>
}

/** Six pieces in the order they go on. */
function Cabinet({ children }: { children: (i: number, piece: ReactNode) => ReactNode }) {
  return <>{[
    <path className="wood-2" d="M-20-5h40v5h-40z" />, <path className="wood-2" d="M-20-38h5V0h-5z" />, <path className="wood-2" d="M15-38h5V0h-5z" />,
    <path className="wood-2" d="M-20-38h40v5h-40z" />, <path className="wood-3" d="M-15-21h30v3h-30z" />,
    <g><path className="wood" d="M-18-36h36v34h-36z" /><path className="seam" d="M0-36v34" /><path className="dark" d="M-5-22h2v7h-2zM3-22h2v7h-2z" /></g>,
  ].map((piece, i) => children(i, piece))}</>
}

function Box({ plain }: { plain?: boolean }) {
  return <><path className="carton" d="M-21-39h42V0h-42z" /><path className="carton-lite" d="M-21-39h42v6h-42z" />{!plain && <path className="tape" d="M-20-21.500h40v5h-40z" />}</>
}
