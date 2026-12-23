package refract;

import java.io.PrintStream;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.StringJoiner;
import java.util.TreeMap;

/**
 * Asks a Minecraft client what each of its block states is to the player: what they bump into and aim at,
 * how it digs and sounds, its light, and which of a click, a step or a change next to it the client works out by
 * itself. It starts the game's registries and nothing else.
 *
 * Usage: java -cp client.jar:libraries:classes refract.BlockFacts out.json [mappings.txt]
 *
 * The names in here are Mojang's. Up to 1.21.11 the jar has others, which the mapping file gives.
 */
public class BlockFacts {
    static final Map<String, String> CLASSES = new HashMap<>();
    static final Map<String, String> NAMES = new HashMap<>();
    /** "class member(args)" by Mojang's names, and what the jar calls it. */
    static final Map<String, String> MEMBERS = new HashMap<>();

    public static void main(String[] args) throws Exception {
        if (args.length > 1) readMappings(Path.of(args[1]));
        PrintStream log = System.err;
        any(find("net.minecraft.SharedConstants"), new String[] {"tryDetectVersion"});
        withoutOldWorlds();
        call(find("net.minecraft.server.Bootstrap"), "bootStrap");
        Files.writeString(Path.of(args[0]), dump());
        log.println("done");
        System.exit(0);
    }

    /**
     * Has the game not look up its chests and the like in what it knows of older worlds. It builds all of that for it, and goes on
     * making it quicker on every processor: 1.18.2 took 35 seconds of them, and takes 6 without. Before 1.16 it can't be told.
     */
    static void withoutOldWorlds() throws Exception {
        String said = "CHECK_DATA_FIXER_SCHEMA";
        Class<?> c = find("net.minecraft.SharedConstants");
        String name = MEMBERS.isEmpty() ? said : MEMBERS.get(name(c) + " " + said);
        if (name == null) return;
        Field f = c.getDeclaredField(name);
        f.setAccessible(true);
        f.set(null, false);
    }

    static void readMappings(Path file) throws Exception {
        String owner = "";
        List<String> lines = Files.readAllLines(file);
        for (String line : lines) {
            if (line.startsWith("#") || line.startsWith(" ")) continue;
            String[] p = line.substring(0, line.length() - 1).split(" -> ");
            CLASSES.put(p[0], p[1]);
            NAMES.put(p[1], p[0]);
        }
        for (String line : lines) {
            if (line.startsWith("#")) continue;
            if (!line.startsWith(" ")) {
                owner = line.substring(0, line.indexOf(" -> "));
                continue;
            }
            String[] p = line.trim().split(" -> ");
            String what = p[0].replaceFirst("^(\\d+:)+", "");
            MEMBERS.putIfAbsent(owner + " " + what.substring(what.indexOf(' ') + 1), p[1]);
        }
    }

    static Class<?> find(String... names) throws Exception {
        for (String n : names) {
            if (n == null) return null;
            try {
                return Class.forName(CLASSES.getOrDefault(n, n));
            } catch (ClassNotFoundException e) { /* the next one */ }
        }
        throw new ClassNotFoundException(names[0]);
    }

    static String name(Class<?> c) {
        return NAMES.getOrDefault(c.getName(), c.getName());
    }

    static String typeName(Class<?> c) {
        return c.isArray() ? typeName(c.getComponentType()) + "[]" : name(c);
    }

    /** What the jar calls the method `name` with these parameters in `owner`, or null. */
    static String inJar(Class<?> owner, String name, Class<?>... types) {
        if (MEMBERS.isEmpty()) return name;
        StringJoiner j = new StringJoiner(",", "(", ")");
        for (Class<?> t : types) j.add(typeName(t));
        return MEMBERS.get(name(owner) + " " + name + j);
    }

    static List<Class<?>> above(Class<?> c) {
        List<Class<?>> out = new ArrayList<>();
        for (Class<?> k = c; k != null; k = k.getSuperclass()) out.add(k);
        for (int i = 0; i < out.size(); i++) for (Class<?> k : out.get(i).getInterfaces()) if (!out.contains(k)) out.add(k);
        return out;
    }

    static final Map<String, Method> FOUND = new HashMap<>();

    /** The method called `name` that takes `given`, wherever above `c` it is. */
    static Method method(Class<?> c, String name, Object... given) {
        String key = c.getName() + " " + name + " " + given.length;
        if (FOUND.containsKey(key)) return FOUND.get(key);
        Method found = null;
        for (Class<?> k : above(c)) {
            for (Method m : k.getDeclaredMethods()) {
                if (m.getParameterCount() != given.length || m.isBridge()) continue;
                if (!m.getName().equals(inJar(k, name, m.getParameterTypes()))) continue;
                boolean fits = true;
                for (int i = 0; i < given.length; i++) {
                    Class<?> t = m.getParameterTypes()[i];
                    if (!t.isPrimitive() && given[i] != null && !t.isInstance(given[i])) fits = false;
                }
                if (fits && found == null) found = m;
            }
        }
        if (found != null) found.setAccessible(true);
        FOUND.put(key, found);
        return found;
    }

    static Object call(Object on, String name, Object... given) throws Exception {
        if (on == null) return null;
        Class<?> c = on instanceof Class<?> k ? k : on.getClass();
        Method m = method(c, name, given);
        if (m == null) throw new NoSuchMethodException(name(c) + "." + name);
        try {
            return m.invoke(on instanceof Class<?> ? null : on, given);
        } catch (InvocationTargetException e) {
            throw e.getCause() instanceof Exception x ? x : e;
        }
    }

    /** The first of `names` that `on` has, called. Null if it has none. */
    static Object any(Object on, String[] names, Object... given) throws Exception {
        for (String n : names) if (method(on instanceof Class<?> k ? k : on.getClass(), n, given) != null) return call(on, n, given);
        return null;
    }

    static Object field(Class<?> c, Object on, String name) throws Exception {
        for (Class<?> k : above(c)) {
            for (Field f : k.getDeclaredFields()) {
                String known = MEMBERS.isEmpty() ? name : MEMBERS.get(name(k) + " " + name);
                if (!f.getName().equals(known)) continue;
                f.setAccessible(true);
                return f.get(on);
            }
        }
        return null;
    }

    static String quote(String s) {
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    static String number(double d) {
        double v = Math.round(d * 1e4) / 1e4;
        return v == Math.rint(v) ? Long.toString((long) v) : Double.toString(v);
    }

    static final Map<String, Integer> SHAPES = new TreeMap<>();

    /** A shape as its boxes in sixteenths of a block. */
    static int shape(Object voxels) throws Exception {
        StringJoiner all = new StringJoiner(",", "[", "]");
        for (Object box : (List<?>) call(voxels, "toAabbs")) {
            StringJoiner j = new StringJoiner(",", "[", "]");
            for (String side : new String[] {"minX", "minY", "minZ", "maxX", "maxY", "maxZ"}) {
                j.add(number(16 * ((Number) field(box.getClass(), box, side)).doubleValue()));
            }
            all.add(j.toString());
        }
        return SHAPES.computeIfAbsent(all.toString(), k -> SHAPES.size());
    }

    /** What the client may do by itself with a block, by the method that does it. */
    static final String[][] DOES = {
        {"use", "use", "useWithoutItem", "useItemOn"},
        {"attack", "attack"},
        {"updateShape", "updateShape"},
        {"entityInside", "entityInside"},
        {"stepOn", "stepOn"},
        {"fallOn", "fallOn"},
        {"animateTick", "animateTick"},
        {"triggerEvent", "triggerEvent"},
        {"canBeReplaced", "canBeReplaced"},
        {"destroyed", "playerWillDestroy", "destroy"},
        {"skipRendering", "skipRendering"},
        {"signal", "getSignal"},
    };

    static String overrides(Class<?> block) {
        StringJoiner out = new StringJoiner(",", "{", "}");
        for (String[] what : DOES) {
            for (int i = 1; i < what.length; i++) {
                for (Class<?> k = block; k != null; k = k.getSuperclass()) {
                    String simple = name(k).replaceFirst(".*[.]", "");
                    if (simple.equals("Block") || simple.equals("BlockBehaviour")) break;
                    boolean here = false;
                    for (Method m : k.getDeclaredMethods()) {
                        if (!m.isBridge() && m.getName().equals(inJar(k, what[i], m.getParameterTypes()))) here = true;
                    }
                    if (here) {
                        out.add(quote(what[i]) + ":" + quote(simple));
                        break;
                    }
                }
            }
        }
        return out.toString();
    }

    /** The kind of sound a block makes, such as `stone`. From 26.4 on it is a set of sounds with a name. */
    static String sound(Object block, Object state) throws Exception {
        Object set = any(state, new String[] {"getSounds"});
        if (set instanceof Optional<?> o) {
            return o.isEmpty() ? "" : any(o.get(), new String[] {"identifier", "location"}).toString().replace("minecraft:", "");
        }
        Object type = any(block, new String[] {"getSoundType"}, state);
        if (type == null) type = call(state, "getSoundType");
        Object at = any(call(type, "getBreakSound"), new String[] {"getLocation", "location"});
        return at.toString().replaceFirst("^minecraft:block[.]", "").replaceFirst("[.]break$", "");
    }

    /** The tools that dig it faster. Up to 1.16.5: later they are tags in the jar. */
    static String tools(Object state) throws Exception {
        if (method(state.getClass(), "getMaterial") == null) return "";
        Class<?> items = find("net.minecraft.world.item.Items");
        StringJoiner out = new StringJoiner(" ");
        for (String tool : new String[] {"pickaxe", "axe", "shovel", "hoe", "sword", "shears"}) {
            Object item = field(items, null, tool.equals("shears") ? "SHEARS" : "DIAMOND_" + tool.toUpperCase());
            Object stack = STACKS.computeIfAbsent(tool, t -> stack(item));
            try {
                if (((Number) call(stack, "getDestroySpeed", state)).doubleValue() > 1) out.add(tool);
            } catch (IllegalStateException e) {
                // Shears and swords ask for tags from 1.16 on, and every tool from 1.17 on.
                if (tool.equals("pickaxe")) return "";
            }
        }
        return out.toString();
    }

    /**
     * What the game draws the block with: `solid` has no holes, `cutout` has, and `translucent` lets through what
     * is behind it. Leaves count as `solid`, as they are with fast graphics. Nothing from 26.1 on, where the
     * pictures decide.
     */
    static String layer(Object state) throws Exception {
        Class<?> types;
        try {
            types = find("net.minecraft.client.renderer.ItemBlockRenderTypes");
        } catch (ClassNotFoundException e) {
            Object layer = any(any(state, new String[] {"getBlock"}), new String[] {"getRenderLayer"});
            return layer == null ? "" : layer.toString().toLowerCase().replaceFirst("^mipped ", "");
        }
        Object layer = call(types, "getChunkRenderType", state);
        String name = layer instanceof Enum<?> e ? e.name() : (String) field(layer.getClass(), layer, "name");
        return name.toLowerCase().replaceFirst("_mipped$", "");
    }

    static Object colors;

    /** Whether the game colors parts of the block by where it stands or by its state. */
    static boolean tinted(Object registry, Object block) throws Exception {
        Class<?> type = find("net.minecraft.client.color.block.BlockColors");
        if (colors == null) colors = call(type, "createDefault");
        for (String name : new String[] {"blockColors", "sources"}) {
            Object all = field(type, colors, name);
            if (all instanceof Map<?, ?> m) return m.containsKey(block);
            if (all != null) return call(all, "byId", call(registry, "getId", block)) != null;
        }
        throw new NoSuchFieldException("BlockColors");
    }

    static final Map<String, Object> STACKS = new HashMap<>();

    static Object stack(Object item) {
        try {
            return find("net.minecraft.world.item.ItemStack").getConstructor(find("net.minecraft.world.level.ItemLike")).newInstance(item);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static String key(Object registry, Object block) throws Exception {
        return any(registry, new String[] {"getKey"}, block).toString().replace("minecraft:", "");
    }

    static String dump() throws Exception {
        Class<?> registries = find("net.minecraft.core.registries.BuiltInRegistries", "net.minecraft.core.Registry");
        Object blocks = field(registries, null, "BLOCK");
        Object ids = field(find("net.minecraft.world.level.block.Block"), null, "BLOCK_STATE_REGISTRY");
        Object nowhere = field(find("net.minecraft.world.level.EmptyBlockGetter"), null, "INSTANCE");
        Object zero = field(find("net.minecraft.core.BlockPos"), null, "ZERO");
        StringJoiner out = new StringJoiner(",\n", "{\n\"blocks\": {\n", "\n},\n");
        for (Object block : (Iterable<?>) blocks) {
            Object states = call(any(block, new String[] {"getStateDefinition"}), "getPossibleStates");
            StringJoiner list = new StringJoiner(",", "[", "]");
            String last = "";
            int first = -1, count = 0, id = 0;
            for (Object state : (Iterable<?>) states) {
                id = ((Number) call(ids, "getId", state)).intValue();
                if (first < 0) first = id;
                String one = facts(state, nowhere, zero);
                if (!one.equals(last)) {
                    if (count > 0) list.add("[" + count + "," + last + "]");
                    last = one;
                    count = 0;
                }
                count++;
            }
            list.add("[" + count + "," + last + "]");
            Object any = ((Iterable<?>) states).iterator().next();
            StringJoiner b = new StringJoiner(", ", quote(key(blocks, block)) + ": {", "}");
            b.add("\"first\": " + first);
            b.add("\"class\": " + quote(name(block.getClass()).replaceFirst(".*[.]", "")));
            b.add("\"does\": " + overrides(block.getClass()));
            b.add("\"sound\": " + quote(sound(block, any)));
            b.add("\"friction\": " + number(((Number) call(block, "getFriction")).doubleValue()));
            Object speed = any(block, new String[] {"getSpeedFactor"});
            if (speed != null) b.add("\"speed\": " + number(((Number) speed).doubleValue()));
            Object drops = any(any, new String[] {"requiresCorrectToolForDrops"});
            if (drops == null) drops = !(Boolean) call(call(any, "getMaterial"), "isAlwaysDestroyable");
            b.add("\"tool\": " + drops);
            String layer = layer(any);
            if (!layer.isEmpty()) b.add("\"layer\": " + quote(layer));
            if (tinted(blocks, block)) b.add("\"tinted\": true");
            String dug = tools(any);
            if (!dug.isEmpty()) b.add("\"dug\": " + quote(dug));
            b.add("\"states\": " + list);
            out.add(b.toString());
        }
        String[] shapes = new String[SHAPES.size()];
        SHAPES.forEach((k, v) -> shapes[v] = k);
        return out + "\"shapes\": [\n" + String.join(",\n", shapes) + "\n]\n}\n";
    }

    /**
     * [collision, outline, light given, light taken, hides its neighbours, hardness, moved about, replaceable,
     * hides a neighbour's side that one of its own covers]
     */
    static String facts(Object state, Object nowhere, Object zero) throws Exception {
        StringJoiner j = new StringJoiner(",", "[", "]");
        j.add("" + shape(call(state, "getCollisionShape", nowhere, zero)));
        j.add("" + shape(call(state, "getShape", nowhere, zero)));
        j.add("" + call(state, "getLightEmission"));
        Object taken = any(state, new String[] {"getLightBlock"}, nowhere, zero);
        j.add("" + (taken != null ? taken : any(state, new String[] {"getLightBlock", "getLightDampening"})));
        Object solid = any(state, new String[] {"isSolidRender"}, nowhere, zero);
        j.add((Boolean) (solid != null ? solid : call(state, "isSolidRender")) ? "1" : "0");
        j.add(number(((Number) call(state, "getDestroySpeed", nowhere, zero)).doubleValue()));
        Object offset = any(state, new String[] {"getOffset"}, nowhere, zero);
        j.add(offsets(state, offset) ? "1" : "0");
        Object replaced = any(state, new String[] {"canBeReplaced"});
        if (replaced == null) replaced = call(call(state, "getMaterial"), "isReplaceable");
        j.add((Boolean) replaced ? "1" : "0");
        j.add((Boolean) call(state, "canOcclude") ? "1" : "0");
        return j.toString();
    }

    static boolean offsets(Object state, Object offset) throws Exception {
        Object has = any(state, new String[] {"hasOffsetFunction"});
        if (has != null) return (Boolean) has;
        for (Class<?> k = state.getClass(); k != null; k = k.getSuperclass()) {
            Object block = any(state, new String[] {"getBlock"});
            Object type = any(block, new String[] {"getOffsetType"});
            if (type != null) return !type.toString().equals("NONE") && ((Enum<?>) type).ordinal() != 0;
        }
        return false;
    }
}
