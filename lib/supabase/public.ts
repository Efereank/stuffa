import { createServerClient } from '@supabase/ssr';

function createPublicClientFactory() {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        // Sin cookies: el cliente es anónimo y no ata la ruta a renderizado
        // dinámico, así que la página puede servirse con ISR desde el CDN.
        getAll: () => [],
        setAll: () => {},
      },
    },
  );
}

type PublicClient = ReturnType<typeof createPublicClientFactory>;

let publicClient: PublicClient | null = null;

/**
 * Cliente Supabase anónimo sin cookies para lecturas públicas
 * (landing y detalle de evento).
 */
export function createPublicClient(): PublicClient {
  if (!publicClient) {
    publicClient = createPublicClientFactory();
  }

  return publicClient;
}
