import sharp from 'sharp'
import { renderPage, pieceThemes, boardTextures, randomFromSeed } from '/Users/AdvayChandorkar/.t3/projects/chess/packages/bettertile/training/site-boards.mjs'
const themes = pieceThemes('/tmp/chess-cnn-themes'), textures = boardTextures()
const tiles = []
for (let i = 0; i < 6; i++) {
  const p = await renderPage(randomFromSeed(100 + i * 31), { themes, textures })
  tiles.push(await sharp(p.image).resize(500, 500, { fit: 'contain', background: '#000' }).png().toBuffer())
}
await sharp({ create: { width: 1500, height: 1000, channels: 3, background: '#000' } })
  .composite(tiles.map((input, i) => ({ input, left: (i % 3) * 500, top: Math.floor(i / 3) * 500 }))).png().toFile('/tmp/bt/peek.png')
console.log(themes.length)
