// Bygger fem sider per by fra deler/layout.html + sider/<side>.html + byer.json til dist/.
// Kjøres lokalt (`node bygg.js`) og i deploy-workflowen før kommentar-
// strippingen. Null avhengigheter med vilje — pipelinen skal ikke trenge
// npm install.
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const DELTE_MAPPER = ['css', 'js', 'bilder', 'fonter'];

// Sidene hver by får. `id` er nøkkelen i byer.json (sider.<id>), `fil` navnet på sider/<fil>.html,
// `sti` mappa under byens rot (tom = forsiden). Hver side ligger i egen mappe med index.html, så
// URL-ene blir /tjenester/ og /stavanger/tjenester/.
export const SIDER = [
  { id: 'forside', fil: 'forside', sti: '' },
  { id: 'tjenester', fil: 'tjenester', sti: 'tjenester/' },
  { id: 'referanser', fil: 'referanser', sti: 'referanser/' },
  { id: 'om_oss', fil: 'om-oss', sti: 'om-oss/' },
  { id: 'miljo', fil: 'miljo', sti: 'miljo/' },
];

// Menyvalgene som er undersider. Nøklene aktiv_<id> må alltid finnes (også for sider som ikke er
// bygget ennå), ellers kaster fyllMal på menyen.
export const NAV_IDER = ['tjenester', 'referanser', 'om_oss', 'miljo'];

// Nøkler skrives [a-z][a-z0-9_]* — små bokstaver, sifre og understrek, og må begynne på en
// bokstav. Sifre ble tillatt 2026-10-06: side_h1 er nettopp det navnet byer.json og malene
// bruker, og den gamle klassen [a-z_] lot den stå igjen i den bygde HTML-en uten å si fra.
// Navnet på en nøkkel matches ordrett mot data, så et siffer i seg selv er ikke farlig.
//
// Betingede blokker: {{#nøkkel}}…{{/nøkkel}} tas med bare når data[nøkkel] er en ikke-tom
// streng, {{^nøkkel}}…{{/nøkkel}} bare når den er tom. Brukt for innhold som bare gjelder ett
// kontor (Oslo-teksten fra Marit), så det ikke ligger i Stavanger-siden og blir skjult med CSS.
export function fyllMal(mal, data) {
  mal = mal.replace(/\{\{([#^])([a-z][a-z0-9_]*)\}\}([\s\S]*?)\{\{\/\2\}\}/g, (_, tegn, nokkel, innhold) => {
    if (!(nokkel in data)) throw new Error(`Mangler verdi for {{${tegn}${nokkel}}}`);
    return (tegn === '#') === Boolean(data[nokkel]) ? innhold : '';
  });
  return mal.replace(/\{\{([a-z][a-z0-9_]*)\}\}/g, (_, nokkel) => {
    if (!(nokkel in data)) throw new Error(`Mangler verdi for {{${nokkel}}}`);
    return data[nokkel];
  });
}

// {{> side}} = sider/<side.fil>.html, {{> navn}} = deler/<navn>.html. Settes inn FØR fyllMal, så
// partials kan inneholde både nøkler og betingede blokker. Linjeskiftet etter markøren spises:
// partialene slutter selv med linjeskift, så utfallet blir byte-likt det som lå inline.
// Partials kan bruke andre partials; fem runder fanger sirkulære referanser.
// Partial-navn skrives [a-z-]: små bokstaver og bindestrek (om-oss, kontakt). De er filnavn,
// ikke nøkler — de går aldri gjennom fyllMal.
export function settInnDeler(tekst, les, side) {
  for (let runde = 0; runde < 5; runde++) {
    const ny = tekst.replace(/\{\{>\s*([a-z-]+)\s*\}\}\n?/g, (_, navn) =>
      navn === 'side' ? les(`sider/${side.fil}.html`) : les(`deler/${navn}.html`));
    if (!/\{\{>/.test(ny)) return ny;
    if (ny === tekst) throw new Error('For dype partials (sirkulær?)');
    tekst = ny;
  }
  throw new Error('For dype partials (sirkulær?)');
}

// `felles` (byer.json) er verdier alle byer deler, som kontakt-e-posten; byens egne data vinner ved navnekollisjon.
// Alt som varierer per (by × side). `rot` = fra siden til nettstedets rot (css, js, bilder),
// `by_rot` = fra siden til byens forside (menylenker til egne undersider). Stavanger ligger ett nivå
// ned, undersidene ett til: stavanger/tjenester/ har rot ../../ og by_rot ../.
export function sideData(by, side, byer, felles = {}) {
  const egen = by.sider && by.sider[side.id];
  if (!egen) throw new Error(`byer.json: «${by.data.by}» mangler sider.${side.id}`);
  const forside = side.id === 'forside';
  if (!forside && !egen.h1) throw new Error(`byer.json: «${by.data.by}» sider.${side.id} mangler h1`);
  const sidedyp = side.sti ? 1 : 0;
  const rot = '../'.repeat((by.mappe ? 1 : 0) + sidedyp);
  const by_rot = '../'.repeat(sidedyp);
  const andre = byer.find((b) => b !== by);
  const andre_by_hjem = rot + (andre.mappe ? `${andre.mappe}/` : '');
  const data = {
    ...felles,
    ...by.data,
    rot,
    by_rot,
    js_rot: rot || './',
    andre_by_hjem,
    side_klasse: side.fil,
    side_tittel: egen.tittel,
    side_beskrivelse: egen.beskrivelse,
    side_h1: egen.h1 || by.data.hovedtittel,
    side_url: by.data.og_url + side.sti,
    logo_href: forside ? '#' : by_rot,
    logo_label: forside ? 'Clean Unit, til toppen' : 'Clean Unit, til forsiden',
  };
  for (const id of NAV_IDER) data[`aktiv_${id}`] = id === side.id ? ' aria-current="page"' : '';
  return data;
}

// Bedriftsdata (schema.org) til forsiden i hver by, så søkemotorer leser navn, adresse og telefon.
const FIRMA = { Oslo: 'Clean Unit Renhold AS', Stavanger: 'Clean Unit Stavanger AS' };
export function bedriftsdata(data) {
  const [, gate, postnr, sted] = data.adresse.match(/^(.*), (\d{4}) (.*)$/);
  return `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': `${data.og_url}#bedrift`,
    name: FIRMA[data.by],
    url: data.og_url,
    telephone: data.telefon,
    email: data.kontakt_epost,
    image: 'https://www.cleanunit.no/bilder/og-cleanunit.png',
    address: { '@type': 'PostalAddress', streetAddress: gate, postalCode: postnr, addressLocality: sted, addressCountry: 'NO' },
    areaServed: data.omegn,
  }).replace(/</g, '\\u003c')}</script>\n`;
}

export function byggAlle({ kilde = '.', ut = 'dist' } = {}) {
  const les = (f) => readFileSync(join(kilde, f), 'utf8');
  const layout = les('deler/layout.html');
  const { byer, felles } = JSON.parse(les('byer.json'));
  rmSync(ut, { recursive: true, force: true });
  for (const mappe of DELTE_MAPPER) {
    cpSync(join(kilde, mappe), join(ut, mappe), {
      recursive: true,
      filter: (src) => basename(src) !== '_kilde',
    });
  }
  const skrevet = [];
  const urler = [];
  for (const by of byer) {
    for (const side of SIDER) {
      const data = sideData(by, side, byer, felles);
      let html = fyllMal(settInnDeler(layout, les, side), data);
      if (side.id === 'forside') html = html.replace('</head>', () => `${bedriftsdata(data)}</head>`);
      urler.push(data.side_url);
      const mappe = join(ut, by.mappe, side.sti);
      mkdirSync(mappe, { recursive: true });
      const sti = join(mappe, 'index.html');
      writeFileSync(sti, html);
      skrevet.push(sti);
    }
  }
  // Sitemap og robots.txt ligger i roten av nettstedet (Oslos og_url).
  const nettsted = byer[0].data.og_url;
  writeFileSync(join(ut, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urler.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`);
  writeFileSync(join(ut, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${nettsted}sitemap.xml\n`);
  return skrevet;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const sti of byggAlle()) console.log('skrev', sti);
}
