import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.List;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;

/**
 * The few classes it takes to read a packet in a game from before 1.14.4, for which Mojang published no names. They are known by what
 * a jar has to keep: the names of an enum's values, the words in a class, and what its methods take and give back.
 */
final class Unnamed {
  /** The states of a connection, each of which makes an empty packet from its number. */
  private static Object play;
  private static Object toClient;
  private static Object toServer;
  private static Method make;
  private static Method read;
  private static Method write;
  private static Constructor<?> buffer;

  private Unnamed() {}

  static void start() throws Exception {
    Class<?> states = null, ways = null, start = null;
    // The game's own jar comes first in the class path.
    try (JarFile jar = new JarFile(System.getProperty("java.class.path").split(java.io.File.pathSeparator)[0])) {
      for (Enumeration<JarEntry> all = jar.entries(); all.hasMoreElements();) {
        JarEntry entry = all.nextElement();
        if (!entry.getName().endsWith(".class")) continue;
        String text = new String(jar.getInputStream(entry).readAllBytes(), StandardCharsets.ISO_8859_1);
        String name = entry.getName().substring(0, entry.getName().length() - 6).replace('/', '.');
        if (text.contains("HANDSHAKING") && isEnum(name, "PLAY")) states = Class.forName(name);
        if (text.contains("CLIENTBOUND") && isEnum(name, "SERVERBOUND")) ways = Class.forName(name);
        if (text.contains("STDOUT") && text.contains("STDERR")) start = Class.forName(name, false, Unnamed.class.getClassLoader());
      }
    }
    // The first thing there that anybody may call and that takes nothing fills the registries. 1.14 has another that looks them over.
    Arrays.stream(start.getDeclaredMethods()).filter(m -> Modifier.isPublic(m.getModifiers()) && takesNothing(m)).min(Comparator.comparing(Method::getName)).orElseThrow().invoke(null);
    play = value(states, "PLAY");
    toClient = value(ways, "CLIENTBOUND");
    toServer = value(ways, "SERVERBOUND");
    for (Method m : states.getDeclaredMethods()) if (Arrays.equals(m.getParameterTypes(), new Class<?>[] { ways, int.class })) make = m;
    make.setAccessible(true);
    // A packet reads itself from a buffer and writes itself to one, in that order in the code and so in the jar's names.
    List<Method> both = new ArrayList<>();
    Class<?> bytes = Class.forName("io.netty.buffer.ByteBuf");
    for (Method m : make.getReturnType().getMethods()) if (m.getParameterCount() == 1 && bytes.isAssignableFrom(m.getParameterTypes()[0])) both.add(m);
    both.sort(Comparator.comparing(Method::getName));
    if (both.size() != 2) throw new IllegalStateException("a packet has " + both.size() + " methods that take a buffer");
    read = both.get(0);
    write = both.get(1);
    buffer = read.getParameterTypes()[0].getConstructor(bytes);
  }

  private static boolean takesNothing(Method m) {
    return Modifier.isStatic(m.getModifiers()) && m.getParameterCount() == 0 && m.getReturnType() == void.class;
  }

  private static boolean isEnum(String name, String value) throws Exception {
    Class<?> c = Class.forName(name, false, Unnamed.class.getClassLoader());
    return c.isEnum() && Arrays.stream(c.getEnumConstants()).anyMatch(e -> ((Enum<?>) e).name().equals(value));
  }

  private static Object value(Class<?> of, String name) {
    return Arrays.stream(of.getEnumConstants()).filter(e -> ((Enum<?>) e).name().equals(name)).findFirst().orElseThrow();
  }

  /** The packet of play that `bytes` hold, on its way to the server if it is `up`. */
  static Object read(Object bytes, boolean up) throws Exception {
    int id = number(bytes);
    Object packet = make.invoke(play, up ? toServer : toClient, id);
    if (packet == null) throw new IllegalStateException("no packet " + id);
    read.invoke(packet, buffer.newInstance(bytes));
    return packet;
  }

  /** What the game writes of a packet it has read, without its number. */
  static Object written(Object packet) throws Exception {
    Object bytes = Class.forName("io.netty.buffer.Unpooled").getMethod("buffer").invoke(null);
    write.invoke(packet, buffer.newInstance(bytes));
    return bytes;
  }

  private static int number(Object bytes) throws Exception {
    Method next = Class.forName("io.netty.buffer.ByteBuf").getMethod("readByte");
    int id = 0;
    for (int at = 0;; at += 7) {
      byte b = (byte) next.invoke(bytes);
      id |= (b & 127) << at;
      if (b >= 0) return id;
    }
  }
}
