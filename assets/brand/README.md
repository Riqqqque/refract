# Refract artwork

White light enters a prism and leaves as four bands. Each band is a client version, and the white
beam is the server they share.

[`tools/brand`](../../tools/brand) draws every file here except this one. Change the drawing, not
the SVG.

## Which file to use

| Use | File | Size |
|---|---|---|
| Top of the repository README | [banner.svg](banner.svg), [PNG](banner.png) | 1280 × 320, PNG 2560 × 640 |
| README, animated | [refract.gif](refract.gif) | 1024 × 576, 11.9 s |
| README, how translation works | [how-it-works.svg](how-it-works.svg) | 1280 × 544 |
| GitHub social preview | [social-preview.png](social-preview.png) | 1280 × 640 |
| Calcite project icon | [icon.png](icon.png) | 512 × 512 |
| Calcite gallery, in order | [1](gallery-1-versions.png), [2](gallery-2-install.png), [3](gallery-3-protocols.png), [4](gallery-4-older-clients.png), [5](gallery-5-debug.png) | 1920 × 1080 |
| Calcite trailer | [refract.webm](refract.webm) | 1920 × 1080, 11 s, no sound |
| Discord or GitHub avatar, safe to crop to a circle | [avatar.png](avatar.png) | 960 × 960 |
| Release news | [release.png](release.png) | 1280 × 640 |
| Mark without a background | [mark-dark](mark-dark.svg), [mark-light](mark-light.svg) | 512 × 512 |
| Mark and name | [lockup-dark](lockup-dark.svg), [lockup-light](lockup-light.svg) | 844 × 256 |

`dark` and `light` name the background the file is for. For small icons use the PNG made for the
size: [128](icon-128.png), [64](icon-64.png), [32](icon-32.png) or [16](icon-16.png) pixels. The
16-pixel icon is [drawn separately](icon-16.svg).

The first gallery image is also the store banner, which cuts it to 2:1. Gallery image 5 shows debug
mode, which came after 0.1.0: upload it with 0.2.0. Image 4 has changed since 0.1.0 too.

The picture of how much each version gets, [`assets/compatibility.svg`](../compatibility.svg), has its own
[generator](../../docs/dev/TESTING.md#the-numbers-on-that-page) and uses the same lettering. Only there are four more colours,
for how high a number is: `#5BC08A` `#F0C541` `#E8823A` `#C23B4E`. Any two of them stay apart for colour-blind people, and a number and a bar say the same.

## Colours

One cold hue. Client versions differ in lightness, from the oldest (lightest) to the newest.

| Colour | Hex | Use |
|---|---|---|
| Ink | `#10171A` | Background, and lettering on light bands |
| Band 1 | `#E4F3F7` | Oldest version, outline of the prism |
| Band 2 | `#A6CFDB` | Second version, secondary lettering |
| Band 3 | `#649FB1` | Third version, lower edge of the wordmark |
| Band 4 | `#386D80` | Newest version |
| Glass | `#5E8B9A` `#2F505C` `#213A44` | The prism |
| White | `#FFFFFF` | The beam, wordmark and lettering |

## Lettering and licence

The wordmark is drawn by hand. All other lettering is
[Jersey 15](https://fonts.google.com/specimen/Jersey+15) by The Soft Type Project Authors, under the
[SIL Open Font License 1.1](../../tools/brand/OFL.txt). It is stored as outlines, so no font has to
be installed. The artwork itself is original and under the repository's [MIT license](../../LICENSE).

## Drawing it again

```sh
cd tools/brand
npm ci
node build.js                   # every picture
node build.js --release 0.2.0   # release.svg and release.png
node build.js --animation       # refract.webm and refract.gif, needs ffmpeg
```

The server version and the four clients are at the top of
[`pictures.js`](../../tools/brand/pictures.js). The protocol picture and the step counts read
[`docs/COMPATIBILITY.md`](../../docs/COMPATIBILITY.md), and the build stops if a protocol there has
not passed.

[Release news](../../docs/dev/RELEASE_NEWS.md) has the text that goes with the release card.
