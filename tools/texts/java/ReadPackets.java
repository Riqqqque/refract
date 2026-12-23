import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.function.BiFunction;
import java.util.function.Function;

/**
 * Has a Minecraft version's own client code read the packets a server sends it, from 1.8 on:
 *
 *     java -cp <client jar and its libraries> ReadPackets.java <mappings.txt or -> [again]  < packets  > answers
 *
 * One packet a line: `c` for the configuration state or `p` for play, a space, and the packet with its number, uncompressed, in
 * hexadecimal, in the order they are sent. One line for each comes back: `ok`, or what the game says is wrong. A client that gets an error
 * there closes the connection. `u` is for a packet of play on its way up, which the game's own server reads the same way, and closes the
 * connection over, and `k` for one of the configuration.
 *
 * From 1.20.5 on what a packet names is looked up in the registries the server sent, so the packets of the
 * configuration come first. The last of them, `finish_configuration`, has the client load all of it at once, and its answer is
 * what the client says of the registries and tags as a whole.
 *
 * With `again`, from 1.20.5 on, a packet of play that it reads is written by the same code, and comes back in hexadecimal after `ok`. A game
 * takes some numbers it has nothing for as another one, and that is how to see it.
 *
 * This is the reading alone. What the game does with a packet afterwards can still go wrong.
 */
public final class ReadPackets {
  private static final String PROTOCOL = "net.minecraft.network.ConnectionProtocol";
  private static final String FLOW = "net.minecraft.network.protocol.PacketFlow";
  private static final String GAME = "net.minecraft.network.protocol.game.GameProtocols";
  private static final String CONFIGURATION = "net.minecraft.network.protocol.configuration.ConfigurationProtocols";
  private static final String COLLECTOR = "net.minecraft.client.multiplayer.RegistryDataCollector";
  private static final String ACCESS = "net.minecraft.network.RegistryFriendlyByteBuf";
  private static final String CONTEXT = GAME + "$Context";

  /** Reads one packet and says what it is. */
  private interface Reader { Object read(Object bytes) throws Exception; }

  private static Reader configuration;
  private static Reader play;
  private static Reader up;
  /** The same for the configuration. */
  private static Reader replies;
  /** The bytes of a packet, as the game writes it. */
  private static Reader writer = ReadPackets::encoded;
  private static Object collector;
  private static Object playCodec;

  public static void main(String[] args) {
    Game.run(answers -> {
      if (args[0].equals("-") && !Game.has(PROTOCOL)) before498();
      else {
        Game.start(args[0]);
        if (Game.has(GAME)) since766(); else before766();
      }
      var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
      for (String line; (line = in.readLine()) != null;) {
        if (line.isBlank()) continue;
        String answer;
        try {
          byte[] packet = HexFormat.of().parseHex(line.substring(2).trim());
          Object bytes = Class.forName("io.netty.buffer.Unpooled").getMethod("wrappedBuffer", byte[].class).invoke(null, (Object) packet);
          Object read = readerOf(line.charAt(0)).read(bytes);
          int left = (int) Class.forName("io.netty.buffer.ByteBuf").getMethod("readableBytes").invoke(bytes);
          if (left > 0) throw new IllegalStateException(left + " bytes more than " + Game.named(read.getClass()) + " takes");
          if (line.charAt(0) == 'c') configured(read);
          answer = args.length > 1 && line.charAt(0) == 'p' ? "ok " + written(read) : "ok";
        } catch (Throwable e) {
          answer = "fails: " + Game.complaint(e);
        }
        answers.say(answer);
      }
    });
  }

  private static Reader readerOf(char where) {
    return switch (where) { case 'c' -> configuration; case 'k' -> replies; case 'u' -> up; default -> play; };
  }

  private static Object frozen() throws Exception {
    String layered = "net.minecraft.core.LayeredRegistryAccess";
    return Game.call(layered, Game.call("net.minecraft.client.multiplayer.ClientRegistryLayer", null, "createRegistryAccess"), "compositeAccess");
  }

  /** 1.20.5: every state has a `ProtocolInfo`, and play's is made with the registries. */
  private static void since766() throws Exception {
    configuration = reader(Game.field(CONFIGURATION, "CLIENTBOUND"));
    replies = reader(Game.field(CONFIGURATION, "SERVERBOUND"));
    Constructor<?> made = Game.cls(COLLECTOR).getDeclaredConstructor();
    made.setAccessible(true);
    collector = made.newInstance();
    play = up = bytes -> { throw new IllegalStateException("the client has no registries yet"); };
  }

  private static Reader reader(Object protocol) throws Exception {
    Object codec = Game.call("net.minecraft.network.ProtocolInfo", protocol, "codec");
    return bytes -> Game.cls("net.minecraft.network.codec.StreamDecoder").getMethod(decode(), Object.class).invoke(codec, bytes);
  }

  private static Object encoded(Object packet) throws Exception {
    Object bytes = Class.forName("io.netty.buffer.Unpooled").getMethod("buffer").invoke(null);
    String encoder = "net.minecraft.network.codec.StreamEncoder";
    Game.method(encoder, "encode", bytes, packet).invoke(playCodec, bytes, packet);
    return bytes;
  }

  private static String written(Object packet) throws Exception {
    Object bytes = writer.read(packet);
    byte[] out = new byte[(int) Class.forName("io.netty.buffer.ByteBuf").getMethod("readableBytes").invoke(bytes)];
    Class.forName("io.netty.buffer.ByteBuf").getMethod("readBytes", byte[].class).invoke(bytes, (Object) out);
    return HexFormat.of().formatHex(out);
  }

  private static String decode() throws Exception {
    return Game.method("net.minecraft.network.codec.StreamDecoder", "decode", new Object()).getName();
  }

  /** What the client's configuration does with a packet, as `ClientConfigurationPacketListenerImpl` does it. */
  private static void configured(Object packet) throws Exception {
    if (collector == null) return;
    String name = Game.named(packet.getClass());
    switch (name.substring(name.lastIndexOf('.') + 1)) {
      case "ClientboundRegistryDataPacket" -> Game.call(COLLECTOR, collector, "appendContents", Game.call(name, packet, "registry"), Game.call(name, packet, "entries"));
      case "ClientboundUpdateTagsPacket" -> Game.call(COLLECTOR, collector, "appendTags", Game.call(name, packet, Game.method(name, "getTags") != null ? "getTags" : "tags"));
      case "ClientboundFinishConfigurationPacket" -> {
        Object nothing = Game.field("net.minecraft.server.packs.resources.ResourceProvider", "EMPTY");
        Object registries = Game.call(COLLECTOR, collector, "collectGameRegistries", nothing, frozen(), false);
        Function<?, ?> with = (Function<?, ?>) Game.call(ACCESS, null, "decorator", registries);
        String simple = "net.minecraft.network.protocol.SimpleUnboundProtocol";
        // Both have had other names: the field until 1.21, the class until 1.21.4.
        Object unbound = Game.field(GAME, Game.hasField(GAME, "CLIENTBOUND") ? "CLIENTBOUND" : "CLIENTBOUND_TEMPLATE");
        Object bound = Game.call(Game.has(simple) ? simple : "net.minecraft.network.ProtocolInfo$Unbound", unbound, "bind", with);
        playCodec = Game.call("net.minecraft.network.ProtocolInfo", bound, "codec");
        play = reader(bound);
        unbound = Game.field(GAME, Game.hasField(GAME, "SERVERBOUND") ? "SERVERBOUND" : "SERVERBOUND_TEMPLATE");
        up = reader(Game.has(CONTEXT) ? Game.call("net.minecraft.network.protocol.UnboundProtocol", unbound, "bind", with, creative()) : Game.call("net.minecraft.network.ProtocolInfo$Unbound", unbound, "bind", with));
      }
      default -> {}
    }
  }

  /** From 1.21.5 on a server asks whether the player is in creative mode as it reads a stack of theirs. This one always is. */
  private static Object creative() throws Exception {
    Class<?> context = Game.cls(CONTEXT);
    return Proxy.newProxyInstance(context.getClassLoader(), new Class<?>[] { context }, (proxy, method, args) -> method.getReturnType() == boolean.class ? (Object) true : null);
  }

  /** Until 1.14.3 nobody but Mojang knows what anything is called. */
  private static void before498() throws Exception {
    Unnamed.start();
    play = bytes -> Unnamed.read(bytes, false);
    up = bytes -> Unnamed.read(bytes, true);
    writer = packet -> Unnamed.written(packet);
  }

  /** Until 1.20.4 a packet is made from its number, and since 1.17 by a constructor that reads. */
  private static void before766() throws Exception {
    boolean states = Game.has(PROTOCOL + "$CodecData");
    Constructor<?> buffer = Game.cls("net.minecraft.network.FriendlyByteBuf").getConstructor(Class.forName("io.netty.buffer.ByteBuf"));
    BiFunction<String, String, Reader> of = (state, way) -> bytes -> {
      Object flow = Game.field(FLOW, way);
      Object protocol = Game.field(PROTOCOL, state);
      Object in = buffer.newInstance(bytes);
      int id = (int) Game.call("net.minecraft.network.FriendlyByteBuf", in, "readVarInt");
      Object packet;
      if (states) packet = Game.call(PROTOCOL + "$CodecData", Game.call(PROTOCOL, protocol, "codec", flow), "createPacket", id, in);
      else if (Game.method(PROTOCOL, "createPacket", flow, id, in) != null) packet = Game.call(PROTOCOL, protocol, "createPacket", flow, id, in);
      else {
        packet = Game.call(PROTOCOL, protocol, "createPacket", flow, id);
        Method read = Game.method(Game.named(packet.getClass()), "read", in);
        read.invoke(packet, in);
      }
      if (packet == null) throw new IllegalStateException("no packet " + id);
      return packet;
    };
    configuration = states ? of.apply("CONFIGURATION", "CLIENTBOUND") : null;
    replies = states ? of.apply("CONFIGURATION", "SERVERBOUND") : null;
    play = of.apply("PLAY", "CLIENTBOUND");
    up = of.apply("PLAY", "SERVERBOUND");
  }
}
