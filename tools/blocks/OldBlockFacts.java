import java.io.InputStream;
import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassModel;
import java.lang.classfile.TypeKind;
import java.lang.classfile.constantpool.StringEntry;
import java.lang.classfile.instruction.InvokeInstruction;
import java.lang.constant.ClassDesc;
import java.lang.constant.MethodTypeDesc;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.lang.reflect.Proxy;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;
import java.util.function.Predicate;
import java.util.zip.ZipFile;

/**
 * What each block state of 1.8 to 1.13.2 is to the player: what they bump into and aim at, how long it takes to dig
 * and with what, and whether a click does something. The same answers BlockFacts.java gives for 1.14.4 and newer.
 *
 *     java -cp classes OldBlockFacts <server.jar> <out.json>
 *
 * Those jars have no names, so every method is found by the types it takes and gives, and checked against blocks
 * whose answer is known. Each state stands alone at 0 64 0 with air around it. Nothing but the registries is started.
 */
public final class OldBlockFacts {
  static URLClassLoader loader;
  static Class<?> blockType, stateType, positionType, readerType, worldType, playerType;
  /** What the made-up world answers at 0 64 0, and everywhere else. */
  public static Object here, air;
  public static Object centre;

  static Class<?> load(String name) throws Exception {
    return Class.forName(name, false, loader);
  }

  static List<Method> methods(Class<?> c, Predicate<Method> wanted) {
    List<Method> out = new ArrayList<>();
    for (Method m : c.getDeclaredMethods()) if (!m.isBridge() && wanted.test(m)) out.add(m);
    for (Method m : out) m.setAccessible(true);
    return out;
  }

  static boolean takes(Method m, Class<?>... types) {
    return Arrays.equals(m.getParameterTypes(), types);
  }

  static Method one(String what, List<Method> found) {
    if (found.size() != 1) throw new IllegalStateException(what + ": " + found.size() + " methods fit: " + found);
    return found.get(0);
  }

  static Object call(Method m, Object on, Object... given) throws Exception {
    try {
      return m.invoke(on, given);
    } catch (InvocationTargetException e) {
      throw e.getCause() instanceof Exception x ? x : new IllegalStateException(e.getCause());
    }
  }

  public static Object stateAt(Object position) {
    return position.equals(centre) ? here : air;
  }

  /** A world that answers with `stateAt` and has nothing else in it: no constructor of the game runs. */
  static Object world() throws Exception {
    ClassDesc self = ClassDesc.of("RefractWorld"), facts = ClassDesc.of("OldBlockFacts"), object = ClassDesc.of("java.lang.Object");
    byte[] bytes = ClassFile.of(ClassFile.StackMapsOption.DROP_STACK_MAPS).build(self, c -> {
      c.withVersion(50, 0).withFlags(1).withSuperclass(worldType.describeConstable().orElseThrow());
      for (Method m : readerType.getMethods()) {
        if (!Modifier.isAbstract(m.getModifiers())) continue;
        Class<?> gives = m.getReturnType();
        ClassDesc type = gives.describeConstable().orElseThrow();
        List<ClassDesc> taken = new ArrayList<>();
        for (Class<?> p : m.getParameterTypes()) taken.add(p.describeConstable().orElseThrow());
        c.withMethodBody(m.getName(), MethodTypeDesc.of(type, taken), 1, code -> {
          if (gives == stateType) {
            code.aload(1).invokestatic(facts, "stateAt", MethodTypeDesc.of(object, object)).checkcast(type).areturn();
          } else if (gives == void.class) {
            code.return_();
          } else if (gives.isPrimitive()) {
            TypeKind kind = TypeKind.from(type);
            switch (kind) {
              case LONG -> code.lconst_0();
              case FLOAT -> code.fconst_0();
              case DOUBLE -> code.dconst_0();
              default -> code.iconst_0();
            }
            code.return_(kind);
          } else {
            code.aconst_null().areturn();
          }
        });
      }
    });
    ClassLoader made = new ClassLoader(loader) {
      @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
        if (name.equals("RefractWorld")) return defineClass(name, bytes, 0, bytes.length);
        if (name.equals("OldBlockFacts")) return OldBlockFacts.class;
        throw new ClassNotFoundException(name);
      }
    };
    Field unsafe = sun.misc.Unsafe.class.getDeclaredField("theUnsafe");
    unsafe.setAccessible(true);
    return ((sun.misc.Unsafe) unsafe.get(null)).allocateInstance(made.loadClass("RefractWorld"));
  }

  /** The same for a game that asks for nothing more than something to read blocks from. */
  static Object reader() {
    return Proxy.newProxyInstance(loader, new Class<?>[] {readerType}, (self, m, given) -> {
      Class<?> gives = m.getReturnType();
      if (gives == stateType) return stateAt(given[0]);
      if (m.getName().equals("hashCode")) return 1;
      if (gives == boolean.class) return false;
      if (gives == int.class) return 0;
      if (gives.isPrimitive()) return null;
      // What fluid is there: the state knows.
      for (Method f : stateType.getMethods()) if (f.getReturnType() == gives && f.getParameterCount() == 0 && given != null) return call(f, stateAt(given[0]));
      return null;
    });
  }

  static String quote(String s) {
    return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
  }

  static String number(double d) {
    double v = Math.round(d * 1e4) / 1e4;
    return v == Math.rint(v) ? Long.toString((long) v) : Double.toString(v);
  }

  static final Map<String, Integer> SHAPES = new LinkedHashMap<>();

  static double[] sides(Object box) throws Exception {
    double[] out = new double[6];
    int n = 0;
    for (Field f : box.getClass().getDeclaredFields()) {
      if (f.getType() != double.class || Modifier.isStatic(f.getModifiers())) continue;
      f.setAccessible(true);
      out[n++] = f.getDouble(box);
    }
    return out;
  }

  static int shape(List<double[]> boxes) {
    StringJoiner all = new StringJoiner(",", "[", "]");
    for (double[] box : boxes) {
      StringJoiner j = new StringJoiner(",", "[", "]");
      for (double side : box) j.add(number(16 * side));
      all.add(j.toString());
    }
    return SHAPES.computeIfAbsent(all.toString(), k -> SHAPES.size());
  }

  static final Map<String, Object> BLOCKS = new LinkedHashMap<>();

  /** The one no-argument boolean of the block's material that answers `yes` and `no` for these blocks. */
  static Predicate<Object> material(String what, List<String> yes, List<String> no) throws Exception {
    for (Field f : blockType.getDeclaredFields()) {
      if (Modifier.isStatic(f.getModifiers()) || f.getType().getClassLoader() != loader) continue;
      f.setAccessible(true);
      for (Method m : methods(f.getType(), m -> m.getReturnType() == boolean.class && m.getParameterCount() == 0)) {
        Predicate<Object> asks = block -> {
          try {
            return (Boolean) call(m, f.get(block));
          } catch (Exception e) {
            throw new IllegalStateException(e);
          }
        };
        try {
          if (yes.stream().allMatch(b -> asks.test(BLOCKS.get(b))) && no.stream().noneMatch(b -> asks.test(BLOCKS.get(b)))) return asks;
        } catch (RuntimeException e) { /* not a material */ }
      }
    }
    throw new IllegalStateException("no method for " + what);
  }

  static boolean hits(Method aimed, Object block, Object state) throws Exception {
    return (Boolean) (aimed.getParameterCount() == 2 ? call(aimed, block, state, false) : call(aimed, block, state));
  }

  /** Whether the player's look stops at a block at all. It goes through fire here, whatever its bounds are. */
  static Method aimed(Map<Integer, Object> states, Method blockOf) throws Exception {
    List<Method> found = methods(blockType, m -> m.getReturnType() == boolean.class && takes(m, stateType, boolean.class));
    if (found.isEmpty()) found = methods(blockType, m -> m.getReturnType() == boolean.class && takes(m, stateType));
    List<Method> right = new ArrayList<>();
    for (Method m : found) {
      boolean fits = true;
      for (Object state : states.values()) {
        Object block = call(blockOf, state);
        boolean through = block == BLOCKS.get("fire") || block == BLOCKS.get("air") || block == BLOCKS.get("water");
        boolean stops = block == BLOCKS.get("stone") || block == BLOCKS.get("torch") || block == BLOCKS.get("cobweb") || block == BLOCKS.get("web") || block == BLOCKS.get("ladder");
        if (through || stops) fits &= hits(m, block, state) == stops;
      }
      if (fits) right.add(m);
    }
    return one("aimed at", right);
  }

  static boolean overridden(Class<?> block, Method base) {
    for (Class<?> k = block; k != blockType; k = k.getSuperclass()) {
      for (Method m : k.getDeclaredMethods()) if (m.getName().equals(base.getName()) && takes(m, base.getParameterTypes())) return true;
    }
    return false;
  }

  static String startOf(ZipFile zip, List<String> holders) throws Exception {
    String start = null;
    for (var e : Collections.list(zip.entries())) {
      String n = e.getName();
      if (!n.endsWith(".class") || n.contains("/") && !n.startsWith("net/minecraft/")) continue;
      ClassModel m;
      try (InputStream in = zip.getInputStream(e)) {
        m = ClassFile.of().parse(in.readAllBytes());
      }
      for (String kind : new String[] {"Blocks", "Items"}) {
        boolean is = false;
        for (var c : m.constantPool()) is |= c instanceof StringEntry s && s.stringValue().startsWith("Accessed " + kind + " before Bootstrap");
        if (!is) continue;
        holders.set(kind.equals("Blocks") ? 0 : 1, n.substring(0, n.length() - 6).replace('/', '.'));
        for (var method : m.methods()) {
          if (!method.methodName().equalsString("<clinit>")) continue;
          for (var code : method.code().orElseThrow()) {
            if (start == null && code instanceof InvokeInstruction i && i.type().equalsString("()Z")) start = i.owner().asInternalName().replace('/', '.');
          }
        }
      }
    }
    return start;
  }

  static Class<?> commonType(Class<?> holder) {
    Map<Class<?>, Integer> seen = new HashMap<>();
    for (Field f : holder.getDeclaredFields()) seen.merge(f.getType(), 1, Integer::sum);
    return seen.entrySet().stream().max(Map.Entry.comparingByValue()).orElseThrow().getKey();
  }

  public static void main(String[] args) throws Exception {
    List<String> holders = new ArrayList<>(List.of("", ""));
    String start;
    try (ZipFile zip = new ZipFile(args[0])) {
      start = startOf(zip, holders);
    }
    loader = new URLClassLoader(new URL[] {Path.of(args[0]).toUri().toURL()}, ClassLoader.getPlatformClassLoader());
    for (Method m : load(start).getDeclaredMethods()) {
      if (Modifier.isStatic(m.getModifiers()) && Modifier.isPublic(m.getModifiers()) && m.getParameterCount() == 0 && m.getReturnType() == void.class) {
        m.invoke(null);
        break;
      }
    }
    blockType = commonType(load(holders.get(0)));
    Class<?> itemType = commonType(load(holders.get(1)));
    stateType = one("a state by its number", methods(blockType, m -> Modifier.isStatic(m.getModifiers()) && takes(m, int.class) && m.getReturnType().isInterface())).getReturnType();

    // A click: the only yes or no that takes the three coordinates of where the block was hit.
    Method use = one("use", methods(blockType, m -> m.getReturnType() == boolean.class && Arrays.stream(m.getParameterTypes()).filter(p -> p == float.class).count() == 3));
    for (Class<?> p : use.getParameterTypes()) {
      if (p == stateType || p.isPrimitive() || p.isEnum()) continue;
      boolean position = Arrays.stream(p.getConstructors()).anyMatch(c -> Arrays.equals(c.getParameterTypes(), new Class<?>[] {int.class, int.class, int.class}));
      if (position && positionType == null) positionType = p;
      else if (worldType == null) worldType = p;
      else if (playerType == null) playerType = p;
    }
    for (Method m : blockType.getDeclaredMethods()) for (Class<?> p : m.getParameterTypes()) {
      if (readerType == null && p.isInterface() && p.isAssignableFrom(worldType) && !methods(p, r -> r.getReturnType() == stateType && takes(r, positionType)).isEmpty()) readerType = p;
    }
    centre = positionType.getConstructor(int.class, int.class, int.class).newInstance(0, 64, 0);
    boolean shapes = methods(blockType, m -> Arrays.asList(m.getParameterTypes()).contains(List.class) && !Modifier.isStatic(m.getModifiers()) && m.getReturnType() == void.class && m.getParameterCount() > 4).isEmpty();
    Object world = shapes ? reader() : world(), reader = shapes ? world : reader();

    // Every state by its number, and every block by its name.
    Map<Integer, Object> states = new java.util.TreeMap<>();
    for (Field f : blockType.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || !Iterable.class.isAssignableFrom(f.getType())) continue;
      f.setAccessible(true);
      Object registry = f.get(null);
      Object first = ((Iterable<?>) registry).iterator().next();
      if (!stateType.isInstance(first)) continue;
      // By number, not by state: 1.12's tripwire has several numbers for one state.
      Method numbered = one("a state by its number", methods(registry.getClass(), m -> takes(m, int.class) && !m.getReturnType().isPrimitive()));
      for (int id = 0; id < 1 << 16; id++) {
        Object state = call(numbered, registry, id);
        if (state != null) states.put(id, state);
      }
    }
    Method blockOf = null;
    for (Method m : stateType.getMethods()) if (m.getReturnType() == blockType && m.getParameterCount() == 0) blockOf = m;
    Map<Object, String> names = new java.util.IdentityHashMap<>();
    for (Object state : states.values()) {
      Object block = call(blockOf, state);
      if (names.containsKey(block)) continue;
      String name = block.toString().replaceFirst("^Block[{](minecraft:)?", "").replaceFirst("[}]$", "");
      names.put(block, name);
      BLOCKS.put(name, block);
    }
    air = states.get(0);

    Predicate<Object> byHand = material("dug by hand", List.of("dirt", "sand", "glass", "gravel", "ladder"), List.of("stone", "iron_block", "anvil", "cobblestone", "snow_layer".concat("")).stream().map(b -> BLOCKS.containsKey(b) ? b : "snow").toList());
    Predicate<Object> replaced = material("replaced", List.of("water", "lava", "fire", "vine"), List.of("stone", "dirt", "torch", "glass"));
    Method hardness = one("hardness", methods(blockType, m -> m.getReturnType() == float.class && Arrays.asList(m.getParameterTypes()).contains(positionType) && !Arrays.asList(m.getParameterTypes()).contains(playerType)));
    Method attack = methods(blockType, m -> m.getReturnType() == void.class && (takes(m, worldType, positionType, playerType) || takes(m, stateType, worldType, positionType, playerType))).get(0);

    Method aimed = aimed(states, blockOf);

    // How a tool digs: Item's float for a stack and a block, or its state.
    Method speed = one("speed", methods(itemType, m -> m.getReturnType() == float.class && m.getParameterCount() == 2 && (m.getParameterTypes()[1] == blockType || m.getParameterTypes()[1] == stateType)));
    Class<?> stackType = speed.getParameterTypes()[0];
    Constructor<?> newStack = Arrays.stream(stackType.getConstructors()).filter(c -> c.getParameterCount() == 1 && c.getParameterTypes()[0].isAssignableFrom(itemType) && !c.getParameterTypes()[0].isAssignableFrom(blockType)).findFirst()
        .orElseGet(() -> Arrays.stream(stackType.getConstructors()).filter(c -> c.getParameterCount() == 1 && c.getParameterTypes()[0].isInterface() && c.getParameterTypes()[0].isAssignableFrom(itemType)).findFirst().orElseThrow());
    Map<String, Object> tools = tools(itemType);

    Method boxes = null, outline = null, look = null;
    Method toBoxes = null;
    if (shapes) {
      Object stone = BLOCKS.get("stone"), torch = BLOCKS.get("torch"), fence = BLOCKS.get("oak_fence");
      for (Method m : methods(blockType, m -> takes(m, stateType, readerType, positionType) && !m.getReturnType().isPrimitive())) {
        Method list = null;
        for (Method l : m.getReturnType().getMethods()) if (l.getReturnType() == List.class && l.getParameterCount() == 0) list = l;
        if (list == null) continue;
        list.setAccessible(true);
        toBoxes = list;
        List<double[]> t = voxels(m, toBoxes, reader, torch, states, names), f = voxels(m, toBoxes, reader, fence, states, names), s = voxels(m, toBoxes, reader, stone, states, names);
        if (s.isEmpty() || f.isEmpty()) continue;
        if (t.isEmpty() && f.get(0)[4] == 1.5) boxes = m;
        if (!t.isEmpty() && f.get(0)[4] == 1 && outline == null) outline = m;
      }
    } else {
      boxes = one("boxes", methods(blockType, m -> Arrays.asList(m.getParameterTypes()).contains(List.class) && !Modifier.isStatic(m.getModifiers()) && m.getReturnType() == void.class && m.getParameterCount() > 4));
      List<Method> modern = methods(blockType, m -> takes(m, stateType, readerType, positionType) && Arrays.stream(m.getReturnType().getDeclaredFields()).filter(f -> f.getType() == double.class && !Modifier.isStatic(f.getModifiers())).count() == 6);
      if (modern.isEmpty()) look = one("bounds", methods(blockType, m -> m.getReturnType() == void.class && takes(m, readerType, positionType)));
      // 1.9 to 1.12.2 have two: what is aimed at, and what is bumped into, which is empty for a torch.
      for (Method m : modern) {
        for (Object state : states.values()) if (call(blockOf, state) == BLOCKS.get("torch")) here = state;
        if (call(m, BLOCKS.get("torch"), here, reader, centre) != null) outline = m;
      }
    }
    if (boxes == null || outline == null && look == null) throw new IllegalStateException("no shapes: " + boxes + " " + outline);

    Map<String, StringJoiner> lists = new LinkedHashMap<>();
    Map<String, String> heads = new LinkedHashMap<>();
    int failed = 0;
    for (var e : states.entrySet()) {
      Object state = e.getValue(), block = call(blockOf, state);
      String name = names.get(block);
      here = state;
      String one;
      try {
        List<double[]> hit = new ArrayList<>(), aim = new ArrayList<>();
        if (shapes) {
          for (Object box : (List<?>) call(toBoxes, call(boxes, block, state, reader, centre))) hit.add(sides(box));
          for (Object box : (List<?>) call(toBoxes, call(outline, block, state, reader, centre))) aim.add(sides(box));
        } else {
          List<Object> found = new ArrayList<>();
          Class<?> boxType = Arrays.stream(boxes.getParameterTypes()).filter(p -> p != stateType && Arrays.stream(p.getDeclaredFields()).filter(f -> f.getType() == double.class).count() == 6).findFirst().orElseThrow();
          Object all = boxType.getConstructor(double.class, double.class, double.class, double.class, double.class, double.class).newInstance(-5, 50, -5, 5, 80, 5);
          Object[] given = new Object[boxes.getParameterCount()];
          for (int i = 0; i < given.length; i++) {
            Class<?> p = boxes.getParameterTypes()[i];
            given[i] = p == stateType ? state : p == worldType ? world : p == positionType ? centre : p == boxType ? all : p == List.class ? found : p == boolean.class ? (Object) false : null;
          }
          if (look != null) {
            call(look, block, reader, centre);
            aim.add(sides(block, blockType));
          } else {
            Object box = call(outline, block, state, reader, centre);
            if (box != null) aim.add(sides(box));
          }
          call(boxes, block, given);
          for (Object box : found) {
            double[] s = sides(box);
            s[1] -= 64;
            s[4] -= 64;
            hit.add(s);
          }
        }
        if (!hits(aimed, block, state)) aim.clear();
        Object[] given = new Object[hardness.getParameterCount()];
        for (int i = 0; i < given.length; i++) {
          Class<?> p = hardness.getParameterTypes()[i];
          given[i] = p == stateType ? state : p == positionType ? centre : world;
        }
        one = "[" + shape(hit) + "," + shape(aim) + "," + number(((Number) call(hardness, block, given)).doubleValue()) + "," + (replaced.test(block) ? 1 : 0) + "]";
      } catch (Exception x) {
        failed++;
        System.err.println(e.getKey() + " " + state + ": " + x);
        one = "null";
      }
      lists.computeIfAbsent(name, k -> new StringJoiner(",", "{", "}")).add("\"" + e.getKey() + "\":" + one);
      if (heads.containsKey(name)) continue;
      StringJoiner dug = new StringJoiner(" ");
      for (var t : tools.entrySet()) {
        Object with = newStack.newInstance(t.getValue());
        if (((Number) call(speed, t.getValue(), with, speed.getParameterTypes()[1] == blockType ? block : state)).doubleValue() > 1) dug.add(t.getKey());
      }
      heads.put(name, "\"tool\":" + !byHand.test(block) + ",\"dug\":" + quote(dug.toString()) + ",\"use\":" + overridden(block.getClass(), use) + ",\"attack\":" + overridden(block.getClass(), attack));
    }
    StringJoiner out = new StringJoiner(",\n", "{\n\"blocks\": {\n", "\n},\n");
    for (var e : lists.entrySet()) out.add(quote(e.getKey()) + ": {" + heads.get(e.getKey()) + ",\"states\":" + e.getValue() + "}");
    Files.writeString(Path.of(args[1]), out + "\"shapes\": [\n" + String.join(",\n", SHAPES.keySet()) + "\n]\n}\n");
    System.err.println(lists.size() + " blocks, " + states.size() + " states, " + failed + " failed");
    System.exit(failed > 0 ? 1 : 0);
  }

  /** 1.8's bounds, which a block keeps in itself: the first six numbers of the kind in Block. */
  static double[] sides(Object block, Class<?> type) throws Exception {
    double[] out = new double[6];
    int n = 0;
    for (Field f : type.getDeclaredFields()) {
      if (f.getType() != double.class || Modifier.isStatic(f.getModifiers()) || n == 6) continue;
      f.setAccessible(true);
      out[n++] = f.getDouble(block);
    }
    return out;
  }

  static List<double[]> voxels(Method shape, Method toBoxes, Object reader, Object block, Map<Integer, Object> states, Map<Object, String> names) throws Exception {
    List<double[]> out = new ArrayList<>();
    for (Object state : states.values()) {
      if (!state.toString().startsWith("Block{minecraft:" + names.get(block) + "}")) continue;
      here = state;
      for (Object box : (List<?>) call(toBoxes, call(shape, block, state, reader, centre))) out.add(sides(box));
    }
    out.sort((a, b) -> Double.compare(b[4], a[4]));
    return out;
  }

  /** The diamond tools and the shears, by the name in the items' registry. */
  static Map<String, Object> tools(Class<?> itemType) throws Exception {
    Map<String, Object> out = new LinkedHashMap<>();
    for (Class<?> holder : new Class<?>[] {itemType, null}) {
      List<Field> fields = new ArrayList<>();
      if (holder != null) fields.addAll(Arrays.asList(holder.getDeclaredFields()));
      else for (Class<?> c : registries()) fields.addAll(Arrays.asList(c.getDeclaredFields()));
      for (Field f : fields) {
        if (!Modifier.isStatic(f.getModifiers()) || !Iterable.class.isAssignableFrom(f.getType())) continue;
        f.setAccessible(true);
        Object registry = f.get(null);
        if (registry == null || !((Iterable<?>) registry).iterator().hasNext() || !itemType.isInstance(((Iterable<?>) registry).iterator().next())) continue;
        for (Object item : (Iterable<?>) registry) {
          for (Class<?> k = registry.getClass(); k != null; k = k.getSuperclass()) {
            for (Method m : methods(k, m -> !Modifier.isStatic(m.getModifiers()) && takes(m, Object.class) && !m.getReturnType().isPrimitive())) {
              Object name;
              try {
                name = call(m, registry, item);
              } catch (Exception e) {
                continue;
              }
              for (String tool : new String[] {"pickaxe", "axe", "shovel", "hoe", "sword", "shears"}) {
                if (name != null && name.toString().equals("minecraft:" + (tool.equals("shears") ? tool : "diamond_" + tool))) out.putIfAbsent(tool, item);
              }
            }
          }
        }
        if (out.size() == 6) return out;
      }
    }
    throw new IllegalStateException("tools found: " + out.keySet());
  }

  /** The types of registries Block and Item name in their fields, where 1.13 keeps them all in one. */
  static List<Class<?>> registries() throws Exception {
    List<Class<?>> out = new ArrayList<>();
    try (ZipFile zip = new ZipFile(Path.of(loader.getURLs()[0].toURI()).toFile())) {
      for (var e : Collections.list(zip.entries())) {
        String n = e.getName();
        if (!n.endsWith(".class") || n.contains("/")) continue;
        Class<?> c;
        try {
          c = load(n.substring(0, n.length() - 6));
          if (c.isInterface() && Arrays.stream(c.getDeclaredFields()).filter(f -> f.getType() == c).count() > 10) out.add(c);
        } catch (Throwable t) { /* not one the server can load */ }
      }
    }
    return out;
  }
}
