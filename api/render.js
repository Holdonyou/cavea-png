import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';

const WORKER_BASE = 'https://svg0304.roedeer-2011.workers.dev';
const VALID = new Set(['live', 'msg', 'home', 'pick', 'prep', 'ledger', 'feed', 'app']);

const FONTS = [
  ['Pretendard-Regular.otf', 'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-Regular.otf'],
  ['Pretendard-Medium.otf', 'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-Medium.otf'],
  ['Pretendard-SemiBold.otf', 'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-SemiBold.otf'],
  ['Pretendard-Bold.otf', 'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-Bold.otf'],
  ['Pretendard-ExtraBold.otf', 'https://cdn.jsdelivr.net/gh/fonts-archive/Pretendard/Pretendard-ExtraBold.otf'],
];

let fontFilesPromise = null;
function getFontFiles() {
  if (!fontFilesPromise) {
    fontFilesPromise = Promise.all(
      FONTS.map(async ([file, url]) => {
        const path = `/tmp/${file}`;
        if (!existsSync(path)) {
          const r = await fetch(url);
          if (!r.ok) throw new Error(`Font fetch failed: ${file} (${r.status})`);
          await writeFile(path, Buffer.from(await r.arrayBuffer()));
        }
        return path;
      })
    ).catch((e) => {
      fontFilesPromise = null;
      throw e;
    });
  }
  return fontFilesPromise;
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
    const rawPath = url.searchParams.get('__path') || url.searchParams.get('__route') || '';
    const route = rawPath.replace(/\.png$/i, '').replace(/^\/+/, '');

    if (!route) {
      return res.status(200).send('CAVEA PNG Server OK! Use /live.png?...');
    }
    if (!VALID.has(route)) {
      return res.status(404).send('Unknown route: ' + route);
    }

    url.searchParams.delete('__path');
    url.searchParams.delete('__route');
    if (!url.searchParams.has('anim')) url.searchParams.set('anim', '0');

    const upstream = await fetch(`${WORKER_BASE}/${route}?${url.searchParams.toString()}`);
    let svg = await upstream.text();

    svg = await convertWebpDataUris(svg);
    const fontFiles = await getFontFiles();

    const resvg = new Resvg(svg, {
      fitTo: { mode: 'zoom', value: 2 },
      font: {
        fontFiles,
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
