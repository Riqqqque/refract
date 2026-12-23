// Reads a text as strictly as the version's own game does. A game that can't read one part of a text refuses all of it,
// and from 1.20.5 on that is so for the names in a hover too: the packet doesn't decode, and the player is disconnected.
// The bots' libraries read anything, so without this nothing in the tests would notice.
//
// The rules are what the games themselves answered to the texts of `text-cases.js` (`tools/texts`), and
// `test/strict-text.test.js` holds them against those answers. For versions before 1.20.3, whose texts are JSON, they are
// `Component.Serializer` of their jars, which throws for contents it doesn't know and for an empty list, and forgives
// the rest.
import { load } from '../../../tools/registries/lists.mjs'

/** 1.20.3: texts are NBT. */
const NBT_FROM = 765
/** 1.20.5: items in a hover have components, and names are looked up. */
const NAMES_FROM = 766
/** 1.21.5: `click_event` and `hover_event`. */
const NEW_FORM_FROM = 770

const COLORS = new Set('black dark_blue dark_green dark_aqua dark_red dark_purple gold gray dark_gray blue green aqua red light_purple yellow white'.split(' '))
const FLAGS = ['bold', 'italic', 'underlined', 'strikethrough', 'obfuscated']
const NAME = /^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/

/** The components of an item, with the first version that has them, and the first that writes them as 26.4 does. */
const COMPONENTS = {
  766: 'custom_name item_name lore damage max_damage repair_cost unbreakable enchantments stored_enchantments custom_data rarity enchantment_glint_override dyed_color max_stack_size trim potion_contents bundle_contents container charged_projectiles written_book_content writable_book_content fireworks firework_explosion instrument map_id profile banner_patterns base_color food suspicious_stew_effects ominous_bottle_amplifier block_state entity_data bucket_entity_data block_entity_data bees container_loot lodestone_tracker note_block_sound pot_decorations recipes map_decorations intangible_projectile debug_stick_state tool',
  768: 'attribute_modifiers tooltip_style item_model consumable use_cooldown use_remainder equippable lock death_protection glider damage_resistant enchantable repairable',
  769: 'custom_model_data',
  770: 'jukebox_playable tooltip_display weapon can_break can_place_on break_sound provides_trim_material provides_banner_patterns blocks_attacks potion_duration_scale wolf/variant horse/variant',
  775: 'dye'
}
const SINCE = Object.fromEntries(Object.entries(COMPONENTS).flatMap(([p, names]) => names.split(' ').map(n => [n, Number(p)])))
/** Trims and potions are in no list of `data/registries`: those that came after 1.20.4. */
const LATER = { trim_material: { resin: 769 }, trim_pattern: { flow: 766, bolt: 766 }, potion: { wind_charged: 766, weaving: 766, oozing: 766, infested: 766 }, enchantment: { lunge: 774 } }

const lists = {}
/** Whether the game of `protocol` has `id` in the registry `kind`. */
function has (kind, id, protocol) {
  const name = String(id).replace(/^minecraft:/, '')
  const since = LATER[kind]?.[name]
  if (since) return protocol >= since
  if (kind === 'trim_material' || kind === 'trim_pattern' || kind === 'potion') return true
  const list = lists[kind] ??= load(kind)
  const at = [...list.keys()].filter(p => p <= protocol).at(-1)
  return (list.get(at).names ??= new Set(list.get(at).list.filter(Boolean).map(n => n.split(':')[0]))).has(name)
}

/**
 * An NBT tag as minecraft-protocol gives it, as plain values. The members of a mixed list come out of their wrapping,
 * and a long, which it has as two halves, is one number.
 */
export function plain (tag) {
  if (tag == null || typeof tag !== 'object' || !('type' in tag)) return tag
  const one = (type, value) => {
    if (type === 'compound') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
    if (type === 'list') return value.value.map(v => unwrapped(one(value.type, v)))
    if (type === 'long' && Array.isArray(value)) return Number((BigInt(value[0]) << 32n) | BigInt(value[1] >>> 0))
    return value
  }
  return one(tag.type, tag.value)
}
const unwrapped = v => isMap(v) && Object.keys(v).length === 1 && '' in v ? v[''] : v
const isMap = v => v != null && typeof v === 'object' && !Array.isArray(v)

/** Everything in `text`, a plain value, that the game of `protocol` refuses, as `[where: what]`. None: it reads it. */
export function faults (text, protocol) {
  const out = []
  const json = protocol < NBT_FROM
  const bad = (at, what) => out.push(`${at || 'text'}: ${what}`)
  const string = (at, v) => { if (typeof v !== 'string' && !(json && typeof v !== 'object')) bad(at, `${JSON.stringify(v)} is not a string`) }
  const id = (at, v) => { if (typeof v !== 'string' || !NAME.test(v)) bad(at, `${JSON.stringify(v)} is no identifier`) }
  const known = (at, kind, v) => { if (protocol >= NAMES_FROM && !has(kind, v, protocol)) bad(at, `there is no ${kind.replace('_', ' ')} ${v}`) }

  function component (v, at) {
    if (typeof v === 'string') return
    if (Array.isArray(v)) {
      if (!v.length) bad(at, 'an empty list')
      return v.forEach((x, i) => component(x, `${at}[${i}]`))
    }
    if (!isMap(v)) { if (!json) bad(at, `${v} is no text`); return }
    contents(v, at)
    style(v, at)
    if (v.extra !== undefined) component(Array.isArray(v.extra) ? v.extra : [v.extra], `${at}.extra`)
  }

  function contents (v, at) {
    const kinds = {
      text: () => string(`${at}.text`, v.text),
      translate: () => {
        string(`${at}.translate`, v.translate)
        // Every other game reads past one that is no string.
        if (protocol >= 762 && protocol <= 764 && isMap(v.fallback)) bad(`${at}.fallback`, 'no string')
        for (const [i, a] of [v.with ?? []].flat().entries()) if (typeof a === 'object') component(a, `${at}.with[${i}]`)
      },
      keybind: () => string(`${at}.keybind`, v.keybind),
      score: () => { if (v.score?.name === undefined || v.score.objective === undefined) bad(`${at}.score`, 'needs a name and an objective') },
      selector: () => string(`${at}.selector`, v.selector),
      nbt: () => { if (!['block', 'entity', ...protocol >= 573 ? ['storage'] : []].some(k => k in v)) bad(at, 'nbt of nothing') },
      object: () => {
        const of = v.object ?? ('sprite' in v ? 'atlas' : 'player')
        if (of === 'atlas' ? v.sprite === undefined : of !== 'player' || v.player === undefined) bad(`${at}.object`, `no ${of} of this kind`)
        if (v.fallback !== undefined) component(v.fallback, `${at}.fallback`)
      }
    }
    if (protocol < 335) delete kinds.keybind
    if (protocol < 477) delete kinds.nbt
    if (protocol < 773) delete kinds.object
    if (!json && v.type !== undefined && !(v.type in kinds)) return bad(at, `no such type as ${v.type}`)
    // The server leaves out what kind of picture one is.
    const there = k => k in v || (k === 'object' && ('sprite' in v || 'player' in v))
    const kind = !json && v.type !== undefined ? v.type : Object.keys(kinds).find(there)
    if (!kind || !there(kind)) return bad(at, `no contents this game knows in ${JSON.stringify(v).slice(0, 200)}`)
    kinds[kind]()
  }

  function style (v, at) {
    if (!json) {
      if (v.color !== undefined && !(typeof v.color === 'string' && (COLORS.has(v.color) || /^#[0-9a-fA-F]{1,6}$/.test(v.color)))) bad(`${at}.color`, `no such color as ${v.color}`)
      for (const f of FLAGS) if (v[f] !== undefined && typeof v[f] !== 'number') bad(`${at}.${f}`, `${v[f]} is not yes or no`)
      if (typeof v.font === 'string') id(`${at}.font`, v.font)
      if (v.insertion !== undefined) string(`${at}.insertion`, v.insertion)
      if (protocol >= 769 && Array.isArray(v.shadow_color) && v.shadow_color.length !== 4) bad(`${at}.shadow_color`, 'not four numbers')
    }
    const [click, hover] = protocol >= NEW_FORM_FROM ? [v.click_event, v.hover_event] : [v.clickEvent, v.hoverEvent]
    if (click !== undefined && !json) clicked(click, `${at}.click`)
    if (hover !== undefined) hovered(hover, `${at}.hover`)
  }

  function clicked (e, at) {
    const old = protocol < NEW_FORM_FROM
    const field = { open_url: 'url', run_command: 'command', suggest_command: 'command', change_page: 'page', copy_to_clipboard: 'value', ...protocol >= 771 && { show_dialog: 'dialog', custom: 'id' } }[e.action]
    if (!field) return bad(at, `no such action as ${e.action}`)
    const value = e[old ? 'value' : field]
    if (value === undefined) return bad(at, `${e.action} without its ${old ? 'value' : field}`)
    if (old) return string(at, value)
    if (field === 'url') { let ok = false; try { ok = /^https?:$/.test(new URL(value).protocol) && !/\s/.test(value) } catch {} if (!ok) bad(at, `${value} is no address`) }
    // eslint-disable-next-line no-control-regex
    if (field === 'command' && /[\u0000-\u001f\u007f§]/.test(value)) bad(at, 'a letter no command may have')
    if (field === 'page' && !(value > 0)) bad(at, `page ${value}`)
  }

  function hovered (e, at) {
    if (json) {
      if (e.action === 'show_text') component(e.contents ?? e.value ?? '', at)
      return
    }
    const of = protocol >= NEW_FORM_FROM ? e : e.contents
    if (e.action === 'show_text') return of === undefined || (of === e && e.value === undefined) ? bad(at, 'no text') : component(of === e ? e.value : of, at)
    if (e.action === 'show_item') return stack(typeof of === 'string' ? { id: of } : of, at)
    if (e.action !== 'show_entity') return bad(at, `no such action as ${e.action}`)
    const [type, uuid] = protocol >= NEW_FORM_FROM ? [of?.id, of?.uuid] : [of?.type, of?.id]
    if (uuid === undefined) bad(at, 'an entity without its UUID')
    known(at, 'entity_type', type)
    if (of?.name !== undefined) component(of.name, `${at}.name`)
  }

  function stack (v, at) {
    if (!isMap(v)) return bad(at, 'no item')
    known(at, 'item', v.id)
    if (protocol >= 775 && v.count !== undefined && !(v.count >= 1 && v.count <= 99)) bad(at, `${v.count} of an item`)
    if (protocol < NAMES_FROM) return
    for (const [key, value] of Object.entries(v.components ?? {})) {
      const name = key.replace(/^!/, '').replace(/^minecraft:/, '')
      if (!(protocol >= SINCE[name])) bad(at, `no such component as ${name}`)
      else if (key[0] !== '!') part(name, value, `${at}.${name}`)
    }
  }

  // The value of an item's component, as far as it names something or holds a text.
  function part (name, v, at) {
    // Up to 1.21.4 an item keeps its texts as JSON.
    const text = x => {
      if (protocol >= NEW_FORM_FROM) return component(x, at)
      try { x = JSON.parse(x) } catch { return bad(at, 'no JSON') }
      // The same reader, for which JSON's own yes and no are fine.
      component(JSON.parse(JSON.stringify(x), (_, y) => typeof y === 'boolean' ? Number(y) : y), at)
    }
    const effects = list => (list ?? []).forEach(e => known(at, 'effect', e.id))
    switch (name) {
      case 'custom_name': case 'item_name': return text(v)
      case 'lore': return v.forEach(text)
      case 'written_book_content': return (v.pages ?? []).forEach(p => text(isMap(p) && 'raw' in p ? p.raw : p))
      case 'enchantments': case 'stored_enchantments':
        if (protocol >= NEW_FORM_FROM && isMap(v.levels)) return bad(at, 'levels in a compound of their own')
        for (const [e, level] of Object.entries(isMap(v.levels) ? v.levels : v)) {
          known(at, 'enchantment', e)
          if (!(level >= (protocol >= 768 ? 1 : 0) && level <= 255)) bad(at, `level ${level}`)
        }
        return
      case 'trim': known(at, 'trim_material', v.material); return known(at, 'trim_pattern', v.pattern)
      case 'potion_contents':
        if (typeof v === 'string') return known(at, 'potion', v)
        if (v.potion) known(at, 'potion', v.potion)
        return effects(v.custom_effects)
      case 'suspicious_stew_effects': return effects(v)
      case 'container': return v.forEach(s => stack(s.item, at))
      case 'bundle_contents': case 'charged_projectiles': return v.forEach(s => stack(s, at))
      case 'use_remainder': return stack(v, at)
      case 'pot_decorations': if (protocol >= 777 && Array.isArray(v)) bad(at, 'a list')
    }
  }

  component(text, '')
  return out
}

const TAGS = new Set(['byte', 'short', 'int', 'long', 'float', 'double', 'byteArray', 'string', 'list', 'compound', 'intArray', 'longArray'])
// A metadata entry looks like a tag, but has a key.
const isTag = v => isMap(v) && TAGS.has(v.type) && 'value' in v && !('key' in v)
/** Packets with data that may hold a text somewhere, where a field of the others is one. */
const DATA = new Set(['registry_data', 'tile_entity_data', 'nbt_query_response', 'show_dialog', 'map_chunk', 'login', 'respawn', 'declare_recipes', 'entity_effect'])
/** Components of an item that are, or hold, a text. The others are data. */
const TEXT_PARTS = new Set(['custom_name', 'item_name', 'lore', 'written_book_content', 'sign_text_front', 'sign_text_back'])
/** Packets without any, which are long. */
const NONE = new Set(['tags', 'declare_commands', 'update_light', 'unlock_recipes', 'chunk_biomes', 'custom_payload', 'tab_complete', 'level_chunk'])
const MARKS = ['click_event', 'hover_event', 'clickEvent', 'hoverEvent', 'translate', 'sprite', 'keybind']

/** What the game of `protocol` refuses in the texts of a packet it is sent, wherever they are in it. */
export function textFaults (protocol, state, name, data) {
  if (NONE.has(name) && !(name === 'tab_complete' && protocol >= NBT_FROM)) return []
  const out = []
  const check = (at, text) => out.push(...faults(text, protocol).map(f => `${at.replace(/^\./, '')} ${f}`))

  // Data: every part of it that looks like a text, and the items of a dialog.
  const search = (at, v) => {
    if (typeof v === 'string') return stored(at, v)
    if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return
    if (Array.isArray(v)) { if (typeof v[0] !== 'number') v.forEach((x, i) => search(`${at}[${i}]`, x)); return }
    if (MARKS.some(m => m in v)) return check(at, v)
    if (v.type === 'minecraft:item' && isMap(v.item) && protocol >= 771) check(`${at}.item`, { text: '', hover_event: { action: 'show_item', ...v.item } })
    for (const [k, x] of Object.entries(v)) search(`${at}.${k}`, x)
  }
  // A string that holds a text as JSON.
  const stored = (at, s) => {
    // The Gson of 1.9 to 1.11.2 takes no string by itself.
    if (protocol >= 107 && protocol <= 316 && /^"(?:[^"\\]|\\.)*"$/s.test(s)) out.push(`${at.replace(/^\./, '')} text: a string alone`)
    if (!/^\s*(?:\{"|\["|\[\{")/.test(s)) return
    let v
    try { v = JSON.parse(s, (_, y) => protocol >= NBT_FROM && typeof y === 'boolean' ? Number(y) : y) } catch { return }
    if (protocol < NBT_FROM || state === 'login' || MARKS.some(m => s.includes(`"${m}"`))) check(at, v)
  }
  const walk = (at, v, inData) => {
    if (typeof v === 'string') return at.endsWith('plainMessage') ? undefined : stored(at, v)
    if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return
    if (Array.isArray(v)) { if (typeof v[0] !== 'number') v.forEach((x, i) => walk(`${at}[${i}]`, x, inData)); return }
    if (isTag(v)) {
      const text = plain(v)
      if (inData || protocol < NBT_FROM) return search(at, text)
      // A score's look and a chat type's are the style of a text alone.
      return check(at, /styl/i.test(at.split('.').at(-1)) && isMap(text) ? { text: '', ...text } : text)
    }
    const part = typeof v.type === 'string' && 'data' in v ? v.type.replace(/^minecraft:/, '') : null
    for (const [k, x] of Object.entries(v)) walk(`${at}.${k}`, x, inData || k === 'nbtData' || (part !== null && !TEXT_PARTS.has(part)))
  }
  walk('', data, DATA.has(name))
  return out
}
