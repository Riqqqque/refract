import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.DataInput;
import java.io.DataInputStream;
import java.io.InputStreamReader;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

/**
 * Asks a Minecraft version's own code whether it can read a text, as a client does with every text a server sends:
 *
 *     java -cp <jar and its libraries> ReadTexts.java <mappings.txt or ->  < texts  > answers
 *
 * One text a line: its bytes on the network, in hexadecimal. One line for each comes back: `ok`, or what the game says is wrong. From 1.20.3 on a text is
 * NBT that goes through `ComponentSerialization.CODEC`, and a client that gets an error there closes the connection.
 */
public final class ReadTexts {
  public static void main(String[] args) {
    Game.run(answers -> read(args[0], answers));
  }

  private static void read(String mappings, Game.Answers answers) throws Exception {
    Game.start(mappings);
    Object ops = Game.field("net.minecraft.nbt.NbtOps", "INSTANCE");
    // The registries a data pack fills, as Mojang's own has them. Before 1.20.5 no text names anything in one.
    String made = "net.minecraft.data.registries.VanillaRegistries";
    Object vanilla = Game.call(made, null, Game.method(made, "createLookup") != null ? "createLookup" : "createWorldLookup");
    String provider = "net.minecraft.core.HolderLookup$Provider";
    if (Game.method(provider, "createSerializationContext", ops) != null) ops = Game.call(provider, vanilla, "createSerializationContext", ops);
    Object codec = Game.field("net.minecraft.network.chat.ComponentSerialization", "CODEC");
    Class<?> dynamicOps = Class.forName("com.mojang.serialization.DynamicOps");
    Method parse = Class.forName("com.mojang.serialization.Decoder").getMethod("parse", dynamicOps, Object.class);
    Method error = Class.forName("com.mojang.serialization.DataResult").getMethod("error");
    String accounter = "net.minecraft.nbt.NbtAccounter";
    var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    for (String line; (line = in.readLine()) != null;) {
      if (line.isBlank()) continue;
      String answer;
      try {
        DataInput bytes = new DataInputStream(new ByteArrayInputStream(HexFormat.of().parseHex(line.trim())));
        Object tag = Game.call("net.minecraft.nbt.NbtIo", null, "readAnyTag", bytes, Game.call(accounter, null, "unlimitedHeap"));
        Object result = ((java.util.Optional<?>) error.invoke(parse.invoke(codec, ops, tag))).orElse(null);
        answer = result == null ? "ok" : String.valueOf(result.getClass().getMethod("message").invoke(result)).replace('\n', ' ');
      } catch (Throwable e) {
        answer = "fails: " + Game.complaint(e);
      }
      answers.say(answer);
    }
  }
}
