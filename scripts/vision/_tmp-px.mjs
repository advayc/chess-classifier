import sharp from 'sharp'
const f = process.argv[2]
const { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const px = (x, y) => { const i = (y * info.width + x) * 3; return [data[i], data[i+1], data[i+2]].join(',') }
const row = +process.argv[3], col = +process.argv[4]
let s = ''; for (let x = 50; x < 75; x++) s += x + ':' + px(x, row) + ' '; console.log(s)
s = ''; for (let x = 590; x < 610; x++) s += x + ':' + px(x, row) + ' '; console.log(s)
s = ''; for (let y = 200; y < 225; y++) s += y + ':' + px(col, y) + ' '; console.log(s)
s = ''; for (let y = 740; y < 760; y++) s += y + ':' + px(col, y) + ' '; console.log(s)
