// The visit every version makes: what a player does on their first evening on a server whose owner has
// put `refract.calcite` in `plugins/` and nothing else. Newer blocks, tools and mobs are used all the way,
// so an older game meets its stand-ins and its pack. Each part asks the server what came of it.
//
// It waits for the thing itself wherever something says that it has come: the server's answer, the game's own log (`t.tell`), or
// the picture (`t.judge`). A fixed wait is left only before a picture for a person to look at, and where the game takes no clicks.

import { inHotbar, inWindow, ofBlock } from './looks.js'
import { expect, fromMiddle, purple } from './player.js'

/** The height of the player's feet there: over the hills of the world, and where 1.16.5 and older still see. */
export const FEET = 170

const PLAYER = [0.5, 0, 0.5]
// Two blocks east of the player, at the height of the feet, with grass under it.
const TARGET = [2, 0, 0]
const HALF = 12

const item = (slot, id, count = 1, components = '') => `{Slot:${slot}b,id:"minecraft:${id}",count:${count}${components && `,components:{${components}}`}}`
const holds = (...items) => `{Items:[${items.join(',')}]}`
/** Where the page of an open book is, beside its text and over the lectern behind it. Up to 1.13.2 a book leaves the world as bright as it was. */
const PAGE = [30, -125]
const paper = ([r, g, b]) => r > 200 && g > 190 && b > 150 && r > b

/**
 * Every kind of window that the parts before don't open: the block that has it, with what sets its numbers going, or the
 * animal or villager. An older game gets the nearest window it knows (docs/WINDOWS.md).
 */
const WINDOWS = [
  { what: 'furnace', block: `furnace[facing=west]${holds(item(0, 'raw_iron', 3), item(1, 'coal'))}` },
  { what: 'blast furnace', block: `blast_furnace[facing=west]${holds(item(0, 'raw_iron', 3), item(1, 'coal'))}` },
  { what: 'smoker', block: `smoker[facing=west]${holds(item(0, 'beef', 3), item(1, 'coal'))}` },
  // 1.8 takes a click on its foot only.
  { what: 'brewing stand', aim: 0.1, block: `brewing_stand${holds(item(0, 'potion', 1, '"minecraft:potion_contents":{potion:"minecraft:water"}'), item(3, 'nether_wart'), item(4, 'blaze_powder'))}` },
  { what: 'crafter', block: `crafter{disabled_slots:[I;4],Items:[${item(0, 'copper_ingot', 2)}]}` },
  { what: 'enchanting table', block: 'enchanting_table' },
  { what: 'anvil', block: 'anvil' },
  { what: 'grindstone', block: 'grindstone[face=floor]' },
  { what: 'smithing table', block: 'smithing_table' },
  { what: 'stonecutter', block: 'stonecutter' },
  { what: 'loom', block: 'loom' },
  { what: 'cartography table', block: 'cartography_table' },
  { what: 'lectern', block: 'lectern[facing=west,has_book=true]{Book:{id:"minecraft:written_book",count:1,components:{"minecraft:written_book_content":{title:"Book",author:"Refract",pages:["A page"]}}}}', book: true },
  { what: 'beacon', block: 'beacon{primary_effect:"minecraft:speed"}', under: 'iron_block' },
  { what: 'hopper', block: `hopper${holds(item(0, 'resin_brick', 5))}` },
  { what: 'dispenser', block: `dispenser${holds(item(4, 'wind_charge', 5))}` },
  { what: 'shulker box', block: `shulker_box${holds(item(0, 'resin_brick', 5))}` },
  { what: 'jukebox', block: 'jukebox', above: `chest[facing=west]${holds(item(0, 'resin_brick', 5))}` },
  { what: 'villager', mob: 'villager', tag: 'VillagerData:{type:"minecraft:plains",profession:"minecraft:farmer",level:2},Offers:{Recipes:[{buy:{id:"minecraft:emerald",count:1},sell:{id:"minecraft:resin_brick",count:3},maxUses:9,uses:0,rewardExp:1b,xp:1}]}' },
  { what: 'donkey', mob: 'donkey', tag: 'Tame:1b,ChestedHorse:1b', sneaks: true },
  { what: 'llama', mob: 'llama', tag: 'Tame:1b,ChestedHorse:1b,Strength:3', sneaks: true },
  { what: 'nautilus', mob: 'nautilus', tag: 'Owner:[I;1,2,3,4],equipment:{saddle:{id:"minecraft:saddle",count:1}}', sneaks: true }
]

/** The front and the top of a block a player at `PLAYER` sees who looks at `look`. */
const block = (spot, look) => ({ front: ofBlock(spot, PLAYER, look, 'front'), top: ofBlock(spot, PLAYER, look, 'top') })

const health = async (t, who) => Number(/([\d.]+)f\s*$/.exec(await t.server.ask(`data get entity ${who} Health`, /entity data/))?.[1])

export async function tour (t) {
  const { server, client, display } = t
  const y = server.feet
  // The server says what came of a click, or the picture after the last one does, so none of them has to rest for its answer.
  const click = (screen, slot, button, options) => t.click(screen, slot, button, { ...options, rest: 150 })
  const set = (spot, what) => t.tell(`setblock ${t.at(spot)} minecraft:${what}`, 'Changed the block', 500)
  const soon = (what, ready) => t.until(what, ready, 3000)

  await t.check('see the world where a new player starts', async () => {
    await t.seesGame()
    await t.sleep(2000)
    t.shot('spawn')
  })

  await t.check('ground to play on', async () => {
    server.command(`forceload add ${-HALF} ${-HALF} ${HALF} ${HALF}`)
    const fill = `fill ${-HALF} ${y - 1} ${-HALF} ${HALF} ${y - 1} ${HALF} minecraft:grass_block`
    await t.until('the world being there', async () => /filled/i.test(await server.ask(fill, /filled|not loaded/i)), 60000)
    await t.stand(PLAYER, [0.5, 1.6, 10])
    await t.sleep(1000)
    server.command('kill @e[type=!minecraft:player]')
  })

  await t.check('walk', async (notes) => {
    display.keyDown('w')
    await t.sleep(1200)
    display.keyUp('w')
    let [at, before] = []
    await soon('the player standing still', async () => {
      before = at
      at = /\[(-?[\d.]+)d, (-?[\d.]+)d, (-?[\d.]+)d\]/.exec(await server.ask(`data get entity ${t.name} Pos`, /entity data/))?.[3]
      return at === before && Number(at) !== PLAYER[2]
    }).catch(() => {})
    notes.blocks = Math.round((Number(at) - 0.5) * 10) / 10
    t.shot('walked')
    expect(notes.blocks >= 3 && notes.blocks < HALF, `the server has the player ${notes.blocks} blocks on`)
  })

  await t.check('say something', async () => {
    const from = server.lines.length
    await client.say('hello from a real client')
    await server.waitFor(/hello from a real client/, 5000, from)
  })

  await t.check('run a command as an operator', async () => {
    // The hotbar lets the ground through, and every walk ends somewhere else.
    await t.stand(PLAYER, [2.5, 0, 0.5])
    const from = server.lines.length
    // From here on the game is told of what the console does.
    t.operator = true
    await t.tell(`op ${t.name}`, 'Made', 1000)
    await server.waitFor(/Made .* a server operator/, 5000, from)
    await client.say('/give @s minecraft:copper_ingot 3')
    await t.until('the ingots coming', async () => await t.count('copper_ingot') === 3, 5000)
    // New items hop in the hotbar.
    await t.judge('chat and a command', { 'hotbar 1': inHotbar(0) }, { settles: 1200 })
  })

  for (const [name, tool, height] of [['pale_oak_log', 'copper_axe', 0.5], ['sulfur', 'copper_pickaxe', 0.5], ['leaf_litter', null, 0.03]]) {
    await t.check(`break ${name}${tool ? ` with a ${tool}` : ''}`, async (notes) => {
      // What the last one dropped would lie in the picture.
      server.command('kill @e[type=minecraft:item]')
      server.command(`clear ${t.name}`)
      if (tool) await t.give('hotbar.0', tool)
      // Grass dies under a block now and then, and leaf litter shows the ground.
      server.command(`setblock ${t.at([2, -1, 0])} minecraft:grass_block`)
      server.command(`setblock ${t.at(TARGET)} minecraft:${name}`)
      display.key('1')
      const look = [2.5, height, 0.5]
      await t.stand(PLAYER, look)
      // The crumbs of the block before fly for two seconds, and there is only ground to look at behind leaf litter.
      await t.judge(`breaking ${name}`, tool ? { ...block(TARGET, look), 'hotbar 1': inHotbar(0) } : { floor: ofBlock(TARGET, PLAYER, look, 'floor') }, { settles: tool ? 900 : 2100 })
      display.buttonDown(1)
      try { notes.ms = await t.until(`${name} breaking on the server`, () => t.has(TARGET, 'air'), 8000) } finally { display.buttonUp(1) }
    })
  }

  await t.check('place three blocks', async () => {
    server.command('kill @e[type=!minecraft:player]')
    server.command(`clear ${t.name}`)
    const wrong = []
    for (const [i, block] of ['pale_oak_planks', 'resin_bricks', 'leaf_litter'].entries()) {
      const at = [2, 0, i - 1]
      await t.give(`hotbar.${i}`, block)
      display.key(String(i + 1))
      await t.stand(PLAYER, [2.5, 0, i - 0.5])
      await client.rightClick()
      if (!await soon(block, () => t.has(at, block)).then(() => true, () => false)) wrong.push(`the server has no ${block} there`)
      if (await t.count(block)) wrong.push(`the server did not take the ${block} from the hand`)
    }
    const look = [2.5, 0.3, 0.5]
    await t.stand(PLAYER, look)
    const [planks, bricks] = [block([2, 0, -1], look), block(TARGET, look)]
    await t.judge('three blocks placed', {
      'planks, front': planks.front,
      'planks, top': planks.top,
      'bricks, front': bricks.front,
      'bricks, top': bricks.top,
      // Its left third is behind the bricks.
      'leaf litter': ofBlock([2, 0, 1.3], PLAYER, look, 'floor')
    })
    expect(!wrong.length, wrong.join(', '))
  })

  await t.check('take things out of a chest', async () => {
    server.command(`fill ${t.at([1, 0, -2])} ${t.at([4, 1, 2])} minecraft:air`)
    server.command(`setblock ${t.at(TARGET)} minecraft:chest[facing=west]{Items:[{Slot:0b,id:"minecraft:pale_oak_planks",count:2},{Slot:1b,id:"minecraft:copper_sword",count:1},{Slot:13b,id:"minecraft:wildflowers",count:5}]}`)
    await t.stand(PLAYER, [2.5, 0.5, 0.5])
    await client.rightClick()
    await t.judge('chest', { planks: inWindow('chest', { chest: 0 }), sword: inWindow('chest', { chest: 1 }), wildflowers: inWindow('chest', { chest: 13 }) }, { settles: 1200 })
    await click('chest', { chest: 0 })
    await click('chest', { hotbar: 0 })
    await click('chest', { chest: 1 }, 1, { held: 'shift' })
    display.key('Escape')
    await soon('the planks lying in the first slot of the hotbar', () => t.test(`items entity ${t.name} hotbar.0 minecraft:pale_oak_planks`))
    await soon('the player having one sword', async () => await t.count('copper_sword') === 1)
  })

  await t.check('craft sticks from the planks', async (notes) => {
    await set(TARGET, 'crafting_table')
    await client.rightClick()
    await t.seesWindow()
    await click('crafting', { hotbar: 0 })
    await click('crafting', { grid: 1 }, 3)
    await click('crafting', { grid: 4 }, 3)
    display.pointer(5, 5)
    await t.judge('crafting', { 'upper planks': inWindow('crafting', { grid: 1 }), 'lower planks': inWindow('crafting', { grid: 4 }), sticks: inWindow('crafting', { result: 0 }) }, { settles: 600 })
    await click('crafting', { result: 0 }, 1, { held: 'shift' })
    display.key('Escape')
    await soon('the sticks coming', async () => { notes.sticks = await t.count('stick'); return notes.sticks }).catch(() => {})
    expect(notes.sticks === 4 && await t.count('pale_oak_planks') === 0, `the server counts ${notes.sticks} sticks`)
    await t.sameInventory('after crafting')
  })

  await t.check('open every other kind of window', async (notes) => {
    const wrong = []
    const page = fromMiddle(display, PAGE)
    notes.windows = 0
    server.command(`clear ${t.name}`)
    for (const { what, block, aim = 0.5, above, under, mob, tag, sneaks, book } of WINDOWS) {
      const at = t.at([2, 1, 0])
      server.command('kill @e[type=!minecraft:player]')
      server.command(`setblock ${at} minecraft:air`)
      server.command(`setblock ${t.at(TARGET)} minecraft:air`)
      if (under) server.command(`fill ${t.at([1, -1, -1])} ${t.at([3, -1, 1])} minecraft:${under}`)
      if (block) server.command(`setblock ${t.at(TARGET)} minecraft:${block}`)
      if (above) server.command(`setblock ${at} minecraft:${above}`)
      if (mob) server.command(`summon minecraft:${mob} 2.8 ${y} 0.5 {NoAI:1b,Silent:1b,Rotation:[90f,0f],${tag}}`)
      await t.stand(PLAYER, [mob ? 2.8 : 2.5, above ? 1.5 : aim, 0.5])
      if (sneaks) {
        display.keyDown('shift')
        await t.sleep(200)
      }
      await client.rightClick()
      if (sneaks) display.keyUp('shift')
      const opened = book ? await t.sees(page, paper, 3000) : await t.seesWindow()
      // Its numbers come with it and after it: how far the furnace is, what the enchantments cost.
      await t.sleep(250)
      t.shot(`window of a ${what}`, { look: !opened })
      if (t.isOut()) throw new Error(`the ${what} threw the player out: ${t.isOut()}`)
      if (opened) {
        notes.windows++
        display.key('Escape')
        const closed = book ? await t.sees(page, colour => !paper(colour), 3000) : await t.seesGame(3000)
        if (!closed) wrong.push(`the window of the ${what} stays open`)
      } else wrong.push(`the ${what} opens no window`)
      if (under) server.command(`fill ${t.at([1, -1, -1])} ${t.at([3, -1, 1])} minecraft:grass_block`)
      // It falls over for a second when it dies, and would take the click meant for the next one.
      if (mob) await t.tell('tp @e[type=!minecraft:player] 0 -200 0', 'Teleported', 500)
    }
    server.command('kill @e[type=!minecraft:player]')
    server.command(`setblock ${t.at([2, 1, 0])} minecraft:air`)
    expect(!wrong.length, wrong.join(', '))
  })

  await t.check('hit a cow', async (notes) => {
    server.command(`setblock ${t.at(TARGET)} minecraft:air`)
    server.command('kill @e[type=!minecraft:player]')
    server.command(`clear ${t.name}`)
    await t.give('hotbar.0', 'copper_sword')
    display.key('1')
    server.command(`summon minecraft:cow 2.8 ${y} 0.5 {NoAI:1b,Tags:["hit"],Rotation:[90f,0f]}`)
    server.command(`summon minecraft:copper_golem 4 ${y} 3 {NoAI:1b,Rotation:[90f,0f]}`)
    await t.stand(PLAYER, [2.8, 0.9, 0.5])
    // A person looks at both of them, and their textures come late.
    await t.sleep(1000)
    await t.judge('a cow and a copper golem', { 'hotbar 1': inHotbar(0) }, { moves: true })
    await client.leftClick()
    await t.sleep(200)
    t.shot('the cow is hit')
    await soon('the cow losing health', async () => { notes.health = await health(t, '@e[tag=hit,limit=1]'); return notes.health < 10 })
    server.command('kill @e[type=!minecraft:player]')
  })

  await t.check('die and come back', async () => {
    server.command(`kill ${t.name}`)
    // The buttons take no clicks for the first second.
    await t.sleep(1500)
    t.shot('dead')
    // The upper of the two buttons, in the same place in every version.
    await t.clickAt(fromMiddle(display, [0, Math.floor(display.height / 8) + 82 - display.height / 4]))
    await t.until('the player living', async () => await health(t, t.name) > 0, 8000)
    await t.seesGame()
    await t.sleep(700)
    t.shot('alive again')
  })

  await t.check('go through a portal', async () => {
    server.command(`fill ${t.at([-5, -1, -7])} ${t.at([-2, 3, -6])} minecraft:obsidian`)
    server.command(`fill ${t.at([-4, 0, -6])} ${t.at([-3, 2, -6])} minecraft:nether_portal[axis=x]`)
    await t.stand([-3, 0, -3.5], [-3, 1.2, -6])
    // A slow machine draws the new blocks late.
    await t.sees([display.width / 2 + 40, display.height / 2 - 40], purple)
    await t.sleep(300)
    t.shot('portal')
    display.keyDown('w')
    await t.sleep(900)
    display.keyUp('w')
    const where = async () => /the_nether/.test(await server.ask(`data get entity ${t.name} Dimension`, /entity data/))
    await t.until('the player being in the Nether', where, 30000)
    t.worldChanged()
    // The server is there first. The game hears of this when it is there too, and then still loads the world.
    await t.tell('weather clear', '(Set the weather|The sky clears)', 2000)
    await t.seesGame()
    // Out of the portal, which else fills the picture, and round to look at it: on the other side is often a wall.
    display.keyDown('w')
    await t.sleep(500)
    display.keyUp('w')
    await t.tell(`execute as ${t.name} at @s run tp @s ~ ~ ~ ~180 ~`, 'Teleported', 500)
    await t.sleep(700)
    t.shot('the Nether')
    await t.stand(PLAYER, [0.5, 1, 10])
    t.worldChanged()
    await t.seesGame()
    await t.sleep(700)
    expect(!await where(), 'the player is still in the Nether')
    t.shot('back from the Nether')
  })

  await t.check('leave, and join from the server list', () => t.leaveAndJoin())

  await t.check('play on after joining again', async () => {
    server.command(`clear ${t.name}`)
    await t.give('hotbar.0', 'pale_oak_planks')
    display.key('1')
    // What the cow dropped would hang in front of the planks.
    server.command('kill @e[type=minecraft:item]')
    await t.stand(PLAYER, [2.5, 0, 0.5])
    await client.rightClick()
    await soon('the server having planks there', () => t.has(TARGET, 'pale_oak_planks'))
    await t.judge('played on', block(TARGET, [2.5, 0, 0.5]), { settles: 700 })
  })
}
