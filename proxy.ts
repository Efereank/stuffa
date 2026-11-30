import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PRODUCTION_TICKET_HOST = 'ticket.stuffaeventos.com';
const PRODUCTION_SITE_URL = 'https://www.stuffaeventos.com';

/** Rutas de primer nivel que no son slugs de eventos. */
const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'eventos',
  'mi-orden',
  'orden',
  'privacidad',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'manifest.json',
]);

function getTicketHost(): string {
  const configuredHost =
    process.env.NEXT_PUBLIC_TICKET_HOST?.trim().toLowerCase();
  if (configuredHost) return configuredHost;

  const configuredUrl = process.env.NEXT_PUBLIC_TICKET_URL?.trim();
  if (configuredUrl) {
    try {
      return new URL(configuredUrl).hostname.toLowerCase();
    } catch {
      // Si la URL está mal configurada, usamos el dominio de producción.
    }
  }

  return PRODUCTION_TICKET_HOST;
}

function getMainSiteUrl(request: NextRequest, host: string): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');

  if (host === 'ticket.localhost') {
    const local = request.nextUrl.clone();
    local.hostname = 'localhost';
    local.pathname = '/';
    local.search = '';
    return local.origin;
  }

  return PRODUCTION_SITE_URL;
}

function handleTicketHost(request: NextRequest, host: string) {
  const { pathname, search } = request.nextUrl;

  // La subida de comprobantes y demás endpoints deben seguir funcionando.
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return NextResponse.next();
  }

  // Ruta canónica interna del flujo de compra.
  if (/^\/eventos\/[^/]+\/comprar\/?$/.test(pathname)) {
    return NextResponse.next();
  }

  // ticket.stuffaeventos.com/<slug> -> /eventos/<slug>/comprar
  const singleSegment = pathname.match(/^\/([^/]+)\/?$/);
  if (singleSegment) {
    const slug = decodeURIComponent(singleSegment[1]);

    if (
      !RESERVED_SLUGS.has(slug.toLowerCase()) &&
      !slug.includes('.') &&
      slug.length > 0
    ) {
      const url = request.nextUrl.clone();
      url.pathname = `/eventos/${encodeURIComponent(slug)}/comprar`;
      return NextResponse.rewrite(url);
    }
  }

  // Cualquier otra ruta del subdominio vive en el sitio principal.
  const mainSite = getMainSiteUrl(request, host);
  return NextResponse.redirect(
    new URL(`${pathname}${search}`, mainSite),
  );
}

export async function proxy(request: NextRequest) {
  const host = (
    request.headers.get('host') ?? request.nextUrl.hostname
  )
    .split(':')[0]
    .toLowerCase();

  const ticketHost = getTicketHost();

  if (host === ticketHost || host === 'ticket.localhost') {
    return handleTicketHost(request, host);
  }

  // Solo las rutas que usan sesión necesitan refrescar el token de Supabase.
  // Las páginas públicas no pagan ese costo en cada request.
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith('/admin') && !pathname.startsWith('/api')) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)'],
};
