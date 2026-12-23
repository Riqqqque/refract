// Blocks that lie on any of six sides, or climb any of four: each set of sides is a look of its own, 64 for a lichen, and
// no older game has so many states to lend. Most of them in the world lie on one side or two. So where there is no room
// for all looks, a state shows fewer of its sides than it has, and is aimed at as what it is.

const SIDES = ['down', 'north', 'south', 'west', 'east', 'up']

// The same state with at most `most` of its sides, those first that a player sees first.
const lying = most => props => {
  const on = SIDES.filter(s => props[s] === 'true').slice(0, most)
  return { ...props, ...Object.fromEntries(SIDES.map(s => [s, String(on.includes(s))])) }
}

// Pale moss: what lies on the floor, without what climbs from it, and above that what climbs on one side.
const climbing = props => {
  const on = ['north', 'south', 'west', 'east'].filter(s => props[s] !== 'none').slice(0, props.bottom === 'true' ? 0 : 1)
  return { ...props, ...Object.fromEntries(['north', 'south', 'west', 'east'].map(s => [s, on.includes(s) ? props[s] : 'none'])) }
}

/** By the name of the block's class: how each state may be shown as another one of the block, from the best way to the last. */
const FEWER = {
  MultifaceBlock: [lying(2), lying(1)],
  GlowLichenBlock: [lying(2), lying(1)],
  SculkVeinBlock: [lying(2), lying(1)],
  MossyCarpetBlock: [climbing]
}

/** `block` of wanted.js with fewer looks (`fewer`), once for each way there is, from the best to the last. `as` of a look is the
 * state it shows. */
export function fewer (block) {
  const known = new Map(block.looks.map(l => [JSON.stringify(l.props), l]))
  return (FEWER[block.facts.class] ?? []).map(shown => ({
    ...block,
    fewer: true,
    looks: block.looks.map(look => {
      const { drawn, parts, shape, opaque, props } = known.get(JSON.stringify(shown(look.props))) ?? look
      return { ...look, drawn, parts, shape, opaque, as: props }
    })
  }))
}

/** How many carriers `block` needs at least. */
export const least = block => new Set((fewer(block).at(-1) ?? block).looks.map(l => l.drawn)).size
