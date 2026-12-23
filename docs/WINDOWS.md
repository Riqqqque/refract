# Windows on older clients

What a player on an older client gets when they open a block, a mount or a table on the 26.4.1 server, and which versions
that has been tried on.

## Windows the client doesn't have

The server's window opens as the nearest one the client knows. The slots are counted over both ways, so what goes in and
what comes out is the server's.

Every kind of window: chest, dispenser, furnace, blast furnace, smoker, brewing stand, crafting table, crafter, enchanting table, anvil, grindstone, smithing table, stonecutter, loom, cartography table, lectern, beacon, hopper, shulker box, jukebox, villager, horse, llama, nautilus.

A client opens those as themselves, but for these:

| Window | Clients | Opens as |
|---|---|---|
| Jukebox | before 26.4 | A chest of three rows |
| Smithing table | before 1.19.4 | A hopper: template, item, material, a gray pane, result |
| Stonecutter, loom | before 1.14 | A chest of six rows: what goes in at the left of the first row, the result at its right end, and the choices from the second row down. A click on a choice picks it |
| Lectern | before 1.14 | The book, to read. The player can't turn the page for others or take the book out. Breaking the lectern gives it back |
| Grindstone, cartography table | before 1.14 | An anvil |
| Blast furnace, smoker | before 1.14 | A furnace |
| Crafter | before 1.20.3 | A dispenser. A click on an empty slot switches it off and on |
| Shulker box | before 1.11 | A chest |
| Llama | before 1.11 | A donkey's window, with gray panes where the llama has no slot |
| Nautilus | before 1.21.11 | A hopper: saddle, armor, three gray panes. The player opens it with the sneak key held, because their client shows a squid |

Barrels and copper chests are chests to every client, and a dropper is a dispenser. The [table of all versions](COMPATIBILITY.md) counts from
the two lists above, so a new kind of window goes in both ([how](dev/TESTING.md#the-numbers-on-that-page)).

## The recipe book

| Client | Recipes it can show, when the player knows all of them |
|---|---:|
| 1.8 to 1.11.2 | none: the game had no recipe book |
| 1.12 to 1.12.2 | 434 of the 443 it was made with |
| 1.13.2 | 1342 |
| 1.14.4 to 1.21.1 | 1385 |

The server has 1639 recipes for its book. 254 of them are the stonecutter's, which these clients never showed there.
1.13.2 also lacks the 43 for blast furnaces, smokers and campfires. 1.12.0 moves the items into the grid itself, and Refract
makes the same moves on the server with clicks. From 1.21.2 on the client gets the server's own packets.

## What has been tried

Bots play 17 checks in survival against Calcite 26.4.1: `storage`, `crafting`, `furnaces`, `brewing`, `anvil`, `enchanting`, `beacon`, `trading`, `riding`,
`lectern`, `workshop`, `closing`, `pockets`, `smithing`, `stonecutter`, `bundle` and `recipe-book`. [TESTING](dev/TESTING.md#the-stages) says what each does.

| Time there and back | Versions that pass all of them |
|---|---|
| 100 ms, when an answer can come after the next click | all 52, from 1.8.9 to 26.4.1 |
| 200 ms | 1.8.9, 1.12.2, 1.13.2, 1.14.4, 1.15.2 and 1.16.5 |
| none | 1.8.9, 1.11.2, 1.12.2, 1.13.2, 1.14.4, 1.15.2, 1.16.5, 1.17.1, 1.18.2, 1.19.3, 1.20.1, 1.20.4, 1.20.6, 1.21.1, 1.21.4, 1.21.8, 1.21.11, 26.3 and 26.4.1 |

Up to 1.11.2 it is 16 of them, as those games have no recipe book.

Stacks keep all they carry. A check of its own moves fifteen of them about in a chest and in the player's own window: enchanted and worn
tools, a filled shulker box and bundle, potions, tipped arrows, books, trimmed armor, rockets, a loaded crossbow, and items an older client only
has a stand-in for. On 1.8.9, 1.12.2, 1.13.2, 1.14.4, 1.15.2, 1.16.5, 1.17, 1.17.1, 1.18.2, 1.20.1, 1.20.6, 1.21.1, 1.21.4, 1.21.11 and 26.3 the server has every one as
it was, to the last component.

The anvil shows the real name of an item the client has a stand-in for, and gives it a new one. A name the player leaves alone is kept.

## Blocks that take items without a window

Decorated pots before 1.19.4, chiselled bookshelves before 1.20 and shelves before 1.21.9 are shown as a plain block. Putting items in and taking them out works,
also in the right one of a bookshelf's six spots. With the texture pack, a chiselled bookshelf shows its books on 1.14 to 1.18.2.
What lies on a shelf shows on all of them: in its place from 1.19.4 on, and hovering before the shelf on older ones.

The player's own game doesn't know that the block took the click, and goes on: it uses the held item as well, or the one in the other hand.
Only the server knows better, so Refract has Calcite leave the rest of such a click out. That goes for every block and mob that takes a click
in 26.4 and that an older game has as another one, such as a lectern, copper that is waxed or a loom. Without it a pearl put in a pot is
followed by one that is thrown, and a lava bucket taken off a shelf is poured out.

Bots have put items in and taken them out on 1.8.9, 1.12.2, 1.13.2, 1.16.5, 1.20.1, 1.21.1 and 1.21.4, and clicked 28 such blocks and five mobs
with a pearl, a bucket, food or a bow in the hand: one click does one thing. *Seen* in Mojang's own 1.8.9, 1.12.2, 1.13.2, 1.16.5, 1.18.2 and
1.21.4: a pearl goes into a pot and none is thrown, and lava stays in its bucket at a shelf or a lectern.
