import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

const WORKER_BASE = 'https://svg0304.roedeer-2011.workers.dev';

const FONT_URLS = [
  'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-Regular.otf',
  'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-Medium.otf',
  'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-Bold.otf',
  'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-ExtraBold.otf',
];

let cachedFonts = null;
async function getFonts() {
  if (cachedFonts) return cachedFonts;
  cachedFonts = await Promise.all(
    FONT_URLS.map(async (u) => Buffer.from(await (await fetch(u)).arrayBuffer()))
  );
  return cachedFonts;
}

async function convertWebpDataUris(svg) {
  const matches = [...new Set(svg.match(/data:image\/webp;base64,[A-Za-z0-9+/=]+/g) || [])];
  if (!matches.length) return svg;
  let out = svg;
  await Promise.all(
    matches.map(async (uri) => {
      const b64 = uri.slice('data:image/webp;base64,'.length);
      const pngBuf = await sharp(Buffer.from(b64, 'base64')).png().toBuffer();
      out = out.replaceAll(uri, `data:image/png;base64,${pngBuf.toString('base64')}`);
    })
  );
  return out;
}

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'https://localhost');
    const route = url.searchParams.get('__route') || 'live';
    url.searchParams.delete('__route');
    if (!url.searchParams.has('anim')) url.searchParams.set('anim', '0');

    const upstream = await fetch(`${WORKER_BASE}/${route}?${url.searchParams.toString()}`);
    let svg = await upstream.text();

    svg = await convertWebpDataUris(svg);
    const fontBuffers = await getFonts();

    const resvg = new Resvg(svg, {
      fitTo: { mode: 'zoom', value: 2 },
      font: {
        fontBuffers,
        loadSystemFonts: false,
        defaultFontFamily: 'Pretendard',
        sansSerifFamily: 'Pretendard',
        monospaceFamily: 'Pretendard',
      },
    });

    const png = resvg.render().asPng();

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.status(200).send(Buffer.from(png));
  } catch (e) {
    return res.status(500).send('PNG Render Error: ' + (e?.message || e));
  }
}
