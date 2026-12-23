import java.io.InputStream;
import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassModel;
import java.lang.classfile.constantpool.StringEntry;
import java.lang.classfile.instruction.InvokeInstruction;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;
import java.util.zip.ZipFile;

/**
 * Which line of which blockstates file draws each block state of 1.8 to 1.12.2, and in which render layer.
 *
 *     java -cp classes OldLooks <out.json> <client.jar> <its libraries...>
 *
 * In these versions the client's code picks the file and leaves out properties before it looks the state up, so the
 * files alone don't tell. The jars have no names: a class is found by the texts in it, a method by its types.
 * Nothing is started but the registries and the list of which state is drawn by what. No window opens.
 *
 * The answer is { block: { layer, tinted, placed, states: { "<ID * 16 + damage>": "file#variant" or null } } }.
 * `placed` says the block looks at its neighbors before it is drawn, so a state alone doesn't tell the variant.
 */
public final class OldLooks {
  static URLClassLoader loader;

  static Class<?> load(String name) throws Exception {
    return Class.forName(name, false, loader);
  }

  static Object call(Method m, Object on, Object... given) throws Exception {
    m.setAccessible(true);
    return m.invoke(on, given);
  }

  static Method declared(Class<?> c, Class<?> gives, Class<?>... takes) {
    List<Method> found = new ArrayList<>();
    for (Method m : c.getDeclaredMethods()) {
      if (!m.isBridge() && m.getReturnType() == gives && java.util.Arrays.equals(m.getParameterTypes(), takes)) found.add(m);
    }
    if (found.size() != 1) throw new IllegalStateException(found.size() + " methods of " + c + " fit: " + found);
    return found.get(0);
  }

  static boolean overridden(Class<?> block, Class<?> base, Method m) {
    for (Class<?> k = block; k != base; k = k.getSuperclass()) {
      try {
        k.getDeclaredMethod(m.getName(), m.getParameterTypes());
        return true;
      } catch (NoSuchMethodException e) { /* the next one up */ }
    }
    return false;
  }

  static String quote(Object s) {
    return s == null ? "null" : "\"" + s + "\"";
  }

  public static void main(String[] args) throws Exception {
    List<URL> all = new ArrayList<>();
    for (int i = 1; i < args.length; i++) all.add(Path.of(args[i]).toUri().toURL());
    loader = new URLClassLoader(all.toArray(new URL[0]), ClassLoader.getPlatformClassLoader());

    String start = null, blocks = null, models = null;
    try (ZipFile zip = new ZipFile(args[1])) {
      for (var e : Collections.list(zip.entries())) {
        String n = e.getName();
        if (!n.endsWith(".class") || n.contains("/") && !n.startsWith("net/minecraft/")) continue;
        ClassModel m;
        try (InputStream in = zip.getInputStream(e)) {
          m = ClassFile.of().parse(in.readAllBytes());
        }
        String name = n.substring(0, n.length() - 6).replace('/', '.');
        boolean holder = false, shaper = false;
        for (var c : m.constantPool()) {
          if (!(c instanceof StringEntry s)) continue;
          holder |= s.stringValue().startsWith("Accessed Blocks before Bootstrap");
          shaper |= s.stringValue().equals("minecraft:blocks/planks_oak");
        }
        if (shaper) models = name;
        if (!holder) continue;
        blocks = name;
        for (var method : m.methods()) {
          if (!method.methodName().equalsString("<clinit>")) continue;
          for (var code : method.code().orElseThrow()) {
            if (start == null && code instanceof InvokeInstruction i && i.type().equalsString("()Z")) start = i.owner().asInternalName().replace('/', '.');
          }
        }
      }
    }
    for (Method m : load(start).getDeclaredMethods()) {
      if (Modifier.isStatic(m.getModifiers()) && Modifier.isPublic(m.getModifiers()) && m.getParameterCount() == 0 && m.getReturnType() == void.class) {
        m.invoke(null);
        break;
      }
    }
    Map<Class<?>, Integer> types = new LinkedHashMap<>();
    for (Field f : load(blocks).getDeclaredFields()) types.merge(f.getType(), 1, Integer::sum);
    Class<?> blockType = types.entrySet().stream().max(Map.Entry.comparingByValue()).orElseThrow().getKey();

    // The list of states, which is the only one of the block type's own that holds states.
    Map<Integer, Object> states = new LinkedHashMap<>();
    Class<?> stateType = null;
    for (Method m : blockType.getDeclaredMethods()) {
      if (Modifier.isStatic(m.getModifiers()) && m.getParameterCount() == 1 && m.getParameterTypes()[0] == int.class && m.getReturnType().isInterface()) stateType = m.getReturnType();
    }
    for (Field f : blockType.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || !Iterable.class.isAssignableFrom(f.getType())) continue;
      f.setAccessible(true);
      Object registry = f.get(null);
      if (!stateType.isInstance(((Iterable<?>) registry).iterator().next())) continue;
      Method numbered = null;
      for (Method m : registry.getClass().getDeclaredMethods()) {
        if (m.getParameterCount() == 1 && m.getParameterTypes()[0] == int.class && !m.getReturnType().isPrimitive() && !m.isBridge()) numbered = m;
      }
      for (int id = 0; id < 1 << 16; id++) {
        Object state = call(numbered, registry, id);
        if (state != null) states.put(id, state);
      }
    }
    Method blockOf = null;
    for (Method m : stateType.getMethods()) if (m.getReturnType() == blockType && m.getParameterCount() == 0) blockOf = m;

    // What draws each: the class that also holds the list of which properties to leave out.
    Class<?> shaper = load(models);
    Constructor<?> make = shaper.getConstructors()[0];
    Object shapes = make.newInstance((Object) null);
    Map<?, ?> drawn = null;
    for (Field f : shaper.getDeclaredFields()) {
      f.setAccessible(true);
      Object held = f.get(shapes);
      if (held == null || Map.class.isAssignableFrom(f.getType())) continue;
      for (Method m : held.getClass().getDeclaredMethods()) {
        if (m.getReturnType() == Map.class && m.getParameterCount() == 0) drawn = (Map<?, ?>) call(m, held);
      }
    }

    // The one enumeration a block gives without being asked anything, whose names are those of layers.
    Method layerOf = null;
    for (Method m : blockType.getDeclaredMethods()) {
      if (!m.getReturnType().isEnum() || m.getParameterCount() > 0) continue;
      for (Object o : m.getReturnType().getEnumConstants()) if (o.toString().equals("Mipped Cutout")) layerOf = m;
    }
    // What a block's state becomes with its neighbors known: a state for a state, something to read from, and a place.
    Method placed = null;
    for (Method m : blockType.getDeclaredMethods()) {
      Class<?>[] p = m.getParameterTypes();
      if (m.getReturnType() == stateType && p.length == 3 && p[0] == stateType && p[1].isInterface() && !p[2].isPrimitive() && !Modifier.isStatic(m.getModifiers())) {
        if (placed != null) throw new IllegalStateException("two of " + placed + " and " + m);
        placed = m;
      }
    }

    Map<String, StringJoiner> lists = new LinkedHashMap<>();
    Map<Object, String> names = new IdentityHashMap<>();
    int none = 0;
    for (var e : states.entrySet()) {
      Object block = call(blockOf, e.getValue());
      String name = names.computeIfAbsent(block, b -> b.toString().replaceFirst("^Block[{](minecraft:)?", "").replaceFirst("[}]$", ""));
      Object at = drawn.get(e.getValue());
      if (at == null) none++;
      if (!lists.containsKey(name)) {
        lists.put(name, new StringJoiner(",", "{\"layer\":" + quote(call(layerOf, block)) + ",\"placed\":" + overridden(block.getClass(), blockType, placed) + ",\"states\":{", "}}"));
      }
      lists.get(name).add("\"" + e.getKey() + "\":" + quote(at == null ? null : at.toString().replace("minecraft:", "")));
    }
    StringJoiner out = new StringJoiner(",\n", "{\n", "\n}\n");
    for (var e : lists.entrySet()) out.add(quote(e.getKey()) + ":" + e.getValue());
    Files.writeString(Path.of(args[0]), out.toString());
    System.err.println(lists.size() + " blocks, " + states.size() + " states, " + none + " drawn by no file");
    System.exit(0);
  }
}
