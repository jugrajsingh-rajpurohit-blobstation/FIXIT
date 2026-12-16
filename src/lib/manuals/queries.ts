export const TRUSTED_MANUFACTURER_DOMAINS: Record<string, string[]> = {
  lg: ['lg.com', 'gscs-b2c.lge.com'],
  samsung: ['samsung.com', 'downloadcenter.samsung.com'],
  whirlpool: ['whirlpool.com'],
  bosch: ['bosch-home.com', 'media3.bsh-group.com'],
  ge: ['geappliances.com', 'products.geappliances.com'],
  panasonic: ['panasonic.com', 'help.na.panasonic.com'],
  havells: ['havells.com'],
  usha: ['usha.com'],
  crompton: ['crompton.co.in'],
  electrolux: ['electrolux.com', 'electroluxappliances.com'],
  maytag: ['maytag.com'],
  kitchenaid: ['kitchenaid.com'],
  dyson: ['dyson.com'],
  dewalt: ['dewalt.com', 'servicenet.dewalt.com'],
  makita: ['makitatools.com', 'cdn.makitatools.com'],
  milwaukee: ['milwaukeetool.com'],
  craftsman: ['craftsman.com'],
  ryobi: ['ryobitools.com'],
  sony: ['sony.com'],
  philips: ['philips.com', 'download.p4c.philips.com'],
  honeywell: ['honeywellhome.com', 'customer.resideo.com'],
  carrier: ['carrier.com'],
  daikin: ['daikin.com'],
};

export const AGGREGATOR_DOMAINS = [
  'manualslib.com',
  'manualzz.com',
  'manualsdir.com',
  'manua.ls',
  'manualsonline.com',
  'scribd.com',
  'manualowl.com',
  // Bot-walled aggregators — direct .pdf links exist but 403 automated
  // downloads, so they can never be imported server-side.
  'manuals.plus',
  'usermanual.wiki',
  'manualsdump.com',
  'manualsbrain.com',
];

export function isTrustedDomain(domain: string): boolean {
  const lower = domain.toLowerCase();
  for (const list of Object.values(TRUSTED_MANUFACTURER_DOMAINS)) {
    if (list.some((d) => lower === d || lower.endsWith(`.${d}`))) {
      return true;
    }
  }
  return lower === 'archive.org' || lower.endsWith('.archive.org') || lower.endsWith('ifixit.com');
}

export function isAggregatorDomain(domain: string): boolean {
  const lower = domain.toLowerCase();
  return AGGREGATOR_DOMAINS.some((d) => lower === d || lower.endsWith(`.${d}`));
}

export function buildModelVariants(rawModel: string): string[] {
  const trimmed = rawModel.trim().toUpperCase();
  if (!trimmed) return [];

  const set = new Set<string>([trimmed]);

  // Strip regional suffix after '/' (e.g. WM3400CW/00 -> WM3400CW)
  const beforeSlash = trimmed.split('/')[0]?.trim();
  if (beforeSlash) set.add(beforeSlash);

  // Strip dashes/spaces
  const compact = (beforeSlash || trimmed).replace(/[-\s]/g, '');
  if (compact.length >= 4) set.add(compact);

  // Strip trailing color/revision letter suffix if base retains digits (e.g., WM3400CW -> WM3400)
  const baseMatch = /^([A-Z]{1,4}\d{3,6})[A-Z]{1,3}$/.exec(compact);
  if (baseMatch && baseMatch[1].length >= 4) {
    set.add(baseMatch[1]);
  }

  return Array.from(set).slice(0, 3);
}

export function buildManualSearchQueries(params: {
  brand?: string | null;
  model: string;
  productType?: string | null;
}): string[] {
  const variants = buildModelVariants(params.model);
  const primary = variants[0] ?? params.model.trim();
  const brand = params.brand?.trim() ?? '';
  const queries: string[] = [];

  if (brand) {
    queries.push(`"${brand} ${primary}" user manual pdf`);
    queries.push(`"${brand} ${primary}" owner's manual filetype:pdf`);
    queries.push(`"${brand} ${primary}" service manual filetype:pdf`);

    const brandKey = brand.toLowerCase().replace(/[^a-z]/g, '');
    const domains = TRUSTED_MANUFACTURER_DOMAINS[brandKey];
    if (domains && domains[0]) {
      queries.push(`site:${domains[0]} "${primary}" manual pdf`);
    }
  } else {
    queries.push(`"${primary}" user manual filetype:pdf`);
    queries.push(`"${primary}" owner's manual pdf`);
  }

  queries.push(`"${primary}" installation guide pdf`);

  if (variants[1] && queries.length < 6) {
    queries.push(`"${brand ? `${brand} ` : ''}${variants[1]}" manual pdf`);
  }

  return Array.from(new Set(queries)).slice(0, 5);
}
