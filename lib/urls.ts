const PRODUCTION_SITE_URL = 'https://www.stuffaeventos.com';

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

/** URL pública del sitio principal (www). */
export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return trimTrailingSlash(configured);

  return process.env.NODE_ENV === 'production' ? PRODUCTION_SITE_URL : '';
}

/** URL de la página pública de un evento en el sitio principal. */
export function getEventUrl(slug: string): string {
  const path = `/eventos/${slug}`;
  const siteUrl = getSiteUrl();
  return siteUrl ? `${siteUrl}${path}` : path;
}

/**
 * URL del flujo de compra.
 * Se activa configurando NEXT_PUBLIC_TICKET_URL (por ejemplo
 * https://ticket.stuffaeventos.com). Sin esa variable se usa la ruta
 * interna para no romper las compras existentes.
 */
export function getTicketUrl(slug: string): string {
  const configured = process.env.NEXT_PUBLIC_TICKET_URL?.trim();
  const base = configured ? trimTrailingSlash(configured) : '';

  return base ? `${base}/${slug}` : `/eventos/${slug}/comprar`;
}
