import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * A Minecraft version's own classes, by Mojang's names, whatever the jar calls them: through the published mappings before
 * 26.1, and as they are since. No game is started and nothing is drawn.
 */
final class Game {
  /** A method as the jar has it: its name, and what it takes and gives back, which a name alone doesn't tell there. */
  private record Own(String name, String gives, List<String> takes) {}

  private static final Map<String, String> CLASSES = new HashMap<>();
  private static final Map<String, String> FIELDS = new HashMap<>();
  private static final Map<String, List<Own>> METHODS = new HashMap<>();

  private Game() {}

  /** Starts the version's registries. `mappings` is the file, or `-` for a jar without any. */
  static void start(String mappings) throws Exception {
    if (!mappings.equals("-")) readMappings(Path.of(mappings));
    // Since 1.17 the game has to know its own version first.
    if (method("net.minecraft.SharedConstants", "tryDetectVersion") != null) call("net.minecraft.SharedConstants", null, "tryDetectVersion");
    call("net.minecraft.server.Bootstrap", null, "bootStrap");
  }

  private static void readMappings(Path file) throws Exception {
    List<String> lines = Files.readAllLines(file);
    for (String line : lines) {
      int arrow = line.indexOf(" -> ");
      if (arrow > 0 && !line.startsWith(" ") && !line.startsWith("#")) CLASSES.put(line.substring(0, arrow), line.substring(arrow + 4, line.length() - 1));
    }
    String owner = null;
    for (String line : lines) {
      int arrow = line.indexOf(" -> ");
      if (arrow < 0 || line.startsWith("#")) continue;
      if (!line.startsWith(" ")) { owner = line.substring(0, arrow); continue; }
      String left = line.substring(0, arrow).trim();
      String own = line.substring(arrow + 4);
      int open = left.indexOf('(');
      if (open < 0) { FIELDS.put(owner + "." + left.substring(left.lastIndexOf(' ') + 1), own); continue; }
      String head = left.substring(0, open);
      String name = head.substring(head.lastIndexOf(' ') + 1);
      String gives = head.substring(0, head.lastIndexOf(' ')).replaceAll("^[0-9:]+", "");
      List<String> takes = new ArrayList<>();
      for (String t : left.substring(open + 1, left.lastIndexOf(')')).split(",")) if (!t.isEmpty()) takes.add(jar(t));
      METHODS.computeIfAbsent(owner + "." + name, k -> new ArrayList<>()).add(new Own(own, jar(gives), takes));
    }
  }

  private static String jar(String type) {
    String plain = type.replace("[]", "");
    return CLASSES.getOrDefault(plain, plain) + type.substring(plain.length());
  }

  static Class<?> cls(String name) throws ClassNotFoundException {
    return Class.forName(CLASSES.getOrDefault(name, name));
  }

  static boolean has(String name) {
    try {
      cls(name);
      return true;
    } catch (ClassNotFoundException e) {
      return false;
    }
  }

  /** The name Mojang gave a class of the jar. */
  static String named(Class<?> of) {
    for (var e : CLASSES.entrySet()) if (e.getValue().equals(of.getName())) return e.getKey();
    return of.getName();
  }

  static boolean hasField(String owner, String name) throws ClassNotFoundException {
    String own = FIELDS.getOrDefault(owner + "." + name, name);
    return Arrays.stream(cls(owner).getDeclaredFields()).anyMatch(f -> f.getName().equals(own));
  }

  static Object field(String owner, String name) throws Exception {
    Field f = cls(owner).getDeclaredField(FIELDS.getOrDefault(owner + "." + name, name));
    f.setAccessible(true);
    return f.get(null);
  }

  /** The method of that name which takes these. Null if there is none. */
  static Method method(String owner, String name, Object... args) throws Exception {
    List<Own> known = METHODS.get(owner + "." + name);
    for (Method m : cls(owner).getDeclaredMethods()) {
      Class<?>[] want = m.getParameterTypes();
      if (want.length != args.length) continue;
      List<String> takes = Arrays.stream(want).map(Class::getTypeName).toList();
      if (known == null ? !m.getName().equals(name) : !known.contains(new Own(m.getName(), m.getReturnType().getTypeName(), takes))) continue;
      boolean fits = true;
      for (int i = 0; i < want.length; i++) fits &= want[i].isInstance(args[i]) || want[i] == int.class && args[i] instanceof Integer || want[i] == boolean.class && args[i] instanceof Boolean;
      if (!fits) continue;
      m.setAccessible(true);
      return m;
    }
    return null;
  }

  static Object call(String owner, Object on, String name, Object... args) throws Exception {
    Method m = method(owner, name, args);
    if (m == null) throw new NoSuchMethodException(owner + "." + name);
    return m.invoke(on, args);
  }

  /** What went wrong first, on one line. */
  static String complaint(Throwable e) {
    Throwable cause = e;
    while (cause.getCause() != null) cause = cause.getCause();
    String text = cause.toString().replaceAll("\\s+", " ");
    // The names of a jar say nothing; where it happened does.
    if (cause.getMessage() == null) for (StackTraceElement at : cause.getStackTrace()) if (!at.getClassName().startsWith("java")) { text += " in " + where(at); break; }
    return text;
  }

  private static String where(StackTraceElement at) {
    try {
      return named(Class.forName(at.getClassName()));
    } catch (ClassNotFoundException e) {
      return at.getClassName();
    }
  }

  /** Tells what became of one question. */
  interface Answers { void say(String answer); }

  interface Work { void run(Answers answers) throws Exception; }

  /** Runs what a `main` does. The game takes the streams for its log, so an answer has a mark in front. */
  static void run(Work work) {
    var out = System.out;
    var err = System.err;
    try {
      work.run(answer -> out.println("\nANSWER " + answer));
    } catch (Throwable e) {
      (e instanceof InvocationTargetException && e.getCause() != null ? e.getCause() : e).printStackTrace(err);
      err.flush();
      System.exit(1);
    }
    out.flush();
    System.exit(0);
  }
}
